import type {
  Comeco,
  Conta,
  ContaDaInstalacao,
  Convite,
  ConvitePublico,
  Espaco,
  Inicio,
  LinhaAuditoria,
  Membro,
  Papel,
  SaudeDaInstalacao,
  SessaoAberta,
} from "@comum/contas";
import type { EstadoDaCaixa } from "@comum/computador";
import type { EstadoDasCopias, EstadoDoEndereco } from "@comum/instalacao";
import { PROVEDORES_IA, type ChaveIa } from "@comum/ia";
import type { Bot, EstadoInicial, ModeloBot } from "@comum/tipos";
import { ErroApi, SEM_CONEXAO, usarRespondedor, type MotorNaTela, type NovaChaveIa } from "@/estado/api";
import { criarDadosExemplo, PESSOAS_EXEMPLO } from "@/estado/dadosExemplo";
import { SESSAO_TERMINOU, useConta } from "@/estado/conta";
import { lerRota, useRota } from "@/estado/rota";
import { ligarCanaisDeExemplo } from "@/telas/computador/exemplo/cenasComplemento";

/**
 * Gente, espaços e respostas inventadas para `?exemplo=<nome>`: mostra cada estado das telas de conta sem servidor.
 * As telas não sabem que é exemplo; quem muda é só quem responde aos pedidos.
 */

const agora = Date.now();
const atras = (minutos: number) => new Date(agora - minutos * 60_000).toISOString();
const daqui = (minutos: number) => new Date(agora + minutos * 60_000).toISOString();
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
const HORA = 60;
const DIA = 24 * HORA;

const EU: Conta = {
  id: "c_exemplo",
  nome: "Maria Fernanda de Albuquerque Santos",
  cor: "roxo",
  foto: null,
  email: "maria.fernanda.albuquerque@estudioaurora.com.br",
  administraInstalacao: true,
  suspensa: false,
  criadaEm: atras(60 * DIA),
  vistaEm: atras(0),
};

const espaco = (dados: Partial<Espaco> & { id: string; nome: string }): Espaco => ({
  tipo: "time",
  cor: "turquesa",
  papel: "dono",
  pessoas: 3,
  naoLidas: 0,
  esperando: 0,
  criadoEm: atras(20 * DIA),
  ...dados,
});
const PESSOAL = espaco({ id: "e_pessoal", nome: "Pessoal", tipo: "pessoal", cor: "roxo", pessoas: 1 });
const AURORA = espaco({ id: "e_exemplo", nome: "Estúdio Aurora Comunicação e Eventos Ltda", cor: "laranja", pessoas: 5, naoLidas: 2, esperando: 1 });
const CLINICA = espaco({ id: "e_clinica", nome: "Clínica Vila Nova", cor: "verde", papel: "membro", pessoas: 12, naoLidas: 14 });

const membro = (m: Partial<Membro> & { id: string; nome: string; email: string }): Membro => ({
  cor: "azul",
  foto: null,
  papel: "membro",
  entrouEm: atras(10 * DIA),
  vistaEm: atras(3 * HORA),
  ...m,
});

const MEMBROS: Membro[] = [
  membro({ ...EU, papel: "dono", vistaEm: atras(0) }),
  membro({ ...PESSOAS_EXEMPLO[1], email: "rafael@estudioaurora.com.br", papel: "admin", vistaEm: atras(12) }),
  membro({ ...PESSOAS_EXEMPLO[2], email: "beatriz.albuquerque.dos.santos.financeiro@estudioaurora.com.br", vistaEm: atras(2 * HORA) }),
  membro({ id: "c_4", nome: "Zé", cor: "verde", email: "ze@aurora.com", vistaEm: atras(3 * DIA) }),
  membro({ id: "c_5", nome: "Guilherme Vasconcelos Prado Junior", cor: "rosa", email: "gui.prado@estudioaurora.com.br", vistaEm: null }),
];

const convite = (c: Partial<Convite> & { id: string }): Convite => ({
  espacoId: AURORA.id,
  papel: "membro",
  email: null,
  criadoPor: EU,
  criadoEm: atras(DIA),
  expiraEm: daqui(6 * DIA),
  estado: "aberto",
  usadoPor: null,
  ...c,
});

