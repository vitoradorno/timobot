import type { StateCreator } from "zustand";
import type {
  Conferencia,
  DadosAtualizarRotina,
  DadosCriarRotina,
  ExecucaoDaRotina,
  Gatilho,
  ResultadoExecucaoManual,
  ResultadoTesteConferencia,
} from "@comum/rotina";
import type { Canal } from "@comum/canais";
import { quandoDoGatilho } from "@comum/rotina";
import type { Rodada, Rotina } from "@comum/tipos";
import { api } from "../api";
import type { EstadoLoja } from "../loja";
import { base } from "../rota";
import { type Definir, type Ler, uid } from "./apoio";

export interface SugestaoPainel {
  id: string;
  titulo: string;
  texto: string;
}

export const CANAIS_EXEMPLO: Canal[] = [
  { id: "can_compras", tipo: "telegram", nome: "Telegram do Time de Operações e Compras Corporativas", botId: "bot_exemplo", estado: "ligado", aviso: null, endereco: "@timo_operacoes_bot", codigoQr: null, criadoEm: "2026-12-01T12:00:00.000Z" },
  { id: "can_loja", tipo: "whatsapp", nome: "WhatsApp da Loja", botId: "bot_exemplo", estado: "ligado", aviso: null, endereco: "+55 11 98432-1100", codigoQr: null, criadoEm: "2026-12-01T12:00:00.000Z" },
];

function quandoExemplo(gatilho: Gatilho | undefined, porBot: Record<string, Rotina[]>): string {
  if (!gatilho || gatilho.tipo === "horario") return "Dias úteis às 8:00";
  const origem = gatilho.tipo === "rotina" ? Object.values(porBot).flat().find((r) => r.id === gatilho.rotinaId) : undefined;
  return quandoDoGatilho(gatilho, origem?.nome);
}

const SUGESTOES_PADRAO: SugestaoPainel[] = [
  {
    id: "sug_rotina",
    titulo: "Criar uma rotina conversando",
    texto:
      "Ajude-me a configurar uma rotina. Pergunte o que ela deve fazer e quando deve ser executada, e sugira algumas ideias para eu começar.",
  },
];

function comoSugestoes(textos: string[]): SugestaoPainel[] {
  return [...SUGESTOES_PADRAO, ...textos.map((texto, i) => ({ id: `sug_${i}`, titulo: texto, texto }))];
}

