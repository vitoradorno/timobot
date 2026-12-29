import type { GuiaAplicativo } from "@comum/aplicativos";
import type { StateCreator } from "zustand";
import type { Conector } from "@comum/tipos";
import { api, ErroApi, SEM_CONEXAO } from "../api";
import type { EstadoLoja } from "../loja";
import { base } from "../rota";
import { uid } from "./apoio";

export type ModoEntradaApp = "oauth" | "oauth_cliente" | "chave" | "aberto" | "ponte";

export interface FerramentaApp {
  nome: string;
  rotulo: string;
  descricao: string;
  tipo: "ver" | "mexer";
}

export interface ConectorTela extends Conector, GuiaAplicativo {
  conta?: string | null;
  aviso?: string | null;
  ferramentas?: FerramentaApp[];
  totalFerramentas?: number;
  modoEntrada?: ModoEntradaApp;
  pontes?: string[];
  autenticado?: boolean;
  /** o que a pessoa cadastra no app OAuth próprio */
  enderecoRetorno?: string;
}

export interface ResultadoDescobertaApp {
  endereco: string;
  nomeSugerido: string;
  modo: Exclude<ModoEntradaApp, "ponte">;
  servidor?: { nome: string; versao?: string };
  totalFerramentas?: number;
  suportaRegistroDinamico?: boolean;
  aviso?: string;
}

export interface OpcoesNovoConector {
  descricao?: string;
  categoria?: Conector["categoria"];
  marca?: string;
  clienteId?: string;
  clienteSegredo?: string;
  cabecalhoNome?: string;
  cabecalhoValor?: string;
}

export interface OpcoesEntradaConector {
  clienteId?: string;
  clienteSegredo?: string;
  cabecalhoNome?: string;
  cabecalhoValor?: string;
}

export type ResultadoEntradaConector =
  | { conectado: true; conector: ConectorTela }
  | { conectado: false; endereco: string }
  | { precisaCliente: true; redirecionamento: string; erro: string };

