import crypto from "node:crypto";

export interface TextoCifrado {
  iv: string;
  tag: string;
  cifrado: string;
}

/** Cabeçalho que identifica arquivos de sessão cifrados pelo Timobot (AES-256-GCM). */
const CABECALHO_ARQUIVO = Buffer.from("TBC1", "ascii");

export function cifrarTexto(chave: Buffer, texto: string): TextoCifrado {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", chave, iv);
  const enc = Buffer.concat([cipher.update(texto, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    cifrado: enc.toString("base64"),
  };
}

export function decifrarTexto(chave: Buffer, dados: TextoCifrado): string {
  const iv = Buffer.from(dados.iv, "base64");
  const tag = Buffer.from(dados.tag, "base64");
  const cifrado = Buffer.from(dados.cifrado, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", chave, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(cifrado), decipher.final()]).toString("utf8");
}

export function cifrarBuffer(chave: Buffer, conteudo: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", chave, iv);
  const enc = Buffer.concat([cipher.update(conteudo), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([CABECALHO_ARQUIVO, iv, tag, enc]);
}

export function decifrarBuffer(chave: Buffer, conteudo: Buffer): Buffer {
  if (conteudo.length < 4 + 12 + 16 || !conteudo.subarray(0, 4).equals(CABECALHO_ARQUIVO)) {
    throw new Error("Arquivo de sessão inválido ou corrompido.");
  }
  const iv = conteudo.subarray(4, 16);
  const tag = conteudo.subarray(16, 32);
  const cifrado = conteudo.subarray(32);
  const decipher = crypto.createDecipheriv("aes-256-gcm", chave, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(cifrado), decipher.final()]);
}

/** Devolve no máximo os 4 últimos caracteres de um segredo, para conferência sem expor a chave. */
export function mascararFimSegredo(segredo: string): string {
  const limpo = segredo.trim();
  if (limpo.length < 12) return "";
  return `••••${limpo.slice(-4)}`;
}

/** Remove códigos de bot e URLs com token de qualquer mensagem de erro ou registro. */
export function sanitizarSegredos(texto: string, segredos: readonly string[] = []): string {
  let resultado = texto;
  for (const s of segredos) {
    const limpo = s.trim();
    if (!limpo) continue;
    resultado = resultado.split(limpo).join("[oculto]");
  }
  // Também cobre o formato padrão de token do Telegram (123456:ABC-DEF...) em URLs de arquivo.
  resultado = resultado.replace(/bot\d{5,}:[A-Za-z0-9_-]{20,}/g, "bot[oculto]");
  resultado = resultado.replace(/\b\d{6,}:[A-Za-z0-9_-]{20,}\b/g, "[oculto]");
  return resultado;
}
