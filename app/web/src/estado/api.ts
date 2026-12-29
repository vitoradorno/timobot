import type {
  AlcancePermissao,
  Anexo,
  Bot,
  Conector,
  EstadoInicial,
  EstadoMotor,
  EventoServidor,
  Grupo,
  Habilidade,
  ItemBiblioteca,
  Memoria,
  Mensagem,
  ModeloBot,
  MotorId,
  Preferencias,
  Referencia,
  RegraPermissao,
  Rodada,
  Rotina,
  Secao,
  Segredo,
} from "@comum/tipos";
import type { AgrupamentoUso, ChaveIa, ProvedorIa, ResumoUsoIa } from "@comum/ia";
import type { AchadoNaBusca } from "@comum/paravoce";
import { base, baseDoEspaco } from "./rota";

/** O que a pessoa responde quando o bot precisa entrar numa conta: os dados, ou "eu mesmo entro". */
export type RespostaDeLogin = { usuario: string; senha: string; guardar: boolean } | { euMesmo: true };

/** Campos do formulário do cofre. `valor` vazio, numa conta que já existe, mantém a senha guardada. */
export interface ContaDoCofre {
  nome: string;
  site: string;
  usuario: string;
  valor: string;
}

export class ErroApi extends Error {
  status: number;
  /** quando dá para tentar de novo, nos erros que mandam esperar */
  voltaEm: string | null;
  /** o cartão como está no servidor, quando a resposta chegou tarde */
  cartao: Mensagem | null;
  constructor(status: number, mensagem: string, voltaEm: string | null = null, cartao: Mensagem | null = null) {
    super(mensagem);
    this.status = status;
    this.voltaEm = voltaEm;
    this.cartao = cartao;
  }
}

/** O pedido nem chegou: o Timobot parou, ou a conexão com ele caiu. */
export const SEM_CONEXAO = "O Timobot não respondeu. Veja se ele está ligado.";

/** Quem responde no lugar do servidor quando o endereço tem `?exemplo`. Undefined: não sabe responder. */
export type Respondedor = (metodo: string, endereco: string, corpo: unknown) => Promise<unknown>;
let respondedor: Respondedor | null = null;
export const usarRespondedor = (r: Respondedor | null) => {
  respondedor = r;
};

/**
 * Muda a cada troca de espaço ou de conta. Resposta que chega depois da troca é de um lugar que não está mais na
 * tela: fica sem dono, em vez de aparecer dentro do espaço errado.
 */
let geracao = 0;
const semDono = <T>() => new Promise<T>(() => {});

/** O servidor disse que não há sessão. Devolve true quando acabou mesmo (e a tela já foi para a entrada). */
let conferirSessao: () => Promise<boolean> = async () => false;
export const aoSuspeitarDaSessao = (f: () => Promise<boolean>) => {
  conferirSessao = f;
};

const ehBinario = (corpo: BodyInit | null | undefined) =>
  corpo instanceof ArrayBuffer || corpo instanceof Uint8Array || corpo instanceof Blob;

function lerVolta(res: Response, corpo: { voltaEm?: unknown } | null): string | null {
  if (typeof corpo?.voltaEm === "string") return corpo.voltaEm;
  const segundos = Number(res.headers.get("Retry-After"));
  return segundos > 0 ? new Date(Date.now() + segundos * 1000).toISOString() : null;
}

