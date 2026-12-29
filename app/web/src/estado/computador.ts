import { create } from "zustand";
import type { EstadoDaCaixa, Gravacao } from "@comum/computador";
import type { EventoServidor, ResumoComputador } from "@comum/tipos";
import { aoEvento, comCorpo, pedirCentral, pedirNoEspaco } from "@/estado/api";
import { base } from "@/estado/rota";
import { useLoja } from "@/estado/loja";

export type EventoEntradaComputador =
  | {
      tipo: "mouse";
      acao: "mover" | "apertar" | "soltar";
      x: number;
      y: number;
      botao?: "left" | "right" | "middle";
      cliques?: number;
    }
  | { tipo: "rolagem"; x: number; y: number; dx: number; dy: number }
  | { tipo: "tecla"; acao: "apertar" | "soltar"; tecla: string }
  | { tipo: "texto"; texto: string }
  | { tipo: "ir"; endereco: string }
  | { tipo: "voltar" }
  | { tipo: "avancar" }
  | { tipo: "recarregar" };

export type AbaDoComputador = "tela" | "terminal" | "arquivos";

/** Onde o bot mexeu por último na tela dele; x e y de 0 a 1. */
export interface PonteiroDoBot {
  x: number;
  y: number;
  acao: Extract<EventoServidor, { tipo: "ponteiro" }>["acao"];
  /** muda a cada evento: dois cliques no mesmo lugar são dois toques */
  vez: number;
}

/** Pedaço da janela de onde o computador nasce ao abrir. */
export type Origem = Pick<DOMRect, "left" | "top" | "width" | "height">;

export interface LojaComputadorEstado {
  resumos: Record<string, ResumoComputador>;
  visorAbertoId: string | null;
  origem: Origem | null;
  aba: AbaDoComputador;
  telaCheia: boolean;
  /** quanto a conversa ocupa com o computador ao lado */
  larguraDaConversa: number;
  ponteiros: Record<string, PonteiroDoBot>;
  /** situação do computador completo nesta máquina; null enquanto ninguém perguntou */
  caixa: EstadoDaCaixa | null;
  gravacoes: Record<string, Gravacao | null>;

  receber: (resumo: ResumoComputador) => void;
  receberEvento: (ev: EventoServidor) => void;
  carregar: (botId: string) => Promise<ResumoComputador | null>;
  carregarCaixa: () => Promise<void>;
  abrirVisor: (botId: string, opcoes?: { origem?: Origem | null; aba?: AbaDoComputador }) => void;
  fecharVisor: () => void;
  mudarAba: (aba: AbaDoComputador) => void;
  mudarTelaCheia: (cheia: boolean) => void;
  mudarLarguraDaConversa: (largura: number, guardar?: boolean) => void;
  receberGravacao: (botId: string, gravacao: Gravacao | null) => void;
  ligar: (botId: string) => Promise<ResumoComputador | null>;
  desligar: (botId: string) => Promise<void>;
  assumir: (botId: string) => Promise<ResumoComputador | null>;
  soltar: (botId: string) => Promise<ResumoComputador | null>;
  enviarEntrada: (botId: string, eventos: EventoEntradaComputador | EventoEntradaComputador[]) => void;
}

const INTERVALO_MOVIMENTO_MS = 50;

interface FilaBot {
  pendentes: EventoEntradaComputador[];
  movimento: EventoEntradaComputador | null;
  enviando: boolean;
  ultimoMovimentoEm: number;
  timer: number | null;
}

const filas = new Map<string, FilaBot>();

function obterFila(botId: string): FilaBot {
  let f = filas.get(botId);
  if (!f) {
    f = {
      pendentes: [],
      movimento: null,
      enviando: false,
      ultimoMovimentoEm: 0,
      timer: null,
    };
    filas.set(botId, f);
  }
  return f;
}

function limparFila(botId: string): void {
  const f = filas.get(botId);
  if (!f) return;
  f.pendentes = [];
  f.movimento = null;
  if (f.timer !== null) {
    window.clearTimeout(f.timer);
    f.timer = null;
  }
}

