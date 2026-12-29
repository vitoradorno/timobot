/**
 * Contrato entre servidor e interface do Timobot.
 * Datas sempre em ISO 8601 (UTC). Textos do usuário e dos bots em Markdown.
 */

import type { OrigemCanal } from "./canais.ts";
import type { CartaoMensagem, TipoComputador } from "./computador.ts";
import type { Espaco, PessoaResumo } from "./contas.ts";
import type { ReservaIa } from "./ia.ts";
import type { ItemParaVoce, ResumoParaVoce } from "./paravoce.ts";
import type { Conferencia, Gatilho } from "./rotina.ts";

/** Os três primeiros são os programas oficiais; `api` conversa direto com o provedor pela chave do espaço. */
export type MotorId = "claude" | "codex" | "antigravity" | "api" | "simulado";
export type Esforco = "low" | "medium" | "high" | "xhigh" | "max";

/** O que o bot está fazendo agora. A interface traduz para o humor do personagem. */
export type EstadoBot = "parado" | "preparando" | "trabalhando" | "esperando" | "erro";

export interface Voz {
  nome: string;
  velocidade: number;
  idioma: string;
}

export interface UltimaMensagem {
  texto: string;
  autor: Autor;
  em: string;
}

export interface Bot {
  id: string;
  nome: string;
  forma: string;
  cor: string;
  /** o bot principal recebe o selo de estrela e pode criar e chamar os outros */
  principal: boolean;
  fixado: boolean;
  oculto: boolean;
  secaoId: string | null;
  ordem: number;
  /** uma frase que aparece em "Sobre" */
  resumo: string;
  /** quem ele é e como trabalha */
  instrucoes: string;
  /** regras curtas que ele nunca quebra */
  regras: string[];
  motor: MotorId;
  modelo: string | null;
  esforco: Esforco | null;
  voz: Voz;
  /** pode puxar assunto sozinho */
  iniciativa: boolean;
  /** ids dos conectores que este bot pode usar */
  conectores: string[];
  /** pode passar para a IA reserva quando a dele chega no limite */
  trocaIa: boolean;
  /** revisa as conversas sozinho para melhorar memórias e habilidades */
  aprende: boolean;
  computador: TipoComputador;
  /** A aba principal usa só estes valores. A lateral usa os totais do bot. */
  estadoPrincipal?: EstadoBot;
  atividadePrincipal?: string | null;
  naoLidasPrincipal?: number;
  estado: EstadoBot;
  /** frase curta do que está fazendo, ex.: "Pesquisando na web" */
  atividade: string | null;
  naoLidas: number;
  rascunho: string;
  ultima: UltimaMensagem | null;
  modeloOrigem: string | null;
  criadoEm: string;
}

/** Conversa com mais de um bot. O id começa com "g_". */
export interface Grupo {
  id: string;
  nome: string;
  membros: string[];
  /** todos: cada um responde; lider: quem coordena decide quem fala; mencao: só quem for chamado com @ */
  modo: "todos" | "lider" | "mencao";
  liderId: string | null;
  fixado: boolean;
  naoLidas: number;
  rascunho: string;
  ultima: UltimaMensagem | null;
  criadoEm: string;
}

/**
 * Conversa extra com um bot. A principal é o próprio bot e usa o id dele; as extras começam com "c_".
 * Memórias, skills, computador, permissões e IA são do bot e valem em todas.
 */
export interface Conversa {
  id: string;
  botId: string;
  /** nasce da primeira mensagem, e a IA troca por um melhor depois da primeira resposta */
  titulo: string;
  /** a pessoa escolheu o nome: ninguém mais troca */
  tituloManual: boolean;
  fixada: boolean;
  /** null enquanto está aberta */
  arquivadaEm: string | null;
  /** o que o bot faz nesta conversa agora */
  estado: EstadoBot;
  atividade: string | null;
  naoLidas: number;
  rascunho: string;
  ultima: UltimaMensagem | null;
  criadaEm: string;
}

export interface Secao {
  id: string;
  nome: string;
  ordem: number;
}

export type Autor = "voce" | "bot" | "sistema";
export type TipoMensagem = "texto" | "pergunta" | "aprovacao" | "item" | "evento" | "erro" | "navegador" | "cartao";

