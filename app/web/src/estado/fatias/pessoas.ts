import type { StateCreator } from "zustand";
import type { PessoaResumo } from "@comum/contas";
import { api } from "../api";
import type { EstadoLoja } from "../loja";

/** Quanto tempo o "está digitando" de um colega vale sem novo aviso. */
export const DURA_DIGITANDO = 5000;
const ENTRE_AVISOS = 2500;

export interface Digitando {
  pessoa: PessoaResumo;
  ate: number;
}

export interface FatiaPessoas {
  /** quem faz parte do espaço: nome, cor e foto, para assinar mensagem e controle do computador */
  pessoas: PessoaResumo[];
  digitandoPorConversa: Record<string, Digitando[]>;
  receberDigitando: (conversaId: string, pessoa: PessoaResumo) => void;
  pararDeDigitar: (conversaId: string, pessoaId: string) => void;
  avisarDigitando: (conversaId: string) => void;
}

const ultimoAviso = new Map<string, number>();

export const criarFatiaPessoas: StateCreator<EstadoLoja, [], [], FatiaPessoas> = (set, get) => ({
  pessoas: [],
  digitandoPorConversa: {},

  receberDigitando: (conversaId, pessoa) => {
    const ate = Date.now() + DURA_DIGITANDO;
    set((st) => ({
      digitandoPorConversa: {
        ...st.digitandoPorConversa,
        // Quem já estava mantém o lugar, para os nomes não trocarem de ordem a cada aviso.
        [conversaId]: (st.digitandoPorConversa[conversaId] ?? []).some((d) => d.pessoa.id === pessoa.id)
          ? st.digitandoPorConversa[conversaId].map((d) => (d.pessoa.id === pessoa.id ? { pessoa, ate } : d))
          : [...(st.digitandoPorConversa[conversaId] ?? []), { pessoa, ate }],
      },
    }));
    window.setTimeout(() => {
      const atual = get().digitandoPorConversa[conversaId]?.find((d) => d.pessoa.id === pessoa.id);
      if (atual && atual.ate <= Date.now()) get().pararDeDigitar(conversaId, pessoa.id);
    }, DURA_DIGITANDO + 50);
  },

  pararDeDigitar: (conversaId, pessoaId) => {
    const lista = get().digitandoPorConversa[conversaId];
    if (!lista?.some((d) => d.pessoa.id === pessoaId)) return;
    set((st) => ({
      digitandoPorConversa: { ...st.digitandoPorConversa, [conversaId]: lista.filter((d) => d.pessoa.id !== pessoaId) },
    }));
  },

  avisarDigitando: (conversaId) => {
    // Sozinho no espaço não há para quem avisar.
    if (get().modoExemplo || get().pessoas.length < 2) return;
    const agora = Date.now();
    if (agora - (ultimoAviso.get(conversaId) ?? 0) < ENTRE_AVISOS) return;
    ultimoAviso.set(conversaId, agora);
    void api.digitando(conversaId).catch(() => {});
  },
});
