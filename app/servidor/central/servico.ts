// Quem liga o Timobot com o sistema: `systemd --user` no Linux, `launchd` no Mac, ou um processo solto onde não há
// nenhum dos dois. Nada aqui usa `sudo`.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface Lugares {
  /** `~/.timobot-app`: as versões, o atalho `atual`, a configuração e o registro */
  pastaApp: string;
  pastaDados: string;
  porta: number;
  node: string;
  nomeDoServico: string;
}

export interface Servico {
  tipo: "systemd" | "launchd" | "solto";
  /** escreve o arquivo do serviço e faz ligar junto com o sistema */
  instalar(): void;
  ligar(): void;
  desligar(): void;
  reiniciar(): void;
  ligado(): boolean;
  remover(): void;
}

export const caminhoDoRegistro = (l: Lugares) => path.join(l.pastaApp, "registro.log");
export const caminhoDaConfiguracao = (l: { pastaApp: string }) => path.join(l.pastaApp, "config.env");
const atual = (l: Lugares) => path.join(l.pastaApp, "atual");

export function lerConfiguracao(pastaApp: string): Record<string, string> {
  let texto = "";
  try {
    texto = fs.readFileSync(caminhoDaConfiguracao({ pastaApp }), "utf8");
  } catch {
    return {};
  }
  const pares: Array<[string, string]> = [];
  for (const linha of texto.split("\n")) {
    const achado = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*"?(.*?)"?\s*$/.exec(linha);
    if (achado) pares.push([achado[1], achado[2]]);
  }
  return Object.fromEntries(pares);
}

export function gravarConfiguracao(pastaApp: string, valores: Record<string, string>): void {
  const linhas = [
    "# Configuração desta instalação do Timobot. Depois de mudar, rode: timobot reiniciar",
    ...Object.entries(valores).map(([nome, valor]) => `${nome}="${valor.replace(/["\n]/g, "")}"`),
  ];
  fs.mkdirSync(pastaApp, { recursive: true, mode: 0o700 });
  fs.writeFileSync(caminhoDaConfiguracao({ pastaApp }), `${linhas.join("\n")}\n`, { mode: 0o600 });
  fs.chmodSync(caminhoDaConfiguracao({ pastaApp }), 0o600);
}

/** Segue os atalhos até onde o caminho já existe. */
function caminhoReal(caminho: string): string {
  const inteiro = path.resolve(caminho);
  try {
    return fs.realpathSync(inteiro);
  } catch {
    const acima = path.dirname(inteiro);
    return acima === inteiro ? inteiro : path.join(caminhoReal(acima), path.basename(inteiro));
  }
}

/** `pasta` é `raiz` ou está dentro dela: apagar `raiz` leva `pasta` junto. */
export function estaDentro(pasta: string, raiz: string): boolean {
  const relativo = path.relative(caminhoReal(raiz), caminhoReal(pasta));
  return relativo !== ".." && !relativo.startsWith(`..${path.sep}`) && !path.isAbsolute(relativo);
}

export function lugaresDaqui(env: NodeJS.ProcessEnv = process.env): Lugares {
  const casa = env.HOME || os.homedir();
  const pastaApp = env.TIMOBOT_APP?.trim() || path.join(casa, ".timobot-app");
  const config = lerConfiguracao(pastaApp);
  const ler = (nome: string) => env[nome]?.trim() || config[nome]?.trim();
  return {
    pastaApp,
    pastaDados: ler("TIMOBOT_DADOS") || path.join(casa, ".timobot"),
    porta: Number.parseInt(ler("TIMOBOT_PORTA") ?? "", 10) || 8466,
    node: ler("TIMOBOT_NODE") || process.execPath,
    nomeDoServico: ler("TIMOBOT_NOME_DO_SERVICO") || "timobot",
  };
}

const rodar = (programa: string, args: string[]) => execFileSync(programa, args, { stdio: ["ignore", "pipe", "pipe"], timeout: 60_000, windowsHide: true }).toString();
const tenta = (programa: string, args: string[]) => {
  try {
    rodar(programa, args);
    return true;
  } catch {
    return false;
  }
};

