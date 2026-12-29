import type { EstadoDaCaixa } from "@comum/computador";
import type { Mensagem, ResumoComputador } from "@comum/tipos";

export type Fase =
  | "ligado"
  | "dormindo"
  | "ligando"
  | "erro"
  /** já há computadores demais ligados */
  | "vagas"
  /** a imagem do computador completo ainda não foi montada nesta máquina */
  | "falta_preparar"
  | "preparando"
  | "erro_ao_preparar"
  /** a pessoa escolheu que este bot não use computador */
  | "desligado";

const SEM_VAGA = /já est(ão|á) ligad|sem vaga|vagas? ocupad/i;

export function faseDoComputador(resumo: ResumoComputador, caixa: EstadoDaCaixa | null): Fase {
  if (resumo.tipo === "desligado") return "desligado";
  if (resumo.estado === "ativo") return "ligado";
  if (resumo.tipo === "completo" && caixa) {
    if (caixa.situacao === "preparando") return "preparando";
    if (caixa.situacao === "falta_preparar") return "falta_preparar";
    if (caixa.situacao === "erro") return "erro_ao_preparar";
  }
  if (resumo.estado === "iniciando") return "ligando";
  if (resumo.estado === "erro") {
    const cheio = !!caixa && caixa.vagas.total > 0 && caixa.vagas.usadas >= caixa.vagas.total;
    return cheio || SEM_VAGA.test(resumo.erro ?? "") ? "vagas" : "erro";
  }
  return "dormindo";
}

export type QuemControla = "bot" | "eu" | "colega";

/** Quem está com o mouse: o bot, eu, ou um colega. Sem dizer quem é, vale como na 0.2: sou eu. */
export function quemControla(resumo: ResumoComputador, minhaContaId: string | null): QuemControla {
  if (resumo.controle !== "voce") return "bot";
  return !resumo.noControle || !minhaContaId || resumo.noControle === minhaContaId ? "eu" : "colega";
}

/** O "Preciso de você" que este bot deixou aberto na conversa, se houver. */
export function ajudaAberta(mensagens: Mensagem[] | undefined, botId: string): { mensagemId: string; pedido: string } | null {
  for (let i = (mensagens?.length ?? 0) - 1; i >= 0; i--) {
    const m = mensagens![i];
    if (m.botId === botId && m.cartao?.tipo === "ajuda" && m.cartao.estado === "esperando") {
      return { mensagemId: m.id, pedido: m.cartao.pedido };
    }
  }
  return null;
}