export interface OpcaoPergunta {
  id: string;
  rotulo: string;
  detalhe?: string;
}

export interface Pergunta {
  titulo: string;
  detalhe?: string;
  multipla: boolean;
  opcoes: OpcaoPergunta[];
  /** null enquanto ninguém respondeu */
  respostas: string[] | null;
}

/** Até onde vale um sim: só agora, enquanto durar a tarefa, ou daqui para a frente. */
export type AlcancePermissao = "vez" | "tarefa" | "sempre";

export interface Aprovacao {
  ferramenta: string;
  titulo: string;
  /** o que vai acontecer, em português claro */
  detalhe: string;
  /** dados crus da ação, para quem quiser conferir */
  entrada: unknown;
  decisao: "pendente" | "permitida" | "negada" | "expirada";
  /** ninguém clicou porque a pessoa escreveu na conversa, e o bot parou para ler */
  porEscrito?: boolean;
  /** por que esta ação perguntou, quando a razão não está na própria ação */
  motivo?: string;
  /** jeitos de esticar o sim; lista vazia quando só vale uma vez, como numa compra */
  alcances?: Array<{ id: Exclude<AlcancePermissao, "vez">; rotulo: string }>;
  /** o alcance que a pessoa escolheu ao permitir */
  alcance?: AlcancePermissao;
  /** enquanto o pedido espera, `/api/mensagens/:id/foto` tem a página; `alvo` é o elemento, em fração da tela */
  foto?: { alvo: { x: number; y: number; largura: number; altura: number } | null };
  /** o bot precisa entrar numa conta e quem digita é a pessoa; usuário e senha nunca passam pela mensagem */
  login?: {
    site: string;
    /** preenchido quando a conta já existe no cofre e a senha guardada não serviu */
    usuario: string;
    aviso: string | null;
    /** a pessoa digitou no cartão ou assumiu o navegador para entrar ela mesma */
    resposta?: "conta" | "pessoa";
  };
  /** o que a segunda IA achou deste pedido; pode chegar depois do cartão */
  segundaIa?: OpiniaoDaSegundaIa;
  /** esperando: a segunda IA está conferindo (reserva espaço no cartão); indisponivel: não respondeu a tempo */
  segundaIaEstado?: "esperando" | "indisponivel";
  /** quem respondeu ao pedido no espaço do time */
  decididoPor?: string;
}

/** segura: é o que a pessoa pediu; duvidosa: não dá para ter certeza; perigosa: foge do pedido ou pode fazer estrago. */
export interface OpiniaoDaSegundaIa {
  veredito: "segura" | "duvidosa" | "perigosa";
  /** uma frase curta, para a pessoa ler antes de decidir */
  motivo: string;
  /** nome de quem conferiu, como "Claude Haiku" */
  ia: string;
  /** true quando a segunda IA liberou sozinha no modo "decidir" */
  liberou?: boolean;
  /** true depois que a pessoa pediu para voltar a perguntar na próxima vez */
  perguntarProximaVez?: boolean;
}

/** Cartão vivo do navegador: um por tarefa em que o bot usou o computador dele. */
export interface NavegacaoConversa {
  estado: "trabalhando" | "concluido" | "parado" | "erro";
  /** o que está fazendo agora; depois de parar ou falhar, o que aconteceu */
  atividade: string;
  /** o que o bot disse entre uma ação e outra; só enquanto trabalha */
  legenda?: string;
  /** sites por onde passou, sem repetir */
  sites: string[];
  terminadoEm: string | null;
}

export interface EventoConversa {
  icone: "rotina" | "memoria" | "habilidade" | "bot" | "conector" | "regra" | "pagina" | "computador" | "info";
  texto: string;
  itens: Array<{ icone: string; rotulo: string; id?: string }>;
}

export interface Anexo {
  id: string;
  nome: string;
  mime: string;
  tamanho: number;
  url: string;
}

