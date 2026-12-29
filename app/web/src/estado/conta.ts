import { flushSync } from "react-dom";
import { create } from "zustand";
import type { Comeco, EtapaComeco, Inicio } from "@comum/contas";
import type { EventoServidor } from "@comum/tipos";
import { aoEvento, aoSuspeitarDaSessao, comCorpo, largarEspaco, pedirNoEspaco } from "./api";
import { central, type DadosDaPrimeiraConta } from "./central";
import { useComputador } from "./computador";
import { useLoja } from "./loja";
import { definirBase, enderecoDe, irPara, useRota } from "./rota";

export const SESSAO_TERMINOU = "Sua sessão terminou. Entre de novo para continuar de onde parou.";

/** O que a tela faz entre dar certo e o app abrir: a turma do palco pula. */
type AntesDeAbrir = () => Promise<void>;
type DadosDoConvite = { nome?: string; email?: string; senha?: string };

interface EstadoConta {
  fase: "carregando" | "sem_conexao" | "pronta";
  inicio: Inicio | null;
  /** espaço que está na tela agora; null na entrada e nas boas-vindas */
  espacoAbertoId: string | null;
  /** etapa das boas-vindas aberta sozinha, pelo cartão "Falta pouco" */
  etapaAvulsa: { etapa: EtapaComeco; espacoId: string } | null;
  /** por que a pessoa caiu nesta tela, quando não foi ela que pediu */
  aviso: string | null;

  carregar: () => Promise<void>;
  /** busca de novo quem está dentro e os espaços, sem mexer na tela */
  recarregar: () => Promise<void>;
  configurar: (dados: DadosDaPrimeiraConta, antes?: AntesDeAbrir) => Promise<void>;
  entrar: (dados: { email: string; senha: string; lembrar: boolean }, antes?: AntesDeAbrir) => Promise<void>;
  sair: () => Promise<void>;
  /** com nome, cria a conta; só com e-mail e senha, entra na que já existe; sem nada, usa quem está dentro */
  aceitarConvite: (codigo: string, dados: DadosDoConvite, antes?: AntesDeAbrir) => Promise<void>;
  redefinirSenha: (codigo: string, senha: string, antes?: AntesDeAbrir) => Promise<void>;
  abrirEspaco: (espacoId: string) => void;
  /** tira o app da tela e deixa a API apontada para um espaço (ou nenhum) */
  prepararFora: (espacoId: string | null) => void;
  criarEspaco: (nome: string, cor: string) => Promise<string>;
  apagarEspaco: (espacoId: string, nome: string) => Promise<void>;
  sairDoEspaco: (espacoId: string) => Promise<void>;
  guardarComeco: (dados: Partial<Comeco>) => Promise<void>;
  abrirEtapa: (etapa: EtapaComeco) => void;
  fecharEtapa: () => void;
  dispensarAviso: () => void;
}

