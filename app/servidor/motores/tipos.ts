import type { ProvedorIa } from "../../compartilhado/ia.ts";
import type { Esforco, EstadoMotor, MotorId, UsoRodada } from "../../compartilhado/tipos.ts";

/**
 * Quanto o motor espera por uma ferramenta do Timobot. Tem de passar com folga do que um pedido de licença espera a
 * pessoa: se o motor desistir antes, ele tenta de novo e a mesma ação aparece duas vezes na conversa.
 */
export const LIMITE_DA_FERRAMENTA_MS = 2 * 60 * 60 * 1000;

/**
 * Com que acesso o motor trabalha nesta vez.
 * conta: o programa oficial já logado nesta máquina (só no espaço pessoal de quem administra a instalação).
 * chave: chave de API do espaço. `pasta` é só dela, para o programa não enxergar a conta da máquina.
 */
export type Credencial =
  | { tipo: "conta" }
  | {
      tipo: "chave";
      /** id da chave; identifica a sessão deste motor */
      id: string;
      provedor: ProvedorIa;
      chave: string;
      endereco: string | null;
      pasta: string;
    };

/** Falas anteriores, para o motor que não guarda sessão própria. */
export interface FalaAnterior {
  autor: "pessoa" | "bot" | "outro_bot" | "sistema";
  nome: string;
  texto: string;
  em: string;
}

export interface FerramentaDoMotor {
  nome: string;
  descricao: string;
  /** JSON Schema dos argumentos */
  esquema: Record<string, unknown>;
}

export type ConteudoDeFerramenta =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

/** As mesmas ferramentas do endereço MCP, chamadas direto, para o motor que roda dentro do Timobot. */
export interface FerramentasDaRodada {
  listar(): FerramentaDoMotor[];
  chamar(
    nome: string,
    argumentos: Record<string, unknown>,
    sinal: AbortSignal,
  ): Promise<{ conteudo: ConteudoDeFerramenta[]; erro: boolean }>;
  /** Confere permissão e trava de dados antes de uma ferramenta local buscar um endereço web. */
  conferirWeb?(url: string, sinal: AbortSignal): Promise<{ permitir: boolean; motivo?: string }>;
}

export interface PedidoRodada {
  conversaId?: string;
  rodadaId: string;
  botId: string;
  /** de quem é o acesso; sem nada, vale a conta da máquina */
  credencial?: Credencial;
  /** só para motor com `semSessao`: a conversa até aqui, da mais antiga para a mais nova */
  historico?: FalaAnterior[];
  ferramentas?: FerramentasDaRodada;
  sessao: string | null;
  pasta: string;
  sistema: string;
  mensagem: string;
  anexos: string[];
  modelo: string | null;
  esforco: Esforco | null;
  mcpUrl: string;
  conectores: string[];
  /** conversa de verdade: vale manter o processo aberto para a próxima mensagem */
  manterVivo?: boolean;
  sinal: AbortSignal;
}

/** O que a pessoa escreveu com a tarefa em andamento, para o bot corrigir o rumo sem começar de novo. */
export interface Recado {
  id: string;
  texto: string;
  /** caminhos dentro da pasta do bot */
  anexos: string[];
}

export type EventoMotor =
  | { tipo: "sessao"; id: string }
  /** a IA já leu este recado: a continuação leva ele em conta */
  | { tipo: "recado"; id: string }
  | { tipo: "texto"; acrescimo: string }
  | { tipo: "texto.fim" }
  | { tipo: "passo"; id: string; ferramenta: string; entrada: unknown }
  | { tipo: "passo.fim"; id: string; ok: boolean; resumo?: string }
  | { tipo: "limites"; limites: EstadoMotor["limites"] }
  | { tipo: "uso"; uso: UsoRodada }
  | { tipo: "erro"; texto: string; codigo?: "limite" | "login" | "rede" | "outro" };

export interface Motor {
  id: MotorId;
  /** não guarda a conversa: precisa receber `historico` a cada vez */
  semSessao?: boolean;
  detectar(): Promise<EstadoMotor>;
  rodar(p: PedidoRodada): AsyncIterable<EventoMotor>;
  /**
   * Entrega um recado à rodada em andamento, sem interromper. `true` só quando o motor ficou com ele; o evento
   * `recado` diz que a IA leu. `false`, ou motor sem este método: quem chamou para a tarefa e retoma com o recado.
   * O que ficar entregue e não lido quando a rodada acaba volta para a fila.
   */
  orientar?(rodadaId: string, recado: Recado): Promise<boolean>;
  encerrar?(): void;
}