export interface Mensagem {
  id: string;
  /** id do bot (conversa principal com ele), de uma conversa extra ("c_") ou do grupo ("g_") */
  conversaId: string;
  autor: Autor;
  botId: string | null;
  tipo: TipoMensagem;
  texto: string;
  citacao: { mensagemId: string | null; texto: string } | null;
  anexos: Anexo[];
  pergunta: Pergunta | null;
  aprovacao: Aprovacao | null;
  /** página ou arquivo da biblioteca mostrado como cartão */
  itemId: string | null;
  evento: EventoConversa | null;
  navegador?: NavegacaoConversa | null;
  /** conteúdo quando `tipo` é "cartao" */
  cartao: CartaoMensagem | null;
  /** quem escreveu, quando `autor` é "voce"; no espaço do time pode ser um colega */
  pessoa: PessoaResumo | null;
  /** veio de fora do app */
  canal: OrigemCanal | null;
  reacao: string | null;
  rodadaId: string | null;
  /** escrita com o bot no meio da tarefa. entregue: já está com ele; lida: ele leu antes de continuar */
  noMeio?: "entregue" | "lida" | null;
  /** true enquanto o texto ainda está chegando */
  parcial: boolean;
  criadaEm: string;
}

export type OrigemRodada = "conversa" | "rotina" | "iniciativa" | "grupo" | "bot" | "segunda_ia";
export type EstadoRodada = "fila" | "rodando" | "concluida" | "interrompida" | "erro";

export interface Passo {
  id: string;
  ferramenta: string;
  /** frase curta no gerúndio: "Lendo notas.md" */
  rotulo: string;
  detalhe: string;
  estado: "rodando" | "ok" | "erro";
  em: string;
}

export interface UsoRodada {
  entrada: number;
  saida: number;
  cache: number;
  custoUsd: number;
}

/** Uma vez que um bot foi acionado, do começo ao fim. */
export interface Rodada {
  id: string;
  conversaId: string;
  botId: string;
  origem: OrigemRodada;
  rotinaId: string | null;
  estado: EstadoRodada;
  motor: MotorId;
  modelo: string | null;
  /** conta: assinatura logada na máquina; chave: chave de API do espaço */
  fonte: "conta" | "chave";
  /** quem pediu; null quando o bot começou sozinho */
  pessoaId: string | null;
  passos: Passo[];
  uso: UsoRodada | null;
  erro: string | null;
  iniciadaEm: string;
  terminadaEm: string | null;
}

export interface Rotina {
  id: string;
  botId: string;
  nome: string;
  instrucoes: string;
  /** cron de 5 campos */
  cron: string;
  fuso: string;
  /** "Dias úteis por volta das 8:44" */
  quando: string;
  ativa: boolean;
  proximaEm: string | null;
  ultimaEm: string | null;
  ultimoEstado: EstadoRodada | null;
  gatilho: Gatilho;
  conferencia: Conferencia | null;
  /** endereço secreto quando o gatilho é "chamada" */
  enderecoChamada: string | null;
  uteis: number;
  naoUteis: number;
  /** por que o app pausou sozinho, em português; null quando não pausou */
  pausadaPor: string | null;
  criadaEm: string;
}

export interface Memoria {
  id: string;
  botId: string;
  texto: string;
  origem: "bot" | "voce" | "modelo";
  criadaEm: string;
}

export interface Habilidade {
  id: string;
  botId: string;
  nome: string;
  descricao: string;
  /** passo a passo em Markdown */
  conteudo: string;
  origem: "bot" | "voce" | "modelo";
  criadaEm: string;
}

export interface Referencia {
  id: string;
  botId: string;
  nome: string;
  tipo: "arquivo" | "link" | "texto";
  /** link, texto ou endereço do arquivo, conforme o tipo */
  valor: string;
  criadaEm: string;
}

export interface ItemBiblioteca {
  id: string;
  botId: string;
  tipo: "pagina" | "arquivo" | "imagem";
  nome: string;
  descricao: string;
  mime: string;
  tamanho: number;
  fixado: boolean;
  /** a página guarda o que a pessoa preenche nela */
  guardaDados: boolean;
  /** endereço para abrir em iframe isolado ou baixar */
  url: string;
  criadoEm: string;
  atualizadoEm: string;
}

