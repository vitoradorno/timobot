import { create } from "zustand";
import type { ContaDeEmail, GatilhoEmail, ResumoEmail } from "@comum/email";
import { aoEvento, ErroApi, SEM_CONEXAO } from "@/estado/api";
import { useLoja } from "@/estado/loja";
import { base } from "@/estado/rota";

export interface DadosLigarContaEmail {
  endereco: string;
  senha: string;
  servidor?: string;
  porta?: number;
  usuario?: string;
}

export interface DadosAtualizarContaEmail {
  senha?: string;
  servidor?: string;
  porta?: number;
  usuario?: string;
}

export const CONTAS_EMAIL_EXEMPLO: ContaDeEmail[] = [
  {
    id: "em_comercial",
    endereco: "comercial@padaria-sao-jorge.com.br",
    servidor: "imap.gmail.com",
    porta: 993,
    usuario: "comercial@padaria-sao-jorge.com.br",
    estado: "conectada",
    aviso: null,
    rotinas: ["Propostas de clientes", "Notas fiscais recebidas"],
  },
  {
    id: "em_financeiro",
    endereco: "financeiro@padaria-sao-jorge.com.br",
    servidor: "imap.zoho.com",
    porta: 993,
    usuario: "financeiro@padaria-sao-jorge.com.br",
    estado: "senha",
    aviso: "O servidor recusou a senha. Use uma senha de aplicativo no lugar da sua senha comum.",
    rotinas: ["Boletos a vencer"],
  },
];

const PASTAS_EXEMPLO = [
  "INBOX", "Clientes", "Compras", "Contratos", "Financeiro",
  "Fornecedores", "Notas fiscais", "Pedidos", "Propostas", "Suporte",
];

const PREVIA_EXEMPLO: ResumoEmail[] = [
  { de: "Marina Costa <marina@cliente.com.br>", assunto: "Proposta comercial revisada para janeiro", data: new Date(Date.now() - 40 * 60_000).toISOString() },
  { de: "Carlos Nogueira <carlos@cliente.com.br>", assunto: "Dúvida sobre prazo da proposta", data: new Date(Date.now() - 5 * 3600_000).toISOString() },
];

