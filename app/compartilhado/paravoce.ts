/** "Para você": tudo que espera a pessoa ou que os bots quiseram contar, de todas as conversas, num lugar só. */

export type TipoParaVoce = "aprovacao" | "pergunta" | "login" | "ajuda" | "aviso" | "falha" | "ideia";

export interface ItemParaVoce {
  id: string;
  tipo: TipoParaVoce;
  botId: string | null;
  conversaId: string | null;
  mensagemId: string | null;
  rotinaId: string | null;
  titulo: string;
  texto: string;
  /** pedidos ficam abertos até alguém responder; avisos, até a pessoa ver */
  estado: "aberto" | "resolvido";
  /** a pessoa disse se o aviso valeu a pena; o bot usa isso para incomodar menos */
  util: boolean | null;
  criadoEm: string;
  resolvidoEm: string | null;
}

export interface ResumoParaVoce {
  /** pedidos que travam algum bot */
  pedidos: number;
  /** avisos ainda não vistos */
  avisos: number;
}

export interface AchadoNaBusca {
  mensagemId: string;
  conversaId: string;
  botId: string | null;
  autor: "voce" | "bot" | "sistema";
  autorNome: string;
  /** trecho com o que bateu entre \u0001 e \u0002 */
  trecho: string;
  criadaEm: string;
  /** título da conversa, quando não é a principal */
  conversaTitulo?: string | null;
  arquivadaEm?: string | null;
}

/** Aparelho que recebe notificação mesmo com o app fechado. */
export interface AparelhoComAviso {
  id: string;
  aparelho: string;
  criadoEm: string;
  atual: boolean;
}

export interface EntradaParaVoce extends ItemParaVoce {
  mensagem: import("./tipos.ts").Mensagem | null;
  respondidoPor: string | null;
  sugerirPausa: boolean;
}

export function ehPedido(tipo: TipoParaVoce) {
  return tipo === "aprovacao" || tipo === "login" || tipo === "pergunta" || tipo === "ajuda";
}
