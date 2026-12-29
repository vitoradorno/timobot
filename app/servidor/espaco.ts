import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { WebSocket } from "ws";
import type { Espaco, PessoaResumo } from "../compartilhado/contas.ts";
import type { EstadoInicial, Preferencias } from "../compartilhado/tipos.ts";
import { GuardaDeAvisos } from "./avisos/guarda.ts";
import { ServicoDeAvisos } from "./avisos/servico.ts";
import { ParaVoce } from "./paravoce.ts";
import { Barramento } from "./barramento.ts";
import { Biblioteca } from "./biblioteca.ts";
import { GerenteDeCanais } from "./canais/gerente.ts";
import { criarPonteDosBots, leitoresDeArquivo } from "./canais/ponte.ts";
import { GerenciadorAprovacoes } from "./cerebro/aprovacoes.ts";
import { criarRevisoraParaBot } from "./cerebro/segunda-ia/indice.ts";
import { ligarAprendizado } from "./cerebro/aprendizado.ts";
import { GerenciadorIniciativa } from "./cerebro/iniciativa.ts";
import { GerenciadorRodadas } from "./cerebro/rodadas.ts";
import { fecharGerenciadorAplicativos, obterGerenciadorAplicativos } from "./aplicativos.ts";
import { Cofre } from "./cofre.ts";
import { obterGerenciadorAjuda } from "./computador/ajuda.ts";
import type { GerenciadorDeCaixas } from "./computador/caixa/tipos.ts";
import { obterCaixasDaInstalacao } from "./computador/caixas-instalacao.ts";
import { obterGerenciadorGravacoes } from "./computador/gravacao.ts";
import { ComputadoresDosBots } from "./computador/navegador.ts";
import { canaisAoVivoDoComputador } from "./computador/tempo-real.ts";
import { type ConfigServidor, pastaDoBot } from "./config.ts";
import { abrirBanco } from "./dados/banco.ts";
import type { RepoBots } from "./dados/bots.ts";
import { RepoConhecimento } from "./dados/conhecimento.ts";
import {
  atendendo, type GuardaPreferencias, Leitura, PREFERENCIAS_DA_PESSOA, quemPede, RepoBotsDoEspaco, RepoMensagensDoEspaco,
} from "./dados/leitura.ts";
import { IndiceDeBusca } from "./dados/busca.ts";
import type { RepoMensagens } from "./dados/mensagens.ts";
import { RepoRodadas } from "./dados/rodadas.ts";
import { RepoContasEmail } from "./dados/contas-email.ts";
import { GerenteDeEmail } from "./gatilhos/email.ts";
import { ligarRotinasAoEspaco } from "./gatilhos/ligacao.ts";
import { ServidorMcp } from "./mcp.ts";
import { GerenciadorModelos } from "./modelos.ts";
import { RegistroMotores } from "./motores/detectar.ts";
import { AgendadorRotinas } from "./rotinas.ts";
import { type AmbienteDoEspaco, exigirPapel, type PessoaNoEspaco, pessoaDe } from "./rotas/ambiente.ts";
import { criarAppHono } from "./rotas.ts";

export interface OpcoesEspaco {
  bancoAvisos?: DatabaseSync;
  id: string;
  tipo: Espaco["tipo"];
  /** já com as pastas e o endereço deste espaço */
  config: ConfigServidor;
  /** nome de quem é dono do espaço pessoal, para os bots saberem com quem falam */
  nomeDaPessoa?: string;
  obterPorta: () => number;
  /** contas que participam do espaço */
  membros: () => string[];
  pessoas: () => PessoaResumo[];
  /** qualquer conta da instalação, mesmo que já tenha saído do espaço */
  pessoa: (contaId: string) => PessoaResumo | null;
  /** o espaço como a pessoa o vê, com o papel e as contagens dela */
  verComo: (contaId: string) => Espaco | null;
  preferencias: GuardaPreferencias;
  /** mudou alguma não lida ou algum pedido em aberto */
  aoMudarContagens?: () => void;
  detectarMotores?: boolean;
  computadorLiberados?: string[];
  caixas?: GerenciadorDeCaixas;
}

