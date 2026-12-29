import type { Biblioteca } from "../biblioteca.ts";
import type { QuemManda } from "../cerebro/quem-manda.ts";
import type { DadosDaTarefa } from "../cerebro/trava.ts";
import type { ConteudoFerramentaComputador } from "../computador/ferramentas.ts";
import type { NavegacaoDaTarefa, ServicosDaNavegacao } from "../computador/navegacao.ts";
import type { ConfigServidor } from "../config.ts";
import type { RepoConhecimento } from "../dados/conhecimento.ts";
import type { AgendadorRotinas } from "../rotinas.ts";

export interface ContextoRodadaMcp {
  codigo: string;
  rodadaId: string;
  botId: string;
  conversaId: string;
  porFora?: boolean;
  principal: boolean;
  profundidade: number;
  pastaBot: string;
  sinal: AbortSignal;
  /** sem isto, vale como quem não administra o espaço */
  quemManda?: QuemManda;
  /** o que a pessoa escreveu para começar esta tarefa; vazio quando o bot começou sozinho */
  pedido?: string;
  ficouQuieto: boolean;
  mostrouAlgo: boolean;
  perguntou: boolean;
  /** o que esta tarefa já leu que é da pessoa, e o que ela liberou mesmo assim */
  dados: DadosDaTarefa;
  /** criada na primeira vez que o bot mexe no navegador */
  navegacao: NavegacaoDaTarefa | null;
  /** chamadas sem resposta ainda, pelo número que o motor deu a cada uma */
  emAndamento: Map<string | number, AbortController>;
  /** chamado logo antes de algo aparecer na conversa */
  antesDeMostrar?: () => void;
  /** o outro bot recebe os dados desta tarefa, e os que ele ler voltam para cá */
  falarComBot: (
    alvoBotId: string,
    mensagem: string,
    profundidade: number,
    dados: DadosDaTarefa,
    sinal: AbortSignal,
  ) => Promise<string>;
}

export interface ResultadoFerramenta {
  texto: string;
  erro?: boolean;
  /** quando existe, vai no lugar de `texto` */
  conteudo?: ConteudoFerramentaComputador[];
}

/** Tudo que as ferramentas usam. Repositórios de bots e mensagens, barramento, aprovações, computadores e cofre vêm da navegação. */
export interface ServicosMcp extends ServicosDaNavegacao {
  config: ConfigServidor;
  repoConhecimento: RepoConhecimento;
  biblioteca: Biblioteca;
  agendador: AgendadorRotinas;
  /** chega depois, por `definirNascimento`: o bot recém-criado se apresenta na conversa dele */
  aoNascer: ((botId: string) => void) | null;
}

export interface FerramentaMcp {
  nome: string;
  descricao: string;
  esquema: Record<string, unknown>;
  /** Sem isto, sempre aparece. Só esconde da lista: `executar` precisa recusar por conta própria. */
  disponivel?: (ctx: ContextoRodadaMcp, s: ServicosMcp) => boolean;
  executar: (
    args: Record<string, unknown>,
    ctx: ContextoRodadaMcp,
    s: ServicosMcp,
    sinal: AbortSignal,
  ) => Promise<ResultadoFerramenta>;
}
