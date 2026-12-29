import { comNaoLidasNaExtra, comNaoLidasNaPrincipal, novaAba, principalDoBot, virtual, ultimaDoBot } from "../../telas/conversa/Abas.logica";
import { base } from "../rota";
import { comEstadoLocal, estaVendo } from "./apoio";
import type { StateCreator } from "zustand";
import type { Bot, Conversa, Mensagem } from "@comum/tipos";
import { api, ErroApi } from "../api";
import type { EstadoLoja } from "../loja";
import { JANELA_SOLO } from "../util";
import { type Definir, type Ler } from "./apoio";

/** Cresce a cada pedido de mostrar uma mensagem, para a tela saber que é um pedido novo. */
let pedidosDeMensagem = 0;
/** Conversas com o trecho de uma mensagem a caminho: o fim da lista não pode passar por cima dele. */
const buscandoAlvo = new Set<string>();

const CHAVE_ULTIMA_CONVERSA = "timobot.ultimaConversa";

export function lembrarUltimaConversa(): string | null {
  try {
    return localStorage.getItem(CHAVE_ULTIMA_CONVERSA);
  } catch {
    return null;
  }
}

function guardarUltimaConversa(id: string) {
  if (JANELA_SOLO) return;
  try {
    localStorage.setItem(CHAVE_ULTIMA_CONVERSA, id);
  } catch {
    // Navegador sem armazenamento: só não lembra a última conversa.
  }
}

export interface FatiaConversas {
  /** bot, conversa extra ("c_") ou grupo ("g_"); de quem é a conversa, quem diz é `botDaConversa.ts` */
  conversaAtivaId: string | null;
  /** conversas extras abertas, de todos os bots; as arquivadas são buscadas quando a pessoa pede */
  conversas: Conversa[];
  mensagensPorConversa: Record<string, Mensagem[]>;
  temMaisPorConversa: Record<string, boolean>;
  carregandoMensagens: Record<string, boolean>;
  divisorNaoLidaPorConversa: Record<string, string | null>;
  /** a conversa foi aberta no meio e ainda há mensagens depois do que está na tela */
  temDepoisPorConversa: Record<string, boolean>;
  /** mensagem que a tela precisa mostrar e destacar; `vez` muda a cada pedido, para repetir o destaque */
  mensagemAlvo: { conversaId: string; mensagemId: string; vez: number } | null;

  novaConversa: (botId: string) => void;
  /** tira a aba de uma conversa que não chegou a começar */
  descartarRascunho: (conversaId: string) => void;
  abrirBot: (botId: string) => void;
  alterarConversa: (id: string, mudanca: Parameters<typeof api.alterarConversa>[1]) => Promise<boolean>;
  apagarConversa: (id: string) => Promise<void>;
  carregarArquivadas: (botId: string) => Promise<void>;
  citacoes: Record<string, EstadoLoja["citacaoAtiva"]>;
  enviosFalhos: Record<string, EstadoLoja["anexosPendentes"]>;
  selecionarConversa: (conversaId: string) => Promise<void>;
  /** abre a conversa numa mensagem, mesmo que ela esteja lá atrás */
  abrirMensagem: (conversaId: string, mensagemId: string) => Promise<void>;
  carregarMaisMensagens: (conversaId: string) => Promise<void>;
  carregarDepois: (conversaId: string) => Promise<void>;
  /** larga o trecho do meio e volta para as mensagens mais novas */
  voltarAoFim: (conversaId: string) => Promise<void>;
  marcarNaoLida: (conversaId: string) => Promise<void>;
  marcarLida: (conversaId: string) => Promise<void>;
}

