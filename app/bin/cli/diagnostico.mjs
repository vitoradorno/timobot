// O que mandar a quem ajuda: versões, sistema, portas e o fim do registro, sem segredo e sem conversa.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { versaoAnterior } from "../../servidor/central/atualizacao.ts";
import { conferirInstalacao } from "../../servidor/central/conferir.ts";
import { listarCopias } from "../../servidor/central/copias.ts";
import { caminhoDoRegistro, esperarSaude } from "../../servidor/central/servico.ts";
import { descobrirDocker } from "../../servidor/computador/caixa/docker.ts";
import { aqui, lerCentral, ultimasLinhas } from "./local.mjs";
import { atencao, certo, erro, escrever, nota, quando, tamanho, titulo } from "./tela.mjs";

/** Só passa linha de erro, de pilha e da partida. O resto pode ter conversa dentro. */
const ACEITA = /^(\s+at\s|Node\.js v|Timobot pronto|Falha |Falta criar|Erro |\s*(\w*Error|Error)\b|\[timobot\]|Não consegui |\s*code: |\s*errno: |\s*syscall: )/;

export function limparLinha(linha) {
  return linha
    .replace(/(#codigo=)\S+/g, "$1***")
    .replace(/(código é )\S+/g, "$1***")
    .replace(/(\/(convite|redefinir|gatilhos|mcp)\/)[^\s"']+/g, "$1***")
    .replace(/\bbot\d+:[\w-]+/g, "bot***")
    .replace(/\b(sk|pk|rk|xai|ghp|gho|github_pat|AIza|eyJ)[\w\-.=+/]{8,}/g, "***")
    .replace(/\b(Bearer|Basic|token|senha|password|secret|cookie)([=: ]+)\S+/gi, "$1$2***")
    .replace(/timobot_sessao=\S+/g, "timobot_sessao=***")
    .replace(/[^\s@"']+@[^\s@"']+\.\w+/g, "***@***")
    .replace(/(https?:\/\/[^\s/"']+)\/[^\s"']*/g, "$1/***")
    // Texto entre aspas costuma ser o que alguém escreveu ou o nome de alguma coisa da pessoa.
    .replace(/(["'`“])(?:(?!\1)[^\n]){3,}?(\1|”)/g, "$1…$2")
    .replace(/[A-Za-z0-9+/_-]{40,}={0,2}/g, "***")
    .replace(new RegExp(os.homedir().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), "~")
    .slice(0, 220);
}

export function limparRegistro(linhas) {
  const saida = [];
  let omitidas = 0;
  const contar = () => {
    if (omitidas) saida.push(`(${omitidas} ${omitidas === 1 ? "linha omitida" : "linhas omitidas"})`);
    omitidas = 0;
  };
  for (const linha of linhas) {
    if (!ACEITA.test(linha)) {
      omitidas++;
      continue;
    }
    contar();
    // Depois de dois-pontos a mensagem de um erro pode repetir o que veio de fora; fica só o começo.
    saida.push(limparLinha(linha.replace(/^((?:\w*Error|Erro [^:]*|Falha [^:]*|Não consegui [^:]*): .{0,120}).*$/s, "$1")));
  }
  contar();
  return saida;
}

const versaoDe = (programa, args) => {
  try {
    return execFileSync(programa, args, { stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 }).toString().trim().split("\n")[0];
  } catch {
    return "não há";
  }
};

const ouvindo = (porta) =>
  new Promise((ok) => {
    const s = net.connect({ host: "127.0.0.1", port: porta, timeout: 1000 });
    s.once("connect", () => (s.destroy(), ok("em uso")));
    s.once("error", () => ok("livre"));
    s.once("timeout", () => (s.destroy(), ok("sem resposta")));
  });

export async function diagnostico() {
  const { lugares, servico, versao } = aqui();
  const { contas, endereco } = lerCentral(lugares.pastaDados);
  const disco = fs.existsSync(lugares.pastaDados) ? fs.statfsSync(lugares.pastaDados) : null;
  const sistema = fs.existsSync("/etc/os-release") ? /PRETTY_NAME="(.*)"/.exec(fs.readFileSync("/etc/os-release", "utf8"))?.[1] : null;
  const docker = await descobrirDocker();
  const copias = listarCopias(lugares.pastaDados);
  const linhas = [
    `Timobot ${versao}${versaoAnterior(lugares.pastaApp) ? ` (anterior: ${versaoAnterior(lugares.pastaApp).versao})` : ""}`,
    `Sistema: ${sistema ?? `${os.type()} ${os.release()}`} · ${os.arch()} · ${os.cpus().length} processadores · ${tamanho(os.totalmem())} de memória`,
    `Node: ${process.version}`,
    `Docker: ${docker ? versaoDe(docker.split(" ")[0], [...docker.split(" ").slice(1), "version", "--format", "{{.Server.Version}}"]) : "não há, ou sem permissão"}`,
    process.env.TIMOBOT_CONTEINER ? "Serviço: contêiner" : `Serviço: ${servico.tipo}, ${servico.ligado() ? "ligado" : "desligado"}`,
    `Saúde: ${(await esperarSaude(lugares.porta, { limiteMs: 3000 })) === null ? "não responde" : "responde"}`,
    `Portas: ${lugares.porta} ${await ouvindo(lugares.porta)} · 80 ${await ouvindo(80)} · 443 ${await ouvindo(443)}`,
    `Endereço próprio: ${endereco ? "sim" : "não"} · contas: ${contas}`,
    `Disco livre: ${disco ? tamanho(disco.bavail * disco.bsize) : "?"} · cópias: ${copias.length}${copias[0] ? `, última ${quando(copias[0].criadaEm)}` : ""}`,
    "",
    "Fim do registro (só erros e partida):",
    ...limparRegistro(ultimasLinhas(caminhoDoRegistro(lugares), 200)).slice(-60),
  ];
  for (const linha of linhas) escrever(linha);
}

function codigoDaInstalacao(pastaDados) {
  try {
    const db = new DatabaseSync(path.join(pastaDados, "central.db"), { readOnly: true });
    try {
      return db.prepare("SELECT valor FROM instalacao WHERE chave = 'codigo'").get()?.valor ?? null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

/** As mesmas linhas da tela de Instalação. */
export async function conferir() {
  const { lugares, versao, instalada } = aqui();
  const linhas = await conferirInstalacao({
    versao,
    pastaDados: lugares.pastaDados,
    porta: lugares.porta,
    codigo: codigoDaInstalacao(lugares.pastaDados),
    endereco: lerCentral(lugares.pastaDados).endereco,
    modo: process.env.TIMOBOT_CONTEINER ? "docker" : instalada ? "clique" : "arquivo",
    pastaApp: instalada && !process.env.TIMOBOT_CONTEINER ? lugares.pastaApp : null,
  });
  titulo(`Timobot ${versao}`);
  const sinal = { ok: certo, atencao, erro };
  for (const l of linhas) {
    sinal[l.situacao](`${l.titulo}: ${l.texto}`);
    if (l.fazer) nota(l.fazer);
  }
  if (linhas.some((l) => l.situacao === "erro")) process.exitCode = 1;
}
