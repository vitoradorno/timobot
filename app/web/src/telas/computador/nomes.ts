/** Nomes que a última letra engana. */
const DELE = new Set(["luca", "juca", "noa", "nicola", "joshua", "josua", "garcia", "costa", "dada", "mika"]);
const DELA = new Set(["carmo", "socorro", "consuelo", "margo"]);

/**
 * "da Nina", "do Bento", "de Max". Ninguém disse o gênero do bot: só o nome que termina em A ou O arrisca
 * o artigo, e o resto fica no "de", que serve para todos.
 */
export function doBot(nome: string): string {
  const primeiro = nome.trim().split(/\s+/)[0]?.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "") ?? "";
  if (DELE.has(primeiro)) return `do ${nome}`;
  if (DELA.has(primeiro)) return `da ${nome}`;
  if (/a$/.test(primeiro)) return `da ${nome}`;
  if (/o$/.test(primeiro)) return `do ${nome}`;
  return `de ${nome}`;
}

/** "8 s", "2 min 05 s", "1 h 12 min" */
export function duracao(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const min = Math.floor(s / 60);
  if (min < 60) return s % 60 ? `${min} min ${String(s % 60).padStart(2, "0")} s` : `${min} min`;
  return min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${Math.floor(min / 60)} h`;
}

/** "0:08", "12:40", para o relógio de quem está gravando. */
export function relogio(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const POR_EXTENSO = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez"];
export const numeroPorExtenso = (n: number): string => POR_EXTENSO[n] ?? String(n);