/** Um endereço de WebSocket do espaço. `caminho` é o que vem depois de `/e/<id>`; os grupos dele chegam em `partes`. */
export interface CanalAoVivo {
  caminho: RegExp;
  atender: (ws: WebSocket, partes: string[], pessoa: PessoaNoEspaco) => void;
}

export interface EspacoLigado {
  id: string;
  config: ConfigServidor;
  db: DatabaseSync;
  barramento: Barramento;
  app: { fetch(pedido: Request, ambiente: { pessoa?: PessoaNoEspaco }): Response | Promise<Response> };
  /** a tela e o terminal do computador entram aqui */
  ws: CanalAoVivo[];
  leitura: Leitura;
  mcp: ServidorMcp;
  repoBots: RepoBots;
  repoMensagens: RepoMensagens;
  repoRodadas: RepoRodadas;
  repoConhecimento: RepoConhecimento;
  biblioteca: Biblioteca;
  cofre: Cofre;
  computadores: ComputadoresDosBots;
  aprovacoes: GerenciadorAprovacoes;
  motores: RegistroMotores;
  rodadas: GerenciadorRodadas;
  agendador: AgendadorRotinas;
  /** com o servidor já escutando: só aqui rotinas e motores começam a trabalhar */
  comecar: () => void;
  fechar: () => Promise<void>;
}

function semearBotInicial(config: ConfigServidor, repoBots: RepoBots, repoMensagens: RepoMensagens, opcoes: OpcoesEspaco): void {
  const motorInicial = config.simuladoHabilitado ? "simulado" : "claude";
  const preferencias = repoBots.obterPreferencias(motorInicial);
  if (repoBots.listar().length > 0) return;
  if (opcoes.nomeDaPessoa && !preferencias.nome) repoBots.atualizarPreferencias({ nome: opcoes.nomeDaPessoa });

  const doTime = opcoes.tipo === "time";
  const timo = repoBots.criar({
    nome: "Timo",
    forma: "bolinha",
    cor: "preto",
    principal: true,
    resumo: doTime ? "Bot principal do time" : "Seu bot principal no Timobot",
    instrucoes: doTime
      ? "Você é o Timo, o bot principal deste espaço. Quem conversa com você é um time: várias pessoas leem e escrevem na mesma conversa. Ajude a organizar tarefas, lembrar do que importa, criar rotinas, montar páginas e criar outros bots quando precisar."
      : "Você é o Timo, o bot principal do Timobot. Ajude o usuário a organizar tarefas, lembrar do que importa, criar rotinas, montar páginas e criar outros bots quando precisar.",
    motor: motorInicial,
    iniciativa: true,
    sugestoes: [
      "O que você consegue fazer por aqui?",
      "Crie uma rotina para revisar minhas prioridades de manhã",
      "Monte uma página simples para acompanhar minhas tarefas da semana",
    ],
  });
  pastaDoBot(config, timo.id);

  repoMensagens.criar({
    conversaId: timo.id,
    autor: "bot",
    botId: timo.id,
    tipo: "texto",
    texto: doTime
      ? "Oi, time! Eu sou o Timo. Converso com todo mundo daqui, lembro do que importa, crio rotinas e monto páginas. Por onde a gente começa?"
      : "Oi! Eu sou o Timo. Posso conversar com você, lembrar do que importa, criar rotinas e montar páginas aqui dentro. Como posso ajudar hoje?",
  });
}

/** Quanto esperar uma tarefa interrompida gravar como terminou antes de fechar o banco debaixo dela. */
const PRAZO_PARA_ASSENTAR_MS = 4_000;

async function esperarAssentar(repoBots: RepoBots): Promise<void> {
  const fim = Date.now() + PRAZO_PARA_ASSENTAR_MS;
  const ocupado = () => repoBots.listar().some((b) => b.estado !== "parado" && b.estado !== "erro");
  while (ocupado() && Date.now() < fim) await new Promise((r) => setTimeout(r, 25));
}

