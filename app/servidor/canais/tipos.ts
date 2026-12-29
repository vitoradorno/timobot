import type { Canal, ContatoDoCanal } from "../../compartilhado/canais.ts";
import type { EventoServidor } from "../../compartilhado/tipos.ts";

export interface AnexoCanal {
  nome: string;
  mime: string;
  bytes: Buffer;
}

export interface ConteudoSaida {
  texto?: string;
  anexos?: AnexoCanal[];
  /** opções de uma pergunta feita pelo bot */
  opcoes?: Array<{ id: string; rotulo: string }>;
  /** pedido de licença que o bot precisa confirmar */
  aprovacao?: {
    token: string;
    titulo: string;
    detalhe: string;
  };
  /** pergunta com identificador opaco para os botões de resposta */
  perguntaToken?: string;
  /** Mensagens já enviadas deste mesmo texto: o transporte edita essas e acrescenta aqui as novas. */
  mensagensExternas?: string[];
}

export interface MensagemRecebida {
  /** identificador externo do chat (chat_id no Telegram, JID no WhatsApp) */
  externo: string;
  /** nome de exibição do contato ou do grupo */
  nomeContato: string;
  tipoContato: "pessoa" | "grupo";
  /** em grupos, quem mandou a mensagem */
  remetenteExterno?: string;
  remetenteNome?: string;
  texto: string;
  anexos: AnexoCanal[];
  /**
   * Arquivo que veio junto e ainda não foi baixado. Só quem vai responder baixa: quem não foi permitido
   * não faz a máquina guardar nada. O erro lançado é a frase para a pessoa.
   */
  baixarAnexos?: () => Promise<AnexoCanal[]>;
  /** true quando mencionaram o bot por @ ou responderam uma mensagem dele */
  mencionouBot: boolean;
  respondeuBot: boolean;
  /** comando de barra sem a barra inicial ("start", "parar", "ajuda") */
  comando?: string;
  /** clique em botão interativo (Telegram inline_keyboard) */
  callback?: {
    id: string;
    dados: string;
    usuarioExterno: string;
    responder: (aviso?: string) => Promise<void>;
  };
  /** marca a mensagem como lida no serviço de origem; só chamada quando o bot vai responder */
  marcarLida?: () => Promise<void>;
}

export interface MudancaEstadoTransporte {
  estado: Canal["estado"];
  aviso?: string | null;
  endereco?: string | null;
  codigoQr?: string | null;
  qrExpiraEm?: string | null;
  /** true quando a conta foi desconectada do outro lado e precisa ligar de novo */
  desconectadoPermanentemente?: boolean;
}

export interface Transporte {
  ligar(): Promise<void>;
  desligar(opcoes?: { sairDaConta?: boolean }): Promise<void>;
  enviar(contato: string, conteudo: ConteudoSaida): Promise<{ externaId?: string } | void>;
  digitando(contato: string): Promise<void>;
  aoReceber: ((mensagem: MensagemRecebida) => Promise<void> | void) | null;
  aoMudarEstado: ((mudanca: MudancaEstadoTransporte) => void) | null;
}

/**
 * Ligação dos canais com o restante do espaço (mensagens, rodadas, perguntas e aprovações).
 * A de verdade está em `ponte.ts`.
 */
export interface PonteDosBots {
  /** cria a mensagem da pessoa na conversa do bot, com `canal`, e coloca o bot para responder */
  receber(m: {
    canal: Canal;
    contato: ContatoDoCanal;
    /** o que o bot lê: marcado com quem falou e por onde */
    texto: string;
    /** o que a pessoa escreveu, para aparecer na conversa */
    textoDaPessoa: string;
    /** em grupo, quem mandou */
    remetente?: string;
    anexos: Array<{ nome: string; mime: string; bytes: Buffer }>;
  }): Promise<{ mensagemId: string }>;
  /** resposta a uma pergunta ou a um pedido de licença que saiu pelo canal */
  /** `confiavel`: quem respondeu também pode aprovar pedidos do bot */
  responder(m: { mensagemId: string; opcoes?: string[]; permitir?: boolean; confiavel?: boolean }): Promise<void>;
  parar(botId: string): void;
  /** tudo que acontece no espaço; o canal separa o que é dele por `mensagem.canal` e pela rodada */
  ouvir(fn: (e: EventoServidor) => void): () => void;
}
