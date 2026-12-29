// O Timobot que vai dentro do programa: um processo filho com o Node oficial que acompanha o instalador.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

/** true se dá para escutar nesta porta só nesta máquina. */
export function portaLivre(porta) {
  return new Promise((ok) => {
    const s = net.createServer();
    s.once("error", () => ok(false));
    s.listen(porta, "127.0.0.1", () => s.close(() => ok(true)));
  });
}

export function portaQualquer() {
  return new Promise((ok, falha) => {
    const s = net.createServer();
    s.once("error", falha);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });
}

/** Programa aberto pelo ícone não herda o PATH do terminal, e sem ele as IAs instaladas somem. */
function caminhoCompleto(node) {
  const atual = (process.env.PATH ?? process.env.Path ?? "").split(path.delimiter);
  if (process.platform === "win32") return [...atual, path.dirname(node)].join(path.delimiter);
  let doTerminal = [];
  try {
    const saida = execFileSync(process.env.SHELL || "/bin/sh", ["-ilc", 'printf "\\n%s" "$PATH"'], { encoding: "utf8", timeout: 4000, stdio: ["ignore", "pipe", "ignore"] });
    doTerminal = saida.trim().split("\n").at(-1).split(":");
  } catch {
    // Sem terminal que responda: ficam os lugares de sempre.
  }
  const deSempre = [".local/bin", ".npm-global/bin", ".bun/bin"].map((p) => path.join(os.homedir(), p));
  return [...new Set([...doTerminal, ...atual, "/opt/homebrew/bin", "/usr/local/bin", ...deSempre, path.dirname(node)])].filter(Boolean).join(":");
}

function ambiente(node, dados, porta, seAtualiza) {
  const env = { ...process.env };
  for (const nome of Object.keys(env)) {
    if (/^(ELECTRON_|NODE_OPTIONS$|TIMOBOT_(ENDERECO|ESCUTA|DIST|PROVA)$|path$)/i.test(nome)) delete env[nome];
  }
  return { ...env, PATH: caminhoCompleto(node), TIMOBOT_DADOS: dados, TIMOBOT_PORTA: String(porta), TIMOBOT_APLICATIVO: "1", TIMOBOT_APLICATIVO_SE_ATUALIZA: seAtualiza ? "1" : "" };
}

/** Liga e só volta quando o servidor avisa que está pronto. */
export function ligarEmbutido({ node, pasta, lancador, dados, porta, registro, aoMorrer, seAtualiza = false, prazo = 120_000 }) {
  for (const [arquivo, nome] of [[node, "o Node"], [path.join(pasta, "servidor/index.js"), "o servidor"]]) {
    if (!fs.existsSync(arquivo)) return Promise.reject(Error(`Falta ${nome} dentro do programa. Instale o Timobot de novo.`));
  }
  fs.mkdirSync(path.dirname(registro), { recursive: true });
  if (fs.existsSync(registro) && fs.statSync(registro).size > 2_000_000) fs.renameSync(registro, `${registro}.anterior`);
  const anotar = fs.createWriteStream(registro, { flags: "a", mode: 0o600 });
  const filho = spawn(node, ["--disable-warning=ExperimentalWarning", lancador, pasta], {
    cwd: pasta, env: ambiente(node, dados, porta, seAtualiza), stdio: ["ignore", "pipe", "pipe", "ipc"], windowsHide: true,
  });
  filho.stdout.pipe(anotar, { end: false });
  filho.stderr.pipe(anotar, { end: false });
  const fim = new Promise((ok) => filho.once("exit", (codigo) => { anotar.end(); ok(codigo); }));

  let paradaPedida = false;
  async function parar() {
    if (filho.exitCode !== null || filho.signalCode) return;
    paradaPedida = true;
    if (filho.connected) filho.send("sair", () => {});
    else filho.kill();
    const corte = setTimeout(() => filho.kill("SIGKILL"), 15_000);
    await fim;
    clearTimeout(corte);
  }

  return new Promise((ok, falha) => {
    let pronto = false;
    const desistir = (motivo) => {
      clearTimeout(relogio);
      void parar();
      falha(Error(motivo));
    };
    const relogio = setTimeout(() => desistir("O Timobot demorou demais para ligar."), prazo);
    filho.once("error", (erro) => desistir(erro.message));
    filho.on("message", (m) => {
      if (m?.falha) return desistir(/EADDRINUSE/.test(m.falha) ? "A porta está ocupada por outro programa." : m.falha);
      if (!m?.pronto) return;
      pronto = true;
      clearTimeout(relogio);
      ok({ porta: m.porta, codigo: m.codigo, parar, vivo: () => filho.exitCode === null && !filho.signalCode });
    });
    void fim.then((codigo) => {
      if (!pronto) desistir(`O Timobot fechou antes de ligar (código ${codigo}).`);
      else if (!paradaPedida) aoMorrer?.();
    });
  });
}
