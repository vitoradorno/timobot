/**
 * Contas, espaços e papéis: o que é da instalação inteira, e não de um espaço.
 * Endereços em `/api/...`. O que é de um espaço fica em `/e/<espacoId>/api/...`.
 */

/**
 * dono: tudo, inclusive apagar o espaço.
 * admin: pessoas, chaves de IA, aplicativos, cofre, canais e permissões.
 * membro: conversa, cria bots, rotinas e páginas, responde pedidos.
 */
export type Papel = "dono" | "admin" | "membro";

/** O que uma pessoa mostra para os colegas. */
export interface PessoaResumo {
  id: string;
  nome: string;
  /** cor do círculo com as iniciais, uma das cores dos personagens */
  cor: string;
  /** endereço da foto; null mostra as iniciais */
  foto: string | null;
}

export interface Conta extends PessoaResumo {
  email: string;
  /** cuida da instalação: contas, espaços, computador, atualização */
  administraInstalacao: boolean;
  suspensa: boolean;
  criadaEm: string;
  vistaEm: string | null;
}

export interface Espaco {
  id: string;
  nome: string;
  /** pessoal: só a própria pessoa; time: todo mundo do espaço vê as mesmas conversas */
  tipo: "pessoal" | "time";
  cor: string;
  /** papel de quem está perguntando */
  papel: Papel;
  pessoas: number;
  /** para quem está perguntando */
  naoLidas: number;
  /** pedidos parados esperando alguém */
  esperando: number;
  criadoEm: string;
}

export interface Membro extends PessoaResumo {
  email: string;
  papel: Papel;
  entrouEm: string;
  vistaEm: string | null;
}

export interface Convite {
  id: string;
  espacoId: string;
  papel: Papel;
  /** quando preenchido, só essa pessoa pode usar */
  email: string | null;
  criadoPor: PessoaResumo;
  criadoEm: string;
  expiraEm: string;
  estado: "aberto" | "usado" | "vencido" | "cancelado";
  usadoPor: PessoaResumo | null;
  /** link completo; só vem uma vez, na resposta de quem criou */
  endereco?: string;
}

/** O que o convite mostra antes de a pessoa entrar. */
export interface ConvitePublico {
  estado: Convite["estado"];
  espaco: { nome: string; cor: string; pessoas: number };
  de: PessoaResumo;
  email: string | null;
  papel: Papel;
  /** já existe conta com este e-mail: a pessoa entra com a senha dela em vez de criar outra */
  jaTemConta: boolean;
}

export interface SessaoAberta {
  id: string;
  /** "Chrome no Windows" */
  aparelho: string;
  tipo: "computador" | "celular" | "outro";
  /** começo do endereço, para reconhecer: "187.12.x.x" */
  local: string;
  criadaEm: string;
  vistaEm: string;
  atual: boolean;
}

/** Onde a pessoa parou nas boas-vindas. A ordem é esta. */
export type EtapaComeco = "ia" | "bots" | "computador" | "convites" | "pronto";

export interface Comeco {
  etapa: EtapaComeco;
  /** o que a pessoa disse que faz, para sugerir os bots: ids de `AREAS_DE_TRABALHO` */
  areas: string[];
}

/** Primeira coisa que a tela pergunta. Responde mesmo sem ninguém dentro. */
export interface Inicio {
  versao: string;
  /** nome que quem instalou deu a esta instalação: "Timobot da Acme" */
  instalacao: string;
  /** false: ninguém criou a primeira conta ainda */
  configurado: boolean;
  /** true: a primeira conta pede o código que aparece no terminal de quem instalou */
  precisaCodigo: boolean;
  /** nome que a 0.2 já conhecia, para sugerir na primeira conta */
  nomeSugerido?: string;
  /** null: mostra a tela de entrada */
  conta: Conta | null;
  espacos: Espaco[];
  /** espaço aberto por último */
  espacoAtual: string | null;
  comeco: Comeco | null;
}

export interface ContaDaInstalacao extends Conta {
  espacos: Array<{ id: string; nome: string; papel: Papel }>;
  sessoes: number;
}

export interface LinhaAuditoria {
  id: string;
  quando: string;
  conta: PessoaResumo | null;
  espaco: { id: string; nome: string } | null;
  /** frase pronta: "convidou alguém como membro" */
  texto: string;
}

export interface SaudeDaInstalacao {
  versao: string;
  /** endereço por onde as pessoas entram */
  endereco: string;
  /** false: só chega quem está na própria máquina */
  exposto: boolean;
  ligadoDesde: string;
  contas: number;
  espacos: number;
  /** bytes */
  dados: number;
  disco: { livre: number; total: number };
  memoria: { livre: number; total: number };
  copias: { ultimaEm: string | null; automatica: boolean };
}

/** Áreas da pergunta "O que você faz?" das boas-vindas. */
export const AREAS_DE_TRABALHO = [
  { id: "marketing", rotulo: "Marketing" },
  { id: "vendas", rotulo: "Vendas" },
  { id: "atendimento", rotulo: "Atendimento" },
  { id: "operacoes", rotulo: "Operações" },
  { id: "financeiro", rotulo: "Financeiro" },
  { id: "pessoas", rotulo: "Pessoas" },
  { id: "produto", rotulo: "Produto e design" },
  { id: "tecnologia", rotulo: "Tecnologia" },
  { id: "estudos", rotulo: "Estudos" },
  { id: "vida", rotulo: "Vida pessoal" },
] as const;

export const TAMANHO_MINIMO_SENHA = 10;
