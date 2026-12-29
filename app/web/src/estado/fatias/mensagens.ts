import { virtual } from "../../telas/conversa/Abas.logica";
import { receberConversa } from "./conversas";
import type { StateCreator } from "zustand";
import type { Anexo, Mensagem } from "@comum/tipos";
import { api } from "../api";
import { pararSimulacao, simularResposta } from "../simulacao";
import type { EstadoLoja } from "../loja";
import { uid } from "./apoio";

const timersRascunho = new Map<string, number>();

function cancelarRascunhoPendente(conversaId: string) {
  const t = timersRascunho.get(conversaId);
  if (t) window.clearTimeout(t);
  timersRascunho.delete(conversaId);
}

/** O balão que aparece antes de o servidor responder. */
function mensagemDaPessoa(conversaId: string, texto: string, citacao: Mensagem["citacao"], anexos: Anexo[]): Mensagem {
  return {
    id: uid("tmp"), conversaId, autor: "voce", botId: null, tipo: "texto", texto, citacao, anexos,
    pergunta: null, aprovacao: null, itemId: null, evento: null, cartao: null, pessoa: null, canal: null,
    reacao: null, rodadaId: null, parcial: false, criadaEm: new Date().toISOString(),
  };
}

export interface FatiaMensagens {
  criando: Record<string, boolean>;
  citacaoAtiva: { mensagemId: string | null; texto: string } | null;
  anexosPendentes: Anexo[];
  sinalFocoCampo: number;

  enviarMensagem: (texto: string, conversaId?: string) => Promise<void>;
  pararConversa: (conversaId: string) => Promise<void>;
  atualizarRascunho: (conversaId: string, texto: string) => void;
  preencherCampo: (texto: string, focar?: boolean) => void;
  definirCitacao: (citacao: { mensagemId: string | null; texto: string } | null) => void;
  adicionarAnexo: (arquivo: File) => Promise<void>;
  removerAnexo: (id: string) => void;
  reagirMensagem: (mensagemId: string, emoji: string | null) => Promise<void>;
}

