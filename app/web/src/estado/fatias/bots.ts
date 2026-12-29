import type { StateCreator } from "zustand";
import type { Bot, Mensagem } from "@comum/tipos";
import { api } from "../api";
import type { EstadoLoja } from "../loja";
import { comNaoLidasNaPrincipal, principalDoBot } from "../../telas/conversa/Abas.logica";
import { botIdDaConversa } from "../botDaConversa";
import { type Definir, type Ler, comEstadoLocal, estaVendo, irParaPrincipal, uid } from "./apoio";

export interface FatiaBots {
  bots: Bot[];
  felizAtePorBot: Record<string, number>;
  nascendoPorBot: Record<string, boolean>;

  pararTarefa: (botId: string) => Promise<void>;
  criarBot: (dados: { nome: string; forma: string; cor: string; resumo?: string }) => Promise<Bot | null>;
  atualizarBot: (botId: string, dados: Partial<Bot>) => Promise<void>;
  excluirBot: (botId: string) => Promise<void>;
  definirPrincipal: (botId: string) => Promise<void>;
  /** Solta um bot na lateral: troca de lugar, de seção e, se estava oculto, volta a aparecer. */
  moverBot: (botId: string, destino: { secaoId: string | null; perto?: { id: string; depois: boolean } }) => Promise<void>;
}

export const criarFatiaBots: StateCreator<EstadoLoja, [], [], FatiaBots> = (set, get) => ({
  bots: [],
  felizAtePorBot: {},
  nascendoPorBot: {},

  pararTarefa: async (botId) => {
    if (get().modoExemplo) return;
    try {
      await api.pararBot(botId);
    } catch (e) {
      get().notificar("A tarefa não parou", e instanceof Error ? e.message : "Tente de novo.");
    }
  },

  criarBot: async (dados) => {
    const s = get();
    if (s.modoExemplo) {
      const novo: Bot = {
        id: uid("bot"),
        nome: dados.nome.trim(),
        forma: dados.forma,
        cor: dados.cor,
        principal: s.bots.length === 0,
        fixado: false,
        oculto: false,
        secaoId: null,
        ordem: s.bots.length,
        resumo: dados.resumo ?? "",
        instrucoes: "",
        regras: [],
        motor: s.preferencias.motorPadrao,
        modelo: s.preferencias.modeloPadrao,
        esforco: s.preferencias.esforcoPadrao,
        voz: { nome: "Brisa", velocidade: 1.0, idioma: "auto" },
        iniciativa: false,
        conectores: [],
        trocaIa: true,
        aprende: true,
        computador: "completo" as const,
        estado: "preparando",
        atividade: null,
        naoLidas: 0,
        rascunho: "",
        ultima: null,
        modeloOrigem: null,
        criadoEm: new Date().toISOString(),
      };
      const conversaAnterior = s.conversaAtivaId;
      const temBotTrabalhando = s.bots.some((b) => b.id === conversaAnterior && b.estado === "trabalhando");

      set((st) => ({
        bots: [...st.bots, novo],
        nascendoPorBot: { ...st.nascendoPorBot, [novo.id]: true },
        mensagensPorConversa: { ...st.mensagensPorConversa, [novo.id]: [] },
        conversaAtivaId: temBotTrabalhando ? st.conversaAtivaId : novo.id,
        modalCriarBot: false,
      }));

      // Animação de nascimento + primeira saudação
      window.setTimeout(() => {
        const saudacao = `Oi, ${get().preferencias.nome}! Eu sou ${novo.nome}. Pra começar, me conta no que você gostaria que eu ajudasse no dia a dia.`;
        const msg: Mensagem = {
          id: uid("m"),
          conversaId: novo.id,
          autor: "bot",
          botId: novo.id,
          tipo: "texto",
          texto: saudacao,
          citacao: null,
          anexos: [],
          pergunta: null,
          aprovacao: null,
          itemId: null,
          evento: null,
          cartao: null,
          pessoa: null,
          canal: null,
          reacao: null,
          rodadaId: null,
          parcial: false,
          criadaEm: new Date().toISOString(),
        };
        const aberto = get().conversaAtivaId === novo.id;
        set((st) => ({
          bots: st.bots.map((b) =>
            b.id === novo.id
              ? {
                  ...b,
                  estado: "parado",
                  naoLidas: aberto ? 0 : 1,
                  ultima: { texto: saudacao, autor: "bot", em: msg.criadaEm },
                }
              : b,
          ),
          nascendoPorBot: { ...st.nascendoPorBot, [novo.id]: false },
          felizAtePorBot: { ...st.felizAtePorBot, [novo.id]: Date.now() + 6000 },
          mensagensPorConversa: { ...st.mensagensPorConversa, [novo.id]: [msg] },
        }));
        if (!aberto) {
          get().notificar(novo.nome, saudacao, novo.id);
        }
      }, 1700);
      return novo;
    }

    try {
      const criado = await api.criarBot(dados);
      set((st) => {
        const jaExiste = st.bots.some((b) => b.id === criado.id);
        return {
          bots: jaExiste ? st.bots : [...st.bots, criado],
          nascendoPorBot: { ...st.nascendoPorBot, [criado.id]: true },
          modalCriarBot: false,
        };
      });
      void get().selecionarConversa(criado.id);
      return criado;
    } catch (e) {
      get().notificar("Erro ao criar bot", e instanceof Error ? e.message : "Tente novamente.");
      return null;
    }
  },

  atualizarBot: async (botId, dados) => {
    set((st) => ({
      bots: st.bots.map((b) => (b.id === botId ? { ...b, ...dados } : b)),
    }));
    if (!get().modoExemplo) {
      try {
        const atualizado = await api.atualizarBot(botId, dados);
        set((st) => ({
          bots: st.bots.map((b) => (b.id === botId ? comEstadoLocal(atualizado, b) : b)),
        }));
      } catch (e) {
        get().notificar("Erro ao salvar bot", e instanceof Error ? e.message : "Tente novamente.");
      }
    }
  },

  excluirBot: async (botId) => {
    const s = get();
    if (s.bots.find((b) => b.id === botId)?.principal) {
      get().notificar("Bot principal", "Substitua o bot principal antes de excluir este bot.");
      return;
    }
    set({
      bots: s.bots.filter((b) => b.id !== botId),
      paginaBotAbertaId: s.paginaBotAbertaId === botId ? null : s.paginaBotAbertaId,
    });
    if (botIdDaConversa(s.conversaAtivaId, s.conversas) === botId) irParaPrincipal(get(), set);
    set((st) => ({ conversas: st.conversas.filter((c) => c.botId !== botId) }));
    if (s.modoExemplo) return;
    try {
      await api.excluirBot(botId);
    } catch (e) {
      get().notificar("Não deu para excluir o bot", e instanceof Error ? e.message : "Tente novamente.");
      void get().sincronizar();
    }
  },

  definirPrincipal: async (botId) => {
    set((st) => ({
      bots: st.bots.map((b) => ({ ...b, principal: b.id === botId })),
      modalSubstituirPrincipal: false,
    }));
    if (!get().modoExemplo) {
      try {
        await api.definirPrincipal(botId);
      } catch (e) {
        get().notificar("Erro ao trocar principal", e instanceof Error ? e.message : "Tente novamente.");
      }
    }
  },

  moverBot: async (botId, destino) => {
    const alvo = get().bots.find((b) => b.id === botId);
    if (!alvo || alvo.principal) return;
    const estavaOculto = alvo.oculto;
    const fila = get()
      .bots.filter((b) => !b.principal && b.id !== botId)
      .sort((a, b) => a.ordem - b.ordem);
    const vizinho = destino.perto ? fila.findIndex((b) => b.id === destino.perto!.id) : -1;
    const posicao = vizinho < 0 ? fila.length : vizinho + (destino.perto!.depois ? 1 : 0);
    fila.splice(posicao, 0, { ...alvo, secaoId: destino.secaoId, oculto: false });
    const novos = new Map(fila.map((b, i) => [b.id, { ordem: i, secaoId: b.secaoId, oculto: b.oculto }]));
    set((st) => ({ bots: st.bots.map((b) => (novos.has(b.id) ? { ...b, ...novos.get(b.id)! } : b)) }));
    if (get().modoExemplo) return;
    try {
      if (estavaOculto) await api.atualizarBot(botId, { oculto: false });
      await api.ordenarBots(fila.map((b, i) => ({ id: b.id, ordem: i, secaoId: b.secaoId })));
    } catch (e) {
      get().notificar("Não deu para mover o bot", e instanceof Error ? e.message : "Tente novamente.");
      void get().sincronizar();
    }
  },
});

