import type { ChaveIa, ModeloDeChave, ProvedorIa } from "../../../compartilhado/ia.ts";
import type { Esforco } from "../../../compartilhado/tipos.ts";
import type { FerramentaDoMotor } from "../tipos.ts";

export type ParteConteudo =
  | { tipo: "texto"; texto: string }
  | { tipo: "imagem"; mime: string; dadosBase64: string };

export interface ChamadaFerramenta {
  id: string;
  nome: string;
  argumentos: Record<string, unknown>;
  /** Preenchido quando o modelo enviou JSON quebrado nos argumentos. */
  erroParse?: string;
}

export type MensagemConversa =
  | { papel: "usuario"; conteudo: ParteConteudo[] }
  | {
      papel: "assistente";
      texto: string;
      chamadas: ChamadaFerramenta[];
      /**
       * O que o provedor devolveu nesta volta, no formato que o mesmo adaptador precisa mandar de volta sem mexer:
       * raciocínio assinado, assinatura de chamada, itens de resposta. O laço só guarda e devolve; nunca abre.
       */
      bruto?: unknown;
    }
  | {
      papel: "ferramenta";
      chamadaId: string;
      nome: string;
      conteudo: ParteConteudo[];
      erro: boolean;
    };

export interface UsoChamada {
  entrada: number;
  saida: number;
  cacheLeitura: number;
  cacheEscrita: number;
  custoUsd: number;
}

export type MotivoParada = "fim" | "ferramenta" | "tamanho" | "filtro" | "outro";

export type EventoFluxoModelo =
  | { tipo: "texto"; acrescimo: string }
  /** recado curto do modelo entre uma ferramenta e outra ("achei a planilha, vou conferir as datas") */
  | { tipo: "nota"; texto: string }
  | { tipo: "chamada"; chamada: ChamadaFerramenta }
  /** vem uma vez, antes de `parada`; vai para `bruto` da fala do assistente */
  | { tipo: "bruto"; bruto: unknown }
  | { tipo: "uso"; uso: UsoChamada }
  /** `modelo`: quem respondeu de fato, quando não foi o pedido */
  | { tipo: "parada"; motivo: MotivoParada; modelo?: string };

export interface PedidoChamadaModelo {
  provedor: ProvedorIa;
  chave: string;
  endereco: string | null;
  modelo: string;
  sistema: string;
  mensagens: MensagemConversa[];
  ferramentas: FerramentaDoMotor[];
  /** as ferramentas continuam declaradas (mudar a lista estraga o cache e o raciocínio guardado), mas não podem ser usadas */
  semUsarFerramentas?: boolean;
  /** o histórico foi encurtado: o raciocínio guardado não vale mais e não pode ser mandado de volta */
  semRaciocinioAntigo?: boolean;
  esforco: Esforco | null;
  maxTokens?: number;
  sinal: AbortSignal;
  /** só para teste: troca a internet por uma resposta pronta */
  buscar?: typeof fetch;
}

export interface ResultadoTesteChave {
  estado: ChaveIa["estado"];
  aviso: string | null;
  modelos: ModeloDeChave[];
  sugerido: string | null;
}

export interface OpcoesInternasApi {
  /** Só para teste: troca a internet por uma resposta pronta. */
  buscar?: typeof fetch;
  /** Base de espera entre novas tentativas; testes podem diminuir para rodar rápido. */
  atrasoBaseMs?: number;
  /** Limite máximo de espera de uma única tentativa (ms). */
  atrasoMaximoMs?: number;
  /** Máximo de voltas do laço de ferramentas (padrão 60). */
  maxVoltas?: number;
  /** Limite de tokens da janela de contexto (quando omitido, estima pelo modelo). */
  limiteContextoTokens?: number;
  /** Destinos "host:porta" liberados em `web_ler` apenas para testes locais. */
  webLiberados?: string[];
  /** Gancho opcional de DNS para `web_ler` em testes sem rede externa. */
  resolverDns?: (host: string) => Promise<string[]>;
  /** Limite de bytes baixados por `web_ler`. */
  webMaxBytes?: number;
  /** Timeout de cada requisição em `web_ler` (ms). */
  webTimeoutMs?: number;
}