export interface Conector {
  id: string;
  nome: string;
  descricao: string;
  categoria: "produtividade" | "comunicacao" | "design" | "vendas" | "dados" | "desenvolvimento" | "outros";
  estado: "conectado" | "disponivel" | "precisa_entrar" | "erro";
  /** claude = já ligado na conta Claude; mcp = servidor adicionado aqui; catalogo = sugestão */
  origem: "claude" | "mcp" | "catalogo";
  /** endereço onde conectar, quando precisa */
  endereco: string | null;
  /** chave do desenho da marca, quando o aplicativo é conhecido */
  marca?: string | null;
  /** cobre todas as ações deste aplicativo numa regra de permissão, como `mcp__claude_ai_Gmail__*` */
  padrao?: string;
}

export interface RegraPermissao {
  id: string;
  /** null vale para todos os bots */
  botId: string | null;
  /** nome da ferramenta ou prefixo terminado em * */
  padrao: string;
  descricao: string;
  acao: "perguntar" | "nunca_perguntar" | "negar";
  /** vale mesmo depois que o bot leu dados da pessoa na tarefa */
  comDados?: boolean;
}

export interface Segredo {
  id: string;
  nome: string;
  descricao: string;
  /** só o endereço, como `conta.exemplo.com.br`; vazio quando é só para guardar */
  site?: string;
  /** e-mail ou nome de usuário da conta */
  usuario?: string;
  atualizadoEm: string;
}

export interface EstadoMotor {
  entrar?: "google" | null;
  experimental?: boolean;
  id: MotorId;
  nome: string;
  instalado: boolean;
  conectado: boolean;
  versao: string | null;
  /** de onde vem o acesso agora; null quando não está pronto */
  fonte: "conta" | "chave" | null;
  /** o que fazer quando não está pronto */
  ajuda: string | null;
  modelos: Array<{ id: string; nome: string; descricao: string }>;
  esforcos: Esforco[];
  /** uso do plano, quando o motor informa: 0 a 1 */
  limites: Array<{ nome: string; usado: number; zeraEm: string | null }>;
}

export interface Preferencias {
  nome: string;
  tema: "sistema" | "claro" | "escuro";
  /** botão de enviar e divisor "Não lida" na cor do bot da conversa, ou sempre neutros */
  destaque: "bot" | "neutro";
  fuso: string;
  idioma: string;
  notificacoes: boolean;
  sons: boolean;
  enviarComEnter: boolean;
  corretor: boolean;
  lateral: "oculta" | "trilho" | "aberta";
  motorPadrao: MotorId;
  modeloPadrao: string | null;
  esforcoPadrao: Esforco | null;
  /** revisão automática: ações comuns passam sozinhas, as sensíveis perguntam */
  autoRevisao: boolean;
  /** depois que o bot lê dados da pessoa, o que sai daqui volta a pedir licença */
  travaDeDados: boolean;
  /** avisar: a segunda IA dá a opinião no pedido de licença; decidir: o que ela acha seguro e pedido passa sem perguntar */
  segundaIa: "desligada" | "avisar" | "decidir";
  /** de quanto em quanto tempo o bot principal olha se há algo a adiantar; 0 desliga */
  iniciativaMinutos: number;
  /** passa sozinho para a próxima IA de `reservas` quando a do bot chega no limite */
  trocaAutomatica: boolean;
  reservas: ReservaIa[];
  boasVindasFeitas: boolean;
}

export type CategoriaModelo =
  | "geral"
  | "vendas"
  | "marketing"
  | "atendimento"
  | "pessoas"
  | "operacoes"
  | "produto"
  | "engenharia"
  | "vida";

/** Bot pronto para importar. Também é o formato de exportação. */
export interface ModeloBot {
  versao: 1;
  id: string;
  nome: string;
  forma: string;
  cor: string;
  categoria: CategoriaModelo;
  autor: string;
  resumo: string;
  descricao: string;
  instrucoes: string;
  regras: string[];
  memorias: string[];
  habilidades: Array<{ nome: string; descricao: string; conteudo: string }>;
  rotinas: Array<{ nome: string; instrucoes: string; cron: string; quando: string }>;
  /** nomes dos apps que ele sabe usar, ex.: "Gmail" */
  integracoes: string[];
  /** primeira mensagem do bot ao nascer */
  saudacao: string;
  /** sugestões de primeiro pedido */
  sugestoes: string[];
  atualizadoEm: string;
}