async function pedirEmail<T>(caminho: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${base()}/api${caminho}`, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  }).catch(() => {
    throw new ErroApi(0, SEM_CONEXAO);
  });

  if (!res.ok) {
    const corpo = (await res.json().catch(() => null)) as { erro?: string } | null;
    const texto = corpo?.erro ?? (res.status >= 502 ? SEM_CONEXAO : `Não deu certo (erro ${res.status}). Tente de novo.`);
    throw new ErroApi(res.status, texto);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export interface EstadoContasEmail {
  contas: ContaDeEmail[];
  carregando: boolean;
  carregado: boolean;
  erro: string | null;
  carregar: () => Promise<void>;
  ligar: (dados: DadosLigarContaEmail) => Promise<ContaDeEmail>;
  atualizar: (id: string, dados: DadosAtualizarContaEmail) => Promise<ContaDeEmail>;
  testar: (id: string) => Promise<{ ok: boolean; erro?: string }>;
  desligar: (id: string) => Promise<void>;
  listarPastas: (id: string) => Promise<string[]>;
  verPrevia: (id: string, gatilho: Pick<GatilhoEmail, "pasta" | "de" | "assunto" | "corpo" | "comAnexo">) => Promise<{ emails: ResumoEmail[]; totalAnalisado: number }>;
}

export const useContasEmail = create<EstadoContasEmail>((set, get) => ({
  contas: [],
  carregando: false,
  carregado: false,
  erro: null,

  carregar: async () => {
    if (useLoja.getState().modoExemplo) {
      set((st) => ({
        contas: st.carregado ? st.contas : CONTAS_EMAIL_EXEMPLO,
        carregando: false,
        carregado: true,
        erro: null,
      }));
      return;
    }
    set({ carregando: true, erro: null });
    try {
      const contas = await pedirEmail<ContaDeEmail[]>("/contas-de-email");
      set({ contas, carregando: false, carregado: true, erro: null });
    } catch (e) {
      set({
        carregando: false,
        carregado: true,
        erro: e instanceof Error ? e.message : SEM_CONEXAO,
      });
    }
  },

  ligar: async (dados) => {
    if (useLoja.getState().modoExemplo) {
      const nova: ContaDeEmail = {
        id: `em_${Date.now().toString(36)}`,
        endereco: dados.endereco.trim().toLowerCase(),
        servidor: dados.servidor?.trim() || "imap.gmail.com",
        porta: dados.porta ?? 993,
        usuario: dados.usuario?.trim() || dados.endereco.trim(),
        estado: "conectada",
        aviso: null,
        rotinas: [],
      };
      set((st) => ({ contas: [...st.contas, nova], carregado: true }));
      return nova;
    }
    const criada = await pedirEmail<ContaDeEmail>("/contas-de-email", {
      method: "POST",
      body: JSON.stringify(dados),
    });
    set((st) => ({ contas: [...st.contas.filter((c) => c.id !== criada.id), criada], carregado: true }));
    return criada;
  },

  atualizar: async (id, dados) => {
    if (useLoja.getState().modoExemplo) {
      let atualizada: ContaDeEmail | null = null;
      set((st) => ({
        contas: st.contas.map((c) => {
          if (c.id !== id) return c;
          atualizada = {
            ...c,
            servidor: dados.servidor ?? c.servidor,
            porta: dados.porta ?? c.porta,
            usuario: dados.usuario ?? c.usuario,
            estado: "conectada",
            aviso: null,
          };
          return atualizada;
        }),
      }));
      return atualizada!;
    }
    const atualizada = await pedirEmail<ContaDeEmail>(`/contas-de-email/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(dados),
    });
    set((st) => ({ contas: st.contas.map((c) => (c.id === id ? atualizada : c)) }));
    return atualizada;
  },

  testar: async (id) => {
    if (useLoja.getState().modoExemplo) {
      const conta = get().contas.find((c) => c.id === id);
      if (conta?.estado === "senha") {
        return { ok: false, erro: conta.aviso ?? "Senha recusada pelo servidor." };
      }
      return { ok: true };
    }
    try {
      const res = await pedirEmail<{ ok: true; conta: ContaDeEmail }>(`/contas-de-email/${encodeURIComponent(id)}/testar`, {
        method: "POST",
      });
      set((st) => ({ contas: st.contas.map((c) => (c.id === id ? res.conta : c)) }));
      return { ok: true };
    } catch (e) {
      void get().carregar();
      return { ok: false, erro: e instanceof Error ? e.message : "Não consegui testar a conta." };
    }
  },

  desligar: async (id) => {
    if (useLoja.getState().modoExemplo) {
      set((st) => ({ contas: st.contas.filter((c) => c.id !== id) }));
      return;
    }
    await pedirEmail<unknown>(`/contas-de-email/${encodeURIComponent(id)}`, { method: "DELETE" });
    set((st) => ({ contas: st.contas.filter((c) => c.id !== id) }));
  },

  listarPastas: async (id) => {
    if (useLoja.getState().modoExemplo) return PASTAS_EXEMPLO;
    const res = await pedirEmail<{ pastas: string[] }>(`/contas-de-email/${encodeURIComponent(id)}/pastas`);
    return res.pastas;
  },

  verPrevia: async (id, gatilho) => {
    if (useLoja.getState().modoExemplo) {
      const filtrados = PREVIA_EXEMPLO.filter((e) => {
        if (gatilho.assunto && !e.assunto.toLowerCase().includes(gatilho.assunto.toLowerCase())) return false;
        if (gatilho.de && gatilho.de.length > 0 && !gatilho.de.some((d) => e.de.toLowerCase().includes(d.toLowerCase()))) return false;
        return true;
      });
      return { emails: filtrados, totalAnalisado: PREVIA_EXEMPLO.length };
    }
    return pedirEmail<{ emails: ResumoEmail[]; totalAnalisado: number }>(
      `/contas-de-email/${encodeURIComponent(id)}/previa`,
      { method: "POST", body: JSON.stringify(gatilho) },
    );
  },
}));

export function assinarEventosContasEmail(): () => void {
  return aoEvento((ev) => {
    if (ev.tipo === "contas_email") {
      void useContasEmail.getState().carregar();
    }
  });
}
