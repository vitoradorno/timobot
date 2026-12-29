import type { Bot, ResumoComputador } from "@comum/tipos";
import type { Fase, QuemControla } from "./fases";

/** O que está acontecendo no computador, em poucas palavras. É a mesma frase na barra e no cartão da conversa. */
export function fraseDoComputador(
  bot: Pick<Bot, "estado" | "atividade">,
  resumo: ResumoComputador,
  fase: Fase,
  quem: QuemControla,
  colega: string | null,
): string {
  if (fase === "dormindo") return "Dormindo";
  if (fase === "ligando") return "Ligando";
  if (fase === "vagas") return "Esperando uma vaga";
  if (fase === "falta_preparar") return "Falta preparar";
  if (fase === "preparando") return "Preparando";
  if (fase === "desligado") return "Sem computador";
  if (fase === "erro_ao_preparar") return "Preparação parada";
  if (fase === "erro") return "Não ligou";
  if (resumo.gravando) return quem === "colega" ? `${colega ?? "Alguém do time"} está ensinando` : "Aprendendo com você";
  if (quem === "eu") return "Você está no controle";
  if (quem === "colega") return `${colega ?? "Alguém do time"} está no controle`;
  if (bot.estado === "esperando") return "Esperando você";
  if (bot.estado === "preparando") return "Começando";
  if (bot.estado === "trabalhando") return bot.atividade || "Trabalhando";
  return "Livre agora";
}