const CAIXA: EstadoDaCaixa = {
  situacao: "pronta",
  texto: "O computador está pronto.",
  andamento: null,
  passo: null,
  versaoDaImagem: "1.0.0",
  vagas: { usadas: 1, total: 3 },
};

interface Mundo {
  inicio: Inicio;
  convitePublico: ConvitePublico | null;
  membros: Membro[];
  convites: Convite[];
  sessoes: SessaoAberta[];
  caixa: EstadoDaCaixa;
  motores: MotorNaTela[];
  chaves: ChaveIa[];
  modelos: ModeloBot[];
  estado: EstadoInicial;
  /** o que acontece ao tentar entrar */
  aoEntrar: "ok" | "errado" | "espera" | "suspensa" | "sem_conexao" | "nunca";
  auditoria: LinhaAuditoria[];
}

type Cenario = { endereco: string; preparar?: (m: Mundo) => void; agir?: () => Promise<void> };

const deslogado = (m: Mundo) => {
  m.inicio = { ...m.inicio, conta: null, espacos: [], espacoAtual: null, comeco: null };
};
const naEtapa = (etapa: Comeco["etapa"], areas: string[] = []) => (m: Mundo) => {
  m.inicio = { ...m.inicio, espacos: [PESSOAL], espacoAtual: PESSOAL.id, comeco: { etapa, areas } };
  // Só o Timo, como numa instalação que acabou de nascer.
  const timo = m.estado.bots.find((b) => b.principal);
  m.estado = { ...m.estado, bots: timo ? [{ ...timo, nome: "Timo", forma: "bolinha", cor: "preto", rascunho: "" }] : [], grupos: [] };
  m.chaves = [];
};
const juntar =
  (...passos: Array<(m: Mundo) => void>) =>
  (m: Mundo) =>
    passos.forEach((p) => p(m));
const semProgramas = (m: Mundo) => {
  m.motores = m.motores.map((x) => ({ ...x, instalado: false, conectado: false, fonte: null }));
};
const comCaixa = (c: Partial<EstadoDaCaixa>) => (m: Mundo) => {
  m.caixa = { ...CAIXA, ...c };
};
const comConvite = (c: Partial<ConvitePublico>) => (m: Mundo) => {
  m.convitePublico = { ...m.convitePublico!, ...c };
};

/** Escreve num campo como a pessoa escreveria, para o React perceber. */
async function escrever(nome: string, valor: string) {
  for (let i = 0; i < 40 && !document.querySelector(`input[name="${nome}"]`); i++) await espera(50);
  const campo = document.querySelector<HTMLInputElement>(`input[name="${nome}"]`);
  if (!campo) return;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(campo, valor);
  campo.dispatchEvent(new Event("input", { bubbles: true }));
}
const enviar = () => document.querySelector("form")?.requestSubmit();
const tentarEntrar = async () => {
  await escrever("email", EU.email);
  await escrever("senha", "guarda-chuva-azul");
  enviar();
};
const entrarCom = (aoEntrar: Mundo["aoEntrar"]): Cenario => ({
  endereco: "/entrar",
  preparar: (m) => {
    deslogado(m);
    m.aoEntrar = aoEntrar;
  },
  agir: tentarEntrar,
});
const conviteFechado = (estado: Convite["estado"]): Cenario => ({
  endereco: "/convite/exemplo",
  preparar: juntar(deslogado, comConvite({ estado })),
});

