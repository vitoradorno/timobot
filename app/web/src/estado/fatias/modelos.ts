import type { StateCreator } from "zustand";
import type { Bot, Mensagem, ModeloBot, Rotina } from "@comum/tipos";
import { api } from "../api";
import type { EstadoLoja } from "../loja";
import { descreverCron } from "../util";
import { uid } from "./apoio";

export interface FatiaModelos {
  modelos: ModeloBot[];

  carregarModelos: () => Promise<void>;
  importarModelo: (modelo: ModeloBot) => Promise<Bot | null>;
}

export const criarFatiaModelos: StateCreator<EstadoLoja, [], [], FatiaModelos> = (set, get) => ({
  modelos: [],

  carregarModelos: async () => {
    if (get().modoExemplo) return;
    try {
      const modelos = await api.modelos();
      set({ modelos });
    } catch {
      // ignora
    }
  },

  importarModelo: async (modelo) => {
    const s = get();
    if (s.modoExemplo) {
      const id = uid("bot");
      const agoraIso = new Date().toISOString();
      const novo: Bot = {
        id,
        nome: modelo.nome,
        forma: modelo.forma,
        cor: modelo.cor,
        principal: s.bots.length === 0,
        fixado: false,
        oculto: false,
        secaoId: null,
        ordem: s.bots.length,
        resumo: modelo.resumo,
        instrucoes: modelo.instrucoes,
        regras: modelo.regras,
        motor: s.preferencias.motorPadrao,
        modelo: s.preferencias.modeloPadrao,
        esforco: s.preferencias.esforcoPadrao,
        voz: { nome: "Brisa", velocidade: 1.0, idioma: "auto" },
        iniciativa: false,
        conectores: [],
        trocaIa: true,
        aprende: true,
        computador: "completo" as const,
        estado: "parado",
        atividade: null,
        naoLidas: 0,
        rascunho: "",
        ultima: { texto: modelo.saudacao, autor: "bot", em: agoraIso },
        modeloOrigem: modelo.id,
        criadoEm: agoraIso,
      };
      const rotinas: Rotina[] = modelo.rotinas.map((r) => ({
        id: uid("rot"),
        botId: id,
        nome: r.nome,
        instrucoes: r.instrucoes,
        cron: r.cron,
        fuso: s.preferencias.fuso,
        quando: r.quando || descreverCron(r.cron),
        ativa: false,
        proximaEm: null,
        ultimaEm: null,
        ultimoEstado: null,
        gatilho: { tipo: "horario" as const },
        conferencia: null,
        enderecoChamada: null,
        uteis: 0,
        naoUteis: 0,
        pausadaPor: null,
        criadaEm: agoraIso,
      }));
      const msgs: Mensagem[] = [];
      if (rotinas.length > 0) {
        msgs.push({
          id: uid("mev"),
          conversaId: id,
          autor: "sistema",
          botId: id,
          tipo: "evento",
          texto: "Criação de rotinas",
          citacao: null,
          anexos: [],
          pergunta: null,
          aprovacao: null,
          itemId: null,
          evento: {
            icone: "rotina",
            texto: "Criação de rotinas",
            itens: rotinas.map((r) => ({ icone: "rotina", rotulo: r.nome, id: r.id })),
          },
          cartao: null,
          pessoa: null,
          canal: null,
          reacao: null,
          rodadaId: null,
          parcial: false,
          criadaEm: agoraIso,
        });
      }
      msgs.push({
        id: uid("ms"),
        conversaId: id,
        autor: "bot",
        botId: id,
        tipo: "texto",
        texto: modelo.saudacao,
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
        criadaEm: agoraIso,
      });

      set((st) => ({
        bots: [...st.bots, novo],
        rotinasPorBot: { ...st.rotinasPorBot, [id]: rotinas },
        memoriasPorBot: {
          ...st.memoriasPorBot,
          [id]: modelo.memorias.map((texto) => ({
            id: uid("mem"),
            botId: id,
            texto,
            origem: "modelo" as const,
            criadaEm: agoraIso,
          })),
        },
        habilidadesPorBot: {
          ...st.habilidadesPorBot,
          [id]: modelo.habilidades.map((h) => ({
            id: uid("hab"),
            botId: id,
            ...h,
            origem: "modelo" as const,
            criadaEm: agoraIso,
          })),
        },
        mensagensPorConversa: { ...st.mensagensPorConversa, [id]: msgs },
        conversaAtivaId: id,
        modeloParaImportar: null,
        modalModelos: false,
        felizAtePorBot: { ...st.felizAtePorBot, [id]: Date.now() + 6000 },
      }));
      return novo;
    }

    try {
      const criado = s.modelos.some((m) => m.id === modelo.id)
        ? await api.importarModelo(modelo.id)
        : await api.importarPacote(modelo);
      set((st) => ({
        bots: st.bots.some((b) => b.id === criado.id) ? st.bots : [...st.bots, criado],
        modeloParaImportar: null,
        modalModelos: false,
      }));
      void get().selecionarConversa(criado.id);
      return criado;
    } catch (e) {
      get().notificar("Erro ao importar bot", e instanceof Error ? e.message : "Pacote inválido.");
      return null;
    }
  },
});
