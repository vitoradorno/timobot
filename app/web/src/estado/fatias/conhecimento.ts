import type { StateCreator } from "zustand";
import type { Referencia } from "@comum/tipos";
import type { Fato, Guia, Revisao } from "../../../../servidor/dados/revisoes";
import { historicoExemplo } from "../../telas/bot/exemplo";
import { api, comCorpo, pedirNoEspaco } from "../api";
import { irPara, useRota } from "../rota";
import type { EstadoLoja } from "../loja";
import { uid } from "./apoio";

type Dados = { memorias: Fato[]; habilidades: Guia[]; referencias: Referencia[]; perfil: string; revisoes: Revisao[] };
type ConteudoGuia = Pick<Guia, "nome" | "descricao" | "conteudo">;
type NovaReferencia = Pick<Referencia, "nome" | "tipo" | "valor">;
type Acao = "aprovar" | "recusar" | "desfazer";

export interface FatiaConhecimento {
  memoriasPorBot: Record<string, Fato[]>;
  habilidadesPorBot: Record<string, Guia[]>;
  referenciasPorBot: Record<string, Referencia[]>;
  revisoesPorBot: Record<string, Revisao[]>;
  revisaoEmDestaque: string | null;
  abrirRevisao: (botId: string, id: string) => void;
  perfilPorBot: Record<string, string>;
  erroConhecimento: Record<string, string>;
  carregandoConhecimento: Record<string, boolean>;
  carregarConhecimento: (botId: string) => Promise<void>;
  adicionarMemoria: (botId: string, texto: string) => Promise<void>;
  excluirMemoria: (botId: string, id: string) => Promise<void>;
  adicionarHabilidade: (botId: string, dados: ConteudoGuia) => Promise<void>;
  excluirHabilidade: (botId: string, id: string) => Promise<void>;
  adicionarReferencia: (botId: string, dados: NovaReferencia) => Promise<void>;
  excluirReferencia: (botId: string, id: string) => Promise<void>;
  editarMemoria: (m: Fato, dados: { texto?: string; fixada?: boolean }) => Promise<void>;
  editarGuia: (h: Guia, dados: Partial<ConteudoGuia> & { fixada?: boolean }) => Promise<void>;
  editarPerfil: (botId: string, antes: string, texto: string) => Promise<void>;
  decidirRevisao: (botId: string, id: string, acao: Acao) => Promise<void>;
}

function alterar(caminho: string, dados: unknown, metodo: "PATCH" | "POST" = "PATCH") {
  const rota = useRota.getState().rota;
  if (rota.tela !== "espaco") throw new Error("Abra o espaço de novo e tente salvar.");
  return pedirNoEspaco(rota.espacoId, caminho, comCorpo(metodo, dados));
}