async function buscar<T>(endereco: string, init?: RequestInit): Promise<T> {
  if (respondedor) {
    const corpo = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : init?.body;
    return (await respondedor(init?.method ?? "GET", endereco, corpo)) as T;
  }
  const res = await fetch(endereco, {
    ...init,
    headers: {
      ...(init?.body && !ehBinario(init.body) ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  }).catch(() => {
    throw new ErroApi(0, SEM_CONEXAO);
  });
  if (!res.ok) {
    const corpo = (await res.json().catch(() => null)) as { erro?: string; voltaEm?: unknown; mensagem?: Mensagem } | null;
    // Sem texto do servidor, quem respondeu foi algo no meio do caminho (um proxy com o app fora do ar).
    const texto = corpo?.erro ?? (res.status >= 502 ? SEM_CONEXAO : `Não deu certo (erro ${res.status}). Tente de novo.`);
    throw new ErroApi(res.status, texto, lerVolta(res, corpo), corpo?.mensagem ?? null);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Pedido a um espaço. Passa pela conferência de sessão e pela troca de espaço. */
async function pedirEm<T>(raiz: string, caminho: string, init?: RequestInit): Promise<T> {
  const minha = geracao;
  try {
    const resposta = await buscar<T>(`${raiz}/api${caminho}`, init);
    return minha === geracao ? resposta : semDono<T>();
  } catch (erro) {
    if (minha !== geracao) return semDono<T>();
    if (erro instanceof ErroApi && erro.status === 401 && (await conferirSessao())) return semDono<T>();
    throw erro;
  }
}

const pedir = <T>(caminho: string, init?: RequestInit) => pedirEm<T>(base(), caminho, init);

/** Contas, espaços e instalação: o que não é de um espaço só. */
export const pedirCentral = <T>(caminho: string, init?: RequestInit) => pedirEm<T>("", caminho, init);

/** Central sem a conferência de sessão: entrar, sair e perguntar quem está dentro. */
export const pedirCentralAberta = <T>(caminho: string, init?: RequestInit) => buscar<T>(`/api${caminho}`, init);

/** Pedido a um espaço que não é o aberto, como o do time que acabou de nascer nas boas-vindas. */
export const pedirNoEspaco = <T>(espacoId: string, caminho: string, init?: RequestInit) =>
  pedirEm<T>(baseDoEspaco(espacoId), caminho, init);

export const comCorpo = (method: "POST" | "PUT" | "PATCH" | "DELETE", dados: unknown): RequestInit => ({
  method,
  body: JSON.stringify(dados),
});

export interface NovaChaveIa {
  provedor: ProvedorIa;
  nome?: string;
  valor: string;
  endereco?: string;
}

export type MotorNaTela = EstadoMotor;

export const api = {
  conversa: (id: string) => pedir<import("@comum/tipos").Conversa>(`/conversas/${encodeURIComponent(id)}`),
  arquivadas: (botId: string) => pedir<import("@comum/tipos").Conversa[]>(`/bots/${encodeURIComponent(botId)}/conversas?arquivadas=1`),
  criarConversa: (botId: string, corpo: Pick<Mensagem, "texto" | "citacao" | "anexos">) =>
    pedir<{ conversa: import("@comum/tipos").Conversa; mensagem: Mensagem }>(`/bots/${encodeURIComponent(botId)}/conversas`, { method: "POST", body: JSON.stringify(corpo) }),
  alterarConversa: (id: string, corpo: { titulo?: string; fixada?: boolean; arquivada?: boolean }) =>
    pedir<import("@comum/tipos").Conversa>(`/conversas/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(corpo) }),
  apagarConversa: (id: string) => pedir<void>(`/conversas/${encodeURIComponent(id)}`, { method: "DELETE" }),
  estado: () => pedir<EstadoInicial>("/estado"),

  mensagens: (conversaId: string, antes?: string, limite = 60) => {
    const p = new URLSearchParams({ limite: String(limite) });
    if (antes) p.set("antes", antes);
    return pedir<{ mensagens: Mensagem[]; temMais: boolean }>(
      `/conversas/${encodeURIComponent(conversaId)}/mensagens?${p}`,
    );
  },

  mensagensEm: (conversaId: string, mensagemId: string) =>
    pedir<{ mensagens: Mensagem[]; temMais: boolean; temDepois: boolean }>(
      `/conversas/${encodeURIComponent(conversaId)}/mensagens?em=${encodeURIComponent(mensagemId)}&limite=60`,
    ),

  mensagensDepois: (conversaId: string, depoisDe: string) =>
    pedir<{ mensagens: Mensagem[]; temDepois: boolean }>(
      `/conversas/${encodeURIComponent(conversaId)}/mensagens?depois=${encodeURIComponent(depoisDe)}&limite=60`,
    ),

  digitando: (conversaId: string) => pedir<void>(`/conversas/${encodeURIComponent(conversaId)}/digitando`, { method: "POST" }),

  refazer: (conversaId: string) => pedir<void>(`/conversas/${encodeURIComponent(conversaId)}/refazer`, { method: "POST" }),

  enviarMensagem: (
    conversaId: string,
    corpo: { texto: string; citacao?: { mensagemId: string | null; texto: string } | null; anexos?: Anexo[] },
  ) =>
    pedir<Mensagem>(`/conversas/${encodeURIComponent(conversaId)}/mensagens`, {
      method: "POST",
      body: JSON.stringify(corpo),
    }),

  buscarNasConversas: (q: string, conversaId?: string, antes?: string) => {
    const p = new URLSearchParams({ q });
    if (conversaId) p.set("conversa", conversaId);
    if (antes) p.set("antes", antes);
    return pedir<AchadoNaBusca[]>(`/busca/mensagens?${p}`);
  },

  pararConversa: (conversaId: string) =>
    pedir<void>(`/conversas/${encodeURIComponent(conversaId)}/parar`, { method: "POST" }),

  marcarLida: (conversaId: string) =>
    pedir<void>(`/conversas/${encodeURIComponent(conversaId)}/lida`, { method: "POST" }),

  marcarNaoLida: (conversaId: string) =>
    pedir<void>(`/conversas/${encodeURIComponent(conversaId)}/nao-lida`, { method: "POST" }),

  salvarRascunho: (conversaId: string, texto: string) =>
    pedir<void>(`/conversas/${encodeURIComponent(conversaId)}/rascunho`, {
      method: "PUT",
      body: JSON.stringify({ texto }),
    }),

  reagirMensagem: (mensagemId: string, emoji: string | null) =>
    pedir<Mensagem>(`/mensagens/${encodeURIComponent(mensagemId)}/reacao`, {
      method: "POST",
      body: JSON.stringify({ emoji }),
    }),

  responderPergunta: (mensagemId: string, opcoes: string[]) =>
    pedir<Mensagem>(`/mensagens/${encodeURIComponent(mensagemId)}/resposta`, {
      method: "POST",
      body: JSON.stringify({ opcoes }),
    }),

  decidirAprovacao: (mensagemId: string, permitir: boolean, alcance: AlcancePermissao) =>
    pedir<Mensagem>(`/mensagens/${encodeURIComponent(mensagemId)}/decisao`, {
      method: "POST",
      body: JSON.stringify({ permitir, alcance }),
    }),

  responderLogin: (mensagemId: string, resposta: RespostaDeLogin) =>
    pedir<Mensagem>(`/mensagens/${encodeURIComponent(mensagemId)}/login`, {
      method: "POST",
      body: JSON.stringify(resposta),
    }),

  criarBot: (dados: Partial<Bot> & { nome: string; forma: string; cor: string }) =>
    pedir<Bot>("/bots", { method: "POST", body: JSON.stringify(dados) }),

  atualizarBot: (botId: string, dados: Partial<Bot>) =>
    pedir<Bot>(`/bots/${encodeURIComponent(botId)}`, { method: "PATCH", body: JSON.stringify(dados) }),

  excluirBot: (botId: string) =>
    pedir<void>(`/bots/${encodeURIComponent(botId)}`, { method: "DELETE" }),

  pararBot: (botId: string) =>
    pedir<{ parou: boolean }>(`/bots/${encodeURIComponent(botId)}/parar`, { method: "POST" }),

  definirPrincipal: (botId: string) =>
    pedir<void>(`/bots/${encodeURIComponent(botId)}/principal`, { method: "POST" }),

  ordenarBots: (ordem: Array<{ id: string; ordem: number; secaoId: string | null }>) =>
    pedir<void>("/bots/ordem", { method: "PUT", body: JSON.stringify({ ordem }) }),

  atividadeBot: (botId: string) =>
    pedir<{ rotinas: Rotina[]; rodadas: Rodada[]; sugestoes: string[] }>(
      `/bots/${encodeURIComponent(botId)}/atividade`,
    ),

  conhecimentoBot: (botId: string) =>
    pedir<{ memorias: Memoria[]; habilidades: Habilidade[]; referencias: Referencia[] }>(
      `/bots/${encodeURIComponent(botId)}/conhecimento`,
    ),

  criarRotina: (botId: string, dados: { nome: string; instrucoes: string; cron: string; quando: string; ativa?: boolean }) =>
    pedir<Rotina>(`/bots/${encodeURIComponent(botId)}/rotinas`, { method: "POST", body: JSON.stringify(dados) }),

  atualizarRotina: (id: string, dados: Partial<Rotina>) =>
    pedir<Rotina>(`/rotinas/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(dados) }),

  excluirRotina: (id: string) => pedir<void>(`/rotinas/${encodeURIComponent(id)}`, { method: "DELETE" }),

  rodarRotina: (id: string) => pedir<void>(`/rotinas/${encodeURIComponent(id)}/rodar`, { method: "POST" }),

  criarMemoria: (botId: string, texto: string) =>
    pedir<Memoria>(`/bots/${encodeURIComponent(botId)}/memorias`, { method: "POST", body: JSON.stringify({ texto }) }),

  excluirMemoria: (id: string) => pedir<void>(`/memorias/${encodeURIComponent(id)}`, { method: "DELETE" }),

  criarHabilidade: (botId: string, dados: { nome: string; descricao: string; conteudo: string }) =>
    pedir<Habilidade>(`/bots/${encodeURIComponent(botId)}/habilidades`, { method: "POST", body: JSON.stringify(dados) }),

  excluirHabilidade: (id: string) => pedir<void>(`/habilidades/${encodeURIComponent(id)}`, { method: "DELETE" }),

  criarReferencia: (botId: string, dados: { nome: string; tipo: "arquivo" | "link" | "texto"; valor: string }) =>
    pedir<Referencia>(`/bots/${encodeURIComponent(botId)}/referencias`, { method: "POST", body: JSON.stringify(dados) }),

  excluirReferencia: (id: string) => pedir<void>(`/referencias/${encodeURIComponent(id)}`, { method: "DELETE" }),

  criarGrupo: (dados: Pick<Grupo, "nome" | "membros"> & Partial<Pick<Grupo, "modo" | "liderId">>) =>
    pedir<Grupo>("/grupos", { method: "POST", body: JSON.stringify(dados) }),

  atualizarGrupo: (id: string, dados: Partial<Grupo>) =>
    pedir<Grupo>(`/grupos/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(dados) }),

  excluirGrupo: (id: string) => pedir<void>(`/grupos/${encodeURIComponent(id)}`, { method: "DELETE" }),

  criarSecao: (nome: string) => pedir<Secao>("/secoes", { method: "POST", body: JSON.stringify({ nome }) }),

  renomearSecao: (id: string, nome: string) =>
    pedir<Secao>(`/secoes/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ nome }) }),

  excluirSecao: (id: string) => pedir<void>(`/secoes/${encodeURIComponent(id)}`, { method: "DELETE" }),

  biblioteca: (params: { botId?: string; busca?: string; ordem?: string; sentido?: string }) => {
    const p = new URLSearchParams();
    if (params.botId) p.set("botId", params.botId);
    if (params.busca) p.set("busca", params.busca);
    if (params.ordem) p.set("ordem", params.ordem);
    if (params.sentido) p.set("sentido", params.sentido);
    return pedir<ItemBiblioteca[]>(`/biblioteca?${p}`);
  },

  atualizarItem: (id: string, dados: Partial<ItemBiblioteca>) =>
    pedir<ItemBiblioteca>(`/itens/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(dados) }),

  excluirItem: (id: string) => pedir<void>(`/itens/${encodeURIComponent(id)}`, { method: "DELETE" }),

  enviarAnexo: async (arquivo: File): Promise<Anexo> => {
    const buf = await arquivo.arrayBuffer();
    return pedir<Anexo>("/anexos", {
      method: "POST",
      headers: {
        "X-Nome": encodeURIComponent(arquivo.name),
        "Content-Type": arquivo.type || "application/octet-stream",
      },
      body: buf,
    });
  },

  motores: () => pedir<MotorNaTela[]>("/motores"),
  atualizarMotores: () => pedir<MotorNaTela[]>("/motores/atualizar", { method: "POST" }),
  entrarNoMotor: (id: MotorId) => pedir<{ endereco: string } | { feito: true }>(`/motores/${id}/entrar`, { method: "POST" }),
  concluirEntradaNoMotor: (id: MotorId, codigo: string) => pedir<{ feito: true }>(`/motores/${id}/concluir`, comCorpo("POST", { codigo })),
  cancelarEntradaNoMotor: (id: MotorId) => pedir<{ ok: true }>(`/motores/${id}/cancelar`, { method: "POST" }),

  conectores: (atualizar = false) => pedir<Conector[]>(`/conectores${atualizar ? "?atualizar=1" : ""}`),
  criarConector: (dados: Partial<Conector> & { nome: string; endereco: string }) =>
    pedir<Conector>("/conectores", { method: "POST", body: JSON.stringify(dados) }),
  excluirConector: (id: string) => pedir<void>(`/conectores/${encodeURIComponent(id)}`, { method: "DELETE" }),

  permissoes: () => pedir<RegraPermissao[]>("/permissoes"),
  criarPermissao: (dados: Omit<RegraPermissao, "id">) =>
    pedir<RegraPermissao>("/permissoes", { method: "POST", body: JSON.stringify(dados) }),
  perguntarDeNovo: (mensagemId: string) =>
    pedir<{ regra: RegraPermissao; mensagem: Mensagem }>("/permissoes/perguntar-de-novo", {
      method: "POST",
      body: JSON.stringify({ mensagemId }),
    }),
  excluirPermissao: (id: string) => pedir<void>(`/permissoes/${encodeURIComponent(id)}`, { method: "DELETE" }),

  cofre: () => pedir<Segredo[]>("/cofre"),
  criarSegredo: (dados: ContaDoCofre) => pedir<Segredo>("/cofre", { method: "POST", body: JSON.stringify(dados) }),
  atualizarSegredo: (id: string, dados: ContaDoCofre) =>
    pedir<Segredo>(`/cofre/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(dados) }),
  excluirSegredo: (id: string) => pedir<void>(`/cofre/${encodeURIComponent(id)}`, { method: "DELETE" }),

  uso: (dias = 7, por: AgrupamentoUso = "origem") =>
    pedir<ResumoUsoIa>(`/uso?dias=${dias}&por=${por}`),

  modelos: () => pedir<ModeloBot[]>("/modelos"),
  importarModelo: (id: string, opcoes?: { nome?: string }) =>
    pedir<Bot>(`/modelos/${encodeURIComponent(id)}/importar`, { method: "POST", body: JSON.stringify(opcoes ?? {}) }),
  exportarBot: (botId: string) => pedir<ModeloBot>(`/bots/${encodeURIComponent(botId)}/exportar`),
  importarPacote: (modelo: ModeloBot) =>
    pedir<Bot>("/importar", { method: "POST", body: JSON.stringify(modelo) }),

  atualizarPreferencias: (dados: Partial<Preferencias>) =>
    pedir<Preferencias>("/preferencias", { method: "PATCH", body: JSON.stringify(dados) }),

  chaves: () => pedir<ChaveIa[]>("/chaves"),
  criarChave: (dados: NovaChaveIa) => pedir<ChaveIa>("/chaves", comCorpo("POST", dados)),
  excluirChave: (id: string) => pedir<void>(`/chaves/${encodeURIComponent(id)}`, { method: "DELETE" }),

  busca: (q: string) =>
    pedir<{ bots: Bot[]; mensagens: Mensagem[]; itens: ItemBiblioteca[] }>(`/busca?q=${encodeURIComponent(q)}`),
};