async function pedirRotina<T>(caminho: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${base()}/api${caminho}`, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  }).catch(() => {
    throw new Error("O Timobot não respondeu. Veja se ele está ligado e tente de novo.");
  });
  if (!res.ok) {
    const corpo = (await res.json().catch(() => null)) as { erro?: string } | null;
    throw new Error(corpo?.erro ?? `Não deu certo (erro ${res.status}). Tente de novo.`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function execucoesExemplo(rotinaId: string): ExecucaoDaRotina[] {
  const agora = Date.now();
  const min = (m: number) => new Date(agora - m * 60_000).toISOString();
  if (rotinaId === "rot_clara_1") {
    return [
      {
        rodadaId: "rd_ex_1",
        em: min(45),
        resultado: "concluida",
        texto: "Revisei 14 conversas da semana e sugeri criar a habilidade de triagem de pedidos.",
        mensagemId: "msg_ex_1",
      },
      {
        rodadaId: null,
        em: min(60 * 12 + 45),
        resultado: "erro",
        texto: "Não foi possível abrir https://status.padaria-sao-jorge.com.br/pedidos (erro 503). Confira se a página está no ar.",
        mensagemId: null,
      },
      {
        rodadaId: null,
        em: min(60 * 24 + 45),
        resultado: "sem_novidade",
        texto: "Conferência sem novidade; a IA não foi chamada.",
        mensagemId: null,
      },
      {
        rodadaId: null,
        em: min(60 * 36 + 45),
        resultado: "adiada",
        texto: "Adiada porque a IA deste bot está no limite. Roda assim que a cota voltar.",
        mensagemId: null,
      },
      {
        rodadaId: "rd_ex_2",
        em: min(60 * 48 + 45),
        resultado: "quieta",
        texto: "Sem sugestões novas para hoje.",
        mensagemId: null,
      },
    ];
  }
  return [];
}

export interface FatiaRotinas {
  rotinasPorBot: Record<string, Rotina[]>;
  rodadasPorBot: Record<string, Rodada[]>;
  sugestoesPorBot: Record<string, SugestaoPainel[]>;
  sugestoesOcultasPorBot: Record<string, boolean>;
  carregandoAtividade: Record<string, boolean>;
  execucoesPorRotina: Record<string, ExecucaoDaRotina[]>;
  carregandoExecucoes: Record<string, boolean>;
  erroExecucoes: Record<string, string | null>;
  chamadaRecebidaPorRotina: Record<string, string>;

  carregarAtividade: (botId: string) => Promise<void>;
  carregarExecucoes: (rotinaId: string) => Promise<void>;
  criarRotina: (botId: string, dados: DadosCriarRotina) => Promise<Rotina>;
  atualizarRotina: (rotinaId: string, dados: DadosAtualizarRotina) => Promise<Rotina>;
  religarRotina: (rotina: Rotina) => Promise<Rotina>;
  alternarRotina: (rotina: Rotina, ativa: boolean) => Promise<void>;
  rodarRotina: (rotinaId: string, opcoes?: { aguardar?: boolean }) => Promise<ResultadoExecucaoManual | null>;
  testarConferencia: (
    botId: string,
    conferencia: Conferencia,
    rotinaId?: string,
  ) => Promise<ResultadoTesteConferencia>;
  regenerarChamada: (rotinaId: string) => Promise<Rotina>;
  excluirRotina: (rotina: Rotina) => Promise<void>;
  esquecerEnderecoChamada: (rotinaId: string) => void;
  ocultarSugestoes: (botId: string) => void;
}

export const criarFatiaRotinas: StateCreator<EstadoLoja, [], [], FatiaRotinas> = (set, get) => ({
  rotinasPorBot: {},
  rodadasPorBot: {},
  sugestoesPorBot: {},
  sugestoesOcultasPorBot: {},
  carregandoAtividade: {},
  execucoesPorRotina: {},
  carregandoExecucoes: {},
  erroExecucoes: {},
  chamadaRecebidaPorRotina: {},

  carregarAtividade: async (botId) => {
    if (get().modoExemplo) {
      set((st) => ({
        sugestoesPorBot: { ...st.sugestoesPorBot, [botId]: st.sugestoesPorBot[botId] ?? SUGESTOES_PADRAO },
      }));
      return;
    }
    set((st) => ({ carregandoAtividade: { ...st.carregandoAtividade, [botId]: true } }));
    try {
      const res = await api.atividadeBot(botId);
      set((st) => ({
        rotinasPorBot: { ...st.rotinasPorBot, [botId]: res.rotinas },
        rodadasPorBot: { ...st.rodadasPorBot, [botId]: res.rodadas },
        sugestoesPorBot: { ...st.sugestoesPorBot, [botId]: comoSugestoes(res.sugestoes) },
        carregandoAtividade: { ...st.carregandoAtividade, [botId]: false },
      }));
    } catch {
      set((st) => ({ carregandoAtividade: { ...st.carregandoAtividade, [botId]: false } }));
    }
  },

  carregarExecucoes: async (rotinaId) => {
    if (get().modoExemplo) {
      set((st) => ({
        execucoesPorRotina: {
          ...st.execucoesPorRotina,
          [rotinaId]: st.execucoesPorRotina[rotinaId] ?? execucoesExemplo(rotinaId),
        },
        carregandoExecucoes: { ...st.carregandoExecucoes, [rotinaId]: false },
        erroExecucoes: { ...st.erroExecucoes, [rotinaId]: null },
      }));
      return;
    }
    set((st) => ({
      carregandoExecucoes: { ...st.carregandoExecucoes, [rotinaId]: true },
      erroExecucoes: { ...st.erroExecucoes, [rotinaId]: null },
    }));
    try {
      const lista = await pedirRotina<ExecucaoDaRotina[]>(`/rotinas/${encodeURIComponent(rotinaId)}/execucoes`);
      set((st) => ({
        execucoesPorRotina: { ...st.execucoesPorRotina, [rotinaId]: lista },
        carregandoExecucoes: { ...st.carregandoExecucoes, [rotinaId]: false },
      }));
    } catch (e) {
      set((st) => ({
        carregandoExecucoes: { ...st.carregandoExecucoes, [rotinaId]: false },
        erroExecucoes: {
          ...st.erroExecucoes,
          [rotinaId]: e instanceof Error ? e.message : "Não foi possível carregar o histórico.",
        },
      }));
    }
  },

  criarRotina: async (botId, dados) => {
    if (get().modoExemplo) {
      const nova: Rotina = {
        id: uid("rt"),
        botId,
        nome: dados.nome.trim() || "Nova rotina",
        instrucoes: dados.instrucoes,
        cron: dados.cron ?? "0 8 * * 1-5",
        fuso: dados.fuso ?? get().preferencias.fuso,
        quando: dados.quando ?? quandoExemplo(dados.gatilho, get().rotinasPorBot),
        ativa: dados.ativa !== false,
        proximaEm: dados.gatilho?.tipo && dados.gatilho.tipo !== "horario" ? null : new Date(Date.now() + 3600_000).toISOString(),
        ultimaEm: null,
        ultimoEstado: null,
        gatilho: dados.gatilho ?? { tipo: "horario" },
        conferencia: dados.conferencia ?? null,
        enderecoChamada:
          dados.gatilho?.tipo === "chamada"
            ? `${location.origin}${base() || "/e/e_exemplo"}/gatilhos/exemploabcdefghijklmnopqrstuvwxyz`
            : null,
        uteis: 0,
        naoUteis: 0,
        pausadaPor: null,
        criadaEm: new Date().toISOString(),
      };
      set((st) => ({
        rotinasPorBot: {
          ...st.rotinasPorBot,
          [botId]: [...(st.rotinasPorBot[botId] ?? []), nova],
        },
      }));
      return nova;
    }

    const criada = await pedirRotina<Rotina>(`/bots/${encodeURIComponent(botId)}/rotinas`, {
      method: "POST",
      body: JSON.stringify(dados),
    });
    set((st) => {
      const atual = st.rotinasPorBot[botId] ?? [];
      const existe = atual.some((r) => r.id === criada.id);
      return {
        rotinasPorBot: {
          ...st.rotinasPorBot,
          [botId]: existe ? atual.map((r) => (r.id === criada.id ? criada : r)) : [...atual, criada],
        },
      };
    });
    return criada;
  },

  atualizarRotina: async (rotinaId, dados) => {
    if (get().modoExemplo) {
      let encontrada: Rotina | null = null;
      set((st) => {
        const novoMapa: Record<string, Rotina[]> = { ...st.rotinasPorBot };
        for (const [bId, lista] of Object.entries(novoMapa)) {
          novoMapa[bId] = lista.map((r) => {
            if (r.id !== rotinaId) return r;
            encontrada = {
              ...r,
              ...dados,
              quando: dados.quando ?? (dados.gatilho ? quandoExemplo(dados.gatilho, st.rotinasPorBot) : r.quando),
              pausadaPor: dados.ativa === true && dados.pausadaPor === undefined ? null : (dados.pausadaPor ?? r.pausadaPor),
              enderecoChamada:
                dados.gatilho?.tipo === "chamada" && (dados.regenerarChamada || r.gatilho.tipo !== "chamada")
                  ? `${location.origin}${base() || "/e/e_exemplo"}/gatilhos/novocodigoexemploabcdefghijklmno`
                  : r.enderecoChamada,
            };
            return encontrada;
          });
        }
        return { rotinasPorBot: novoMapa };
      });
      if (!encontrada) throw new Error("Rotina não encontrada.");
      return encontrada;
    }

    const atualizada = await pedirRotina<Rotina>(`/rotinas/${encodeURIComponent(rotinaId)}`, {
      method: "PATCH",
      body: JSON.stringify(dados),
    });
    set((st) => ({
      rotinasPorBot: {
        ...st.rotinasPorBot,
        [atualizada.botId]: (st.rotinasPorBot[atualizada.botId] ?? []).map((r) =>
          r.id === atualizada.id ? atualizada : r,
        ),
      },
    }));
    return atualizada;
  },

  religarRotina: async (rotina) => {
    return get().atualizarRotina(rotina.id, { ativa: true, pausadaPor: null });
  },

  alternarRotina: async (rotina, ativa) => {
    set((st) => ({
      rotinasPorBot: {
        ...st.rotinasPorBot,
        [rotina.botId]: (st.rotinasPorBot[rotina.botId] ?? []).map((r) =>
          r.id === rotina.id ? { ...r, ativa, pausadaPor: ativa ? null : r.pausadaPor } : r,
        ),
      },
    }));
    if (!get().modoExemplo) {
      try {
        const salva = await pedirRotina<Rotina>(`/rotinas/${encodeURIComponent(rotina.id)}`, {
          method: "PATCH",
          body: JSON.stringify({ ativa }),
        });
        set((st) => ({
          rotinasPorBot: {
            ...st.rotinasPorBot,
            [rotina.botId]: (st.rotinasPorBot[rotina.botId] ?? []).map((r) => (r.id === salva.id ? salva : r)),
          },
        }));
      } catch (e) {
        get().notificar("Erro na rotina", e instanceof Error ? e.message : "Tente novamente.");
      }
    }
  },

  rodarRotina: async (rotinaId, opcoes) => {
    if (get().modoExemplo) {
      const exec: ExecucaoDaRotina = {
        rodadaId: uid("rd"),
        em: new Date().toISOString(),
        resultado: "concluida",
        texto: "Execução simulada concluída sem erros.",
        mensagemId: null,
      };
      set((st) => ({
        execucoesPorRotina: {
          ...st.execucoesPorRotina,
          [rotinaId]: [exec, ...(st.execucoesPorRotina[rotinaId] ?? [])],
        },
      }));
      return {
        ok: true,
        resultado: exec.resultado,
        texto: exec.texto,
        rodadaId: exec.rodadaId,
        mensagemId: exec.mensagemId,
        execucao: exec,
      };
    }
    try {
      const res = await pedirRotina<ResultadoExecucaoManual>(`/rotinas/${encodeURIComponent(rotinaId)}/rodar`, {
        method: "POST",
        body: JSON.stringify({ aguardar: opcoes?.aguardar ?? true }),
      });
      if (res.execucao) {
        set((st) => ({
          execucoesPorRotina: {
            ...st.execucoesPorRotina,
            [rotinaId]: [res.execucao!, ...(st.execucoesPorRotina[rotinaId] ?? [])].slice(0, 100),
          },
        }));
      }
      return res;
    } catch (e) {
      const erro = e instanceof Error ? e.message : "Tente novamente.";
      get().notificar("Erro ao rodar rotina", erro);
      return { ok: false, resultado: "erro", texto: erro, rodadaId: null, mensagemId: null };
    }
  },

  testarConferencia: async (botId, conferencia, rotinaId) => {
    if (get().modoExemplo) {
      return {
        ok: true,
        situacao: "novidade",
        texto: "Pedido #4821 aguardando aprovação\nPedido #4822 pago agora",
        diferenca: "Entrou:\n+ Pedido #4822 pago agora",
        duracaoMs: 184,
      };
    }
    if (rotinaId) {
      return pedirRotina<ResultadoTesteConferencia>(
        `/rotinas/${encodeURIComponent(rotinaId)}/testar-conferencia`,
        { method: "POST", body: JSON.stringify({ conferencia }) },
      );
    }
    return pedirRotina<ResultadoTesteConferencia>("/rotinas/testar-conferencia", {
      method: "POST",
      body: JSON.stringify({ botId, conferencia }),
    });
  },

  regenerarChamada: async (rotinaId) => {
    if (get().modoExemplo) {
      return get().atualizarRotina(rotinaId, { regenerarChamada: true });
    }
    const atualizada = await pedirRotina<Rotina>(`/rotinas/${encodeURIComponent(rotinaId)}/regenerar-chamada`, {
      method: "POST",
    });
    set((st) => ({
      rotinasPorBot: {
        ...st.rotinasPorBot,
        [atualizada.botId]: (st.rotinasPorBot[atualizada.botId] ?? []).map((r) =>
          r.id === atualizada.id ? atualizada : r,
        ),
      },
    }));
    return atualizada;
  },

  esquecerEnderecoChamada: (rotinaId) => {
    const lista = Object.values(get().rotinasPorBot).find((l) => l.some((r) => r.id === rotinaId && r.enderecoChamada));
    if (!lista) return;
    const semEndereco = lista.map((r) => (r.id === rotinaId ? { ...r, enderecoChamada: null } : r));
    set((st) => ({ rotinasPorBot: { ...st.rotinasPorBot, [lista[0].botId]: semEndereco } }));
  },

  excluirRotina: async (rotina) => {
    set((st) => ({
      rotinaAbertaId: st.rotinaAbertaId === rotina.id ? null : st.rotinaAbertaId,
      rotinasPorBot: {
        ...st.rotinasPorBot,
        [rotina.botId]: (st.rotinasPorBot[rotina.botId] ?? []).filter((r) => r.id !== rotina.id),
      },
    }));
    if (!get().modoExemplo) {
      try {
        await api.excluirRotina(rotina.id);
      } catch (e) {
        get().notificar("Erro ao excluir rotina", e instanceof Error ? e.message : "Tente novamente.");
      }
    }
  },

  ocultarSugestoes: (botId) => {
    set((st) => ({ sugestoesOcultasPorBot: { ...st.sugestoesOcultasPorBot, [botId]: true } }));
  },
});

export function receberRodada(rodada: Rodada, set: Definir, get: Ler) {
  const s = get();
  const atual = s.rodadasPorBot[rodada.botId] ?? [];
  const existe = atual.some((r) => r.id === rodada.id);
  set({
    rodadasPorBot: {
      ...s.rodadasPorBot,
      [rodada.botId]: existe ? atual.map((r) => (r.id === rodada.id ? rodada : r)) : [rodada, ...atual],
    },
  });
}

export function receberRotina(rotina: Rotina, set: Definir, get: Ler) {
  const s = get();
  const atual = s.rotinasPorBot[rotina.botId] ?? [];
  const anterior = atual.find((r) => r.id === rotina.id);
  const preservada: Rotina =
    anterior?.enderecoChamada && !rotina.enderecoChamada
      ? { ...rotina, enderecoChamada: anterior.enderecoChamada }
      : rotina;

  const chamadaRecebida =
    rotina.gatilho?.tipo === "chamada" && rotina.ultimaEm && rotina.ultimaEm !== anterior?.ultimaEm
      ? { ...s.chamadaRecebidaPorRotina, [rotina.id]: rotina.ultimaEm }
      : s.chamadaRecebidaPorRotina;

  set({
    rotinasPorBot: {
      ...s.rotinasPorBot,
      [rotina.botId]: anterior
        ? atual.map((r) => (r.id === rotina.id ? preservada : r))
        : [...atual, preservada],
    },
    chamadaRecebidaPorRotina: chamadaRecebida,
  });
}

export function tirarRotina(botId: string, id: string, set: Definir, get: Ler) {
  const s = get();
  const atual = s.rotinasPorBot[botId] ?? [];
  set({ rotinasPorBot: { ...s.rotinasPorBot, [botId]: atual.filter((r) => r.id !== id) } });
}