export const useConta = create<EstadoConta>((set, get) => {
  /** Desmonta o app ainda com o endereço antigo: o que ele salva ao sair vai para o espaço certo. */
  const desmontar = () => {
    if (get().espacoAbertoId) flushSync(() => set({ espacoAbertoId: null }));
    largarEspaco();
    // O tema é da pessoa e não do espaço: sem isto a tela piscaria no tema do sistema a cada troca.
    const { tema } = useLoja.getState().preferencias;
    const zero = useLoja.getInitialState();
    useLoja.setState({ ...zero, preferencias: { ...zero.preferencias, tema } }, true);
    useComputador.setState(useComputador.getInitialState(), true);
  };

  /** Faz e já sai da tela. O servidor também avisa que o acesso acabou, mas quem pediu foi a própria pessoa. */
  const largarPorVontade = async (agir: () => Promise<void>, depois: () => Promise<void> | void) => {
    saindoPorVontade = true;
    try {
      await agir();
      await depois();
    } finally {
      saindoPorVontade = false;
    }
  };

  const deixarEspaco = (espacoId: string, agir: () => Promise<void>) =>
    largarPorVontade(agir, async () => {
      const aberto = get().espacoAbertoId === espacoId;
      if (aberto) {
        desmontar();
        definirBase(null);
      }
      set((s) => ({ inicio: s.inicio && semEspaco(s.inicio, espacoId) }));
      if (aberto) irPara({ tela: "raiz" }, { trocar: true });
      await get().recarregar().catch(() => undefined);
    });

  const receberInicio = async (inicio: Inicio, antes?: AntesDeAbrir, deixarLink = false) => {
    await antes?.();
    set({ inicio, fase: "pronta", aviso: null });
    if (deixarLink) irPara({ tela: "raiz" }, { trocar: true });
  };

  return {
    fase: "carregando",
    inicio: null,
    espacoAbertoId: null,
    etapaAvulsa: null,
    aviso: null,

    carregar: async () => {
      const exemplo = new URLSearchParams(location.search).get("exemplo");
      if (exemplo !== null) (await import("@/telas/entrada/exemplos")).ligarExemplo(exemplo);
      try {
        set({ inicio: await central.inicio(), fase: "pronta" });
      } catch {
        set({ fase: "sem_conexao" });
        window.setTimeout(() => {
          if (get().fase === "sem_conexao") void get().carregar();
        }, 2500);
      }
    },

    recarregar: async () => {
      set({ inicio: await central.inicio() });
    },

    configurar: async (dados, antes) => receberInicio(await central.configurar(dados), antes),
    entrar: async (dados, antes) => receberInicio(await central.entrar(dados), antes),
    redefinirSenha: async (codigo, senha, antes) => {
      await receberInicio(await central.redefinir(codigo, senha), antes, true);
    },
    aceitarConvite: async (codigo, { nome, email, senha }, antes) => {
      if (!nome && email && senha) await central.entrar({ email, senha, lembrar: true });
      const inicio = await central.aceitarConvite(codigo, nome ? { nome, email, senha } : {});
      // Conta nova ainda responde "O que você faz?", já dentro do espaço para onde foi chamada.
      const comeco: Comeco | null = nome ? { etapa: "bots", areas: [] } : inicio.comeco;
      if (nome) await central.guardarComeco({ etapa: "bots" }).catch(() => undefined);
      await receberInicio({ ...inicio, comeco }, antes, true);
    },

    sair: () =>
      largarPorVontade(central.sair, () => {
        const inicio = get().inicio;
        set({ inicio: inicio && semNinguem(inicio), aviso: null, etapaAvulsa: null });
        desmontar();
        definirBase(null);
        irPara({ tela: "entrar", voltar: null });
      }),

    abrirEspaco: (espacoId) => {
      if (get().espacoAbertoId === espacoId) return;
      desmontar();
      definirBase(espacoId);
      set((s) => ({
        espacoAbertoId: espacoId,
        etapaAvulsa: null,
        inicio: s.inicio && { ...s.inicio, espacoAtual: espacoId },
      }));
    },

    prepararFora: (espacoId) => {
      if (get().espacoAbertoId) desmontar();
      definirBase(espacoId);
    },

    criarEspaco: async (nome, cor) => {
      const espaco = await central.criarEspaco({ nome, cor });
      const fuso = fusoDaqui();
      if (fuso) await pedirNoEspaco(espaco.id, "/preferencias", comCorpo("PATCH", { fuso })).catch(() => undefined);
      await get().recarregar();
      return espaco.id;
    },

    apagarEspaco: (espacoId, nome) => deixarEspaco(espacoId, () => central.apagarEspaco(espacoId, nome)),

    sairDoEspaco: async (espacoId) => {
      const eu = get().inicio?.conta?.id;
      if (eu) await deixarEspaco(espacoId, () => central.tirarPessoa(espacoId, eu));
    },

    guardarComeco: async (dados) => {
      set((s) => {
        if (!s.inicio) return {};
        const atual = s.inicio.comeco ?? { etapa: "ia", areas: [] };
        return { inicio: { ...s.inicio, comeco: { ...atual, ...dados } } };
      });
      await central.guardarComeco(dados);
    },

    abrirEtapa: (etapa) => {
      const espacoId = get().espacoAbertoId;
      if (!espacoId) return;
      desmontar();
      set({ etapaAvulsa: { etapa, espacoId } });
    },

    fecharEtapa: () => set({ etapaAvulsa: null }),
    dispensarAviso: () => set({ aviso: null }),
  };
});

