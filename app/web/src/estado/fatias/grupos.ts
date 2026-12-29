import type { StateCreator } from "zustand";
import type { Grupo, Secao } from "@comum/tipos";
import { api } from "../api";
import type { EstadoLoja } from "../loja";
import { type Definir, type Ler, comEstadoLocal, estaVendo, irParaPrincipal, uid } from "./apoio";

/** Como os bots do grupo conversam. */
export type ConversaDoGrupo = Pick<Grupo, "modo" | "liderId">;
export type DadosDoGrupo = Partial<Pick<Grupo, "nome" | "membros" | "modo" | "liderId">>;

export interface FatiaGrupos {
  grupos: Grupo[];
  secoes: Secao[];

  /** grupo aberto para edição na janela; null é um grupo novo */
  grupoEmEdicaoId: string | null;
  editarGrupo: (id: string | null) => void;
  /** devolve false quando não salvou, para a janela continuar aberta com o que a pessoa escolheu */
  criarGrupo: (nome: string, membros: string[], conversa?: ConversaDoGrupo) => Promise<boolean>;
  atualizarGrupo: (id: string, dados: DadosDoGrupo) => Promise<boolean>;
  excluirGrupo: (id: string) => Promise<void>;
  criarSecao: (nome: string, botId?: string) => Promise<void>;
  renomearSecao: (id: string, nome: string) => Promise<void>;
  excluirSecao: (id: string) => Promise<void>;
}

export const criarFatiaGrupos: StateCreator<EstadoLoja, [], [], FatiaGrupos> = (set, get) => ({
  grupos: [],
  secoes: [],
  grupoEmEdicaoId: null,

  editarGrupo: (id) => set({ grupoEmEdicaoId: id, modalCriarGrupo: true, modalBusca: false }),

  criarGrupo: async (nome, membros, conversa = { modo: "todos", liderId: null }) => {
    const s = get();
    if (s.modoExemplo) {
      const novo: Grupo = {
        id: uid("g"),
        nome: nome.trim(),
        membros,
        ...conversa,
        fixado: false,
        naoLidas: 0,
        rascunho: "",
        ultima: null,
        criadoEm: new Date().toISOString(),
      };
      set((st) => ({
        grupos: [...st.grupos, novo],
        mensagensPorConversa: { ...st.mensagensPorConversa, [novo.id]: [] },
        conversaAtivaId: novo.id,
        modalCriarGrupo: false,
      }));
      return true;
    }
    try {
      const criado = await api.criarGrupo({ nome: nome.trim(), membros, ...conversa });
      set((st) => ({
        grupos: st.grupos.some((g) => g.id === criado.id) ? st.grupos : [...st.grupos, criado],
        modalCriarGrupo: false,
      }));
      void get().selecionarConversa(criado.id);
      return true;
    } catch (e) {
      get().notificar("Não deu para criar o grupo", e instanceof Error ? e.message : "Tente de novo.");
      return false;
    }
  },

  atualizarGrupo: async (id, dados) => {
    set((st) => ({ grupos: st.grupos.map((g) => (g.id === id ? { ...g, ...dados } : g)) }));
    if (get().modoExemplo) return true;
    try {
      await api.atualizarGrupo(id, dados);
      return true;
    } catch (e) {
      get().notificar("Não deu para salvar o grupo", e instanceof Error ? e.message : "Tente de novo.");
      void get().sincronizar();
      return false;
    }
  },

  excluirGrupo: async (id) => {
    const eraAtivo = get().conversaAtivaId === id;
    set((st) => ({ grupos: st.grupos.filter((g) => g.id !== id) }));
    if (eraAtivo) irParaPrincipal(get(), set);
    if (get().modoExemplo) return;
    try {
      await api.excluirGrupo(id);
    } catch (e) {
      get().notificar("Não deu para excluir o grupo", e instanceof Error ? e.message : "Tente novamente.");
      void get().sincronizar();
    }
  },

  criarSecao: async (nome, botId) => {
    const s = get();
    if (s.modoExemplo) {
      const nova: Secao = { id: uid("sec"), nome: nome.trim(), ordem: s.secoes.length };
      set((st) => ({
        secoes: [...st.secoes, nova],
        bots: botId ? st.bots.map((b) => (b.id === botId ? { ...b, secaoId: nova.id } : b)) : st.bots,
      }));
      return;
    }
    try {
      const nova = await api.criarSecao(nome.trim());
      // O aviso pelo WebSocket pode chegar antes da resposta.
      set((st) => ({ secoes: st.secoes.some((x) => x.id === nova.id) ? st.secoes : [...st.secoes, nova] }));
      if (botId) void get().atualizarBot(botId, { secaoId: nova.id });
    } catch (e) {
      get().notificar("Erro ao criar seção", e instanceof Error ? e.message : "Tente novamente.");
    }
  },

  renomearSecao: async (id, nome) => {
    set((st) => ({ secoes: st.secoes.map((s) => (s.id === id ? { ...s, nome } : s)) }));
    if (get().modoExemplo) return;
    try {
      await api.renomearSecao(id, nome);
    } catch (e) {
      get().notificar("Não deu para renomear a seção", e instanceof Error ? e.message : "Tente novamente.");
      void get().sincronizar();
    }
  },

  excluirSecao: async (id) => {
    set((st) => ({
      secoes: st.secoes.filter((s) => s.id !== id),
      bots: st.bots.map((b) => (b.secaoId === id ? { ...b, secaoId: null } : b)),
    }));
    if (get().modoExemplo) return;
    try {
      await api.excluirSecao(id);
    } catch (e) {
      get().notificar("Não deu para excluir a seção", e instanceof Error ? e.message : "Tente novamente.");
      void get().sincronizar();
    }
  },
});

export function receberGrupo(grupo: Grupo, set: Definir, get: Ler) {
  const s = get();
  const anterior = s.grupos.find((g) => g.id === grupo.id);
  const vendo = estaVendo(grupo.id, s);
  if (vendo && grupo.naoLidas > 0) void api.marcarLida(grupo.id).catch(() => {});
  const recebido = comEstadoLocal(vendo ? { ...grupo, naoLidas: 0 } : grupo, anterior);
  set({
    grupos: anterior ? s.grupos.map((g) => (g.id === recebido.id ? recebido : g)) : [...s.grupos, recebido],
  });
}

export function tirarGrupo(id: string, set: Definir, get: Ler) {
  const s = get();
  set({ grupos: s.grupos.filter((g) => g.id !== id) });
  if (s.conversaAtivaId === id) irParaPrincipal(get(), set);
}