const CENARIOS: Record<string, Cenario> = {
  "": { endereco: "" },
  entrar: { endereco: "/entrar", preparar: deslogado },
  "entrar-vazio": { endereco: "/entrar", preparar: deslogado, agir: async () => { await escrever("email", ""); enviar(); } },
  "entrar-enviando": entrarCom("nunca"),
  "entrar-errado": entrarCom("errado"),
  "entrar-espera": entrarCom("espera"),
  "entrar-suspensa": entrarCom("suspensa"),
  "entrar-sem-conexao": entrarCom("sem_conexao"),
  "entrar-sessao": { endereco: "/entrar", preparar: deslogado, agir: async () => useConta.setState({ aviso: SESSAO_TERMINOU }) },
  "entrar-nome-longo": {
    endereco: "/entrar",
    preparar: (m) => {
      deslogado(m);
      m.inicio.instalacao = AURORA.nome;
    },
  },
  convite: { endereco: "/convite/exemplo", preparar: deslogado },
  "convite-tem-conta": { endereco: "/convite/exemplo", preparar: juntar(deslogado, comConvite({ jaTemConta: true, email: EU.email })) },
  "convite-dentro": { endereco: "/convite/exemplo" },
  "convite-outro-email": { endereco: "/convite/exemplo", preparar: comConvite({ email: "rafael.nogueira@estudioaurora.com.br" }) },
  "convite-vencido": conviteFechado("vencido"),
  "convite-usado": conviteFechado("usado"),
  "convite-cancelado": conviteFechado("cancelado"),
  "convite-inexistente": {
    endereco: "/convite/exemplo",
    preparar: (m) => {
      deslogado(m);
      m.convitePublico = null;
    },
  },
  senha: { endereco: "/redefinir/exemplo", preparar: deslogado },
  "senha-vencida": { endereco: "/redefinir/vencido", preparar: deslogado },
  "comeco-conta": {
    endereco: "/comecar",
    preparar: (m) => {
      deslogado(m);
      m.inicio.configurado = false;
    },
  },
  "comeco-codigo": {
    endereco: "/comecar",
    preparar: (m) => {
      deslogado(m);
      m.inicio = { ...m.inicio, configurado: false, precisaCodigo: true };
    },
  },
  "comeco-ia": { endereco: "/comecar", preparar: naEtapa("ia") },
  "comeco-ia-google": {
    endereco: "/comecar",
    preparar: juntar(naEtapa("ia"), (m) => {
      m.motores = m.motores.map((x) => (x.id === "antigravity" ? { ...x, entrar: "google" as const, ajuda: "Entre com o Google para usar o Antigravity." } : x));
    }),
  },
  "comeco-ia-vazia": { endereco: "/comecar", preparar: juntar(naEtapa("ia"), semProgramas) },
  "comeco-bots": { endereco: "/comecar", preparar: naEtapa("bots") },
  "comeco-computador": { endereco: "/comecar", preparar: juntar(naEtapa("computador", ["vendas"]), comCaixa({ situacao: "falta_preparar" })) },
  "comeco-computador-preparando": {
    endereco: "/comecar",
    preparar: juntar(naEtapa("computador", ["vendas"]), comCaixa({ situacao: "preparando", andamento: 0.42, passo: "Planilhas e documentos" })),
  },
  "comeco-computador-pronto": { endereco: "/comecar", preparar: naEtapa("computador", ["vendas"]) },
  "comeco-computador-sem-docker": { endereco: "/comecar", preparar: juntar(naEtapa("computador"), comCaixa({ situacao: "sem_docker" })) },
  "comeco-computador-erro": {
    endereco: "/comecar",
    preparar: juntar(naEtapa("computador"), comCaixa({ situacao: "erro", texto: "Faltou espaço em disco: são precisos 4 GB livres nesta máquina." })),
  },
  "comeco-time": { endereco: "/comecar", preparar: naEtapa("convites") },
  "comeco-convidado": {
    endereco: "/comecar",
    preparar: (m) => {
      naEtapa("bots")(m);
      const aurora = { ...AURORA, papel: "membro" as const };
      m.inicio = { ...m.inicio, conta: { ...EU, administraInstalacao: false }, espacos: [PESSOAL, aurora], espacoAtual: aurora.id };
    },
  },
  "falta-pouco": {
    endereco: `/e/${PESSOAL.id}`,
    preparar: (m) => {
      m.inicio = { ...m.inicio, espacos: [PESSOAL], espacoAtual: PESSOAL.id };
      m.caixa = { ...CAIXA, situacao: "falta_preparar" };
    },
  },
  "licencas-membro": {
    endereco: `/e/${AURORA.id}/c/bot_max`,
    preparar: (m) => {
      const auroraMembro = { ...AURORA, papel: "membro" as const };
      m.inicio = { ...m.inicio, conta: { ...EU, administraInstalacao: false }, espacos: [PESSOAL, auroraMembro], espacoAtual: auroraMembro.id };
    },
  },
};

