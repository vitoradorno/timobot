import { create } from "zustand";
import type { Canal, ContatoDoCanal, EstadoContatoCanal, TipoCanal } from "@comum/canais";
import { aoEvento, ErroApi, SEM_CONEXAO } from "./api";
import { base } from "./rota";

export interface AdaptadorCanais {
  listar(): Promise<Canal[]>;
  criar(dados: { tipo: TipoCanal; botId: string; nome?: string; codigo?: string }): Promise<Canal>;
  atualizar(id: string, dados: { nome?: string; botId?: string; ativo?: boolean }): Promise<Canal>;
  remover(id: string): Promise<void>;
  contatos(canalId: string): Promise<ContatoDoCanal[]>;
  atualizarContato(contatoId: string, mudanca: { estado?: EstadoContatoCanal; podeAprovar?: boolean }): Promise<ContatoDoCanal>;
}

async function pedirCanal<T>(caminho: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${base()}/api${caminho}`, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  }).catch(() => {
    throw new ErroApi(0, SEM_CONEXAO);
  });

  if (!res.ok) {
    const corpo = (await res.json().catch(() => null)) as { erro?: string } | null;
    const texto = corpo?.erro ?? (res.status >= 502 ? SEM_CONEXAO : `Não deu certo (erro ${res.status}). Tente de novo.`);
    throw new ErroApi(res.status, texto);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const adaptadorPadrao: AdaptadorCanais = {
  listar: () => pedirCanal<Canal[]>("/canais"),
  criar: (dados) => pedirCanal<Canal>("/canais", { method: "POST", body: JSON.stringify(dados) }),
  atualizar: (id, dados) =>
    pedirCanal<Canal>(`/canais/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(dados) }),
  remover: async (id) => {
    await pedirCanal<unknown>(`/canais/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
  contatos: (canalId) => pedirCanal<ContatoDoCanal[]>(`/canais/${encodeURIComponent(canalId)}/contatos`),
  atualizarContato: (contatoId, mudanca) =>
    pedirCanal<ContatoDoCanal>(`/contatos/${encodeURIComponent(contatoId)}`, {
      method: "PATCH",
      body: JSON.stringify(mudanca),
    }),
};

let adaptador: AdaptadorCanais = adaptadorPadrao;

/** Permite substituir a camada HTTP em prévias e testes visuais sem alterar `api.ts`. */
export function definirAdaptadorCanais(novo: AdaptadorCanais | null): void {
  adaptador = novo ?? adaptadorPadrao;
}

export interface EstadoCanais {
  canais: Canal[];
  contatosPorCanal: Record<string, ContatoDoCanal[]>;
  carregando: boolean;
  carregado: boolean;
  erro: string | null;
  semPermissao: boolean;

  carregar: () => Promise<void>;
  carregarContatos: (canalId: string) => Promise<void>;
  criarCanal: (dados: { tipo: TipoCanal; botId: string; nome?: string; codigo?: string }) => Promise<Canal>;
  atualizarCanal: (id: string, dados: { nome?: string; botId?: string; ativo?: boolean }) => Promise<Canal | null>;
  removerCanal: (id: string) => Promise<void>;
  mudarContato: (canalId: string, contatoId: string, mudanca: { estado?: EstadoContatoCanal; podeAprovar?: boolean }) => Promise<void>;
}

export const useCanais = create<EstadoCanais>((set, get) => ({
  canais: [],
  contatosPorCanal: {},
  carregando: false,
  carregado: false,
  erro: null,
  semPermissao: false,

  carregar: async () => {
    set({ carregando: true, erro: null, semPermissao: false });
    try {
      const canais = await adaptador.listar();
      set({ canais, carregando: false, carregado: true, erro: null, semPermissao: false });
      await Promise.all(canais.map((c) => get().carregarContatos(c.id)));
    } catch (erro) {
      const status = erro instanceof ErroApi ? erro.status : 0;
      const msg = erro instanceof Error ? erro.message : SEM_CONEXAO;
      set({
        carregando: false,
        carregado: true,
        semPermissao: status === 403,
        erro: status === 403 ? null : msg,
      });
    }
  },

  carregarContatos: async (canalId) => {
    try {
      const lista = await adaptador.contatos(canalId);
      set((st) => ({
        contatosPorCanal: { ...st.contatosPorCanal, [canalId]: lista },
      }));
    } catch {
      // Mantém última lista conhecida se um canal acabou de ser removido.
    }
  },

  criarCanal: async (dados) => {
    const criado = await adaptador.criar(dados);
    set((st) => ({
      canais: [...st.canais.filter((c) => c.id !== criado.id), criado],
      contatosPorCanal: { ...st.contatosPorCanal, [criado.id]: [] },
    }));
    return criado;
  },

  atualizarCanal: async (id, dados) => {
    const atualizado = await adaptador.atualizar(id, dados);
    set((st) => ({
      canais: st.canais.map((c) => (c.id === id ? atualizado : c)),
    }));
    return atualizado;
  },

  removerCanal: async (id) => {
    await adaptador.remover(id);
    set((st) => {
      const proximo = { ...st.contatosPorCanal };
      delete proximo[id];
      return {
        canais: st.canais.filter((c) => c.id !== id),
        contatosPorCanal: proximo,
      };
    });
  },

  mudarContato: async (canalId, contatoId, mudanca) => {
    const atualizado = await adaptador.atualizarContato(contatoId, mudanca);
    set((st) => {
      const atual = st.contatosPorCanal[canalId] ?? [];
      const novaLista = atual.map((c) => (c.id === contatoId ? atualizado : c));
      const pedidosAbertos = novaLista.filter((c) => c.estado === "pedindo").length;
      const contatosPermitidos = novaLista.filter((c) => c.estado === "permitido").length;
      return {
        contatosPorCanal: { ...st.contatosPorCanal, [canalId]: novaLista },
        canais: st.canais.map((c) => (c.id === canalId ? { ...c, pedidosAbertos, contatosPermitidos } : c)),
      };
    });
  },
}));

/** Escuta eventos `{ tipo: "canais" }` do WebSocket para atualizar QR, status e pedidos ao vivo. */
export function assinarEventosCanais(): () => void {
  return aoEvento((ev) => {
    if (ev.tipo === "canais") {
      void useCanais.getState().carregar();
    }
  });
}
