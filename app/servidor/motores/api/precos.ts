import type { ProvedorIa } from "../../../compartilhado/ia.ts";
import { custoClaude, precoClaude } from "./capacidades.ts";
import type { UsoChamada } from "./tipos.ts";

export interface Preco {
  entrada: number;
  saida: number;
  cacheLido: number;
}

/**
 * US$ por milhão de tokens, preço direto da OpenAI e do Google em 2026-12-28. Só para estimar o gasto na tela: quem
 * cobra é o provedor. O OpenRouter manda o preço de cada modelo e o custo de cada resposta, então não entra aqui.
 */
const TABELA: Array<[RegExp, number, number]> = [
  [/^gpt-6\.3-astra/i, 8, 40],
  [/^gpt-6\.2-sol/i, 2, 10],
  [/^gpt-6\.1-terra/i, 1, 5],
  [/^gpt-6-luna/i, 0.1, 0.5],
  [/^gemini-4-carbon/i, 4, 20],
  [/^gemini-4-neon/i, 3, 15],
  [/^gemini-(helium|4-hydrogen)/i, 1.5, 7.5],
  [/^gemini-3\.[68]-flash$/i, 0.75, 3.75],
  [/^gemini-3\.5-flash-lite/i, 0.3, 2.5],
  [/^gemini-3\.1-flash-lite/i, 0.25, 1.5],
  [/^gemini-3-flash/i, 0.5, 3],
];

/** Entrada repetida sai por um décimo nos dois. */
const PARTE_DO_CACHE = 0.1;

export function precoDoModelo(provedor: ProvedorIa, modelo: string): Preco | null {
  if (provedor === "anthropic") return precoClaude(modelo);
  if (provedor !== "openai" && provedor !== "gemini") return null;
  const linha = TABELA.find(([padrao]) => padrao.test(modelo));
  if (!linha) return null;
  const [, entrada, saida] = linha;
  return { entrada, saida, cacheLido: entrada * PARTE_DO_CACHE };
}

/** O custo que o provedor informou, ou a nossa conta quando ele não informa. Zero quando não dá para saber. */
export function custoDaChamada(provedor: ProvedorIa, modelo: string, uso: UsoChamada): number {
  if (uso.custoUsd > 0) return uso.custoUsd;
  if (provedor === "anthropic") return custoClaude(modelo, uso);
  const preco = precoDoModelo(provedor, modelo);
  if (!preco) return 0;
  return ((uso.entrada + uso.cacheEscrita) * preco.entrada + uso.cacheLeitura * preco.cacheLido + uso.saida * preco.saida) / 1_000_000;
}