export function ligarExemplo(nome: string) {
  const cenario = CENARIOS[nome] ?? CENARIOS[""];
  const mundo = criarMundo();
  cenario.preparar?.(mundo);
  ligarCanaisDeExemplo();
  usarRespondedor((metodo, endereco, corpo) => responder(mundo, metodo, endereco, corpo));
  // Na primeira carga vale o endereço do cenário; depois, a pessoa anda sozinha pelo exemplo.
  if (cenario.endereco && location.pathname === "/") {
    history.replaceState(null, "", `${cenario.endereco}${location.search}`);
    useRota.setState({ rota: lerRota(cenario.endereco, location.search) });
  }
  void cenario.agir?.();
}

function criarMundo(): Mundo {
  const dados = criarDadosExemplo();
  return {
    inicio: {
      versao: dados.estado.versao,
      instalacao: "Timobot da Aurora",
      configurado: true,
      precisaCodigo: false,
      conta: EU,
      espacos: [PESSOAL, AURORA, CLINICA],
      espacoAtual: AURORA.id,
      comeco: { etapa: "pronto", areas: ["marketing"] },
    },
    convitePublico: {
      estado: "aberto",
      espaco: { nome: AURORA.nome, cor: AURORA.cor, pessoas: AURORA.pessoas },
      de: PESSOAS_EXEMPLO[1],
      email: null,
      papel: "membro",
      jaTemConta: false,
    },
    membros: MEMBROS,
    convites: [
      convite({ id: "v_1" }),
      convite({ id: "v_2", email: "coordenacao.administrativa@estudioaurora.com.br", papel: "admin", expiraEm: daqui(5 * HORA) }),
      convite({ id: "v_3", estado: "usado", usadoPor: PESSOAS_EXEMPLO[2] }),
    ],
    sessoes: [
      { id: "s_1", aparelho: "Chrome no Windows", tipo: "computador", local: "187.12.x.x", criadaEm: atras(9 * DIA), vistaEm: atras(0), atual: true },
      { id: "s_2", aparelho: "Safari no iPhone", tipo: "celular", local: "177.94.x.x", criadaEm: atras(4 * DIA), vistaEm: atras(50), atual: false },
      { id: "s_3", aparelho: "Firefox no Linux", tipo: "computador", local: "201.6.x.x", criadaEm: atras(30 * DIA), vistaEm: atras(12 * DIA), atual: false },
    ],
    caixa: CAIXA,
    motores: dados.estado.motores
      .filter((m) => m.id !== "simulado")
      .map((m) => (m.id === "antigravity" ? { ...m, nome: "Antigravity", fonte: null, experimental: true, ajuda: "Ainda não tem conta ligada." } : m)),
    chaves: [],
    modelos: MODELOS_DO_COMECO.map((m) => ({ ...dados.modelos[0], ...m })),
    estado: dados.estado,
    aoEntrar: "ok",
    auditoria: historico(),
  };
}

