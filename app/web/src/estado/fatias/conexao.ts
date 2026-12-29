import { comNaoLidasNaExtra, novaAba, virtual } from "../../telas/conversa/Abas.logica";
import { conversasDeExemplo } from "../simulacao";
import { lerLocal, receberConversa, tirarConversa } from "./conversas";
import { botIdDaConversa } from "../botDaConversa";
import type { StateCreator } from "zustand";
import type { EventoServidor } from "@comum/tipos";
import { api, conectarWebSocket, ErroApi } from "../api";
import { useComputador } from "../computador";
import { criarDadosExemplo } from "../dadosExemplo";
import { aplicarEvento } from "../eventos";
import type { EstadoLoja } from "../loja";
import { aplicarTemaNoDocumento } from "../util";
import { comEstadoLocal } from "./apoio";
import { lembrarUltimaConversa } from "./conversas";
import { conversaDoEndereco, useRota } from "../rota";

let pararWs: (() => void) | null = null;

export interface FatiaConexao {
  carregando: boolean;
  /** O servidor local não respondeu ao abrir; o app fica tentando de novo. */
  semServidor: boolean;
  /** Dados inventados, só para revisar o visual (endereço com ?exemplo). */
  modoExemplo: boolean;
  conectadoWs: boolean;
  versao: string;

  iniciar: () => Promise<void>;
  sincronizar: () => Promise<void>;
  aplicarEvento: (ev: EventoServidor) => void;
}

