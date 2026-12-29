import { botIdDaConversa } from "../botDaConversa";
import type { StateCreator } from "zustand";
import type { ModeloBot } from "@comum/tipos";
import type { EstadoLoja } from "../loja";
import { uid } from "./apoio";

/** As abas que o app abre por nome; a lista inteira está em `telas/ajustes/indice.ts`. */
export type AbaConfiguracoes = "geral" | "conta" | "uso" | "bot" | "permissoes" | "cofre" | (string & {});
export type AbaPainelDireito = "atividade" | "biblioteca";

export interface NotificacaoTela {
  acao?: { rotulo: string; executar: () => void };
  id: string;
  titulo: string;
  texto: string;
  conversaId: string | null;
}

export interface FatiaInterface {
  painelDireitoAberto: boolean;
  larguraPainelDireito: number;
  abaPainelDireito: AbaPainelDireito;
  paginaBotAbertaId: string | null;
  abaPaginaBot: "configuracoes" | "conhecimento";
  itemVisorAbertoId: string | null;
  modalCriarBot: boolean;
  modalCriarGrupo: boolean;
  modalConfiguracoes: AbaConfiguracoes | null;
  modalBusca: boolean;
  modalConectores: boolean;
  modalModelos: boolean;
  modeloParaImportar: ModeloBot | null;
  rotinaAbertaId: string | null;
  modalAtalhos: boolean;
  modalSubstituirPrincipal: boolean;
  menuMovelAberto: boolean;
  /** lista de conversas arquivadas aberta, do bot com este id */
  arquivadasDe: string | null;
  /** Conversa por voz aberta por cima da conversa atual. */
  vozAberta: boolean;
  avisoLateralDispensado: boolean;
  notificacoes: NotificacaoTela[];

  ciclarLateral: () => void;
  definirPainelDireito: (aberto: boolean, aba?: AbaPainelDireito) => void;
  definirLarguraPainel: (largura: number) => void;
  abrirPaginaBot: (botId: string | null, aba?: "configuracoes" | "conhecimento") => void;
  abrirVisorItem: (itemId: string | null) => void;
  notificar: (titulo: string, texto: string, conversaId?: string | null, acao?: NotificacaoTela["acao"]) => void;
  fecharNotificacao: (id: string) => void;
}

export const criarFatiaInterface: StateCreator<EstadoLoja, [], [], FatiaInterface> = (set, get) => ({
  painelDireitoAberto: false,
  larguraPainelDireito: 320,
  abaPainelDireito: "atividade",
  paginaBotAbertaId: null,
  abaPaginaBot: "configuracoes",
  itemVisorAbertoId: null,
  modalCriarBot: false,
  modalCriarGrupo: false,
  modalConfiguracoes: null,
  modalBusca: false,
  modalConectores: false,
  modalModelos: false,
  modeloParaImportar: null,
  rotinaAbertaId: null,
  modalAtalhos: false,
  modalSubstituirPrincipal: false,
  menuMovelAberto: false,
  arquivadasDe: null,
  vozAberta: false,
  avisoLateralDispensado: typeof localStorage !== "undefined" && localStorage.getItem("timobot.avisoLateral") === "1",
  notificacoes: [],

  ciclarLateral: () => {
    const modo = get().preferencias.lateral;
    const proximo = modo === "oculta" ? "trilho" : modo === "trilho" ? "aberta" : "oculta";
    void get().atualizarPreferencias({ lateral: proximo });
  },

  definirPainelDireito: (aberto, aba) => {
    set((st) => ({
      painelDireitoAberto: aberto,
      abaPainelDireito: aba ?? st.abaPainelDireito,
    }));
    const id = botIdDaConversa(get().conversaAtivaId, get().conversas);
    if (aberto && id && !id.startsWith("g_")) {
      void get().carregarAtividade(id);
      void get().carregarBiblioteca(id);
    }
  },

  definirLarguraPainel: (largura) => {
    const segura = Math.max(280, Math.min(440, Math.round(largura)));
    set({ larguraPainelDireito: segura });
  },

  abrirPaginaBot: (botId, aba = "configuracoes") => {
    set({ paginaBotAbertaId: botId, abaPaginaBot: aba, itemVisorAbertoId: null });
    if (botId) {
      void get().carregarConhecimento(botId);
      void get().carregarConectores();
    }
  },

  abrirVisorItem: (itemId) => {
    set({ itemVisorAbertoId: itemId, paginaBotAbertaId: null });
  },

  notificar: (titulo, texto, conversaId = null, acao) => {
    const id = uid("not");
    set((st) => ({
      notificacoes: [...st.notificacoes.slice(-2), { id, titulo, texto, conversaId, acao }],
    }));
    window.setTimeout(() => {
      get().fecharNotificacao(id);
    }, 5500);
  },

  fecharNotificacao: (id) => {
    set((st) => ({ notificacoes: st.notificacoes.filter((n) => n.id !== id) }));
  },
});
