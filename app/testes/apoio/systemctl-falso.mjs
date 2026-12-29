// `systemctl --user` de mentira: lê o arquivo do serviço que o instalador escreveu (na casa de mentira) e liga o
// programa como o systemd ligaria. Nunca fala com o systemd da máquina.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const casa = process.env.HOME;
if (!casa || !casa.includes("timobot-")) {
  console.error("systemctl de mentira fora de uma casa de ensaio");
  process.exit(99);
}
const args = process.argv.slice(2).filter((a) => a !== "--user" && a !== "--quiet" && a !== "--now");
const [acao, nome] = args;
const pasta = path.join(casa, ".config/systemd/user");
const unidade = path.join(pasta, `${nome}.service`);
const numero = path.join(casa, `.servico-${nome}.pid`);
fs.appendFileSync(path.join(casa, ".systemctl.log"), `${process.argv.slice(2).join(" ")}\n`);

const vivo = () => {
  const pid = Number(fs.existsSync(numero) ? fs.readFileSync(numero, "utf8") : 0);
  try {
    if (!pid) return 0;
    process.kill(pid, 0);
    // Processo encerrado que ainda não foi recolhido não conta.
    return /^State:\s+Z/m.test(fs.readFileSync(`/proc/${pid}/status`, "utf8")) ? 0 : pid;
  } catch {
    return 0;
  }
};

const parar = async () => {
  const pid = vivo();
  if (pid) process.kill(pid, "SIGTERM");
  for (let i = 0; i < 100 && vivo(); i++) await new Promise((r) => setTimeout(r, 100));
  if (vivo()) process.kill(pid, "SIGKILL");
  fs.rmSync(numero, { force: true });
};

const ligar = () => {
  const texto = fs.readFileSync(unidade, "utf8");
  const valor = (chave) => new RegExp(`^${chave}=(.*)$`, "m").exec(texto)?.[1];
  const citados = [...(valor("ExecStart") ?? "").matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
  const env = { ...process.env };
  const arquivo = valor("EnvironmentFile")?.replace(/^-/, "");
  if (arquivo && fs.existsSync(arquivo)) {
    for (const linha of fs.readFileSync(arquivo, "utf8").split("\n")) {
      const achado = /^([A-Z_]+)="(.*)"$/.exec(linha);
      if (achado) env[achado[1]] = achado[2];
    }
  }
  const caminho = /^Environment="PATH=(.*)"$/m.exec(texto)?.[1];
  if (caminho) env.PATH = caminho;
  const registro = fs.openSync(valor("StandardOutput").replace("append:", ""), "a");
  const filho = spawn(citados[0], citados.slice(1), { cwd: valor("WorkingDirectory"), env, detached: true, stdio: ["ignore", registro, registro] });
  filho.unref();
  fs.writeFileSync(numero, String(filho.pid));
};

if (acao === "show-environment" || acao === "daemon-reload" || acao === "enable" || acao === "reset-failed") process.exit(0);
if (acao === "is-active") process.exit(vivo() ? 0 : 3);
if (acao === "stop" || acao === "disable") await parar();
else if (acao === "restart" || acao === "start") {
  await parar();
  ligar();
} else process.exit(1);
