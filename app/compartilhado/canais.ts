/** Conversar com os bots de fora do app. */

export type TipoCanal = "telegram" | "whatsapp";
export type EstadoCanal = "ligando" | "lendo" | "ligado" | "desligado" | "erro";
export type EstadoContatoCanal = "pedindo" | "permitido" | "bloqueado";

export interface Canal {
  id: string;
  tipo: TipoCanal;
  nome: string;
  /** quem responde por este canal */
  botId: string;
  /**
   * lendo: esperando a pessoa ler o código com o WhatsApp dela.
   */
  estado: EstadoCanal;
  aviso: string | null;
  /** "@timo_da_acme_bot" ou "+55 11 9…" */
  endereco: string | null;
  /** código QR em SVG enquanto `estado` é "lendo" */
  codigoQr: string | null;
  /** quando o código QR atual vence (ISO 8601), enquanto `estado` é "lendo" */
  qrExpiraEm?: string | null;
  /** se o canal está ligado pela pessoa (false = pausado de propósito) */
  ativo?: boolean;
  /** apenas os últimos caracteres do código guardado (nunca o segredo) */
  fimSegredo?: string | null;
  /** quantos pedidos novos estão esperando aprovação neste canal */
  pedidosAbertos?: number;
  /** quantos contatos já têm permissão neste canal */
  contatosPermitidos?: number;
  criadoEm: string;
}

/** Pessoa ou grupo do outro lado. Ninguém fala com o bot sem alguém daqui permitir. */
export interface ContatoDoCanal {
  id: string;
  canalId: string;
  nome: string;
  tipo: "pessoa" | "grupo";
  estado: EstadoContatoCanal;
  /** responde pedidos de licença do bot pelo canal; só em `tipo: "pessoa"` e desligado até o admin marcar */
  podeAprovar: boolean;
  /** código de 6 letras que o bot mandou para a pessoa, para conferir quem é */
  codigo: string | null;
  /** quando o pedido de 6 letras vence (ISO 8601), enquanto `estado` é "pedindo" */
  expiraEm?: string | null;
  ultimaEm: string | null;
}

/** Marca de mensagem que veio de fora. */
export interface OrigemCanal {
  canalId: string;
  tipo: TipoCanal;
  contato: string;
}
