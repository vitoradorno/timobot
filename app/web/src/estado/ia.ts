import { useEffect, useMemo } from "react";
import { create } from "zustand";
import type { ChaveIa, ResumoUsoIa } from "@comum/ia";
import type { Bot, Esforco, Preferencias } from "@comum/tipos";
import type { FormaDeVer } from "@/componentes/ia/uso";
import { mesmaIa, type IaDoBot, esforcoQueCabe, fonteDaEscolha, montarFontes, mudancaDoBot, type EscolhaDeIa, type Fonte } from "@/componentes/ia/regras";
import { aoEvento, api, comCorpo, pedirNoEspaco, type NovaChaveIa } from "./api";
import { central } from "./central";
import { useConta } from "./conta";
import { useLoja } from "./loja";
import { base } from "./rota";

export type MudancaDeChave = { nome?: string; valor?: string; modeloPadrao?: string };

/** Quem responde pelas chaves e pelo uso: o servidor, ou os dados inventados do `?exemplo`. */
export interface DadosDeIa {
  chaves: () => Promise<ChaveIa[]>;
  criar: (dados: NovaChaveIa) => Promise<ChaveIa>;
  mudar: (id: string, dados: MudancaDeChave) => Promise<ChaveIa>;
  testar: (id: string) => Promise<ChaveIa>;
  tirar: (id: string) => Promise<void>;
  uso: (dias: number, por: FormaDeVer) => Promise<ResumoUsoIa>;
}

const espacoDaBase = () => decodeURIComponent(base().slice("/e/".length));
const daChave = (id: string, resto = "") => `/chaves/${encodeURIComponent(id)}${resto}`;

const doServidor: DadosDeIa = {
  chaves: api.chaves,
  criar: api.criarChave,
  mudar: (id, dados) => pedirNoEspaco<ChaveIa>(espacoDaBase(), daChave(id), comCorpo("PATCH", dados)),
  testar: (id) => pedirNoEspaco<ChaveIa>(espacoDaBase(), daChave(id, "/testar"), { method: "POST" }),
  tirar: api.excluirChave,
  uso: api.uso,
};

const dados = async (): Promise<DadosDeIa> =>
  useLoja.getState().modoExemplo ? (await import("@/componentes/ia/exemplo")).dadosDeExemplo() : doServidor;

interface EstadoIa {
  /** o espaço de onde vieram as chaves: trocou de espaço, elas não valem mais */
  raiz: string | null;
  chaves: ChaveIa[] | null;
  erro: string | null;
  /** quem administra, para o membro saber com quem falar */
  responsavel: string | null;

  dias: 7 | 30 | 90;
  por: FormaDeVer;
  uso: ResumoUsoIa | null;
  /** o filtro que `uso` responde: enquanto o novo não chega, o antigo continua na tela, mais claro */
  usoDe: string | null;
  usoErro: string | null;
}

export const useIa = create<EstadoIa>(() => ({
  raiz: null,
  chaves: null,
  erro: null,
  responsavel: null,
  dias: 30,
  por: "bot",
  uso: null,
  usoDe: null,
  usoErro: null,
}));

const mensagem = (e: unknown) => (e instanceof Error ? e.message : "Não deu certo. Tente de novo.");
let buscando: Promise<void> | null = null;

export function carregarChaves(): Promise<void> {
  const raiz = base();
  if (useIa.getState().raiz !== raiz) {
    useIa.setState({ raiz, chaves: null, erro: null, responsavel: null, uso: null, usoDe: null, usoErro: null });
    buscando = null;
  }
  const meu = (buscando ??= (async () => {
    try {
      const d = await dados();
      const [chaves] = await Promise.all([
        d.chaves(),
        // Lista vazia é "o servidor ainda não conferiu", e não "não há nenhum programa".
        useLoja.getState().motores.length === 0 && !useLoja.getState().modoExemplo ? useLoja.getState().atualizarMotores() : null,
      ]);
      if (base() === raiz) useIa.setState({ chaves, erro: null });
    } catch (e) {
      if (base() === raiz) useIa.setState({ erro: mensagem(e) });
    }
  })());
  return meu.finally(() => {
    if (buscando === meu) buscando = null;
  });
}