async function pedirConectores<T>(caminho: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${base()}/api${caminho}`, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  }).catch(() => {
    throw new ErroApi(0, SEM_CONEXAO);
  });
  const corpo = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    const msg =
      typeof corpo?.erro === "string"
        ? corpo.erro
        : res.status >= 502
          ? SEM_CONEXAO
          : `Não deu certo (erro ${res.status}). Tente de novo.`;
    const erro = new ErroApi(res.status, msg);
    if (corpo?.precisaCliente === true) {
      return {
        precisaCliente: true,
        redirecionamento: typeof corpo.redirecionamento === "string" ? corpo.redirecionamento : "",
        erro: msg,
      } as T;
    }
    throw erro;
  }
  return corpo as T;
}

export interface FatiaAplicativos {
  conectores: ConectorTela[];
  carregandoConectores: boolean;
  atualizandoConectores: boolean;
  erroConectores: string | null;
  /** id do conector cuja janela de login OAuth está aberta esperando a pessoa concluir */
  esperandoEntradaId: string | null;

  carregarConectores: (atualizar?: boolean) => Promise<void>;
  descobrirConector: (endereco: string) => Promise<ResultadoDescobertaApp>;
  adicionarConectorMcp: (
    nome: string,
    endereco: string,
    opcoesOuDescricao?: string | OpcoesNovoConector,
  ) => Promise<ConectorTela | null>;
  iniciarEntradaConector: (id: string, opcoes?: OpcoesEntradaConector) => Promise<ResultadoEntradaConector>;
  atualizarConectorMcp: (id: string) => Promise<ConectorTela | null>;
  desconectarConector: (id: string) => Promise<ConectorTela | null>;
  removerConector: (id: string) => Promise<void>;
  avisoEntrada: { id: string; mensagem: string } | null;
  janelaEntrada: Window | null;
  abrirEntrada: (id: string, endereco: string) => void;
  cancelarEntrada: (mensagem?: string) => void;
  definirEsperandoEntrada: (id: string | null) => void;
}

export const criarFatiaAplicativos: StateCreator<EstadoLoja, [], [], FatiaAplicativos> = (set, get) => ({
  conectores: [],
  carregandoConectores: false,
  atualizandoConectores: false,
  erroConectores: null,
  esperandoEntradaId: null,

  avisoEntrada: null,
  janelaEntrada: null,
  abrirEntrada: (id, endereco) => {
    const janela = window.open(endereco, "timobot-oauth", "width=560,height=720,noopener=no");
    set({
      esperandoEntradaId: janela ? id : null,
      janelaEntrada: janela,
      avisoEntrada: janela ? null : { id, mensagem: "A janela foi bloqueada. Libere as janelas deste site e tente entrar de novo." },
    });
  },
  cancelarEntrada: (mensagem = "Entrada cancelada. Você pode entrar de novo quando quiser.") => {
    const id = get().esperandoEntradaId;
    if (!id) return;
    get().janelaEntrada?.close();
    set({ avisoEntrada: { id, mensagem }, esperandoEntradaId: null, janelaEntrada: null });
    void pedirConectores(`/conectores/${encodeURIComponent(id)}/cancelar`, { method: "POST" }).catch(() => {});
  },
  definirEsperandoEntrada: (id) => set({ esperandoEntradaId: id, janelaEntrada: null, avisoEntrada: null }),

  carregarConectores: async (atualizar = false) => {
    if (get().modoExemplo) {
      if (!get().modalConectores) return;
      const { catalogoSem, buscarNoCatalogo } = await import("../../../../servidor/aplicativos/catalogo.ts");
      const { comRetorno, guia } = await import("../../../../servidor/aplicativos/catalogo/entrada.ts");
      const presentes = get().conectores.filter(c => c.origem !== "catalogo").map(c => {
        const app = buscarNoCatalogo(c.nome);
        return app ? { ...guia(app), ...c, marca: app.marca } : c;
      });
      set({ conectores: [...presentes, ...catalogoSem(presentes).map(c => comRetorno(c, location.origin + "/api/conectores/retorno"))] });
      return;
    }
    const vazio = get().conectores.length === 0;
    if (vazio) set({ carregandoConectores: true, erroConectores: null });

    const buscar = async (novo: boolean) => {
      try {
        const aberto = get().modalConectores;
        const lista = aberto ? await api.conectores(novo) as ConectorTela[]
          : await pedirConectores<ConectorTela[]>("/conectores?catalogo=0");
        if (!aberto && get().modalConectores) return;
        set({ conectores: lista, erroConectores: null, carregandoConectores: false });
      } catch (e) {
        set({
          carregandoConectores: false,
          erroConectores:
            get().conectores.length === 0
              ? e instanceof Error
                ? e.message
                : "Não consegui carregar os aplicativos. Tente de novo."
              : null,
        });
      }
    };

    await buscar(false);
    if (!atualizar || get().atualizandoConectores) return;
    set({ atualizandoConectores: true });
    await buscar(true);
    set({ atualizandoConectores: false });
  },

  descobrirConector: async (endereco) => {
    if (get().modoExemplo) {
      return {
        endereco,
        nomeSugerido: "Servidor de exemplo",
        modo: "oauth",
        suportaRegistroDinamico: true,
      };
    }
    return pedirConectores<ResultadoDescobertaApp>("/conectores/descobrir", {
      method: "POST",
      body: JSON.stringify({ endereco }),
    });
  },

  adicionarConectorMcp: async (nome, endereco, opcoesOuDescricao) => {
    const opcoes: OpcoesNovoConector =
      typeof opcoesOuDescricao === "string" ? { descricao: opcoesOuDescricao } : (opcoesOuDescricao ?? {});

    if (get().modoExemplo) {
      const c: ConectorTela = {
        id: uid("mcp"),
        nome,
        descricao: opcoes.descricao ?? "Servidor MCP conectado",
        categoria: opcoes.categoria ?? "outros",
        marca: opcoes.marca ?? null,
        estado: "conectado",
        origem: "mcp",
        endereco,
        conta: "exemplo@estudioaurora.com.br",
        ferramentas: [],
        totalFerramentas: 0,
      };
      set((st) => ({ conectores: [c, ...st.conectores.filter((x) => x.id !== `cat:${opcoes.marca}`)] }));
      return c;
    }

    const criado = await pedirConectores<ConectorTela>("/conectores", {
      method: "POST",
      body: JSON.stringify({
        nome,
        endereco,
        descricao: opcoes.descricao,
        categoria: opcoes.categoria ?? "outros",
        marca: opcoes.marca,
        clienteId: opcoes.clienteId,
        clienteSegredo: opcoes.clienteSegredo,
        cabecalhoNome: opcoes.cabecalhoNome,
        cabecalhoValor: opcoes.cabecalhoValor,
      }),
    });
    await get().carregarConectores(false);
    return criado;
  },

  iniciarEntradaConector: async (id, opcoes) => {
    if (get().modoExemplo) {
      const alvo = get().conectores.find((c) => c.id === id);
      const atualizado: ConectorTela = {
        ...(alvo ?? {
          id,
          nome: "Aplicativo",
          descricao: "",
          categoria: "outros",
          origem: "mcp",
          endereco: null,
        }),
        estado: "conectado",
        aviso: null,
        conta: "marina@estudioaurora.com.br",
      };
      set((st) => ({
        conectores: st.conectores.map((c) => (c.id === id ? { ...c, ...atualizado } : c)),
        esperandoEntradaId: null,
      }));
      return { conectado: true, conector: atualizado };
    }

    const res = await pedirConectores<ResultadoEntradaConector>(`/conectores/${encodeURIComponent(id)}/entrar`, {
      method: "POST",
      body: JSON.stringify(opcoes ?? {}),
    });
    if ("conectado" in res && res.conectado) {
      set((st) => ({
        conectores: st.conectores.map((c) => (c.id === id ? { ...c, ...res.conector } : c)),
        esperandoEntradaId: null,
      }));
    }
    return res;
  },

  atualizarConectorMcp: async (id) => {
    if (get().modoExemplo) return get().conectores.find((c) => c.id === id) ?? null;
    const atualizado = await pedirConectores<ConectorTela>(`/conectores/${encodeURIComponent(id)}/atualizar`, {
      method: "POST",
    });
    set((st) => ({
      conectores: st.conectores.map((c) => (c.id === id ? { ...c, ...atualizado } : c)),
    }));
    return atualizado;
  },

  desconectarConector: async (id) => {
    if (get().modoExemplo) {
      set((st) => ({
        conectores: st.conectores.map((c) =>
          c.id === id ? { ...c, estado: "precisa_entrar", conta: null, ferramentas: [], totalFerramentas: 0 } : c,
        ),
      }));
      return get().conectores.find((c) => c.id === id) ?? null;
    }
    const atualizado = await pedirConectores<ConectorTela>(`/conectores/${encodeURIComponent(id)}/desconectar`, {
      method: "POST",
    });
    set((st) => ({
      conectores: st.conectores.map((c) => (c.id === id ? { ...c, ...atualizado } : c)),
    }));
    return atualizado;
  },

  removerConector: async (id) => {
    set((st) => ({
      conectores: st.conectores.filter((c) => c.id !== id),
      esperandoEntradaId: st.esperandoEntradaId === id ? null : st.esperandoEntradaId,
    }));
    if (!get().modoExemplo) {
      await api.excluirConector(id).catch(() => {});
      await get().carregarConectores(false);
    }
  },
});