export const criarFatiaConversas: StateCreator<EstadoLoja, [], [], FatiaConversas> = (set, get) => ({
  conversaAtivaId: null,
  conversas: [],
  mensagensPorConversa: {},
  temMaisPorConversa: {},
  carregandoMensagens: {},
  divisorNaoLidaPorConversa: {},
  temDepoisPorConversa: {},
  mensagemAlvo: null,

  citacoes: {},
  enviosFalhos: {},
  novaConversa: (botId) => {
    if (!get().bots.some(b => b.id === botId)) return;
    const aba = novaAba(botId);
    if (!get().conversas.some(c => c.id === aba.id)) {
      set(st => ({ conversas: [...st.conversas, aba], mensagensPorConversa: { ...st.mensagensPorConversa, [aba.id]: [] } }));
    }
    void get().selecionarConversa(aba.id);
  },

  descartarRascunho: (id) => {
    if (!virtual(id) || get().criando[id]) return;
    const botId = get().conversas.find((c) => c.id === id)?.botId;
    if (botId && get().conversaAtivaId === id) void get().selecionarConversa(botId);
    set((st) => {
      const mensagensPorConversa = { ...st.mensagensPorConversa };
      delete mensagensPorConversa[id];
      return { mensagensPorConversa, conversas: st.conversas.filter((c) => c.id !== id), citacoes: { ...st.citacoes, [id]: null } };
    });
  },

  abrirBot: (id) => {
    const destino = ultimaDoBot(id, get().conversas, lerLocal("ultima." + id));
    void get().selecionarConversa(destino);
  },

  carregarArquivadas: async (id) => {
    if (get().modoExemplo) return;
    const lista = await api.arquivadas(id);
    set(st => ({ conversas: [...st.conversas.filter(c => c.botId !== id || !c.arquivadaEm || c.id === st.conversaAtivaId)
      .filter(c => !lista.some(a => a.id === c.id)), ...lista.map(c => comEstadoLocal(c, st.conversas.find(a => a.id === c.id)))] }));
  },

  alterarConversa: async (id, dados) => {
    const c = get().conversas.find(c => c.id === id);
    if (!c || virtual(id)) return false;
    try {
      const atualizada = get().modoExemplo ? { ...c, ...dados, tituloManual: !!dados.titulo || c.tituloManual,
        arquivadaEm: dados.arquivada === undefined ? c.arquivadaEm : dados.arquivada ? new Date().toISOString() : null }
        : await api.alterarConversa(id, dados);
      receberConversa(atualizada, set, get);
      if (dados.arquivada) {
        if (get().conversaAtivaId === id) void get().selecionarConversa(c.botId);
        get().notificar("Conversa arquivada", c.titulo, null, { rotulo: "Desfazer", executar: async () => {
          if (await get().alterarConversa(id, { arquivada: false })) void get().selecionarConversa(id);
        } });
      }
      return true;
    } catch (e) {
      get().notificar("Não deu para alterar a conversa", e instanceof Error ? e.message : "Tente de novo.");
      return false;
    }
  },

  apagarConversa: async (id) => {
    const c = get().conversas.find(c => c.id === id);
    if (!c || virtual(id)) return;
    try {
      if (!get().modoExemplo) await api.apagarConversa(id);
      tirarConversa(id, c.botId, set, get);
    } catch (e) {
      get().notificar("Não deu para apagar a conversa", e instanceof Error ? e.message : "Tente de novo.");
    }
  },

  abrirMensagem: async (conversaId, mensagemId) => {
    const marcar = () => set({ mensagemAlvo: { conversaId, mensagemId, vez: ++pedidosDeMensagem } });
    const jaTem = () => get().mensagensPorConversa[conversaId]?.some((m) => m.id === mensagemId);
    if (get().conversaAtivaId !== conversaId || get().paginaBotAbertaId || get().itemVisorAbertoId) {
      // Sem buscar o fim da conversa antes: a lista que vem a seguir é a das vizinhas do achado.
      if (!jaTem() && !get().modoExemplo) {
        set((st) => ({ carregandoMensagens: { ...st.carregandoMensagens, [conversaId]: true } }));
      }
      await get().selecionarConversa(conversaId);
    }
    if (jaTem() || get().modoExemplo) {
      set((st) => ({ carregandoMensagens: { ...st.carregandoMensagens, [conversaId]: false } }));
      marcar();
      return;
    }
    set((st) => ({ carregandoMensagens: { ...st.carregandoMensagens, [conversaId]: true } }));
    buscandoAlvo.add(conversaId);
    try {
      const res = await api.mensagensEm(conversaId, mensagemId);
      set((st) => ({
        mensagensPorConversa: { ...st.mensagensPorConversa, [conversaId]: res.mensagens },
        temMaisPorConversa: { ...st.temMaisPorConversa, [conversaId]: res.temMais },
        temDepoisPorConversa: { ...st.temDepoisPorConversa, [conversaId]: res.temDepois },
        carregandoMensagens: { ...st.carregandoMensagens, [conversaId]: false },
      }));
      marcar();
    } catch (e) {
      set((st) => ({ carregandoMensagens: { ...st.carregandoMensagens, [conversaId]: false } }));
      get().notificar("Não deu para abrir a mensagem", e instanceof Error ? e.message : "Tente de novo.");
      await get().voltarAoFim(conversaId);
    } finally {
      buscandoAlvo.delete(conversaId);
    }
  },

  carregarDepois: async (conversaId) => {
    const s = get();
    const ultima = s.mensagensPorConversa[conversaId]?.at(-1);
    if (s.modoExemplo || !ultima || s.carregandoMensagens[conversaId] || !s.temDepoisPorConversa[conversaId]) return;
    set((st) => ({ carregandoMensagens: { ...st.carregandoMensagens, [conversaId]: true } }));
    try {
      const res = await api.mensagensDepois(conversaId, ultima.id);
      set((st) => {
        const atual = st.mensagensPorConversa[conversaId] ?? [];
        const ja = new Set(atual.map((m) => m.id));
        return {
          mensagensPorConversa: {
            ...st.mensagensPorConversa,
            [conversaId]: [...atual, ...res.mensagens.filter((m) => !ja.has(m.id))],
          },
          temDepoisPorConversa: { ...st.temDepoisPorConversa, [conversaId]: res.temDepois },
          carregandoMensagens: { ...st.carregandoMensagens, [conversaId]: false },
        };
      });
    } catch {
      set((st) => ({ carregandoMensagens: { ...st.carregandoMensagens, [conversaId]: false } }));
    }
  },

  voltarAoFim: async (conversaId) => {
    try {
      const res = await api.mensagens(conversaId);
      set((st) => ({
        mensagensPorConversa: { ...st.mensagensPorConversa, [conversaId]: res.mensagens },
        temMaisPorConversa: { ...st.temMaisPorConversa, [conversaId]: res.temMais },
        temDepoisPorConversa: { ...st.temDepoisPorConversa, [conversaId]: false },
        mensagemAlvo: null,
      }));
    } catch (e) {
      get().notificar("Não deu para voltar ao fim", e instanceof Error ? e.message : "Tente de novo.");
    }
  },

  selecionarConversa: async (conversaId) => {
    const s = get();
    const extra = s.conversas.find(c => c.id === conversaId);
    const bot = s.bots.find(b => b.id === (extra?.botId ?? conversaId));
    if (!virtual(conversaId)) {
      guardarUltimaConversa(conversaId);
      if (bot && !extra?.arquivadaEm) guardarLocal("ultima." + bot.id, conversaId);
      if (extra) guardarLocal("dona." + conversaId, extra.botId);
    }
    // Conversa que não está na lista (arquivada, ou de um link): é buscada antes das mensagens dela.
    const desconhecida = !extra && conversaId.startsWith("c_") && !virtual(conversaId) && !s.modoExemplo;
    const naoLidas = extra?.naoLidas ?? (bot ? principalDoBot(bot).naoLidas : s.grupos.find((g) => g.id === conversaId)?.naoLidas ?? 0);
    // Aberta no meio da história: ao voltar para ela pela lista, o que se quer é o fim.
    const noMeio = !!s.temDepoisPorConversa[conversaId];
    const jaCarregada = !!s.mensagensPorConversa[conversaId] && !s.carregandoMensagens[conversaId] && !noMeio;

    // O servidor conta uma novidade por resposta, e cada resposta pode ter vários balões: a linha vai antes do primeiro.
    const acharDivisor = (lista: Mensagem[]) => {
      let faltam = naoLidas;
      let resposta: string | null = null;
      let primeiro: string | null = null;
      for (let i = lista.length - 1; i >= 0; i--) {
        const m = lista[i];
        if (m.autor === "voce") break;
        const chave = m.rodadaId ?? m.id;
        if (chave !== resposta) {
          if (faltam <= 0) break;
          if (m.autor !== "bot") continue;
          faltam -= 1;
          resposta = chave;
        }
        primeiro = m.id;
      }
      return primeiro;
    };

    set((st) => ({
      conversaAtivaId: conversaId,
      mensagemAlvo: st.mensagemAlvo?.conversaId === conversaId ? st.mensagemAlvo : null,
      paginaBotAbertaId: null,
      itemVisorAbertoId: null,
      citacoes: s.conversaAtivaId ? { ...st.citacoes, [s.conversaAtivaId]: st.citacaoAtiva } : st.citacoes,
      citacaoAtiva: s.conversaAtivaId === conversaId ? st.citacaoAtiva : st.citacoes[conversaId] ?? null,
      anexosPendentes: st.enviosFalhos[conversaId] ?? [],
      enviosFalhos: { ...st.enviosFalhos, [conversaId]: [] },
      menuMovelAberto: false,
      vozAberta: conversaId === s.conversaAtivaId && st.vozAberta,
      notificacoes: st.notificacoes.filter((n) => n.conversaId !== conversaId),
      sinalFocoCampo: st.sinalFocoCampo + 1,
      divisorNaoLidaPorConversa: s.modoExemplo
        ? st.divisorNaoLidaPorConversa
        : {
            ...st.divisorNaoLidaPorConversa,
            [conversaId]: jaCarregada ? acharDivisor(st.mensagensPorConversa[conversaId] ?? []) : null,
          },
      conversas: st.conversas.map((b) => (b.id === conversaId ? { ...b, naoLidas: 0 } : b)),
      bots: comLidas(st.bots, st.conversas, conversaId, 0),
      grupos: st.grupos.map((g) => (g.id === conversaId ? { ...g, naoLidas: 0 } : g)),
    }));

    if (s.modoExemplo || virtual(conversaId)) return;

    if (desconhecida && !(await trazerConversa(conversaId, set, get))) return;

    // Quem pediu uma mensagem específica já marcou "carregando" e busca o trecho dela.
    const esperandoAlvo = s.carregandoMensagens[conversaId] && !s.mensagensPorConversa[conversaId];

    if (!esperandoAlvo && (!s.mensagensPorConversa[conversaId] || noMeio)) {
      set((st) => ({ carregandoMensagens: { ...st.carregandoMensagens, [conversaId]: true } }));
      try {
        const res = await api.mensagens(conversaId);
        // Enquanto a lista vinha, a tela pode ter ido para uma mensagem lá atrás.
        if (buscandoAlvo.has(conversaId)) return;
        if (get().mensagemAlvo?.conversaId === conversaId && get().mensagensPorConversa[conversaId]?.length) {
          set((st) => ({ carregandoMensagens: { ...st.carregandoMensagens, [conversaId]: false } }));
          return;
        }
        set((st) => {
          // Junta o que chegou ao vivo enquanto a lista vinha do servidor.
          const vindas = new Set(res.mensagens.map((m) => m.id));
          const aoVivo = noMeio ? [] : (st.mensagensPorConversa[conversaId] ?? []).filter((m) => !vindas.has(m.id));
          const lista = [...res.mensagens, ...aoVivo];
          return {
            mensagensPorConversa: { ...st.mensagensPorConversa, [conversaId]: lista },
            temMaisPorConversa: { ...st.temMaisPorConversa, [conversaId]: res.temMais },
            temDepoisPorConversa: { ...st.temDepoisPorConversa, [conversaId]: false },
            carregandoMensagens: { ...st.carregandoMensagens, [conversaId]: false },
            divisorNaoLidaPorConversa: {
              ...st.divisorNaoLidaPorConversa,
              [conversaId]: acharDivisor(lista),
            },
          };
        });
      } catch {
        set((st) => ({ carregandoMensagens: { ...st.carregandoMensagens, [conversaId]: false } }));
      }
    }

    void api.marcarLida(conversaId).catch(() => {});
    const dono = bot?.id ?? get().conversas.find((c) => c.id === conversaId)?.botId;
    if (dono && get().painelDireitoAberto) {
      void get().carregarAtividade(dono);
      void get().carregarBiblioteca(dono);
    }
  },

  carregarMaisMensagens: async (conversaId) => {
    const s = get();
    if (s.modoExemplo || s.carregandoMensagens[conversaId] || !s.temMaisPorConversa[conversaId]) return;
    const lista = s.mensagensPorConversa[conversaId] ?? [];
    const primeira = lista[0];
    if (!primeira) return;
    set((st) => ({ carregandoMensagens: { ...st.carregandoMensagens, [conversaId]: true } }));
    try {
      const res = await api.mensagens(conversaId, primeira.id);
      set((st) => ({
        mensagensPorConversa: {
          ...st.mensagensPorConversa,
          [conversaId]: [...res.mensagens, ...(st.mensagensPorConversa[conversaId] ?? [])],
        },
        temMaisPorConversa: { ...st.temMaisPorConversa, [conversaId]: res.temMais },
        carregandoMensagens: { ...st.carregandoMensagens, [conversaId]: false },
      }));
    } catch {
      set((st) => ({ carregandoMensagens: { ...st.carregandoMensagens, [conversaId]: false } }));
    }
  },

  marcarNaoLida: async (conversaId) => {
    set((st) => ({
      conversas: st.conversas.map((b) => (b.id === conversaId ? { ...b, naoLidas: Math.max(1, b.naoLidas) } : b)),
      bots: comLidas(st.bots, st.conversas, conversaId, 1),
      grupos: st.grupos.map((g) => (g.id === conversaId ? { ...g, naoLidas: Math.max(1, g.naoLidas) } : g)),
    }));
    if (!virtual(conversaId) && !get().modoExemplo) {
      void api.marcarNaoLida(conversaId).catch(() => {});
    }
  },

  marcarLida: async (conversaId) => {
    set((st) => ({
      conversas: st.conversas.map((b) => (b.id === conversaId ? { ...b, naoLidas: 0 } : b)),
      bots: comLidas(st.bots, st.conversas, conversaId, 0),
      grupos: st.grupos.map((g) => (g.id === conversaId ? { ...g, naoLidas: 0 } : g)),
    }));
    if (!virtual(conversaId) && !get().modoExemplo) void api.marcarLida(conversaId).catch(() => {});
  },
});