export function recarregarChaves(): Promise<void> {
  useIa.setState({ erro: null });
  buscando = null;
  return carregarChaves();
}

async function carregarResponsavel() {
  const raiz = base();
  const eu = useConta.getState().inicio?.conta?.id;
  const pessoas = await central.pessoas(espacoDaBase()).catch(() => []);
  const quem = pessoas.find((p) => p.papel === "dono" && p.id !== eu) ?? pessoas.find((p) => p.papel === "admin" && p.id !== eu);
  if (base() === raiz) useIa.setState({ responsavel: quem?.nome ?? null });
}

/** As fontes de IA do espaço aberto, sempre em dia. `null` enquanto não se sabe. */
export function useFontes(): Fonte[] | null {
  const chaves = useIa((s) => (s.raiz === base() ? s.chaves : null));
  const motores = useLoja((s) => s.motores);
  const agora = useMinuto();
  useEffect(() => {
    if (useIa.getState().chaves === null || useIa.getState().raiz !== base()) void carregarChaves();
    return aoEvento((ev) => {
      if (ev.tipo === "chaves") void recarregarChaves();
    });
  }, []);
  return useMemo(() => (chaves === null ? null : montarFontes(motores, chaves, agora)), [chaves, motores, agora]);
}

const useRelogio = create<{ agora: number }>(() => ({ agora: Date.now() }));
let ouvindoRelogio = 0;
let relogio: ReturnType<typeof setInterval> | undefined;

/** A hora, de minuto em minuto: um limite que zera com a tela aberta some sozinho. */
export function useMinuto(): number {
  useEffect(() => {
    useRelogio.setState({ agora: Date.now() });
    if (ouvindoRelogio++ === 0) relogio = setInterval(() => useRelogio.setState({ agora: Date.now() }), 60_000);
    return () => {
      if (--ouvindoRelogio === 0) clearInterval(relogio);
    };
  }, []);
  return useRelogio((s) => s.agora);
}

export function useResponsavel(precisa: boolean): string | null {
  useEffect(() => {
    if (precisa) void carregarResponsavel();
  }, [precisa]);
  return useIa((s) => s.responsavel);
}

const guardar = (chave: ChaveIa) =>
  useIa.setState((s) => {
    const lista = s.chaves ?? [];
    return { chaves: lista.some((c) => c.id === chave.id) ? lista.map((c) => (c.id === chave.id ? chave : c)) : [...lista, chave] };
  });

export async function ligarChave(nova: NovaChaveIa): Promise<ChaveIa> {
  const chave = await (await dados()).criar(nova);
  guardar(chave);
  return chave;
}

export async function mudarChave(id: string, mudanca: MudancaDeChave): Promise<ChaveIa> {
  const chave = await (await dados()).mudar(id, mudanca);
  guardar(chave);
  return chave;
}

export async function testarChave(id: string): Promise<ChaveIa> {
  const chave = await (await dados()).testar(id);
  guardar(chave);
  return chave;
}

/** Tira a chave e solta quem estava apontado para ela: os bots voltam a seguir o espaço. */
export async function tirarChave(id: string, proximas: Partial<Preferencias> | null): Promise<void> {
  await (await dados()).tirar(id);
  useIa.setState((s) => ({ chaves: (s.chaves ?? []).filter((c) => c.id !== id) }));
  if (proximas) await mudarIaDoEspaco(proximas);
  const { bots, preferencias, atualizarBot } = useLoja.getState();
  for (const b of bots.filter((x) => x.motor === "api" && x.modelo?.startsWith(`${id}/`))) {
    await atualizarBot(b.id, { motor: preferencias.motorPadrao, modelo: null, esforco: null });
  }
}

/** Diferente de `atualizarPreferencias` da loja, este conta quando não deu certo e não deixa na tela o que não foi salvo. */
async function salvarPreferencias(mudanca: Partial<Preferencias>): Promise<void> {
  const antes = useLoja.getState().preferencias;
  useLoja.setState({ preferencias: { ...antes, ...mudanca } });
  if (useLoja.getState().modoExemplo) return;
  try {
    useLoja.setState({ preferencias: await api.atualizarPreferencias(mudanca) });
  } catch (e) {
    useLoja.setState({ preferencias: antes });
    throw e;
  }
}

