// Onde está a instalação desta pessoa e o que dá para saber dela sem o servidor responder.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { versaoAtual } from "../../servidor/central/atualizacao.ts";
import { lerConfiguracao, lugaresDaqui, servicoDaqui } from "../../servidor/central/servico.ts";

/** A pasta do programa de onde este comando está rodando. */
export const PASTA_DO_PROGRAMA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export function aqui() {
  const lugares = lugaresDaqui();
  // O que está no config.env vale para o comando como vale para o serviço; o que veio do terminal ganha.
  for (const [nome, valor] of Object.entries(lerConfiguracao(lugares.pastaApp))) process.env[nome] ??= valor;
  const instalada = versaoAtual(lugares.pastaApp);
  return {
    lugares,
    servico: servicoDaqui(lugares),
    instalada,
    versao: instalada?.versao ?? JSON.parse(fs.readFileSync(path.join(PASTA_DO_PROGRAMA, "package.json"), "utf8")).version,
  };
}

/** Contas e endereço, lidos direto do banco: vale com o servidor desligado. */
export function lerCentral(pastaDados) {
  const arquivo = path.join(pastaDados, "central.db");
  const vazio = { contas: 0, endereco: process.env.TIMOBOT_ENDERECO?.trim() || null, temBanco: false };
  if (!fs.existsSync(arquivo)) return vazio;
  const db = new DatabaseSync(arquivo, { readOnly: true });
  try {
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM contas").get();
    const guardado = db.prepare("SELECT valor FROM instalacao WHERE chave = 'endereco'").get();
    return { contas: n, endereco: vazio.endereco ?? guardado?.valor ?? null, temBanco: true };
  } catch {
    return vazio;
  } finally {
    db.close();
  }
}

export function enderecoDeEntrada(lugares) {
  return lerCentral(lugares.pastaDados).endereco ?? `http://localhost:${lugares.porta}`;
}

export function ultimasLinhas(arquivo, quantas) {
  if (!fs.existsSync(arquivo)) return [];
  const { size } = fs.statSync(arquivo);
  const pedaco = Buffer.alloc(Math.min(size, 200_000));
  const fd = fs.openSync(arquivo, "r");
  try {
    fs.readSync(fd, pedaco, 0, pedaco.length, size - pedaco.length);
  } finally {
    fs.closeSync(fd);
  }
  return pedaco.toString("utf8").split("\n").filter(Boolean).slice(-quantas);
}
