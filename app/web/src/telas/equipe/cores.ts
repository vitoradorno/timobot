import { CORES } from "@/avatar/formas";

/** Preto e cinza ficam de fora: somem num círculo com iniciais. */
export const CORES_DE_GENTE = CORES.filter((c) => c.id !== "preto" && c.id !== "cinza");

/** Sempre a mesma cor para o mesmo nome; a pessoa troca depois se quiser. */
export function corDeEspacoNovo(nome: string): string {
  let soma = 0;
  for (const letra of nome.trim().toLowerCase()) soma = (soma * 31 + letra.codePointAt(0)!) >>> 0;
  return CORES_DE_GENTE[soma % CORES_DE_GENTE.length].id;
}
