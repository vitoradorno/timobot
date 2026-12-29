import type { Bot, ResumoComputador } from "@comum/tipos";
import type { Fase, QuemControla } from "./fases";
import { Situacao } from "./Situacao";
import { TelaNavegador } from "./TelaNavegador";
import { TelaRemota } from "./TelaRemota";

export interface PropsTela {
  bot: Bot;
  resumo: ResumoComputador;
  fase: Fase;
  quem: QuemControla;
  /** a animação de abrir terminou: antes disso, medir a tela daria errado */
  assentado: boolean;
  emControle: boolean;
  celular: boolean;
  aoFechar: () => void;
}

export function Tela(props: PropsTela) {
  const { bot, resumo, fase, aoFechar } = props;
  if (fase !== "ligado") return <Situacao bot={bot} resumo={resumo} fase={fase} aoFechar={aoFechar} />;
  return resumo.tipo === "completo" ? <TelaRemota {...props} /> : <TelaNavegador {...props} />;
}