export interface EstadoInicial {
  versao: string;
  espaco: Espaco;
  /** todo mundo que está neste espaço, para mostrar nome e foto */
  pessoas: PessoaResumo[];
  paraVoce: ResumoParaVoce;
  bots: Bot[];
  /** conversas extras que não estão arquivadas */
  conversas: Conversa[];
  grupos: Grupo[];
  secoes: Secao[];
  preferencias: Preferencias;
  motores: EstadoMotor[];
}

export interface LinhaUso {
  chave: string;
  nome: string;
  rodadas: number;
  entrada: number;
  saida: number;
  custoUsd: number;
}

export interface ResumoUso {
  desde: string;
  total: LinhaUso;
  linhas: LinhaUso[];
  porDia: Array<{ dia: string; rodadas: number; custoUsd: number }>;
}

/** O computador de um bot é só dele, isolado da máquina e do navegador da pessoa. */
export type EstadoComputador = "repouso" | "iniciando" | "ativo" | "erro";

export interface ResumoComputador {
  botId: string;
  /** o que está ligado de verdade: sem Docker, cai para "navegador" */
  tipo: TipoComputador;
  estado: EstadoComputador;
  /** a pessoa está mostrando uma tarefa para ele aprender */
  gravando: boolean;
  /** quem está mexendo agora; com "voce" (uma pessoa) o bot fica parado */
  controle: "bot" | "voce";
  /** conta de quem assumiu o controle; no espaço do time pode ser um colega */
  noControle?: string | null;
  titulo: string;
  endereco: string;
  /** texto em português claro quando estado = "erro" */
  erro: string | null;
  atualizadoEm: string;
}

/** Tudo que o servidor empurra pelo WebSocket `/ws`. */
export type EventoServidor =
  | { tipo: "ola"; versao: string }
  | { tipo: "bot"; bot: Bot }
  | { tipo: "bot.removido"; id: string }
  | { tipo: "conversa"; conversa: Conversa }
  | { tipo: "conversa.removida"; id: string; botId: string }
  | { tipo: "grupo"; grupo: Grupo }
  | { tipo: "grupo.removido"; id: string }
  | { tipo: "secoes"; secoes: Secao[] }
  | { tipo: "mensagem"; mensagem: Mensagem }
  /** pedaço novo de uma mensagem com parcial = true */
  | { tipo: "mensagem.texto"; id: string; conversaId: string; acrescimo: string }
  | { tipo: "mensagem.removida"; id: string; conversaId: string }
  | { tipo: "rodada"; rodada: Rodada }
  | { tipo: "rotina"; rotina: Rotina }
  | { tipo: "rotina.removida"; id: string; botId: string }
  | { tipo: "item"; item: ItemBiblioteca }
  | { tipo: "item.removido"; id: string; botId: string }
  | { tipo: "conhecimento"; botId: string }
  /** a lista de skills do espaço mudou */
  | { tipo: "skills" }
  | { tipo: "preferencias"; preferencias: Preferencias }
  | { tipo: "motores"; motores: EstadoMotor[] }
  | { tipo: "computador"; computador: ResumoComputador }
  /** o bot mexeu num ponto da tela dele agora; x e y de 0 a 1 */
  | { tipo: "ponteiro"; botId: string; x: number; y: number; acao: "mover" | "clicar" | "digitar" | "rolar" }
  | { tipo: "notificacao"; titulo: string; texto: string; conversaId: string | null }
  /** alguém entrou, saiu, mudou de papel, de nome ou de foto */
  | { tipo: "pessoas"; pessoas: PessoaResumo[] }
  /** nome, cor e contagens dos espaços de quem está ouvindo */
  | { tipo: "espacos"; espacos: Espaco[] }
  | { tipo: "paravoce"; resumo: ResumoParaVoce; item: ItemParaVoce | null }
  /** colega escrevendo na conversa agora */
  | { tipo: "digitando"; conversaId: string; pessoa: PessoaResumo }
  | { tipo: "canais" }
  | { tipo: "contas_email" }
  | { tipo: "chaves" }
  | { tipo: "caixa" }
  | { tipo: "gravacao"; botId: string; id: string }
  /** a sessão caiu: a tela volta para a entrada */
  | { tipo: "saiu"; motivo: string };