export const criarFatiaMensagens: StateCreator<EstadoLoja, [], [], FatiaMensagens> = (set, get) => ({
  criando: {},
  citacaoAtiva: null,
  anexosPendentes: [],
  sinalFocoCampo: 0,

  enviarMensagem: async (textoBruto, conversaAlvo) => {
    const s = get();
    const conversaId = conversaAlvo ?? s.conversaAtivaId;
    const texto = textoBruto.trim();
    if (!conversaId || (!texto && s.anexosPendentes.length === 0)) return;

    const extra = s.conversas.find(c => c.id === conversaId);
    const citacao = s.citacaoAtiva;
    const anexos = s.anexosPendentes;

    if (extra && virtual(conversaId)) {
      if (s.criando[conversaId]) {
        set({ enviosFalhos: { ...s.enviosFalhos, [conversaId]: anexos } });
        s.notificar("A primeira mensagem ainda está saindo", "Espere um instante e envie de novo.");
        return;
      }
      // O balão aparece já no rascunho; a conversa só existe quando o servidor responder.
      const comRascunho = (lista: typeof s.conversas, rascunho: string) =>
        lista.map((c) => (c.id === conversaId ? { ...c, rascunho } : c));
      set((st) => ({
        criando: { ...st.criando, [conversaId]: true },
        anexosPendentes: [],
        citacaoAtiva: null,
        conversas: comRascunho(st.conversas, ""),
        mensagensPorConversa: { ...st.mensagensPorConversa, [conversaId]: [mensagemDaPessoa(conversaId, texto, citacao, anexos)] },
      }));
      try {
        const corpo = { texto, citacao, anexos };
        const resposta = s.modoExemplo ? null : await api.criarConversa(extra.botId, corpo);
        const conversa = resposta?.conversa ?? { ...extra, id: uid("c"), titulo: (texto || anexos[0]?.nome || "Conversa").slice(0, 120), rascunho: "" };
        // Um evento ao vivo pode já ter trazido um título melhor ou uma resposta.
        if (!get().conversas.some(c => c.id === conversa.id)) receberConversa(conversa, set, get);
        const aberta = get().conversaAtivaId === conversaId;
        const comVoz = aberta && get().vozAberta;
        set(st => {
          const mensagensPorConversa = { ...st.mensagensPorConversa };
          delete mensagensPorConversa[conversaId];
          mensagensPorConversa[conversa.id] = resposta ? [resposta.mensagem] : [];
          return {
            conversas: st.conversas.filter(c => c.id !== conversaId),
            citacoes: { ...st.citacoes, [conversaId]: null },
            mensagensPorConversa,
          };
        });
        if (!resposta) simularResposta({ ...corpo, conversaId: conversa.id }, set, get);
        if (aberta) void get().selecionarConversa(conversa.id);
        if (comVoz) set({ vozAberta: true });
        if (resposta) {
          const res = await api.mensagens(conversa.id).catch(() => null);
          if (res) set(st => {
            const lista = st.mensagensPorConversa[conversa.id] ?? [];
            const novas = res.mensagens.filter(m => !lista.some(a => a.id === m.id));
            return { mensagensPorConversa: { ...st.mensagensPorConversa, [conversa.id]: [...lista, ...novas].sort((a,b) => a.criadaEm.localeCompare(b.criadaEm)) } };
          });
        }
      } catch (e) {
        // Nada do que a pessoa escreveu se perde: texto, citação e anexos voltam para o rascunho.
        set(st => ({
          conversas: comRascunho(st.conversas, textoBruto),
          mensagensPorConversa: { ...st.mensagensPorConversa, [conversaId]: [] },
          ...(st.conversaAtivaId === conversaId
            ? { anexosPendentes: anexos, citacaoAtiva: citacao }
            : { enviosFalhos: { ...st.enviosFalhos, [conversaId]: anexos }, citacoes: { ...st.citacoes, [conversaId]: citacao } }),
        }));
        get().notificar("Não deu para criar a conversa", e instanceof Error ? e.message : "Confira a conexão e tente de novo.");
      } finally {
        set(st => ({ criando: { ...st.criando, [conversaId]: false } }));
      }
      return;
    }

    // Escrever a partir do meio da história volta para o fim, onde a mensagem vai cair.
    if (s.temDepoisPorConversa[conversaId]) await get().voltarAoFim(conversaId);

    // Limpa rascunho e anexos no mesmo quadro do envio
    cancelarRascunhoPendente(conversaId);
    set((st) => ({
      mensagemAlvo: null,
      citacaoAtiva: null,
      anexosPendentes: [],
      bots: st.bots.map((b) => (b.id === conversaId ? { ...b, rascunho: "" } : b)),
      conversas: st.conversas.map((b) => (b.id === conversaId ? { ...b, rascunho: "" } : b)),
      grupos: st.grupos.map((g) => (g.id === conversaId ? { ...g, rascunho: "" } : g)),
    }));

    if (s.modoExemplo) {
      if (extra?.arquivadaEm) await s.alterarConversa(conversaId, { arquivada: false });
      simularResposta({ conversaId, texto, citacao, anexos }, set, get);
      return;
    }

    const otimista = mensagemDaPessoa(conversaId, texto, citacao, anexos);
    const tempId = otimista.id;
    set((st) => ({
      mensagensPorConversa: {
        ...st.mensagensPorConversa,
        [conversaId]: [...(st.mensagensPorConversa[conversaId] ?? []), otimista],
      },
    }));

    try {
      const salva = await api.enviarMensagem(conversaId, { texto, citacao, anexos });
      set((st) => {
        const atual = st.mensagensPorConversa[conversaId] ?? [];
        const jaChegouWs = atual.some((m) => m.id === salva.id);
        return {
          mensagensPorConversa: {
            ...st.mensagensPorConversa,
            [conversaId]: jaChegouWs
              ? atual.filter((m) => m.id !== tempId)
              : atual.map((m) => (m.id === tempId ? salva : m)),
          },
        };
      });
    } catch (e) {
      set((st) => ({
        mensagensPorConversa: {
          ...st.mensagensPorConversa,
          [conversaId]: (st.mensagensPorConversa[conversaId] ?? []).filter((m) => m.id !== tempId),
        },
        ...(st.conversaAtivaId !== conversaId && {
          citacoes: { ...st.citacoes, [conversaId]: citacao },
          enviosFalhos: { ...st.enviosFalhos, [conversaId]: anexos },
        }),
        citacaoAtiva: st.conversaAtivaId === conversaId ? citacao : st.citacaoAtiva,
        anexosPendentes: st.conversaAtivaId === conversaId ? anexos : st.anexosPendentes,
      }));
      // Nada do que a pessoa escreveu se perde: o texto volta para o campo.
      get().atualizarRascunho(conversaId, texto);
      get().notificar("Não foi possível enviar", e instanceof Error ? e.message : "Erro ao enviar mensagem.");
    }
  },

  pararConversa: async (conversaId) => {
    const s = get();
    if (s.modoExemplo) {
      pararSimulacao(conversaId);
      set((st) => ({
        bots: st.bots.map((b) => (b.id === conversaId ? { ...b, estado: "parado", atividade: null } : b)),
      conversas: st.conversas.map((b) => (b.id === conversaId ? { ...b, estado: "parado", atividade: null } : b)),
      }));
      return;
    }
    try {
      await api.pararConversa(conversaId);
    } catch (e) {
      get().notificar("Erro ao parar", e instanceof Error ? e.message : "Tente novamente.");
    }
  },

  atualizarRascunho: (conversaId, texto) => {
    set((st) => ({
      bots: st.bots.map((b) => (b.id === conversaId ? { ...b, rascunho: texto } : b)),
      conversas: st.conversas.map((b) => (b.id === conversaId ? { ...b, rascunho: texto } : b)),
      grupos: st.grupos.map((g) => (g.id === conversaId ? { ...g, rascunho: texto } : g)),
    }));
    if (get().modoExemplo || virtual(conversaId)) return;
    cancelarRascunhoPendente(conversaId);
    timersRascunho.set(
      conversaId,
      window.setTimeout(() => {
        timersRascunho.delete(conversaId);
        void api.salvarRascunho(conversaId, texto).catch(() => {});
      }, 350),
    );
  },

  preencherCampo: (texto, focar = true) => {
    const id = get().conversaAtivaId;
    if (!id) return;
    get().atualizarRascunho(id, texto);
    if (focar) set((st) => ({ sinalFocoCampo: st.sinalFocoCampo + 1 }));
  },

  definirCitacao: (citacao) => {
    set((st) => ({
      citacaoAtiva: citacao,
      sinalFocoCampo: citacao ? st.sinalFocoCampo + 1 : st.sinalFocoCampo,
    }));
  },

  adicionarAnexo: async (arquivo) => {
    if (get().modoExemplo) {
      const anexo: Anexo = {
        id: uid("anx"),
        nome: arquivo.name,
        mime: arquivo.type || "application/octet-stream",
        tamanho: arquivo.size,
        url: URL.createObjectURL(arquivo),
      };
      set((st) => ({ anexosPendentes: [...st.anexosPendentes, anexo] }));
      return;
    }
    try {
      const anexo = await api.enviarAnexo(arquivo);
      set((st) => ({ anexosPendentes: [...st.anexosPendentes, anexo] }));
    } catch (e) {
      get().notificar("Falha ao anexar", e instanceof Error ? e.message : "Erro ao enviar arquivo.");
    }
  },

  removerAnexo: (id) => {
    set((st) => ({ anexosPendentes: st.anexosPendentes.filter((a) => a.id !== id) }));
  },

  reagirMensagem: async (mensagemId, emoji) => {
    const s = get();
    const atualizarLocal = (emj: string | null) =>
      set((st) => {
        const novo: Record<string, Mensagem[]> = {};
        for (const [cid, lista] of Object.entries(st.mensagensPorConversa)) {
          novo[cid] = lista.map((m) => (m.id === mensagemId ? { ...m, reacao: emj } : m));
        }
        return { mensagensPorConversa: novo };
      });
    atualizarLocal(emoji);
    if (!s.modoExemplo) {
      try {
        await api.reagirMensagem(mensagemId, emoji);
      } catch {
        // mantém silêncio se falhar
      }
    }
  },
});