export const criarFatiaConexao: StateCreator<EstadoLoja, [], [], FatiaConexao> = (set, get) => ({
  carregando: true,
  semServidor: false,
  modoExemplo: false,
  conectadoWs: false,
  versao: "1.0.0",

  iniciar: async () => {
    // Dados de exemplo só quando pedidos no endereço (?exemplo), para revisar o visual sem servidor.
    if (new URLSearchParams(location.search).has("exemplo")) {
      const ex = criarDadosExemplo();
      aplicarTemaNoDocumento(ex.estado.preferencias.tema);
      const conversas = conversasDeExemplo(ex.mensagensPorConversa);
      // Como no servidor: o bot soma as conversas dele, e a principal guarda os próprios números.
      const bots = ex.estado.bots.map((b) => conversas.filter((c) => c.botId === b.id && !c.arquivadaEm)
        .reduce((bot, c) => comNaoLidasNaExtra(bot, 0, c.naoLidas), b));
      set({
        carregando: false,
        modoExemplo: true,
        conectadoWs: true,
        versao: ex.estado.versao,
        bots,
        conversas,
        grupos: ex.estado.grupos,
        secoes: ex.estado.secoes,
        preferencias: ex.estado.preferencias,
        motores: ex.estado.motores,
        pessoas: ex.estado.pessoas,
        digitandoPorConversa: { g_lancamento: [{ pessoa: ex.estado.pessoas[2], ate: Number.MAX_SAFE_INTEGER }] },
        conversaAtivaId: ex.estado.bots[0]?.id ?? null,
        mensagensPorConversa: ex.mensagensPorConversa,
        rotinasPorBot: ex.rotinasPorBot,
        rodadasPorBot: ex.rodadasPorBot,
        memoriasPorBot: ex.memoriasPorBot,
        habilidadesPorBot: ex.habilidadesPorBot,
        referenciasPorBot: ex.referenciasPorBot,
        itensBiblioteca: ex.itensBiblioteca,
        htmlLocalPorItem: ex.htmlPorItem,
        conectores: ex.conectores,
        permissoes: ex.permissoes,
        segredos: ex.segredos,
        modelos: ex.modelos,
        uso: ex.uso,
        divisorNaoLidaPorConversa: { bot_bento: "mb_2" },
      });
      useComputador.setState({ resumos: ex.resumosDoComputador });
      return;
    }

    try {
      const est = await api.estado();
      aplicarTemaNoDocumento(est.preferencias.tema);
      const doEndereco = conversaDoEndereco();
      const pedida = doEndereco ?? lembrarUltimaConversa();
      const dona = pedida && lerLocal("dona." + pedida);
      const nova = pedida && virtual(pedida) ? est.bots.find((b) => novaAba(b.id).id === pedida) : null;
      // Link para conversa que não veio na lista (arquivada ou apagada): quem abre é `selecionarConversa`.
      // A lembrada de outra visita, ao contrário, não vale um aviso: cai na principal do bot em silêncio.
      const alvo =
        (nova ? novaAba(nova.id).id : null) ??
        est.conversas.find(c => c.id === pedida)?.id ??
        (doEndereco?.startsWith("c_") && !virtual(doEndereco) ? doEndereco : null) ??
        est.bots.find(b => b.id === dona)?.id ??
        est.bots.find((b) => b.id === pedida && !b.oculto)?.id ??
        est.grupos.find((g) => g.id === pedida)?.id ??
        est.bots.find((b) => b.principal && !b.oculto)?.id ??
        est.bots.find((b) => !b.oculto)?.id ??
        est.grupos[0]?.id ??
        null;
      if (nova) {
        const aba = novaAba(nova.id);
        est.conversas.push(aba);
        set((st) => ({ mensagensPorConversa: { ...st.mensagensPorConversa, [aba.id]: [] } }));
      }
      set({
        carregando: false,
        semServidor: false,
        modoExemplo: false,
        versao: est.versao,
        bots: est.bots,
        conversas: est.conversas,
        grupos: est.grupos,
        secoes: est.secoes,
        preferencias: est.preferencias,
        motores: est.motores,
        conversaAtivaId: alvo,
        pessoas: est.pessoas,
      });
      const rota = useRota.getState().rota;
      if (alvo && !(rota.tela === "espaco" && rota.dentro === "paravoce")) void get().selecionarConversa(alvo);
      // Os cartões de página dentro da conversa dependem da biblioteca inteira.
      void get().carregarBiblioteca();

      if (pararWs) pararWs();
      let jaConectou = false;
      pararWs = conectarWebSocket(
        (ev) => get().aplicarEvento(ev),
        (online) => {
          set({ conectadoWs: online });
          // Voltou depois de cair: o que aconteceu nesse meio tempo precisa ser buscado de novo.
          if (online && jaConectou) void get().sincronizar();
          if (online) jaConectou = true;
        },
      );
    } catch {
      set({ carregando: false, semServidor: true });
      window.setTimeout(() => {
        if (get().semServidor) void get().iniciar();
      }, 2500);
    }
  },

  sincronizar: async () => {
    if (get().modoExemplo) return;
    try {
      const est = await api.estado();
      const ativa = get().conversaAtivaId;
      set((st) => ({
        versao: est.versao,
        bots: est.bots.map((b) => comEstadoLocal(b, st.bots.find((x) => x.id === b.id))),
        conversas: [...est.conversas.map(c => comEstadoLocal(c, st.conversas.find(a => a.id === c.id))),
          ...st.conversas.filter(c => virtual(c.id) || (c.arquivadaEm && !est.conversas.some(a => a.id === c.id)))],
        grupos: est.grupos.map((g) => comEstadoLocal(g, st.grupos.find((x) => x.id === g.id))),
        secoes: est.secoes,
        preferencias: est.preferencias,
        motores: est.motores,
        pessoas: est.pessoas,
        temDepoisPorConversa: {},
        // As outras conversas são buscadas de novo quando forem abertas. O rascunho não tem de onde ser buscado.
        mensagensPorConversa: ativa
          ? { [ativa]: st.mensagensPorConversa[ativa] ?? [] }
          : {},
      }));
      // A aberta não veio: está arquivada ou foi apagada em outra janela enquanto a conexão estava caída.
      if (ativa?.startsWith("c_") && !virtual(ativa) && !est.conversas.some((c) => c.id === ativa)) {
        try {
          const conversa = await api.conversa(ativa);
          receberConversa(conversa, set, get);
        } catch (e) {
          if (!(e instanceof ErroApi) || e.status !== 404) throw e;
          const dono = lerLocal("dona." + ativa) ?? get().bots.find((b) => b.principal)?.id;
          if (dono) tirarConversa(ativa, dono, set, get);
          return;
        }
      }
      if (ativa && !virtual(ativa)) {
        const res = await api.mensagens(ativa);
        set((st) => ({
          mensagensPorConversa: { ...st.mensagensPorConversa, [ativa]: res.mensagens },
          temMaisPorConversa: { ...st.temMaisPorConversa, [ativa]: res.temMais },
        }));
        const dono = botIdDaConversa(ativa, get().conversas);
        if (get().painelDireitoAberto && dono) void get().carregarAtividade(dono);
      }
      void get().carregarBiblioteca();
    } catch {
      // A próxima reconexão tenta de novo.
    }
  },

  aplicarEvento: (ev) => aplicarEvento(ev, set, get),
});
