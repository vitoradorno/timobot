import type { StateCreator } from "zustand";
import type { ItemBiblioteca } from "@comum/tipos";
import { api } from "../api";
import type { EstadoLoja } from "../loja";
import { type Definir, type Ler } from "./apoio";

export interface ExclusaoPendenteItem {
  item: ItemBiblioteca;
  expiraEm: number;
}

type OuvinteItem = (item: ItemBiblioteca) => void;
const ouvintesItem = new Map<string, Set<OuvinteItem>>();
let timerExclusao: number | null = null;

/** Permite ao VisorPagina reagir a atualizações ao vivo de um item (dados ou novas versões). */
export function ouvirItemBiblioteca(itemId: string, fn: OuvinteItem): () => void {
  let conj = ouvintesItem.get(itemId);
  if (!conj) {
    conj = new Set();
    ouvintesItem.set(itemId, conj);
  }
  conj.add(fn);
  return () => {
    conj.delete(fn);
    if (conj.size === 0) ouvintesItem.delete(itemId);
  };
}

function avisarOuvintesItem(item: ItemBiblioteca) {
  const conj = ouvintesItem.get(item.id);
  if (!conj) return;
  for (const fn of conj) {
    try {
      fn(item);
    } catch {
      // erro em ouvinte não deve quebrar a atualização da loja
    }
  }
}

export interface FatiaBiblioteca {
  itensBiblioteca: ItemBiblioteca[];
  htmlLocalPorItem: Record<string, string>;
  exclusaoPendente: ExclusaoPendenteItem | null;

  carregarBiblioteca: (botId?: string) => Promise<void>;
  atualizarItemBiblioteca: (id: string, dados: Partial<ItemBiblioteca>) => Promise<void>;
  excluirItemBiblioteca: (id: string) => Promise<void>;
  excluirItemComDesfazer: (id: string) => void;
  desfazerExclusaoItem: () => void;
  confirmarExclusaoPendente: () => void;
}

export const criarFatiaBiblioteca: StateCreator<EstadoLoja, [], [], FatiaBiblioteca> = (set, get) => ({
  itensBiblioteca: [],
  htmlLocalPorItem: {},
  exclusaoPendente: null,

  carregarBiblioteca: async (botId) => {
    if (get().modoExemplo) return;
    try {
      const itens = await api.biblioteca({ botId });
      const pendenteId = get().exclusaoPendente?.item.id ?? null;
      const filtrados = pendenteId ? itens.filter((i) => i.id !== pendenteId) : itens;
      set((st) => {
        if (!botId) return { itensBiblioteca: filtrados };
        const outros = st.itensBiblioteca.filter((i) => i.botId !== botId);
        return { itensBiblioteca: [...filtrados, ...outros] };
      });
    } catch {
      // ignora erro de rede temporário
    }
  },

  atualizarItemBiblioteca: async (id, dados) => {
    set((st) => ({
      itensBiblioteca: st.itensBiblioteca.map((i) => (i.id === id ? { ...i, ...dados } : i)),
    }));
    if (!get().modoExemplo) {
      try {
        const salvo = await api.atualizarItem(id, dados);
        set((st) => ({
          itensBiblioteca: st.itensBiblioteca.map((i) => (i.id === id ? salvo : i)),
        }));
        avisarOuvintesItem(salvo);
      } catch (e) {
        get().notificar("Não foi possível atualizar", e instanceof Error ? e.message : "Tente novamente.");
      }
    }
  },

  excluirItemBiblioteca: async (id) => {
    set((st) => ({
      itensBiblioteca: st.itensBiblioteca.filter((i) => i.id !== id),
      itemVisorAbertoId: st.itemVisorAbertoId === id ? null : st.itemVisorAbertoId,
    }));
    if (!get().modoExemplo) void api.excluirItem(id).catch(() => {});
  },

  excluirItemComDesfazer: (id) => {
    const anterior = get().exclusaoPendente;
    if (anterior) {
      if (timerExclusao !== null) {
        window.clearTimeout(timerExclusao);
        timerExclusao = null;
      }
      if (!get().modoExemplo) void api.excluirItem(anterior.item.id).catch(() => {});
    }

    const alvo = get().itensBiblioteca.find((i) => i.id === id);
    if (!alvo) return;

    const expiraEm = Date.now() + 6000;
    set((st) => ({
      itensBiblioteca: st.itensBiblioteca.filter((i) => i.id !== id),
      itemVisorAbertoId: st.itemVisorAbertoId === id ? null : st.itemVisorAbertoId,
      exclusaoPendente: { item: alvo, expiraEm },
    }));

    timerExclusao = window.setTimeout(() => {
      timerExclusao = null;
      const pend = get().exclusaoPendente;
      if (!pend || pend.item.id !== alvo.id) return;
      set({ exclusaoPendente: null });
      if (!get().modoExemplo) void api.excluirItem(alvo.id).catch(() => {});
    }, 6000);
  },

  desfazerExclusaoItem: () => {
    if (timerExclusao !== null) {
      window.clearTimeout(timerExclusao);
      timerExclusao = null;
    }
    const pend = get().exclusaoPendente;
    if (!pend) return;
    set((st) => {
      const jaVoltou = st.itensBiblioteca.some((i) => i.id === pend.item.id);
      return {
        exclusaoPendente: null,
        itensBiblioteca: jaVoltou ? st.itensBiblioteca : [pend.item, ...st.itensBiblioteca],
      };
    });
  },

  confirmarExclusaoPendente: () => {
    if (timerExclusao !== null) {
      window.clearTimeout(timerExclusao);
      timerExclusao = null;
    }
    const pend = get().exclusaoPendente;
    if (!pend) return;
    set({ exclusaoPendente: null });
    if (!get().modoExemplo) void api.excluirItem(pend.item.id).catch(() => {});
  },
});

export function receberItem(item: ItemBiblioteca, set: Definir, get: Ler) {
  const s = get();
  if (s.exclusaoPendente?.item.id === item.id) return;
  const existe = s.itensBiblioteca.some((i) => i.id === item.id);
  set({
    itensBiblioteca: existe
      ? s.itensBiblioteca.map((i) => (i.id === item.id ? item : i))
      : [item, ...s.itensBiblioteca],
  });
  avisarOuvintesItem(item);
}

export function tirarItem(id: string, set: Definir, get: Ler) {
  const s = get();
  set({
    itensBiblioteca: s.itensBiblioteca.filter((i) => i.id !== id),
    itemVisorAbertoId: s.itemVisorAbertoId === id ? null : s.itemVisorAbertoId,
  });
}
