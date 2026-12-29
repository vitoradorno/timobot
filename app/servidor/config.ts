import fs from "node:fs";
import { isIP } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { TipoComputador } from "../compartilhado/computador.ts";

export interface ConfigServidor {
  versao: string;
  /** onde o servidor escuta: 127.0.0.1, ou 0.0.0.0 dentro de contêiner */
  host: string;
  porta: number;
  /** endereço por onde as pessoas entram ("https://bots.acme.com.br"); null quando só a própria máquina alcança */
  endereco: string | null;
  /** IPs ou faixas de proxies que podem contar o endereço de quem pede (`TIMOBOT_PROXY`); o da própria máquina já pode */
  proxies: string[];
  /** começo dos endereços do espaço: "/e/e_abc"; vazio enquanto só existe um */
  base: string;
  dev: boolean;
  simuladoHabilitado: boolean;
  /** comando do Docker dado por quem instalou; null deixa o app descobrir */
  docker: string | null;
  /** o máximo de computador que esta instalação oferece aos bots */
  computador: TipoComputador;
  /** o espaço pode usar os programas de IA já logados na máquina: só o pessoal de quem administra a instalação */
  contaDaMaquina: boolean;
  /** passe assinado que abre um item da biblioteca sem cookie; ver `enderecoDoItem` */
  passe?: (itemId: string) => string;
  pastaApp: string;
  pastaModelos: string;
  pastaWeb: string;
  pastaDist: string;
  pastaDados: string;
  caminhoBanco: string;
  pastaBots: string;
  pastaBiblioteca: string;
  pastaAnexos: string;
  /** perfis de navegador; ficam fora da pasta do bot porque guardam logins */
  pastaComputadores: string;
  caminhoChaveCofre: string;
}

const pastaServidor = path.dirname(fileURLToPath(import.meta.url));
const pastaAppPadrao = path.resolve(pastaServidor, "..");

