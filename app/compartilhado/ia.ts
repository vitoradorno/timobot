/**
 * De onde vem a inteligência de cada bot.
 *
 * Duas fontes, e só duas:
 * - conta da máquina: os programas oficiais (Claude Code, Codex, Antigravity) já logados por quem instalou. Vale só no
 *   espaço pessoal de quem administra a instalação, porque a assinatura é de uma pessoa.
 * - chave de API do espaço: vale para o time inteiro.
 */

export type ProvedorIa = "anthropic" | "openai" | "openrouter" | "gemini" | "compativel";

export interface ModeloDeChave {
  id: string;
  nome: string;
  /** tokens que cabem na conversa, quando o provedor informa */
  contexto: number | null;
  /** aceita imagem na entrada */
  imagem: boolean;
  /** US$ por milhão de tokens, quando dá para saber. Serve para comparar modelos e estimar o gasto. */
  preco?: { entrada: number; saida: number; cacheLido?: number } | null;
  /** aparece primeiro na lista */
  recomendado?: boolean;
}

/** Chave guardada. O valor nunca volta: só o fim dela, para reconhecer. */
export interface ChaveIa {
  id: string;
  provedor: ProvedorIa;
  nome: string;
  /** "…a9f2" */
  fim: string;
  /** só nas compatíveis: "http://localhost:11434/v1" */
  endereco: string | null;
  modelos: ModeloDeChave[];
  /** modelo que os bots usam quando não escolheram um */
  modeloPadrao: string | null;
  estado: "ok" | "recusada" | "sem_credito" | "fora_do_ar" | "nao_testada";
  /** frase para a tela quando o estado não é ok */
  aviso: string | null;
  criadaEm: string;
  usadaEm: string | null;
}

/** Próxima IA da fila quando a do bot chega no limite. */
export interface ReservaIa {
  motor: "claude" | "codex" | "antigravity" | "api";
  modelo: string | null;
}

export interface ProvedorConhecido {
  id: ProvedorIa;
  nome: string;
  descricao: string;
  /** onde a pessoa cria a chave */
  endereco: string | null;
  /** começo esperado, só para avisar cedo quando colarem a chave errada */
  comeco: string | null;
}

export const PROVEDORES_IA: ProvedorConhecido[] = [
  {
    id: "openrouter",
    nome: "OpenRouter",
    descricao: "Uma chave só para usar modelos de várias empresas.",
    endereco: "https://openrouter.ai/keys",
    comeco: "sk-or-",
  },
  {
    id: "anthropic",
    nome: "Anthropic",
    descricao: "Os modelos Claude, cobrados por uso.",
    endereco: "https://console.anthropic.com/settings/keys",
    comeco: "sk-ant-",
  },
  {
    id: "openai",
    nome: "OpenAI",
    descricao: "Os modelos GPT, cobrados por uso.",
    endereco: "https://platform.openai.com/api-keys",
    comeco: "sk-",
  },
  {
    id: "gemini",
    nome: "Google Gemini",
    descricao: "Os modelos Gemini, com uma cota de graça para testar.",
    endereco: "https://aistudio.google.com/apikey",
    comeco: "AIza",
  },
  {
    id: "compativel",
    nome: "Outro endereço",
    descricao: "Qualquer serviço que fale o formato da OpenAI, inclusive um modelo rodando na sua máquina.",
    endereco: null,
    comeco: null,
  },
];

export type AgrupamentoUso = "origem" | "bot" | "rotina" | "pessoa" | "motor" | "dia";

export interface UsoPorFonte {
  rodadas: number;
  entrada: number;
  saida: number;
  cache: number;
  custoUsd: number;
}

/** custoUsd agregado preserva a comparação da 0.2. Só chaveApi.custoUsd é cobrado por uso. */
export interface UsoSeparado extends UsoPorFonte {
  conta: UsoPorFonte;
  chaveApi: UsoPorFonte;
}

export interface ResumoUsoIa {
  desde: string;
  total: UsoSeparado & { chave: string; nome: string };
  linhas: Array<UsoSeparado & { chave: string; nome: string }>;
  porDia: Array<UsoSeparado & { dia: string }>;
}