/** Zera (0) ou acende (1) as não lidas de uma conversa nos totais do bot dono dela. `conversas` é a lista de antes. */
function comLidas(bots: Bot[], conversas: Conversa[], conversaId: string, para: 0 | 1): Bot[] {
  const extra = conversas.find((c) => c.id === conversaId);
  return bots.map((b) => {
    if (extra) return b.id === extra.botId ? comNaoLidasNaExtra(b, extra.naoLidas, para && Math.max(1, extra.naoLidas)) : b;
    return b.id === conversaId ? comNaoLidasNaPrincipal(b, para && Math.max(1, principalDoBot(b).naoLidas)) : b;
  });
}

/** Busca a conversa que não está na lista. Apagada, leva à principal com aviso, e quem chamou para por ali. */
async function trazerConversa(id: string, set: Definir, get: Ler): Promise<boolean> {
  try {
    const conversa = await api.conversa(id);
    if (!get().conversas.some((c) => c.id === id)) receberConversa(conversa, set, get);
    return true;
  } catch (e) {
    const apagada = e instanceof ErroApi && e.status === 404;
    if (get().conversaAtivaId === id) {
      const dono = lerLocal("dona." + id);
      const bot = get().bots.find((b) => b.id === dono) ?? get().bots.find((b) => b.principal) ?? get().bots[0];
      if (bot) void get().selecionarConversa(bot.id);
      else set({ conversaAtivaId: null });
      get().notificar(apagada ? "Essa conversa foi apagada" : "Não deu para abrir a conversa",
        apagada ? "Abrimos a conversa principal." : e instanceof Error ? e.message : "Confira a conexão e tente de novo.");
    }
    return false;
  }
}

