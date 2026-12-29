import type { DatabaseSync } from "node:sqlite";
import { agoraIso } from "../dados/banco.ts";

export const MAX_CHAVES_PAGINA = 100;
export const MAX_BYTES_VALOR = 256 * 1024;
export const MAX_BYTES_PAGINA = 5 * 1024 * 1024;

const PADRAO_CHAVE = /^(?!__proto__$|constructor$|prototype$)[A-Za-z0-9_.:/-]{1,128}$/;

export interface EntradaDadoPagina {
  chave: string;
  valor: unknown;
  por: string | null;
  atualizadoEm: string;
}

export interface ResumoDadosPagina {
  dados: Record<string, unknown>;
  entradas: EntradaDadoPagina[];
  totalChaves: number;
  totalBytes: number;
}

export class ErroDadosPagina extends Error {
  readonly status: number;
  constructor(status: number, mensagem: string) {
    super(mensagem);
    this.status = status;
  }
}

interface LinhaDado {
  chave: string;
  valor: string;
  por: string | null;
  atualizado_em: string;
}

export function validarChavePagina(chaveBruta: string): string {
  const chave = chaveBruta.trim();
  if (!PADRAO_CHAVE.test(chave)) {
    throw new ErroDadosPagina(
      400,
      "Nome de chave inválido. Use de 1 a 128 letras, números ou os símbolos _ . : / -.",
    );
  }
  return chave;
}

/** Garante timestamp estritamente maior que o atual do item para avisar janelas abertas mesmo no mesmo milissegundo. */
function proximoTimestamp(db: DatabaseSync, itemId: string): string {
  const atual = db.prepare("SELECT atualizado_em FROM biblioteca WHERE id = ?").get(itemId) as
    | { atualizado_em: string }
    | undefined;
  const agora = Date.now();
  const anterior = atual ? Date.parse(atual.atualizado_em) : 0;
  const ms = Number.isFinite(anterior) && anterior >= agora ? anterior + 1 : agora;
  return new Date(ms).toISOString();
}

function parsearValor(texto: string): unknown {
  try {
    return JSON.parse(texto) as unknown;
  } catch {
    return texto;
  }
}

export function listarDadosPagina(db: DatabaseSync, itemId: string): ResumoDadosPagina {
  const linhas = db
    .prepare("SELECT chave, valor, por, atualizado_em FROM dados_paginas WHERE item_id = ? ORDER BY chave ASC")
    .all(itemId) as unknown as LinhaDado[];

  const dados: Record<string, unknown> = {};
  const entradas: EntradaDadoPagina[] = [];
  let totalBytes = 0;

  for (const l of linhas) {
    totalBytes += Buffer.byteLength(l.valor, "utf8");
    const valor = parsearValor(l.valor);
    dados[l.chave] = valor;
    entradas.push({
      chave: l.chave,
      valor,
      por: l.por,
      atualizadoEm: l.atualizado_em,
    });
  }

  return {
    dados,
    entradas,
    totalChaves: linhas.length,
    totalBytes,
  };
}

export function lerDadoPagina(db: DatabaseSync, itemId: string, chaveBruta: string): EntradaDadoPagina | null {
  const chave = validarChavePagina(chaveBruta);
  const linha = db
    .prepare("SELECT chave, valor, por, atualizado_em FROM dados_paginas WHERE item_id = ? AND chave = ?")
    .get(itemId, chave) as unknown as LinhaDado | undefined;
  if (!linha) return null;
  return {
    chave: linha.chave,
    valor: parsearValor(linha.valor),
    por: linha.por,
    atualizadoEm: linha.atualizado_em,
  };
}

export function guardarDadoPagina(
  db: DatabaseSync,
  itemId: string,
  chaveBruta: string,
  valor: unknown,
  por: string | null = null,
): EntradaDadoPagina {
  const chave = validarChavePagina(chaveBruta);
  if (valor === undefined) {
    throw new ErroDadosPagina(400, "Informe o valor a guardar.");
  }

  let serializado: string;
  try {
    serializado = JSON.stringify(valor);
  } catch {
    throw new ErroDadosPagina(400, "Não foi possível guardar este valor como JSON.");
  }
  if (serializado === undefined) {
    throw new ErroDadosPagina(400, "Valor inválido para guardar.");
  }

  const bytesNovo = Buffer.byteLength(serializado, "utf8");
  if (bytesNovo > MAX_BYTES_VALOR) {
    throw new ErroDadosPagina(413, "Valor maior que o limite de 256 KB.");
  }

  const existentes = db
    .prepare("SELECT chave, valor FROM dados_paginas WHERE item_id = ?")
    .all(itemId) as unknown as Array<{ chave: string; valor: string }>;

  let jaExiste = false;
  let totalSemEsta = 0;
  for (const row of existentes) {
    if (row.chave === chave) {
      jaExiste = true;
    } else {
      totalSemEsta += Buffer.byteLength(row.valor, "utf8");
    }
  }

  if (!jaExiste && existentes.length >= MAX_CHAVES_PAGINA) {
    throw new ErroDadosPagina(413, `Esta página chegou ao limite de ${MAX_CHAVES_PAGINA} chaves guardadas.`);
  }

  if (totalSemEsta + bytesNovo > MAX_BYTES_PAGINA) {
    throw new ErroDadosPagina(413, "Esta página chegou ao limite de 5 MB de dados guardados.");
  }

  const agora = agoraIso();
  const marcaItem = proximoTimestamp(db, itemId);

  db.prepare(
    `INSERT INTO dados_paginas (item_id, chave, valor, por, atualizado_em)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(item_id, chave) DO UPDATE SET
       valor = excluded.valor,
       por = excluded.por,
       atualizado_em = excluded.atualizado_em`,
  ).run(itemId, chave, serializado, por, agora);

  db.prepare("UPDATE biblioteca SET guarda_dados = 1, atualizado_em = ? WHERE id = ?").run(marcaItem, itemId);

  return {
    chave,
    valor: parsearValor(serializado),
    por,
    atualizadoEm: agora,
  };
}

export function removerDadoPagina(db: DatabaseSync, itemId: string, chaveBruta: string): boolean {
  const chave = validarChavePagina(chaveBruta);
  const res = db.prepare("DELETE FROM dados_paginas WHERE item_id = ? AND chave = ?").run(itemId, chave);
  if (Number(res.changes) === 0) return false;
  const marcaItem = proximoTimestamp(db, itemId);
  db.prepare("UPDATE biblioteca SET atualizado_em = ? WHERE id = ?").run(marcaItem, itemId);
  return true;
}