/** Pedido ao espaço aberto, com a mesma conferência de sessão do resto do app. */
export function pedirAoEspaco<T>(caminho: string, init?: RequestInit): Promise<T> {
  const espacoId = decodeURIComponent(base().slice("/e/".length));
  return espacoId ? pedirNoEspaco<T>(espacoId, caminho, init) : pedirCentral<T>(caminho, init);
}

const doBot = (botId: string, resto: string) => `/bots/${encodeURIComponent(botId)}/computador${resto}`;

export const LARGURA_PADRAO_DA_CONVERSA = 420;
const CHAVE_LARGURA = "timobot.computador.conversa";

function larguraGuardada(): number {
  try {
    const n = Number(localStorage.getItem(CHAVE_LARGURA));
    return n > 0 ? n : LARGURA_PADRAO_DA_CONVERSA;
  } catch {
    return LARGURA_PADRAO_DA_CONVERSA;
  }
}

function drenarFila(botId: string): void {
  const f = obterFila(botId);
  if (f.enviando) return;

  const agora = Date.now();
  const lote: EventoEntradaComputador[] = [];

  if (f.pendentes.length > 0) {
    lote.push(...f.pendentes.splice(0));
    if (f.movimento && agora - f.ultimoMovimentoEm >= INTERVALO_MOVIMENTO_MS) {
      lote.push(f.movimento);
      f.movimento = null;
      f.ultimoMovimentoEm = agora;
    }
  } else if (f.movimento) {
    const espera = INTERVALO_MOVIMENTO_MS - (agora - f.ultimoMovimentoEm);
    if (espera > 0) {
      if (f.timer === null) {
        f.timer = window.setTimeout(() => {
          f.timer = null;
          drenarFila(botId);
        }, espera);
      }
      return;
    }
    lote.push(f.movimento);
    f.movimento = null;
    f.ultimoMovimentoEm = agora;
  }

  if (lote.length === 0) return;

  f.enviando = true;
  void pedirAoEspaco<void>(doBot(botId, "/entrada"), comCorpo("POST", lote))
    .catch(() => {
      // Erros transitórios de entrada não travam os próximos eventos.
    })
    .finally(() => {
      f.enviando = false;
      if (f.pendentes.length > 0 || f.movimento) {
        drenarFila(botId);
      }
    });
}

export function resumoPadraoComputador(botId: string): ResumoComputador {
  return {
    botId,
    tipo: "navegador",
    estado: "repouso",
    gravando: false,
    controle: "bot",
    titulo: "",
    endereco: "",
    erro: null,
    atualizadoEm: "",
  };
}

