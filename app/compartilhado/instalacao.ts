/** O que o servidor e a tela combinam sobre o endereço próprio e as cópias de segurança. */

export type MotivoDaCopia = "automatica" | "manual" | "antes-de-atualizar" | "antes-de-restaurar";

export interface CopiaGuardada {
  arquivo: string;
  criadaEm: string;
  /** bytes */
  tamanho: number;
  motivo: MotivoDaCopia;
  comSenha: boolean;
}

export interface EstadoDasCopias {
  copias: CopiaGuardada[];
  pasta: string;
  /** frase do que impediu a última tentativa */
  erro: string | null;
}

/** "direto": o DNS aponta para esta máquina. "tunel": a Cloudflare leva o pedido até aqui, sem porta aberta. */
export type ModoDoEndereco = "direto" | "tunel";

export type FaseDoEndereco =
  | "sem"
  | "esperando_dns"
  | "dns_errado"
  | "ligando"
  | "portas_fechadas"
  | "porta_ocupada"
  | "certificado_recusado"
  | "sem_docker"
  | "falhou"
  | "pronto";

export interface RegistroDeDns {
  tipo: "A" | "AAAA";
  /** o que vai no campo "Nome" do provedor: "bots", ou "@" no próprio domínio */
  nome: string;
  valor: string;
}

export interface EstadoDoEndereco {
  fase: FaseDoEndereco;
  modo: ModoDoEndereco;
  dominio: string | null;
  /** a parte do domínio que se procura no provedor: "empresa.com.br" */
  zona: string | null;
  /** linhas de DNS que a pessoa precisa criar */
  registros: RegistroDeDns[];
  /** para onde o domínio aponta hoje, segundo os servidores públicos */
  encontrado: string[];
  /** frase curta do que está acontecendo, escrita pelo servidor */
  texto: string;
  /** ISO da última conferência */
  conferidoEm: string | null;
  /** quando ficou pronto, a confirmação de fora não foi possível */
  semConfirmacaoDeFora: boolean;
  /** endereço que vale agora, com https */
  endereco: string | null;
  /** definido por `TIMOBOT_ENDERECO` na configuração do servidor: a tela só mostra */
  fixo: boolean;
  /** quem entra hoje, para conferir antes de abrir para a internet */
  conferencia: { contas: number; copiaAutomatica: boolean; ultimaCopia: string | null };
  /** há um código de túnel guardado */
  temCodigoDoTunel: boolean;
  /** onde o Timobot escuta nesta máquina: é para lá que o túnel aponta */
  porta: number;
}

export interface PedidoDeEndereco {
  dominio: string;
  modo: ModoDoEndereco;
  /** código do túnel da Cloudflare; só no modo túnel */
  codigo?: string;
}

/** Como esta instalação se atualiza: pelo botão, pelo terminal, pelo Docker ou pelo aplicativo de computador. */
export type ModoDeAtualizar = "clique" | "arquivo" | "docker" | "aplicativo";

export interface EstadoDaVersao {
  atual: string;
  modo: ModoDeAtualizar;
  /** conferir uma vez por dia se saiu versão nova */
  procurar: boolean;
  /** por que não dá para conferir; null quando dá */
  falta: "repositorio" | "chave" | null;
  nova: { versao: string; notas: string } | null;
  /** o aplicativo de computador que troca a própria versão; sem isto, a pessoa baixa o instalador novo */
  seAtualiza: boolean;
  /** a página de versões, para baixar */
  pagina: string | null;
  conferidaEm: string | null;
  erro: string | null;
  andamento: { situacao: "andando" | "feita" | "falhou"; texto: string; para: string } | null;
  chaveGuardada: boolean;
  /** só na resposta do pedido de atualizar: há bots no meio de uma tarefa e nada foi feito */
  ocupados?: number;
}

export interface LinhaDaConferencia {
  id: string;
  titulo: string;
  situacao: "ok" | "atencao" | "erro";
  texto: string;
  fazer: string | null;
}
