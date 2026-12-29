import type { StateCreator } from "zustand";
import type { EstadoMotor, Preferencias, RegraPermissao, ResumoUso, Segredo } from "@comum/tipos";
import { api, type ContaDoCofre } from "../api";
import { criarDadosExemplo } from "../dadosExemplo";
import type { EstadoLoja } from "../loja";
import { aplicarTemaNoDocumento } from "../util";
import { uid } from "./apoio";

const preferenciasIniciais: Preferencias = {
  nome: "Você",
  tema: "sistema",
  destaque: "bot",
  fuso: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo",
  idioma: "pt-BR",
  notificacoes: true,
  sons: true,
  enviarComEnter: true,
  corretor: true,
  lateral: "aberta",
  motorPadrao: "claude",
  modeloPadrao: null,
  esforcoPadrao: "low",
  autoRevisao: true,
  travaDeDados: true,
  segundaIa: "avisar",
  iniciativaMinutos: 60,
  trocaAutomatica: true,
  reservas: [],
  boasVindasFeitas: true,
};

export interface FatiaAjustes {
  preferencias: Preferencias;
  motores: EstadoMotor[];
  permissoes: RegraPermissao[];
  segredos: Segredo[];
  uso: ResumoUso | null;

  atualizarPreferencias: (dados: Partial<Preferencias>) => Promise<void>;
  carregarPermissoes: () => Promise<void>;
  adicionarPermissao: (dados: Omit<RegraPermissao, "id">) => Promise<void>;
  removerPermissao: (id: string) => Promise<void>;
  carregarCofre: () => Promise<void>;
  /** cria ou, com `id`, altera; devolve o que deu errado, para o formulário mostrar, ou `null` se guardou */
  guardarSegredo: (dados: ContaDoCofre, id?: string) => Promise<string | null>;
  removerSegredo: (id: string) => Promise<void>;
  carregarUso: (dias?: number, por?: "origem" | "bot" | "rotina") => Promise<void>;
  atualizarMotores: () => Promise<void>;
}

export const criarFatiaAjustes: StateCreator<EstadoLoja, [], [], FatiaAjustes> = (set, get) => ({
  preferencias: preferenciasIniciais,
  motores: [],
  permissoes: [],
  segredos: [],
  uso: null,

  atualizarPreferencias: async (dados) => {
    const atualizadas = { ...get().preferencias, ...dados };
    if (dados.tema) aplicarTemaNoDocumento(dados.tema);
    set({ preferencias: atualizadas });
    if (!get().modoExemplo) {
      try {
        const res = await api.atualizarPreferencias(dados);
        aplicarTemaNoDocumento(res.tema);
        set({ preferencias: res });
      } catch {
        // mantém valor otimista
      }
    }
  },

  carregarPermissoes: async () => {
    if (get().modoExemplo) return;
    try {
      const permissoes = await api.permissoes();
      set({ permissoes });
    } catch {
      // ignora
    }
  },

  adicionarPermissao: async (dados) => {
    if (get().modoExemplo) {
      set((st) => ({ permissoes: [...st.permissoes, { id: uid("perm"), ...dados }] }));
      return;
    }
    try {
      const p = await api.criarPermissao(dados);
      set((st) => ({ permissoes: [...st.permissoes, p] }));
    } catch (e) {
      get().notificar("Erro ao salvar regra", e instanceof Error ? e.message : "Tente novamente.");
    }
  },

  removerPermissao: async (id) => {
    set((st) => ({ permissoes: st.permissoes.filter((p) => p.id !== id) }));
    if (!get().modoExemplo) void api.excluirPermissao(id).catch(() => {});
  },

  carregarCofre: async () => {
    if (get().modoExemplo) return;
    try {
      const segredos = await api.cofre();
      set({ segredos });
    } catch {
      // ignora
    }
  },

  guardarSegredo: async (dados, id) => {
    try {
      const guardado: Segredo = get().modoExemplo
        ? {
            id: id ?? uid("seg"),
            nome: dados.nome || dados.site,
            descricao: "",
            site: dados.site,
            usuario: dados.usuario,
            atualizadoEm: new Date().toISOString(),
          }
        : await (id ? api.atualizarSegredo(id, dados) : api.criarSegredo(dados));
      set((st) => ({ segredos: [guardado, ...st.segredos.filter((s) => s.id !== guardado.id)] }));
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "Não deu para guardar. Tente de novo.";
    }
  },

  removerSegredo: async (id) => {
    set((st) => ({ segredos: st.segredos.filter((s) => s.id !== id) }));
    if (!get().modoExemplo) void api.excluirSegredo(id).then(() => get().carregarPermissoes(), () => get().carregarCofre());
  },

  carregarUso: async (dias = 7, por = "origem") => {
    if (get().modoExemplo) {
      const atual = get().uso;
      if (!atual) return;
      if (por === "bot") {
        set({
          uso: {
            ...atual,
            linhas: get().bots.map((b, i) => ({
              chave: b.id,
              nome: b.nome,
              rodadas: Math.max(1, 8 - i * 3),
              entrada: Math.max(2000, 14000 - i * 4500),
              saida: Math.max(800, 4800 - i * 1600),
              custoUsd: Number((Math.max(1, 8 - i * 3) * 0.01).toFixed(3)),
            })),
          },
        });
      } else if (por === "rotina") {
        set({
          uso: {
            ...atual,
            linhas: [
              { chave: "placar-segunda", nome: "placar-segunda", rodadas: 2, entrada: 4100, saida: 1200, custoUsd: 0.021 },
            ],
          },
        });
      } else {
        set({ uso: criarDadosExemplo().uso });
      }
      return;
    }
    try {
      const uso = await api.uso(dias, por);
      set({ uso });
    } catch {
      // ignora
    }
  },

  atualizarMotores: async () => {
    if (get().modoExemplo) {
      get().notificar("Motores conferidos", "Claude Code e Codex prontos para uso.");
      return;
    }
    try {
      const motores = await api.atualizarMotores();
      set({ motores });
    } catch (e) {
      get().notificar("Erro ao verificar motores", e instanceof Error ? e.message : "Tente novamente.");
    }
  },
});