export async function abrirEspaco(opcoes: OpcoesEspaco): Promise<EspacoLigado> {
  const { config } = opcoes;
  const db = abrirBanco(config.caminhoBanco);
  const barramento = new Barramento();
  const leitura = new Leitura(db, opcoes.membros);
  leitura.aoMudar = () => opcoes.aoMudarContagens?.();
  barramento.ouvir((evento) => {
    if (evento.tipo === "mensagem" && (evento.mensagem.aprovacao || evento.mensagem.cartao)) opcoes.aoMudarContagens?.();
    if (evento.tipo === "pessoas") computadores.conferirMembrosAtivos(new Set(opcoes.membros()));
  });

  const repoBots = new RepoBotsDoEspaco(db, leitura, opcoes.preferencias, opcoes.tipo === "pessoal");
  barramento.personalizar = (evento, contaId) => repoBots.personalizarEvento(evento, contaId);
  const repoMensagens = new RepoMensagensDoEspaco(db, { base: config.base, pessoa: opcoes.pessoa });
  repoMensagens.gancho = new IndiceDeBusca(db);
  const repoRodadas = new RepoRodadas(db, (id) => opcoes.pessoa(id)?.nome);
  // O endereço que outros sistemas chamam: o público da instalação, ou o desta máquina.
  const repoConhecimento = new RepoConhecimento(db, () => `${config.endereco ?? `http://localhost:${opcoes.obterPorta()}`}${config.base}`);
  const biblioteca = new Biblioteca(db, config);
  const cofre = new Cofre(db, config);
  const agendador = new AgendadorRotinas(repoConhecimento, barramento);
  const gerenteEmail = new GerenteDeEmail(new RepoContasEmail(db, config), agendador, barramento);
  const aprovacoes = new GerenciadorAprovacoes(repoBots, repoConhecimento, repoMensagens, barramento);
  const caixas = opcoes.caixas ?? obterCaixasDaInstalacao(config.pastaDados);
  const computadores = new ComputadoresDosBots(config, {
    aoMudar: (computador) => barramento.emitir({ tipo: "computador", computador }),
    liberados: opcoes.computadorLiberados,
    espacoId: opcoes.id,
    caixas,
    obterBot: (id) => repoBots.buscar(id),
    obterPreferencias: () => repoBots.obterPreferencias(),
    aoPonteiro: (ev) => barramento.emitir({ tipo: "ponteiro", ...ev }),
    aoTrocarControle: ({ botId, anterior, novo }) => {
      const quem = opcoes.pessoa(novo)?.nome ?? "Um colega";
      const nomeBot = repoBots.buscar(botId)?.nome ?? "o bot";
      barramento.emitirPara(anterior, {
        tipo: "notificacao",
        titulo: `${quem} assumiu o controle`,
        texto: `${quem} está usando o computador de ${nomeBot} agora.`,
        conversaId: botId,
      });
    },
  });
  const mcp = new ServidorMcp(
    config, repoBots, repoMensagens, repoConhecimento, biblioteca, agendador, aprovacoes, barramento, computadores, cofre,
  );
  const motores = new RegistroMotores(config, mcp, repoConhecimento, barramento, db);
  const modelos = new GerenciadorModelos(config, repoBots, repoConhecimento, repoMensagens, barramento);

  // Rotas e ferramentas pegam este mesmo; sem o banco daqui, ele abriria outra conexão.
  obterGerenciadorAplicativos(config, db);

  repoRodadas.encerrarOrfas();
  repoMensagens.expirarAprovacoesPendentes();
  repoMensagens.encerrarNavegacoesAbertas();
  const paraVoce = new ParaVoce(db, repoMensagens, barramento);
  semearBotInicial(config, repoBots, repoMensagens, opcoes);

  const rodadas = new GerenciadorRodadas(
    config,
    repoBots,
    repoMensagens,
    repoRodadas,
    repoConhecimento,
    mcp,
    aprovacoes,
    barramento,
    motores,
    opcoes,
  );
  aprovacoes.configurar({
    revisora: (bot, conversaId, rodadaId) =>
      criarRevisoraParaBot(
        { config, repoBots, repoRodadas, motores, pausas: rodadas.pausas, obterPorta: opcoes.obterPorta },
        bot,
        conversaId,
        rodadaId,
      ),
    instrucoesDaRotina: (rodadaId) => {
      const rotinaId = repoRodadas.buscar(rodadaId)?.rotinaId;
      const rotina = rotinaId ? repoConhecimento.buscarRotina(rotinaId) : null;
      return rotina ? `${rotina.nome}. ${rotina.instrucoes}` : null;
    },
    segredos: () =>
      cofre
        .listar()
        .map((s) => cofre.lerValorInterno(s.id))
        .filter((v): v is string => Boolean(v)),
    quemDecidiu: () => {
      if (opcoes.tipo !== "time") return null;
      const id = quemPede();
      return id ? (opcoes.pessoa(id)?.nome ?? null) : null;
    },
  });
  mcp.definirNascimento((botId) => rodadas.apresentar(botId));
  const iniciativa = new GerenciadorIniciativa(repoBots, rodadas, repoMensagens);
  const ajuda = obterGerenciadorAjuda({ repoBots, repoMensagens, barramento });
  const gravacoes = obterGerenciadorGravacoes({
    db,
    config,
    repoBots,
    repoConhecimento,
    barramento,
    computadores,
    motores,
    rodadas,
  });

  const rotinas = ligarRotinasAoEspaco({
    config, repoBots, repoMensagens, repoRodadas, barramento, rodadas, motores, computadores, agendador,
  });
  const gerenteCanais = new GerenteDeCanais({
    db,
    config,
    barramento,
    ponte: criarPonteDosBots({
      config,
      existeBot: (id) => repoBots.buscar(id) !== null,
      repoMensagens,
      barramento,
      rodadas,
      aprovacoes,
      aoChegarDeCanal: (evento) => agendador.aoReceberMensagemCanal(evento),
    }),
    buscarBot: (id) => repoBots.buscar(id),
    ...leitoresDeArquivo({ config, repoMensagens, biblioteca }),
  });

  const avisos = opcoes.bancoAvisos ? new ServicoDeAvisos(
    { id: opcoes.id, db, barramento, repoBots, repoMensagens, repoRodadas },
    new GuardaDeAvisos(opcoes.bancoAvisos), opcoes.tipo === "time", () => config.endereco ?? undefined,
  ) : undefined;
  const rotas = criarAppHono({
    gerenteCanais,
    avisos,
    config,
    obterPorta: opcoes.obterPorta,
    repoBots,
    repoMensagens,
    repoRodadas,
    repoConhecimento,
    biblioteca,
    cofre,
    modelos,
    agendador,
    gerenteEmail,
    aprovacoes,
    computadores,
    rodadas,
    iniciativa,
    mcp,
    motores,
    barramento,
  });
  const casca = cascaDoEspaco(rotas, repoBots, opcoes);

  let pararAprendizado: (() => void) | undefined;
  const comecar = () => {
    rodadas.definirPorta(opcoes.obterPorta());
    agendador.iniciar(rotinas.servicos);
    gerenteCanais.iniciar();
    iniciativa.reconfigurar();
    pararAprendizado ??= ligarAprendizado({
      config, repoBots, repoMensagens, repoConhecimento, rodadas, motores, barramento, obterPorta: opcoes.obterPorta,
    });
    // Detecta motores sem travar quem está abrindo o espaço.
    if (opcoes.detectarMotores !== false) void motores.detectarTodos();
    rodadas.recuperarRecados();
  };

  let fechando: Promise<void> | null = null;
  const fechar = async (): Promise<void> => {
    avisos?.fechar();
    pararAprendizado?.();
    iniciativa.parar();
    agendador.pararTudo();
    rotinas.parar();
    await gerenteCanais.fechar();
    aprovacoes.cancelarTodas();
    ajuda.cancelarTodas();
    const passosGravando = gravacoes.encerrarTodas();
    rodadas.pararTudo();
    motores.encerrar();
    await passosGravando;
    await computadores.desligarTodos();
    await esperarAssentar(repoBots);
    paraVoce.parar();
    barramento.fecharTodos();
    await fecharGerenciadorAplicativos(config.caminhoBanco);
    db.close();
  };

  return {
    id: opcoes.id,
    config,
    db,
    barramento,
    app: {
      fetch: (pedido, ambiente) => atendendo(ambiente.pessoa?.conta.id ?? null, () => casca.fetch(pedido, ambiente)),
    },
    ws: [
      {
        caminho: /^\/ws$/,
        atender: (ws, _partes, pessoa) => barramento.adicionarCliente(ws, config.versao, pessoa.conta.id),
      },
      ...canaisAoVivoDoComputador({
        computadores,
        repoBots,
        aindaNoEspaco: (contaId) => opcoes.membros().includes(contaId),
      }),
    ],
    leitura,
    mcp,
    repoBots,
    repoMensagens,
    repoRodadas,
    repoConhecimento,
    biblioteca,
    cofre,
    computadores,
    aprovacoes,
    motores,
    rodadas,
    agendador,
    comecar,
    fechar: () => (fechando ??= fechar()),
  };
}

const MB = 1024 * 1024;
/** Quanto cada caminho aceita receber. O processo é um só: sem teto, um pedido enorme derrubaria todos os espaços. */
function tetoDoCorpo(caminho: string): { bytes: number; erro: string } {
  if (caminho === "/api/anexos" || /^\/api\/bots\/[^/]+\/arquivos$/.test(caminho)) {
    return { bytes: 25 * MB, erro: "Este arquivo passa do limite de 25 MB." };
  }
  // O bot manda página e documento inteiros por aqui, e só um processo desta máquina alcança.
  const bytes = caminho.startsWith("/mcp/") ? 32 * MB : caminho === "/api/importar" ? 8 * MB : 2 * MB;
  return { bytes, erro: "Este pedido é grande demais. Mande em partes menores." };
}

const ESCRITA = ["POST", "PUT", "PATCH", "DELETE"];
/** O que um membro muda nas preferências: a aparência dele e o fuso não mexem na segurança do espaço. */
const PREFERENCIAS_DE_MEMBRO: ReadonlySet<string> = new Set(PREFERENCIAS_DA_PESSOA);

/** O que depende de quem pede e vale em volta de todas as rotas do espaço. */
function cascaDoEspaco(rotas: Hono<AmbienteDoEspaco>, repoBots: RepoBots, opcoes: OpcoesEspaco): Hono<AmbienteDoEspaco> {
  const casca = new Hono<AmbienteDoEspaco>();
  const soAdmin = exigirPapel("admin");
  casca.use("*", (c, next) => {
    const { bytes, erro } = tetoDoCorpo(c.req.path);
    return bodyLimit({ maxSize: bytes, onError: () => c.json({ erro }, 413) })(c, next);
  });
  casca.use("/api/cofre/*", soAdmin);
  casca.on(ESCRITA, ["/api/permissoes", "/api/permissoes/*", "/api/conectores", "/api/conectores/*"], soAdmin);

  casca.patch("/api/preferencias", async (c, next) => {
    if (pessoaDe(c)?.papel === "membro") {
      const pedido = (await c.req.raw.clone().json().catch(() => null)) as Partial<Preferencias> | null;
      const atual = repoBots.obterPreferencias() as unknown as Record<string, unknown>;
      const mexeNoEspaco = Object.entries(pedido ?? {}).some(
        ([chave, valor]) => chave in atual && !PREFERENCIAS_DE_MEMBRO.has(chave) && JSON.stringify(valor) !== JSON.stringify(atual[chave]),
      );
      if (mexeNoEspaco) return c.json({ erro: "Só quem administra o espaço pode fazer isso." }, 403);
    }
    await next();
  });

  casca.get("/api/estado", async (c) => {
    const resposta = await rotas.fetch(c.req.raw, c.env);
    const pessoa = pessoaDe(c);
    const espaco = pessoa && opcoes.verComo(pessoa.conta.id);
    if (!resposta.ok || !espaco) return resposta;
    const estado = (await resposta.json()) as EstadoInicial;
    return c.json({ ...estado, espaco, pessoas: opcoes.pessoas() } satisfies EstadoInicial);
  });

  casca.all("*", (c) => rotas.fetch(c.req.raw, c.env));
  return casca;
}