/** O `PATH` do serviço é curto: os programas de IA costumam estar na pasta da pessoa. */
function caminhoDeProgramas(l: Lugares, env: NodeJS.ProcessEnv): string {
  const casa = env.HOME || os.homedir();
  const pastas = [path.dirname(l.node), ...(env.PATH ?? "").split(path.delimiter), path.join(casa, ".local/bin"), "/usr/local/bin", "/usr/bin", "/bin"];
  return [...new Set(pastas.filter((p) => path.isAbsolute(p) && !/["\n%]/.test(p)))].join(":");
}

/**
 * Onde o serviço pode escrever. O resto do sistema fica só para leitura. `-` na frente: a pasta pode não existir.
 * As pastas dos programas de IA precisam estar aqui, porque é neles que a sessão de cada bot é guardada.
 */
export function pastasDeEscrita(l: Lugares, casa: string): string[] {
  const opcionais = [".claude", ".claude.json", ".codex", ".gemini", ".antigravity", ".cache", ".config", ".local/share", ".npm"];
  return [l.pastaDados, l.pastaApp, ...opcionais.map((p) => `-${path.join(casa, p)}`), "-/tmp", "-/var/tmp", "-%t"];
}

export interface TravasDoServico {
  /** só escreve nas pastas dele */
  pastas: boolean;
  /** não vira outro usuário */
  privilegios: boolean;
}

/** Conta que só alcança o Docker por `sudo`: com as travas o serviço não consegue usar, e os bots ficam sem computador completo. */
function travasPossiveis(): TravasDoServico {
  const soComSudo = !tenta("docker", ["version"]) && tenta("sudo", ["-n", "docker", "version"]);
  return { pastas: !soComSudo, privilegios: !soComSudo };
}

export function unidadeDoSystemd(l: Lugares, env: NodeJS.ProcessEnv, travas: TravasDoServico = { pastas: true, privilegios: true }): string {
  const casa = env.HOME || os.homedir();
  const citar = (v: string) => `"${v.replace(/%/g, "%%")}"`;
  return `[Unit]
Description=Timobot
After=network-online.target

[Service]
WorkingDirectory=${atual(l).replace(/%/g, "%%")}
ExecStart=${citar(l.node)} --disable-warning=ExperimentalWarning servidor/index.js
Environment=${citar(`PATH=${caminhoDeProgramas(l, env)}`)}
EnvironmentFile=-${caminhoDaConfiguracao(l).replace(/%/g, "%%")}
Restart=on-failure
RestartSec=5
UMask=0077
${travas.privilegios ? "NoNewPrivileges=yes\n" : ""}${travas.pastas ? `ProtectSystem=strict\nReadWritePaths=${pastasDeEscrita(l, casa).map((p) => (p === "-%t" ? p : p.replace(/%/g, "%%"))).join(" ")}\n` : ""}StandardOutput=append:${caminhoDoRegistro(l)}
StandardError=append:${caminhoDoRegistro(l)}

[Install]
WantedBy=default.target
`;
}

const rotuloDoLaunchd = (l: Lugares) => `me.${l.nomeDoServico}`;

export function plistDoLaunchd(l: Lugares, env: NodeJS.ProcessEnv): string {
  const xml = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const ambiente = { ...lerConfiguracao(l.pastaApp), PATH: caminhoDeProgramas(l, env) };
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${xml(rotuloDoLaunchd(l))}</string>
  <key>ProgramArguments</key><array><string>${xml(l.node)}</string><string>--disable-warning=ExperimentalWarning</string><string>servidor/index.js</string></array>
  <key>WorkingDirectory</key><string>${xml(atual(l))}</string>
  <key>EnvironmentVariables</key><dict>
${Object.entries(ambiente).map(([k, v]) => `    <key>${xml(k)}</key><string>${xml(v)}</string>`).join("\n")}
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>Umask</key><integer>63</integer>
  <key>StandardOutPath</key><string>${xml(caminhoDoRegistro(l))}</string>
  <key>StandardErrorPath</key><string>${xml(caminhoDoRegistro(l))}</string>
</dict></plist>
`;
}

/** O registro não cresce para sempre: passou de 5 MB, fica só o anterior. */
function prepararRegistro(l: Lugares): void {
  const arquivo = caminhoDoRegistro(l);
  fs.mkdirSync(l.pastaApp, { recursive: true, mode: 0o700 });
  if ((fs.statSync(arquivo, { throwIfNoEntry: false })?.size ?? 0) > 5 * 1024 * 1024) fs.renameSync(arquivo, `${arquivo}.1`);
  // Criado aqui para nascer só de quem instalou: o código da primeira conta aparece nele.
  fs.closeSync(fs.openSync(arquivo, "a", 0o600));
}

function systemd(l: Lugares, env: NodeJS.ProcessEnv): Servico {
  const casa = env.HOME || os.homedir();
  const arquivo = path.join(casa, ".config/systemd/user", `${l.nomeDoServico}.service`);
  const ctl = (...args: string[]) => rodar("systemctl", ["--user", ...args]);
  const escrever = (travas: TravasDoServico) => {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    fs.writeFileSync(arquivo, unidadeDoSystemd(l, env, travas), { mode: 0o600 });
    ctl("daemon-reload");
  };
  const ativo = () => tenta("systemctl", ["--user", "is-active", "--quiet", l.nomeDoServico]);
  const reiniciar = () => {
    prepararRegistro(l);
    ctl("restart", l.nomeDoServico);
    // Há sistemas que não deixam um serviço da pessoa travar as pastas: aí ele nem começa.
    if (!ativo() && /ProtectSystem=/.test(fs.readFileSync(arquivo, "utf8"))) {
      escrever({ pastas: false, privilegios: true });
      tenta("systemctl", ["--user", "reset-failed", l.nomeDoServico]);
      ctl("restart", l.nomeDoServico);
    }
  };
  return {
    tipo: "systemd",
    instalar() {
      prepararRegistro(l);
      const antigo = fs.existsSync(arquivo) ? fs.readFileSync(arquivo, "utf8") : null;
      // Um serviço feito à mão por alguém não é jogado fora.
      if (antigo && !antigo.includes("servidor/index.js") && !fs.existsSync(`${arquivo}.antes`)) fs.writeFileSync(`${arquivo}.antes`, antigo);
      escrever(travasPossiveis());
      ctl("enable", l.nomeDoServico);
    },
    ligar: reiniciar,
    reiniciar,
    desligar: () => void ctl("stop", l.nomeDoServico),
    ligado: ativo,
    remover() {
      tenta("systemctl", ["--user", "disable", "--now", l.nomeDoServico]);
      fs.rmSync(arquivo, { force: true });
      tenta("systemctl", ["--user", "daemon-reload"]);
    },
  };
}

function launchd(l: Lugares, env: NodeJS.ProcessEnv): Servico {
  const arquivo = path.join(env.HOME || os.homedir(), "Library/LaunchAgents", `${rotuloDoLaunchd(l)}.plist`);
  const dominio = `gui/${process.getuid?.() ?? 0}`;
  const alvo = `${dominio}/${rotuloDoLaunchd(l)}`;
  const escrever = () => {
    prepararRegistro(l);
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    fs.writeFileSync(arquivo, plistDoLaunchd(l, env), { mode: 0o600 });
  };
  const desligar = () => void tenta("launchctl", ["bootout", alvo]);
  const ligar = () => {
    desligar();
    escrever();
    rodar("launchctl", ["bootstrap", dominio, arquivo]);
    tenta("launchctl", ["kickstart", alvo]);
  };
  return {
    tipo: "launchd",
    instalar: escrever,
    ligar,
    reiniciar: ligar,
    desligar,
    ligado: () => tenta("launchctl", ["print", alvo]),
    remover() {
      desligar();
      fs.rmSync(arquivo, { force: true });
    },
  };
}

/** Lê de /proc porque contêiner e distribuição enxuta não trazem o `ps`. Processo morto e não recolhido vem vazio. */
function linhaDoProcesso(pid: number): string {
  if (process.platform !== "linux") return rodar("ps", ["-p", String(pid), "-o", "command="]);
  return fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ");
}

/** Sem serviço do sistema (contêiner, WSL antigo): um processo em segundo plano. Não volta depois de reiniciar. */
function solto(l: Lugares, env: NodeJS.ProcessEnv): Servico {
  const arquivoDoNumero = path.join(l.pastaApp, "processo.pid");
  const numero = (): number | null => {
    const pid = Number.parseInt(fs.existsSync(arquivoDoNumero) ? fs.readFileSync(arquivoDoNumero, "utf8") : "", 10);
    if (!pid) return null;
    try {
      process.kill(pid, 0);
      // O número pode ter passado para outro programa depois de uma queda.
      return linhaDoProcesso(pid).includes("servidor/index.js") ? pid : null;
    } catch {
      return null;
    }
  };
  const desligar = () => {
    const pid = numero();
    if (pid) {
      process.kill(pid, "SIGTERM");
      for (let i = 0; i < 100 && numero(); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
      if (numero()) process.kill(pid, "SIGKILL");
    }
    fs.rmSync(arquivoDoNumero, { force: true });
  };
  const ligar = () => {
    if (numero()) return;
    prepararRegistro(l);
    const registro = fs.openSync(caminhoDoRegistro(l), "a");
    const filho = spawn(l.node, ["--disable-warning=ExperimentalWarning", "servidor/index.js"], {
      cwd: atual(l),
      env: { ...env, ...lerConfiguracao(l.pastaApp) },
      detached: true,
      windowsHide: true,
      stdio: ["ignore", registro, registro],
    });
    filho.unref();
    fs.closeSync(registro);
    fs.writeFileSync(arquivoDoNumero, String(filho.pid));
  };
  return {
    tipo: "solto",
    instalar: () => prepararRegistro(l),
    ligar,
    desligar,
    reiniciar() {
      desligar();
      ligar();
    },
    ligado: () => numero() !== null,
    remover: desligar,
  };
}

export function servicoDaqui(l: Lugares, env: NodeJS.ProcessEnv = process.env): Servico {
  if (process.platform === "darwin") return launchd(l, env);
  if (process.platform === "linux" && tenta("systemctl", ["--user", "show-environment"])) return systemd(l, env);
  return solto(l, env);
}

/** Espera a versão pedida responder na porta. Devolve o que veio, ou null quando o tempo acaba. */
export async function esperarSaude(porta: number, opcoes: { versao?: string; limiteMs?: number; desistir?: () => boolean } = {}): Promise<string | null> {
  const fim = Date.now() + (opcoes.limiteMs ?? 90_000);
  while (Date.now() < fim && !opcoes.desistir?.()) {
    try {
      const resposta = await fetch(`http://127.0.0.1:${porta}/api/saude`, { signal: AbortSignal.timeout(3000) });
      const corpo = (await resposta.json()) as { ok?: boolean; versao?: string };
      if (corpo.ok && (!opcoes.versao || corpo.versao === opcoes.versao)) return corpo.versao ?? "";
    } catch {
      // Ainda ligando.
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return null;
}