const agora = () => new Date().toISOString();
export const criarFatiaConhecimento: StateCreator<EstadoLoja, [], [], FatiaConhecimento> = (set, get) => {
  const pedidos = new Map<string, number>();
  const ler = (id: string): Dados => ({
    memorias: get().memoriasPorBot[id] ?? [], habilidades: get().habilidadesPorBot[id] ?? [],
    referencias: get().referenciasPorBot[id] ?? [], perfil: get().perfilPorBot[id] ?? "", revisoes: get().revisoesPorBot[id] ?? [],
  });
  const gravar = (id: string, d: Dados) => set(s => ({
    memoriasPorBot: { ...s.memoriasPorBot, [id]: d.memorias },
    habilidadesPorBot: { ...s.habilidadesPorBot, [id]: d.habilidades },
    referenciasPorBot: { ...s.referenciasPorBot, [id]: d.referencias },
    revisoesPorBot: { ...s.revisoesPorBot, [id]: d.revisoes },
    perfilPorBot: { ...s.perfilPorBot, [id]: d.perfil },
  }));
  const mudar = async (id: string, real: () => Promise<unknown>, exemplo: (d: Dados) => Partial<Dados>) => {
    if (get().modoExemplo) {
      const d = ler(id);
      gravar(id, { ...d, ...exemplo(d) });
    } else {
      await real();
      await get().carregarConhecimento(id);
    }
  };
  return {
    memoriasPorBot: {}, habilidadesPorBot: {}, referenciasPorBot: {}, revisoesPorBot: {}, perfilPorBot: {},
    carregandoConhecimento: {}, erroConhecimento: {}, revisaoEmDestaque: null,
    abrirRevisao: (botId, id) => {
      void get().selecionarConversa(botId);
      set({ revisaoEmDestaque: id });
      get().abrirPaginaBot(botId, "conhecimento");
      const { rota } = useRota.getState();
      if (rota.tela === "espaco") irPara({ ...rota, conversaId: botId, dentro: "pagina=conhecimento" });
    },
    carregarConhecimento: async id => {
      if (get().modoExemplo) {
        const dados = ler(id);
        if (!get().revisoesPorBot[id]) gravar(id, { ...dados, ...historicoExemplo(id, dados.memorias) });
        return;
      }
      const pedido = (pedidos.get(id) ?? 0) + 1;
      pedidos.set(id, pedido);
      const estado = (ativo: boolean, erro = "") => set(s => ({
        carregandoConhecimento: { ...s.carregandoConhecimento, [id]: ativo },
        erroConhecimento: { ...s.erroConhecimento, [id]: erro },
      }));
      estado(true);
      try {
        const dados = await api.conhecimentoBot(id) as Dados;
        if (pedidos.get(id) !== pedido) return;
        gravar(id, dados);
        estado(false);
      } catch (e) {
        if (pedidos.get(id) === pedido) estado(false, e instanceof Error ? e.message : "Não consegui abrir as memórias.");
      }
    },
    adicionarMemoria: (botId, texto) => mudar(botId, () => api.criarMemoria(botId, texto), d => ({
      memorias: [{ id: uid("mem"), botId, texto, origem: "voce", criadaEm: agora() }, ...d.memorias],
    })),
    editarMemoria: (m, dados) => mudar(m.botId, () => alterar("/memorias/" + m.id, { ...dados, antes: m.texto }), d => ({
      memorias: d.memorias.map(x => x.id === m.id ? { ...x, ...dados } : x),
    })),
    excluirMemoria: (botId, id) => mudar(botId, () => api.excluirMemoria(id), d => ({
      memorias: d.memorias.filter(m => m.id !== id),
    })),
    adicionarHabilidade: (botId, dados) => mudar(botId, () => api.criarHabilidade(botId, dados), d => ({
      habilidades: [{ id: uid("hab"), botId, ...dados, origem: "voce", criadaEm: agora() }, ...d.habilidades],
    })),
    editarGuia: (h, dados) => mudar(h.botId, () => alterar("/habilidades/" + h.id, {
      ...dados, antes: JSON.stringify([h.nome, h.descricao, h.conteudo]),
    }), d => ({ habilidades: d.habilidades.map(x => x.id === h.id ? { ...x, ...dados } : x) })),
    excluirHabilidade: (botId, id) => mudar(botId, () => api.excluirHabilidade(id), d => ({
      habilidades: d.habilidades.filter(h => h.id !== id),
    })),
    adicionarReferencia: (botId, dados) => mudar(botId, () => api.criarReferencia(botId, dados), d => ({
      referencias: [{ id: uid("ref"), botId, ...dados, criadaEm: agora() }, ...d.referencias],
    })),
    excluirReferencia: (botId, id) => mudar(botId, () => api.excluirReferencia(id), d => ({
      referencias: d.referencias.filter(r => r.id !== id),
    })),
    editarPerfil: (id, antes, texto) => mudar(id, () => alterar("/bots/" + id + "/perfil", { antes, texto }), () => ({ perfil: texto })),
    decidirRevisao: (botId, id, acao) => mudar(botId, () => alterar("/revisoes/" + id + "/" + acao, {}, "POST"), d => {
      const m = d.revisoes.find(r => r.id === id)?.mudanca;
      const memorias = m?.tipo === "memoria" ? d.memorias.filter(x => x.id !== m.depois?.id) : d.memorias;
      return { memorias, revisoes: d.revisoes.map(r => r.id === id ? { ...r, desfeitaEm: agora() } : r) };
    }),
  };
};