function versaoDoPacote(pastaApp: string): string {
  try {
    const pacote = JSON.parse(fs.readFileSync(path.join(pastaApp, "package.json"), "utf8")) as { version?: string };
    return pacote.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

/** Aceita só protocolo, nome e porta: caminho no endereço quebraria os links de convite sem avisar. */
export function lerEndereco(bruto: string | null | undefined): string | null {
  const texto = bruto?.trim();
  if (!texto) return null;
  let url: URL;
  try {
    url = new URL(texto);
  } catch {
    throw new Error(`TIMOBOT_ENDERECO precisa ser um endereço completo, como https://bots.acme.com.br. Veio "${texto}".`);
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.pathname !== "/" || url.search || url.hash || url.username) {
    throw new Error(`TIMOBOT_ENDERECO aceita só o começo do endereço, como https://bots.acme.com.br. Veio "${texto}".`);
  }
  return url.origin;
}

function lerProxies(bruto: string | undefined): string[] {
  const faixas = (bruto ?? "").split(",").map((f) => f.trim()).filter(Boolean);
  for (const faixa of faixas) {
    const [ip, bits, sobra] = faixa.split("/");
    const tipo = isIP(ip);
    if (!tipo || sobra !== undefined || (bits !== undefined && !(/^\d+$/.test(bits) && Number(bits) <= (tipo === 6 ? 128 : 32)))) {
      throw new Error(`TIMOBOT_PROXY aceita IPs ou faixas, como 172.30.0.2 ou 172.30.0.0/24. Veio "${faixa}".`);
    }
  }
  return faixas;
}

function lerComputador(bruto: string | undefined): TipoComputador {
  const valor = bruto?.trim() || "completo";
  if (valor === "completo" || valor === "navegador" || valor === "desligado") return valor;
  throw new Error(`TIMOBOT_COMPUTADOR aceita completo, navegador ou desligado. Veio "${valor}".`);
}

export function carregarConfig(sobrepor?: Partial<ConfigServidor>): ConfigServidor {
  const pastaApp = sobrepor?.pastaApp ?? pastaAppPadrao;
  const pastaDados = sobrepor?.pastaDados ?? (process.env.TIMOBOT_DADOS?.trim() || path.join(os.homedir(), ".timobot"));
  const portaEnv = process.env.TIMOBOT_PORTA ? Number.parseInt(process.env.TIMOBOT_PORTA, 10) : NaN;
  const porta = sobrepor?.porta ?? (Number.isFinite(portaEnv) && portaEnv >= 0 ? portaEnv : 8466);
  const dev = sobrepor?.dev ?? process.argv.includes("--dev");
  const simuladoHabilitado = sobrepor?.simuladoHabilitado ?? process.env.TIMOBOT_SIMULADO === "1";

  const config: ConfigServidor = {
    versao: sobrepor?.versao ?? versaoDoPacote(pastaApp),
    host: sobrepor?.host ?? (process.env.TIMOBOT_ESCUTA?.trim() || "127.0.0.1"),
    porta,
    endereco: sobrepor?.endereco !== undefined ? lerEndereco(sobrepor.endereco) : lerEndereco(process.env.TIMOBOT_ENDERECO),
    proxies: sobrepor?.proxies ?? lerProxies(process.env.TIMOBOT_PROXY),
    base: sobrepor?.base ?? "",
    dev,
    simuladoHabilitado,
    docker: sobrepor?.docker ?? (process.env.TIMOBOT_DOCKER?.trim() || null),
    computador: sobrepor?.computador ?? lerComputador(process.env.TIMOBOT_COMPUTADOR),
    contaDaMaquina: sobrepor?.contaDaMaquina ?? true,
    passe: sobrepor?.passe,
    pastaApp,
    pastaModelos: sobrepor?.pastaModelos ?? path.join(pastaApp, "modelos"),
    pastaWeb: sobrepor?.pastaWeb ?? path.join(pastaApp, "web"),
    pastaDist: sobrepor?.pastaDist ?? (process.env.TIMOBOT_DIST?.trim() || path.join(pastaApp, "dist")),
    pastaDados,
    caminhoBanco: sobrepor?.caminhoBanco ?? path.join(pastaDados, "timobot.db"),
    pastaBots: sobrepor?.pastaBots ?? path.join(pastaDados, "bots"),
    pastaBiblioteca: sobrepor?.pastaBiblioteca ?? path.join(pastaDados, "biblioteca"),
    pastaAnexos: sobrepor?.pastaAnexos ?? path.join(pastaDados, "anexos"),
    pastaComputadores: sobrepor?.pastaComputadores ?? path.join(pastaDados, "computadores"),
    caminhoChaveCofre: sobrepor?.caminhoChaveCofre ?? path.join(pastaDados, "cofre.chave"),
  };

  // Fora de 127.0.0.1 e sem endereço, quem chegasse dizendo `Host: localhost` criaria a primeira conta sem código.
  if (!["127.0.0.1", "::1", "localhost"].includes(config.host) && !config.endereco) {
    throw new Error("Com TIMOBOT_ESCUTA aberto para fora, defina também TIMOBOT_ENDERECO (https://bots.suaempresa.com.br).");
  }
  garantirPastas(config);
  return config;
}

/** A configuração de um espaço é a da instalação com as pastas e o endereço dele. */
export function configDoEspaco(
  geral: ConfigServidor,
  espaco: { base: string; pastaDados: string; contaDaMaquina: boolean; passe: (itemId: string) => string },
): ConfigServidor {
  const { versao, host, porta, endereco, dev, simuladoHabilitado, docker, computador, pastaApp, pastaModelos, pastaWeb, pastaDist } = geral;
  return carregarConfig({
    versao, host, porta, endereco, dev, simuladoHabilitado, docker, computador, pastaApp, pastaModelos, pastaWeb, pastaDist,
    ...espaco,
  });
}

/** Endereço de um item da biblioteca. Página de bot roda em quadro isolado, que não manda cookie: quem abre a porta é o passe. */
export function enderecoDoItem(config: ConfigServidor, itemId: string): string {
  const passe = config.passe?.(itemId);
  return `${config.base}/arquivos/${passe ? `${passe}/` : ""}${itemId}/`;
}

export function garantirPastas(config: ConfigServidor): void {
  // Conversas e memórias são só de quem liga o app, mesmo que a máquina tenha outros usuários.
  fs.mkdirSync(config.pastaDados, { recursive: true });
  fs.chmodSync(config.pastaDados, 0o700);
  fs.mkdirSync(config.pastaBots, { recursive: true });
  fs.mkdirSync(config.pastaBiblioteca, { recursive: true });
  fs.mkdirSync(config.pastaAnexos, { recursive: true });
  fs.mkdirSync(config.pastaComputadores, { recursive: true, mode: 0o700 });
}

export function pastaDoBot(config: ConfigServidor, botId: string): string {
  const dir = path.join(config.pastaBots, botId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
