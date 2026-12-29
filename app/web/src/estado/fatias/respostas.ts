import type { StateCreator } from "zustand";
import type { AlcancePermissao, Aprovacao, Mensagem } from "@comum/tipos";
import { api, ErroApi, type RespostaDeLogin } from "../api";
import type { EstadoLoja } from "../loja";

function comAprovacao(
  conversas: Record<string, Mensagem[]>,
  mensagemId: string,
  dados: Partial<Aprovacao>,
): Record<string, Mensagem[]> {
  return Object.fromEntries(
    Object.entries(conversas).map(([id, lista]) => [
      id,
      lista.map((m) => (m.id === mensagemId && m.aprovacao ? { ...m, aprovacao: { ...m.aprovacao, ...dados } } : m)),
    ]),
  );
}

export interface FatiaRespostas {
  responderPergunta: (mensagemId: string, opcoes: string[]) => Promise<void>;
  decidirAprovacao: (mensagemId: string, permitir: boolean, alcance?: AlcancePermissao) => Promise<void>;
  /** devolve o que deu errado, para o cartão mostrar no lugar, ou `null` se foi */
  responderLogin: (mensagemId: string, resposta: RespostaDeLogin) => Promise<string | null>;
  /** pede outra versão da última resposta da conversa */
  refazerResposta: (conversaId: string) => Promise<void>;
}

export const criarFatiaRespostas: StateCreator<EstadoLoja, [], [], FatiaRespostas> = (set, get) => ({
  refazerResposta: async (conversaId) => {
    if (get().modoExemplo) {
      get().notificar("Modo de exemplo", "Aqui não há um bot de verdade para refazer a resposta.");
      return;
    }
    try {
      await api.refazer(conversaId);
    } catch (e) {
      get().notificar("Não deu para refazer", e instanceof Error ? e.message : "Tente de novo.");
    }
  },

  responderPergunta: async (mensagemId, opcoes) => {
    const s = get();
    set((st) => {
      const novo: Record<string, Mensagem[]> = {};
      for (const [cid, lista] of Object.entries(st.mensagensPorConversa)) {
        novo[cid] = lista.map((m) =>
          m.id === mensagemId && m.pergunta ? { ...m, pergunta: { ...m.pergunta, respostas: opcoes } } : m,
        );
      }
      return { mensagensPorConversa: novo };
    });
    if (s.modoExemplo) {
      const cid = s.conversaAtivaId;
      if (cid) {
        const msg = (s.mensagensPorConversa[cid] ?? []).find((m) => m.id === mensagemId);
        const rotulos =
          msg?.pergunta?.opcoes
            .filter((o) => opcoes.includes(o.id))
            .map((o) => o.rotulo)
            .join(", ") || opcoes.join(", ");
        void get().enviarMensagem(rotulos, cid);
      }
      return;
    }
    try {
      await api.responderPergunta(mensagemId, opcoes);
    } catch (e) {
      get().notificar("Erro ao responder", e instanceof Error ? e.message : "Tente novamente.");
    }
  },

  decidirAprovacao: async (mensagemId, permitir, alcance = "vez") => {
    const mudar = (dados: Partial<Aprovacao>) =>
      set((st) => ({ mensagensPorConversa: comAprovacao(st.mensagensPorConversa, mensagemId, dados) }));
    mudar({ decisao: permitir ? "permitida" : "negada", alcance: permitir ? alcance : undefined });
    if (get().modoExemplo) return;
    try {
      await api.decidirAprovacao(mensagemId, permitir, alcance);
    } catch (e) {
      const cartao = e instanceof ErroApi ? e.cartao : null;
      // Venceu ou já foi respondido em outra janela: fica como o servidor diz. Senão o bot não soube, e volta a esperar.
      if (cartao) get().aplicarEvento({ tipo: "mensagem", mensagem: cartao });
      else mudar({ decisao: "pendente", alcance: undefined });
      get().notificar(
        cartao ? "Chegou tarde" : "A resposta não chegou ao bot",
        e instanceof Error ? e.message : "Tente de novo.",
      );
    }
  },

  responderLogin: async (mensagemId, resposta) => {
    if (get().modoExemplo) {
      const entrou = "euMesmo" in resposta ? "pessoa" : "conta";
      const atual = Object.values(get().mensagensPorConversa).flat().find((m) => m.id === mensagemId)?.aprovacao?.login;
      set((st) => ({
        mensagensPorConversa: comAprovacao(st.mensagensPorConversa, mensagemId, {
          decisao: "permitida",
          login: atual && { ...atual, resposta: entrou },
        }),
      }));
      return null;
    }
    try {
      get().aplicarEvento({ tipo: "mensagem", mensagem: await api.responderLogin(mensagemId, resposta) });
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "Não deu para enviar. Tente de novo.";
    }
  },
});