type Ouvinte = (ev: EventoServidor) => void;
const ouvintes = new Set<Ouvinte>();

/** Ouve o tempo real do espaço aberto sem abrir outra conexão. Devolve como parar. */
export function aoEvento(ouvinte: Ouvinte): () => void {
  ouvintes.add(ouvinte);
  return () => ouvintes.delete(ouvinte);
}

const conexoes = new Set<() => void>();

/** Antes de trocar de espaço ou de conta: nada do lugar antigo chega mais à tela. */
export function largarEspaco() {
  geracao += 1;
  for (const fechar of [...conexoes]) fechar();
}

export function conectarWebSocket(
  aoReceber: Ouvinte,
  aoEstado?: (online: boolean) => void,
  /** outro espaço que não o aberto; quem ouve é só quem chamou */
  espacoId?: string,
) {
  let ws: WebSocket | null = null;
  let fechado = false;
  let tentativa = 0;
  let temporizador: number | null = null;
  const raiz = espacoId ? baseDoEspaco(espacoId) : base();

  const abrir = () => {
    if (fechado) return;
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    try {
      ws = new WebSocket(`${proto}//${location.host}${raiz}/ws`);
    } catch {
      agendar();
      return;
    }
    ws.onopen = () => {
      tentativa = 0;
      aoEstado?.(true);
    };
    ws.onmessage = (e) => {
      if (fechado) return;
      let ev: EventoServidor;
      try {
        ev = JSON.parse(String(e.data)) as EventoServidor;
      } catch {
        return;
      }
      aoReceber(ev);
      if (!espacoId) for (const ouvinte of ouvintes) ouvinte(ev);
    };
    ws.onclose = () => {
      if (fechado) return;
      aoEstado?.(false);
      agendar();
    };
    ws.onerror = () => {
      ws?.close();
    };
  };

  const agendar = () => {
    if (fechado) return;
    tentativa = Math.min(tentativa + 1, 6);
    // Quem perdeu a sessão com o app fechado para dormir só descobre aqui: a recusa do WebSocket não diz o motivo.
    if (tentativa === 2) void conferirSessao();
    const espera = Math.min(1000 * 2 ** (tentativa - 1), 15000);
    temporizador = window.setTimeout(abrir, espera);
  };

  const fechar = () => {
    fechado = true;
    conexoes.delete(fechar);
    if (temporizador) window.clearTimeout(temporizador);
    ws?.close();
  };
  conexoes.add(fechar);

  if (!respondedor) abrir();
  return fechar;
}
export { pedir as pedirNoEspacoAtual };