export function receberBot(bot: Bot, set: Definir, get: Ler) {
  const s = get();
  const anterior = s.bots.find((b) => b.id === bot.id);
  const terminouBem =
    anterior &&
    (anterior.estado === "trabalhando" || anterior.estado === "preparando") &&
    bot.estado === "parado";
  const vendo = estaVendo(bot.id, s);
  // O total do bot inclui as outras conversas: ver a principal só lê a principal.
  if (vendo && principalDoBot(bot).naoLidas > 0) void api.marcarLida(bot.id).catch(() => {});
  const recebido = comEstadoLocal(vendo ? comNaoLidasNaPrincipal(bot, 0) : bot, anterior);
  const bots = anterior
    ? s.bots.map((b) => (b.id === recebido.id ? recebido : b))
    : [...s.bots, recebido];
  set((st) => ({
    bots,
    felizAtePorBot: terminouBem
      ? { ...st.felizAtePorBot, [bot.id]: Date.now() + 6000 }
      : st.felizAtePorBot,
    nascendoPorBot:
      bot.estado !== "preparando" && st.nascendoPorBot[bot.id]
        ? { ...st.nascendoPorBot, [bot.id]: false }
        : st.nascendoPorBot,
  }));
  if (terminouBem) {
    // O sorriso dura uns segundos e passa; sem isto ele ficaria até a próxima mudança na tela.
    const id = bot.id;
    window.setTimeout(() => {
      if ((get().felizAtePorBot[id] ?? 0) <= Date.now()) {
        set((st) => ({ felizAtePorBot: { ...st.felizAtePorBot, [id]: 0 } }));
      }
    }, 6100);
  }
}

export function tirarBot(id: string, set: Definir, get: Ler) {
  const s = get();
  set({
    bots: s.bots.filter((b) => b.id !== id),
    paginaBotAbertaId: s.paginaBotAbertaId === id ? null : s.paginaBotAbertaId,
  });
  if (botIdDaConversa(s.conversaAtivaId, s.conversas) === id) irParaPrincipal(get(), set);
  set((st) => ({ conversas: st.conversas.filter((c) => c.botId !== id) }));
}