export const useComputador = create<LojaComputadorEstado>((set, get) => ({
  resumos: {},
  visorAbertoId: null,
  origem: null,
  aba: "tela",
  telaCheia: false,
  larguraDaConversa: larguraGuardada(),
  ponteiros: {},
  caixa: null,
  gravacoes: {},

  receber: (resumo) => {
    set((st) => ({
      resumos: { ...st.resumos, [resumo.botId]: resumo },
    }));
  },

  receberEvento: (ev) => {
    if (ev.tipo === "ponteiro") {
      const { botId, x, y, acao } = ev;
      set((st) => ({
        ponteiros: { ...st.ponteiros, [botId]: { x, y, acao, vez: (st.ponteiros[botId]?.vez ?? 0) + 1 } },
      }));
    } else if (ev.tipo === "gravacao") {
      void pedirAoEspaco<Gravacao>(`/gravacoes/${encodeURIComponent(ev.id)}`)
        .then((g) => get().receberGravacao(g.botId, g))
        .catch(() => {
          // Descartada por outra janela: quem estiver olhando descobre ao pedir de novo.
        });
    } else if (ev.tipo === "caixa" && get().caixa) {
      void get().carregarCaixa();
    }
  },

  carregar: async (botId) => {
    try {
      const resumo = await pedirAoEspaco<ResumoComputador>(doBot(botId, ""));
      get().receber(resumo);
      return resumo;
    } catch {
      return null;
    }
  },

  carregarCaixa: async () => {
    try {
      set({ caixa: await pedirAoEspaco<EstadoDaCaixa>("/computador") });
    } catch {
      // Sem resposta, a tela segue com o que o resumo do bot já diz.
    }
  },

  abrirVisor: (botId, { origem = null, aba = "tela" } = {}) => {
    set({ visorAbertoId: botId, origem, aba });
  },

  fecharVisor: () => {
    set({ visorAbertoId: null, telaCheia: false });
  },

  mudarAba: (aba) => set({ aba }),
  mudarTelaCheia: (telaCheia) => set({ telaCheia }),

  mudarLarguraDaConversa: (largura, guardar = true) => {
    set({ larguraDaConversa: largura });
    if (!guardar) return;
    try {
      localStorage.setItem(CHAVE_LARGURA, String(Math.round(largura)));
    } catch {
      // Janela anônima: vale só até fechar.
    }
  },

  receberGravacao: (botId, gravacao) => {
    set((st) => ({ gravacoes: { ...st.gravacoes, [botId]: gravacao } }));
  },

  ligar: async (botId) => {
    const atual = get().resumos[botId] ?? resumoPadraoComputador(botId);
    if (atual.estado === "repouso" || atual.estado === "erro") {
      get().receber({ ...atual, estado: "iniciando", erro: null });
    }
    try {
      const resumo = await pedirAoEspaco<ResumoComputador>(doBot(botId, "/ligar"), { method: "POST" });
      get().receber(resumo);
      return resumo;
    } catch (erro) {
      const falha: ResumoComputador = {
        ...atual,
        estado: "erro",
        controle: "bot",
        erro: erro instanceof Error ? erro.message : "O computador não ligou. Tente de novo.",
        atualizadoEm: new Date().toISOString(),
      };
      get().receber(falha);
      return falha;
    }
  },

  desligar: async (botId) => {
    limparFila(botId);
    try {
      const res = await pedirAoEspaco<{ ok: boolean; computador?: ResumoComputador }>(doBot(botId, "/desligar"), {
        method: "POST",
      });
      const atual = get().resumos[botId] ?? resumoPadraoComputador(botId);
      get().receber(
        res?.computador ?? {
          ...atual,
          estado: "repouso",
          controle: "bot",
          noControle: null,
          gravando: false,
          erro: null,
          atualizadoEm: new Date().toISOString(),
        },
      );
    } catch {
      // Mantém estado atual caso a chamada falhe.
    }
  },

  assumir: (botId) => trocarControle(botId, "voce", get().receber),

  soltar: (botId) => {
    limparFila(botId);
    return trocarControle(botId, "bot", get().receber);
  },

  enviarEntrada: (botId, eventos) => {
    const lista = Array.isArray(eventos) ? eventos : [eventos];
    if (lista.length === 0) return;

    const f = obterFila(botId);
    for (const ev of lista) {
      if (ev.tipo === "mouse" && ev.acao === "mover") {
        f.movimento = ev;
      } else {
        if (f.movimento) {
          f.pendentes.push(f.movimento);
          f.movimento = null;
          f.ultimoMovimentoEm = Date.now();
        }
        f.pendentes.push(ev);
      }
    }
    drenarFila(botId);
  },
}));

async function trocarControle(
  botId: string,
  quem: ResumoComputador["controle"],
  receber: LojaComputadorEstado["receber"],
): Promise<ResumoComputador | null> {
  try {
    // `assumir` é como o servidor da 0.2 lê o mesmo pedido.
    const resumo = await pedirAoEspaco<ResumoComputador>(
      doBot(botId, "/controle"),
      comCorpo("POST", { quem, assumir: quem === "voce" }),
    );
    receber(resumo);
    return resumo;
  } catch (e) {
    const { notificar } = useLoja.getState();
    if (quem === "voce") notificar("Você não assumiu o controle", e instanceof Error ? e.message : "Tente de novo.");
    else notificar("O controle não voltou para o bot", e instanceof Error ? e.message : "Tente devolver de novo.");
    return null;
  }
}

aoEvento((ev) => useComputador.getState().receberEvento(ev));