/** O servidor pode estar em outra máquina: o relógio que vale para as rotinas é o de quem usa. */
export const fusoDaqui = (): string | null => Intl.DateTimeFormat().resolvedOptions().timeZone || null;

const semNinguem = (inicio: Inicio): Inicio => ({
  ...inicio,
  conta: null,
  espacos: [],
  espacoAtual: null,
  comeco: null,
});

const semEspaco = (inicio: Inicio, espacoId: string): Inicio => ({
  ...inicio,
  espacos: inicio.espacos.filter((e) => e.id !== espacoId),
  espacoAtual: inicio.espacoAtual === espacoId ? null : inicio.espacoAtual,
});

let saindoPorVontade = false;
let conferindo: Promise<boolean> | null = null;

/**
 * Pergunta à central se a pessoa continua dentro. Devolve true quando a tela já foi para outro lugar: a sessão
 * acabou, ou ela saiu do espaço que estava aberto.
 */
export function conferirAcesso(motivo?: string): Promise<boolean> {
  if (saindoPorVontade) return Promise.resolve(false);
  conferindo ??= (async () => {
    const antes = useConta.getState();
    if (!antes.inicio?.conta) return false;
    let agora: Inicio;
    try {
      agora = await central.inicio();
    } catch {
      return false;
    }
    if (saindoPorVontade) return false;
    if (!agora.conta) {
      const { rota } = useRota.getState();
      useConta.getState().prepararFora(null);
      useConta.setState({ inicio: agora, etapaAvulsa: null, aviso: motivo || SESSAO_TERMINOU });
      irPara({ tela: "entrar", voltar: rota.tela === "espaco" ? enderecoDe(rota) : null }, { trocar: true });
      return true;
    }
    const aberto = antes.espacoAbertoId;
    const perdeu = aberto !== null && !agora.espacos.some((e) => e.id === aberto);
    if (perdeu) {
      const nome = antes.inicio.espacos.find((e) => e.id === aberto)?.nome;
      useConta.getState().prepararFora(null);
      useConta.setState({
        inicio: agora,
        aviso: motivo || (nome ? `Você não faz mais parte de ${nome}.` : "Você não faz mais parte daquele espaço."),
      });
      irPara({ tela: "raiz" }, { trocar: true });
      return true;
    }
    useConta.setState({ inicio: agora });
    return false;
  })().finally(() => {
    conferindo = null;
  });
  return conferindo;
}

function receberEvento(ev: EventoServidor) {
  if (ev.tipo === "saiu") void conferirAcesso(ev.motivo);
  if (ev.tipo === "espacos") {
    const { inicio, espacoAbertoId } = useConta.getState();
    if (!inicio) return;
    if (espacoAbertoId && !ev.espacos.some((e) => e.id === espacoAbertoId)) void conferirAcesso();
    else useConta.setState({ inicio: { ...inicio, espacos: ev.espacos } });
  }
}

aoSuspeitarDaSessao(() => conferirAcesso());
aoEvento(receberEvento);

/** Espaço aberto agora, com o papel de quem está usando. */
export const useEspacoAberto = () =>
  useConta((s) => s.inicio?.espacos.find((e) => e.id === (s.espacoAbertoId ?? s.etapaAvulsa?.espacoId)) ?? null);