export function receberMensagem(mensagem: Mensagem, set: Definir, get: Ler) {
  const s = get();
  const id = mensagem.conversaId;
  // Conversa que nunca foi aberta: a lista inteira vem do servidor quando for aberta.
  if (!s.mensagensPorConversa[id] && !s.carregandoMensagens[id]) return;
  const lista = s.mensagensPorConversa[id] ?? [];
  const existe = lista.some((m) => m.id === mensagem.id);
  // No meio da história, o que é novo não entra: abriria um buraco. Aparece ao voltar para o fim.
  if (!existe && s.temDepoisPorConversa[id]) return;
  const novaLista = existe ? lista.map((m) => (m.id === mensagem.id ? mensagem : m)) : [...lista, mensagem];
  set({ mensagensPorConversa: { ...s.mensagensPorConversa, [id]: novaLista } });
}

export function acrescentarTexto(conversaId: string, id: string, acrescimo: string, set: Definir, get: Ler) {
  const s = get();
  const lista = s.mensagensPorConversa[conversaId];
  if (!lista) return;
  const novaLista = lista.map((m) => (m.id === id ? { ...m, texto: m.texto + acrescimo, parcial: true } : m));
  set({ mensagensPorConversa: { ...s.mensagensPorConversa, [conversaId]: novaLista } });
}