async function responder(m: Mundo, metodo: string, endereco: string, corpo: unknown): Promise<unknown> {
  await espera(120);
  const url = new URL(endereco, "http://exemplo");
  const espacoId = /^\/e\/([^/]+)/.exec(url.pathname)?.[1];
  const partes = url.pathname.replace(/^\/e\/[^/]+/, "").replace(/^\/api\//, "").split("/").map(decodeURIComponent);
  const dados = (corpo ?? {}) as Record<string, unknown>;
  const resposta = espacoId ? doEspaco(m, metodo, partes, dados) : await daCentral(m, metodo, partes, dados);
  if (resposta === undefined) throw new ErroApi(404, "Isto não funciona no exemplo.");
  return resposta;
}

async function daCentral(m: Mundo, metodo: string, [a, b, c, d]: string[], dados: Record<string, unknown>): Promise<unknown> {
  const entrar = () => {
    m.inicio = { ...m.inicio, configurado: true, conta: m.inicio.conta ?? EU, espacos: [PESSOAL, AURORA], espacoAtual: AURORA.id, comeco: { etapa: "pronto", areas: [] } };
    return m.inicio;
  };
  const chave = `${metodo} ${a}`;
  switch (chave) {
    case "GET inicio":
      return m.inicio;
    case "POST entrar":
      await espera(500);
      if (m.aoEntrar === "nunca") return new Promise(() => {});
      if (m.aoEntrar === "errado") throw new ErroApi(401, "E-mail ou senha não conferem.");
      if (m.aoEntrar === "espera") throw new ErroApi(429, "Muitas tentativas.", daqui(5));
      if (m.aoEntrar === "suspensa") throw new ErroApi(403, "Esta conta está suspensa. Fale com quem administra.");
      if (m.aoEntrar === "sem_conexao") throw new ErroApi(0, SEM_CONEXAO);
      return entrar();
    case "POST sair":
      deslogado(m);
      return null;
    case "POST configurar":
      await espera(500);
      naEtapa("ia")(m);
      m.inicio = { ...m.inicio, configurado: true, conta: { ...EU, nome: String(dados.nome), email: String(dados.email) } };
      return m.inicio;
    case "GET convites":
      if (!m.convitePublico) throw new ErroApi(404, "Este convite não existe.");
      return m.convitePublico;
    case "POST convites":
      await espera(500);
      return entrar();
    case "GET redefinir":
      if (b === "vencido") throw new ErroApi(410, "Este link não vale mais.");
      return { nome: EU.nome, email: EU.email };
    case "POST redefinir":
      return entrar();
    case "PATCH conta":
      if (b === "comeco") {
        const comeco: Comeco = { ...(m.inicio.comeco ?? { etapa: "ia", areas: [] }), ...dados };
        m.inicio = { ...m.inicio, comeco };
        return comeco;
      }
      m.inicio = { ...m.inicio, conta: { ...m.inicio.conta!, ...(dados as Partial<Conta>) } };
      return m.inicio.conta;
    case "GET conta":
      return m.sessoes;
    case "DELETE conta":
      if (b === "sessoes") m.sessoes = c ? m.sessoes.filter((s) => s.id !== c) : m.sessoes.filter((s) => s.atual);
      return null;
    case "PUT conta":
      return null;
    case "POST conta":
      if (dados.atual !== "certa") throw new ErroApi(403, "A senha atual não confere.");
      return null;
    case "GET espacos":
      return c === "convites" ? m.convites : m.membros;
    case "POST espacos": {
      if (c === "convites") {
        const novo = convite({ id: `v_${m.convites.length + 1}`, papel: dados.papel as Papel, email: (dados.email as string) ?? null, criadoEm: atras(0), expiraEm: daqui(Number(dados.dias) * DIA) });
        m.convites = [novo, ...m.convites];
        return { ...novo, endereco: `${location.origin}/convite/kV3nQ8sTz1LmYx7RbWc2pD5hJ9fA0gUe` };
      }
      const novo = espaco({ id: "e_novo", nome: String(dados.nome), cor: String(dados.cor), pessoas: 1 });
      m.inicio = { ...m.inicio, espacos: [...m.inicio.espacos, novo] };
      // Um colega já aceitou, para dar para ver a chegada no palco.
      m.membros = MEMBROS.slice(0, 2);
      return novo;
    }
    case "PATCH espacos":
      if (c === "pessoas") m.membros = m.membros.map((p) => (p.id === d ? { ...p, papel: dados.papel as Papel } : p));
      else m.inicio = { ...m.inicio, espacos: m.inicio.espacos.map((e) => (e.id === b ? { ...e, ...(dados as Partial<Espaco>) } : e)) };
      return null;
    case "DELETE espacos":
      if (c === "pessoas") m.membros = m.membros.filter((p) => p.id !== d);
      else if (c === "convites") m.convites = m.convites.map((v) => (v.id === d ? { ...v, estado: "cancelado" } : v));
      else m.inicio = { ...m.inicio, espacos: m.inicio.espacos.filter((e) => e.id !== b), espacoAtual: PESSOAL.id };
      return null;
    case "GET instalacao":
      if (b === "contas") return contas();
      if (b === "auditoria") return m.auditoria;
      if (b === "computador") return m.caixa;
      if (b === "endereco") return ENDERECO;
      if (b === "copias")
        return {
          copias: [
            { arquivo: "timobot-20261228-040000-automatica.tar.gz", criadaEm: atras(8 * HORA), tamanho: 184_000_000, motivo: "automatica", comSenha: false },
            { arquivo: "timobot-20261227-191500-antes-de-atualizar.tar.gz", criadaEm: atras(24 * HORA), tamanho: 179_000_000, motivo: "antes-de-atualizar", comSenha: false },
            { arquivo: "timobot-20261225-110500-manual.tar.gz", criadaEm: atras(3 * DIA), tamanho: 171_000_000, motivo: "manual", comSenha: true },
          ],
          pasta: "~/.timobot/copias",
          erro: null,
        } satisfies EstadoDasCopias;
      return SAUDE;
    case "PATCH instalacao":
      if (!b) m.inicio = { ...m.inicio, instalacao: String(dados.nome) };
      return null;
    case "POST instalacao":
      if (b === "contas") return { endereco: `${location.origin}/redefinir/Qm7xT2vNc8RkZ1pLw4sYd6bHf0gJ3aUe`, expiraEm: daqui(DIA) };
      m.caixa = { ...CAIXA, situacao: "preparando", andamento: 0.04, passo: "Sistema" };
      void preparar(m);
      return m.caixa;
  }
  return undefined;
}

async function preparar(m: Mundo) {
  const passos = ["Sistema", "Área de trabalho", "Navegador", "Planilhas e documentos", "Últimos ajustes"];
  for (let i = 1; i <= 20; i++) {
    await espera(500);
    m.caixa = { ...m.caixa, andamento: i / 20, passo: passos[Math.min(4, Math.floor(i / 4))] };
  }
  m.caixa = CAIXA;
}

function doEspaco(m: Mundo, metodo: string, [a, b, c]: string[], dados: Record<string, unknown>): unknown {
  switch (`${metodo} ${a}`) {
    case "GET estado":
      return m.estado;
    case "POST motores":
      if (c === "entrar") return { endereco: "https://accounts.google.com/" };
      if (c === "cancelar") return { ok: true };
      if (c === "concluir") {
        if (String(dados.codigo).length < 8) throw new ErroApi(400, "Não consegui confirmar a entrada. Confira o código ou entre de novo.");
        m.motores = m.motores.map((x) => (x.id === b ? { ...x, conectado: true, fonte: "conta" } : x));
        return { feito: true };
      }
      return m.motores;
    case "GET motores":
      return m.motores;
    case "GET modelos":
      return m.modelos;
    case "POST modelos": {
      const modelo = m.modelos.find((x) => x.id === b);
      if (!modelo || c !== "importar") return undefined;
      const bot: Bot = { ...m.estado.bots[0], ...modelo, id: `bot_${b}`, principal: false, modeloOrigem: b, estado: "parado", atividade: null } as Bot;
      if (!m.estado.bots.some((x) => x.id === bot.id)) m.estado = { ...m.estado, bots: [...m.estado.bots, bot] };
      return bot;
    }
    case "DELETE bots":
      m.estado = { ...m.estado, bots: m.estado.bots.filter((x) => x.id !== b) };
      return null;
    case "PATCH bots":
      return m.estado.bots[0];
    case "GET chaves":
      return m.chaves;
    case "POST chaves": {
      const { provedor, valor, endereco } = dados as unknown as NovaChaveIa;
      const nova: ChaveIa = {
        id: `k_${m.chaves.length + 1}`,
        provedor,
        nome: PROVEDORES_IA.find((p) => p.id === provedor)?.nome ?? "",
        fim: `…${valor.slice(-4)}`,
        endereco: endereco ?? null,
        modelos: [],
        modeloPadrao: null,
        estado: valor.includes("errada") ? "recusada" : "ok",
        aviso: valor.includes("errada") ? "O provedor recusou esta chave. Confira se ela veio inteira." : null,
        criadaEm: atras(0),
        usadaEm: null,
      };
      m.chaves = [...m.chaves, nova];
      return nova;
    }
    case "DELETE chaves":
      m.chaves = m.chaves.filter((k) => k.id !== b);
      return null;
    case "PATCH preferencias":
      return m.estado.preferencias;
    case "PUT conversas":
      return null;
  }
  return undefined;
}

const ENDERECO: EstadoDoEndereco = {
  fase: "sem",
  modo: "direto",
  dominio: null,
  zona: null,
  registros: [],
  encontrado: [],
  texto: "",
  conferidoEm: null,
  semConfirmacaoDeFora: false,
  endereco: null,
  fixo: false,
  conferencia: { contas: 5, copiaAutomatica: false, ultimaCopia: null },
  temCodigoDoTunel: false,
  porta: 8466,
};

const SAUDE: SaudeDaInstalacao = {
  versao: "1.0.0",
  endereco: "https://bots.estudioaurora.com.br",
  exposto: true,
  ligadoDesde: atras(9 * DIA + 5 * HORA),
  contas: 6,
  espacos: 3,
  dados: 1_840_000_000,
  disco: { livre: 31_000_000_000, total: 80_000_000_000 },
  memoria: { livre: 5_600_000_000, total: 12_000_000_000 },
  copias: { ultimaEm: atras(14 * HORA), automatica: true },
};

const contas = (): ContaDaInstalacao[] =>
  MEMBROS.map((p, i) => ({
    id: p.id,
    nome: p.nome,
    cor: p.cor,
    foto: null,
    email: p.email,
    administraInstalacao: i === 0,
    suspensa: i === 3,
    criadaEm: p.entrouEm,
    vistaEm: p.vistaEm,
    espacos: [{ id: AURORA.id, nome: AURORA.nome, papel: p.papel }],
    sessoes: i === 3 ? 0 : 2,
  }));

function historico(): LinhaAuditoria[] {
  const linha = (i: number, minutos: number, quem: number, texto: string): LinhaAuditoria => ({
    id: `a_${i}`,
    quando: atras(minutos),
    conta: MEMBROS[quem],
    espaco: { id: AURORA.id, nome: AURORA.nome },
    texto,
  });
  return [
    linha(1, 20, 0, "convidou alguém como administrador"),
    linha(2, 3 * HORA, 1, "trocou a chave da OpenRouter"),
    linha(3, 26 * HORA, 0, "suspendeu a conta de Zé"),
    linha(4, 3 * DIA, 2, "entrou no espaço"),
    linha(5, 5 * DIA, 1, "mudou Beatriz Albuquerque dos Santos de administrador para membro"),
  ];
}

/** Os modelos que as sugestões das boas-vindas mais usam, só com o que aparece nelas. */
const MODELOS_DO_COMECO: Array<Pick<ModeloBot, "id" | "nome" | "forma" | "cor" | "resumo">> = [
  { id: "relatorio-ga4-marketing", nome: "Júlia", forma: "bolinha", cor: "roxo", resumo: "Transforma números de campanhas e do site num relatório que dá para entender." },
  { id: "calendario-instagram-conteudo", nome: "Gabi", forma: "trevo", cor: "rosa", resumo: "Monta uma pauta de conteúdo que cabe na sua rotina." },
  { id: "analista-meta-ads", nome: "Duda", forma: "faisca", cor: "rosa", resumo: "Lê as campanhas de Instagram e Facebook e diz o que mudar primeiro." },
  { id: "estrategista-de-criativos", nome: "Lia", forma: "flor", cor: "roxo", resumo: "Escreve roteiros curtos de vídeo e ideias de anúncio." },
  { id: "preparo-de-reuniao-comercial", nome: "Beto", forma: "favo", cor: "laranja", resumo: "Pesquisa o cliente antes da reunião e resume em uma página." },
  { id: "cadencia-whatsapp-comercial", nome: "Rafa", forma: "gota", cor: "azul", resumo: "Retoma contato com quem pediu orçamento e sumiu." },
  { id: "proposta-de-site", nome: "Tati", forma: "casinha", cor: "verde", resumo: "Transforma a conversa com o cliente numa proposta pronta." },
  { id: "financeiro-e-cobrancas", nome: "Breno", forma: "caixa", cor: "verde", resumo: "Organiza recebimentos e escreve cobranças com educação." },
  { id: "controle-de-assinaturas", nome: "Otávio", forma: "feijao", cor: "verde", resumo: "Avisa antes de cada assinatura renovar." },
  { id: "suporte-e-chamados", nome: "Gui", forma: "feijao", cor: "turquesa", resumo: "Junta os pedidos que chegam de clientes e mostra o que é urgente." },
  { id: "triagem-de-email", nome: "Bia", forma: "nuvem", cor: "azul", resumo: "Separa os e-mails que pedem resposta hoje." },
  { id: "resumo-de-reunioes", nome: "Zeca", forma: "caixa", cor: "ambar", resumo: "Transforma anotações bagunçadas em decisões e próximos passos." },
  { id: "chefe-de-pauta", nome: "Chico", forma: "estrela", cor: "laranja", resumo: "Diz o que merece a sua atenção hoje, e só isso." },
];