/**
 * Muda a IA padrão, a fila ou a troca automática. O servidor guarda em cada bot a IA que ele usa; quem seguia o espaço
 * é levado junto, e quem escolheu a própria fica como está.
 */
export async function mudarIaDoEspaco(mudanca: Partial<Preferencias>): Promise<void> {
  const antes = useLoja.getState().preferencias;
  await salvarPreferencias(mudanca);
  const depois = useLoja.getState().preferencias;
  if (depois.motorPadrao === antes.motorPadrao && depois.modeloPadrao === antes.modeloPadrao && depois.esforcoPadrao === antes.esforcoPadrao) return;
  const { bots, atualizarBot } = useLoja.getState();
  for (const b of bots) {
    const segue = mudancaDoBot(b, antes);
    if (!segue) continue;
    const novo: Partial<Bot> = { ...segue, motor: depois.motorPadrao };
    if (b.motor !== novo.motor || b.modelo !== null || b.esforco !== novo.esforco) await atualizarBot(b.id, novo);
  }
}

export const mudarPadrao = (escolha: EscolhaDeIa, fontes: Fonte[]): Promise<void> => {
  const { esforcoPadrao } = useLoja.getState().preferencias;
  return mudarIaDoEspaco({
    motorPadrao: escolha.motor,
    modeloPadrao: escolha.modelo,
    esforcoPadrao: esforcoQueCabe(esforcoPadrao, fonteDaEscolha(escolha, fontes)),
  });
};

export const mudarEsforcoPadrao = (esforcoPadrao: Esforco | null) => mudarIaDoEspaco({ esforcoPadrao });

export async function carregarUso(dias: number, por: FormaDeVer): Promise<void> {
  const raiz = base();
  if (useIa.getState().raiz !== raiz) void carregarChaves();
  const pedido = `${dias}/${por}`;
  useIa.setState({ usoErro: null });
  const aindaVale = () => base() === raiz && `${useIa.getState().dias}/${useIa.getState().por}` === pedido;
  try {
    const uso = await (await dados()).uso(dias, por);
    if (aindaVale()) useIa.setState({ uso, usoDe: pedido });
  } catch (e) {
    if (aindaVale()) useIa.setState({ usoErro: mensagem(e) });
  }
}

/** O evento do servidor pode chegar antes da resposta HTTP. Preserve o rascunho e as demais edições. */
export async function trocarIaDoBot(bot: Bot, nova: IaDoBot) {
  const raiz = base();
  const { motor, modelo, esforco } = nova;
  const dados = { motor, modelo, esforco };
  const salva = useLoja.getState().modoExemplo ? dados : await api.atualizarBot(bot.id, dados);
  if (base() !== raiz) return;
  const atual = useLoja.getState().bots.find((b) => b.id === bot.id);
  if (!atual || (!mesmaIa(atual, bot) && !mesmaIa(atual, salva))) return;
  useLoja.setState((s) => ({
    bots: s.bots.map((b) => b.id === bot.id ? { ...b, motor: salva.motor, modelo: salva.modelo, esforco: salva.esforco } : b),
  }));
}

const PEDIDO_DE_TROCA = "timobot:trocar-ia";

/** Abre o menu de IA do campo da conversa, de onde a pessoa estiver: o cartão de erro, a barra. No grupo, diga de quem. */
export function abrirTrocaDeIa(botId: string | null = null) {
  window.dispatchEvent(new CustomEvent<string | null>(PEDIDO_DE_TROCA, { detail: botId }));
}

export function aoPedirTrocaDeIa(atender: (botId: string | null) => void): () => void {
  const ouvir = (e: Event) => atender((e as CustomEvent<string | null>).detail);
  window.addEventListener(PEDIDO_DE_TROCA, ouvir);
  return () => window.removeEventListener(PEDIDO_DE_TROCA, ouvir);
}
