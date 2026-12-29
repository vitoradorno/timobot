import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { PreviaDeDocumento } from "../../compartilhado/documento.ts";
import { lerPrevia } from "./ler/indice.ts";
import { MAX_ARQUIVO_BYTES, MOTIVO_ARQUIVO_GRANDE } from "./ler/zip.ts";

const LIMITE_PASTA_PREVIAS_BYTES = 100 * 1024 * 1024;
/** Incrementar se a estrutura da prévia mudar de forma incompatível. */
const VERSAO_CACHE = "v1";

function hashDoArquivo(caminho: string, nome: string): string {
  const hash = crypto.createHash("sha256");
  hash.update(`${VERSAO_CACHE}:${path.extname(nome).toLowerCase()}:`);
  const fd = fs.openSync(caminho, "r");
  try {
    const buf = Buffer.allocUnsafe(64 * 1024);
    let lidos = 0;
    while ((lidos = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, lidos));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

function podarPastaPrevias(pasta: string, limiteBytes: number): void {
  let entradas: Array<{ caminho: string; tamanho: number; mtimeMs: number }> = [];
  let total = 0;

  try {
    for (const nome of fs.readdirSync(pasta)) {
      if (!nome.endsWith(".json")) continue;
      const caminho = path.join(pasta, nome);
      try {
        const st = fs.statSync(caminho);
        if (!st.isFile()) continue;
        entradas.push({ caminho, tamanho: st.size, mtimeMs: st.mtimeMs });
        total += st.size;
      } catch {
        // Arquivo removido em paralelo.
      }
    }
  } catch {
    return;
  }

  if (total <= limiteBytes) return;

  entradas.sort((a, b) => a.mtimeMs - b.mtimeMs);
  const alvo = Math.floor(limiteBytes * 0.8);
  for (const item of entradas) {
    if (total <= alvo) break;
    try {
      fs.rmSync(item.caminho, { force: true });
      total -= item.tamanho;
    } catch {
      // Ignora falha pontual na limpeza.
    }
  }
}

/**
 * Obtém a prévia de um arquivo usando cache em `<pastaDados>/previas/<hash>.json`.
 * Mantém a pasta dentro do limite de tamanho removendo os itens mais antigos.
 */
export async function obterPreviaComCache(
  pastaDados: string,
  caminhoArquivo: string,
  nomeArquivo: string,
  opcoes?: { limitePastaBytes?: number },
): Promise<PreviaDeDocumento> {
  const pastaPrevias = path.join(pastaDados, "previas");
  fs.mkdirSync(pastaPrevias, { recursive: true });

  let chave: string;
  try {
    // A chave lê o arquivo inteiro no processo principal: o limite vem antes dela.
    if (fs.statSync(caminhoArquivo).size > MAX_ARQUIVO_BYTES) return { tipo: "sem_previa", motivo: MOTIVO_ARQUIVO_GRANDE };
    chave = hashDoArquivo(caminhoArquivo, nomeArquivo);
  } catch {
    return { tipo: "sem_previa", motivo: "Arquivo não encontrado." };
  }

  const caminhoCache = path.join(pastaPrevias, `${chave}.json`);
  if (fs.existsSync(caminhoCache)) {
    try {
      const bruto = fs.readFileSync(caminhoCache, "utf8");
      const agora = new Date();
      fs.utimesSync(caminhoCache, agora, agora);
      return JSON.parse(bruto) as PreviaDeDocumento;
    } catch {
      // Cache corrompido: gera novamente.
    }
  }

  const previa = await lerPrevia(caminhoArquivo, nomeArquivo);
  // Só grava no cache se não foi falha transitória de tempo/arquivo ausente
  if (previa.tipo !== "sem_previa" || !previa.motivo.includes("demorou demais")) {
    const tmp = `${caminhoCache}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify(previa), "utf8");
      fs.renameSync(tmp, caminhoCache);
      podarPastaPrevias(pastaPrevias, opcoes?.limitePastaBytes ?? LIMITE_PASTA_PREVIAS_BYTES);
    } catch {
      fs.rmSync(tmp, { force: true });
    }
  }

  return previa;
}