export function tirarMensagem(conversaId: string, id: string, set: Definir, get: Ler) {
  const s = get();
  const lista = s.mensagensPorConversa[conversaId];
  if (!lista) return;
  set({ mensagensPorConversa: { ...s.mensagensPorConversa, [conversaId]: lista.filter((m) => m.id !== id) } });
}

export function lerLocal(chave: string) {
  try { return localStorage.getItem("timobot." + base() + chave); } catch { return null; }
}

function guardarLocal(chave: string, valor: string) {
  try { localStorage.setItem("timobot." + base() + chave, valor); } catch { /* Janela sem armazenamento. */ }
}

export function receberConversa(c: Conversa, set: Definir, get: Ler) {
  const s = get();
  const antes = s.conversas.find(a => a.id === c.id);
  const vendo = estaVendo(c.id, s);
  if (vendo && c.naoLidas && !s.modoExemplo) void api.marcarLida(c.id).catch(() => {});
  const nova = comEstadoLocal(vendo ? { ...c, naoLidas: 0 } : c, antes);
  set({ conversas: antes ? s.conversas.map(a => a.id === c.id ? nova : a) : [...s.conversas, nova] });
}

export function tirarConversa(id: string, botId: string, set: Definir, get: Ler) {
  if (get().conversaAtivaId === id) {
    void get().selecionarConversa(botId);
    get().notificar("Conversa apagada", "Abrimos a conversa principal.");
  }
  set(st => {
    const mensagensPorConversa = { ...st.mensagensPorConversa };
    delete mensagensPorConversa[id];
    return { mensagensPorConversa, conversas: st.conversas.filter(c => c.id !== id) };
  });
}
