import type { AgrupamentoUso, ResumoUsoIa, UsoSeparado } from "@comum/ia";

const doisDigitos = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inteiro = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

export function dinheiro(usd: number): string {
  if (usd > 0 && usd < 0.01) return "menos de US$ 0,01";
  return `US$ ${doisDigitos.format(usd)}`;
}

export const numero = (n: number) => inteiro.format(n);
export const tarefas = (n: number) => `${numero(n)} ${n === 1 ? "tarefa" : "tarefas"}`;

export interface DiaDeUso {
  /** "2026-12-28" */
  dia: string;
  plano: number;
  chave: number;
  cobrado: number;
}

const DIA_MS = 86_400_000;

/** Dia sem uso não vem do servidor, e sem ele o gráfico encolheria e mentiria sobre a distância entre as barras. */
export function diasDoPeriodo(porDia: ResumoUsoIa["porDia"], dias: number, hoje: string): DiaDeUso[] {
  const vindos = new Map(porDia.map((d) => [d.dia, d]));
  const fim = Date.parse(`${hoje}T00:00:00Z`);
  return Array.from({ length: dias }, (_, i) => {
    const dia = new Date(fim - (dias - 1 - i) * DIA_MS).toISOString().slice(0, 10);
    const d = vindos.get(dia);
    return { dia, plano: d?.conta.rodadas ?? 0, chave: d?.chaveApi.rodadas ?? 0, cobrado: d?.chaveApi.custoUsd ?? 0 };
  });
}

/** O dia de hoje no fuso do espaço, que é o que o servidor usa para separar os dias. */
export function hojeNoFuso(fuso: string, agora = new Date()): string {
  const opcoes = { year: "numeric", month: "2-digit", day: "2-digit" } as const;
  try {
    return new Intl.DateTimeFormat("sv-SE", { ...opcoes, timeZone: fuso }).format(agora);
  } catch {
    return new Intl.DateTimeFormat("sv-SE", opcoes).format(agora);
  }
}

/** Topo redondo da escala: 1, 2, 5, 10, 20, 50… sempre par ou 1, para a linha do meio ser inteira. */
export function topoDaEscala(maior: number): number {
  if (maior <= 2) return 2;
  const base = 10 ** Math.floor(Math.log10(maior));
  const topo = [1, 2, 4, 6, 8, 10].map((x) => x * base).find((x) => x >= maior) ?? maior;
  return topo % 2 === 0 ? topo : topo + 1;
}

const curta = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", timeZone: "UTC" });
export const diaCurto = (dia: string) => curta.format(new Date(`${dia}T00:00:00Z`)).replace(".", "").replace(" de ", " ");

/** Quais dias levam nome embaixo: os das pontas e uns poucos no meio, com o mesmo passo. */
export function diasComNome(total: number, maximo: number): Set<number> {
  if (total <= maximo) return new Set(Array.from({ length: total }, (_, i) => i));
  const passo = Math.ceil((total - 1) / (maximo - 1));
  const nomes = new Set<number>();
  for (let i = total - 1; i >= 0; i -= passo) nomes.add(i);
  return nomes;
}

export type FormaDeVer = Extract<AgrupamentoUso, "bot" | "pessoa" | "motor" | "rotina">;

const NOMES_DE_MOTOR: Record<string, string> = { api: "Chave de API" };

export interface LinhaDeUso {
  chave: string;
  nome: string;
  plano: number;
  cobradas: number;
  cobrado: number;
  /** 0 a 1, em relação à linha com mais tarefas */
  parte: number;
}

/** Mais usado primeiro. O gasto não ordena: comparar o do plano com o da chave não faz sentido. */
export function linhasDeUso(linhas: ResumoUsoIa["linhas"], por: FormaDeVer): LinhaDeUso[] {
  const total = (l: UsoSeparado) => l.conta.rodadas + l.chaveApi.rodadas;
  const maior = Math.max(1, ...linhas.map(total));
  return [...linhas]
    .sort((a, b) => total(b) - total(a) || a.nome.localeCompare(b.nome, "pt-BR"))
    .map((l) => ({
      chave: l.chave,
      nome: (por === "motor" && NOMES_DE_MOTOR[l.chave]) || l.nome,
      plano: l.conta.rodadas,
      cobradas: l.chaveApi.rodadas,
      cobrado: l.chaveApi.custoUsd,
      parte: total(l) / maior,
    }));
}
