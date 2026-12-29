import { create } from "zustand";
import type { Convite, Espaco, Membro } from "@comum/contas";
import type { EstadoDaCaixa } from "@comum/computador";
import type { ChaveIa } from "@comum/ia";
import type { Bot, ModeloBot, MotorId } from "@comum/tipos";
import type { Humor } from "@/avatar/boneco";
import type { CorId, FormaId } from "@/avatar/formas";
import { api, type MotorNaTela, type NovaChaveIa } from "@/estado/api";
import { central } from "@/estado/central";
import { corHexBot, formaSegura } from "@/estado/util";
import type { PersonagemNoPalco, PessoaNoPalco } from "@/telas/entrada/Palco";
import { iaMarcada, iasProntas } from "./ias";
import type { EtapaNaTela } from "./sugestoes";

/**
 * O que as etapas e o palco precisam saber ao mesmo tempo. Vive enquanto as boas-vindas estão na tela; o que precisa
 * sobreviver a recarregar a página está no servidor.
 */
export interface EstadoComeco {
  /** o que a pessoa está escrevendo na etapa da conta */
  nome: string;
  motores: MotorNaTela[] | null;
  chaves: ChaveIa[];
  escolhido: MotorId | null;
  /** a chave colada agora, só na memória, para poder valer também no espaço do time */
  chaveColada: NovaChaveIa | null;
  modelos: ModeloBot[] | null;
  bots: Bot[];
  /** ids de modelo ligados na etapa dos bots */
  ligados: string[];
  /** modelo → bot criado agora; os outros já existiam e não se apagam daqui */
  criados: Record<string, string>;
  caixa: EstadoDaCaixa | null;
  time: Espaco | null;
  pessoas: Membro[];
  convite: Convite | null;
  fala: string | null;
}

const VAZIO: EstadoComeco = {
  nome: "",
  motores: null,
  chaves: [],
  escolhido: null,
  chaveColada: null,
  modelos: null,
  bots: [],
  ligados: [],
  criados: {},
  caixa: null,
  time: null,
  pessoas: [],
  convite: null,
  fala: null,
};

export const useComeco = create<EstadoComeco>(() => VAZIO);
export const recomecar = () => useComeco.setState(VAZIO, true);

const nada = () => undefined;

/** Busca de uma vez o que as etapas mostram. Cada parte que falhar fica com o próprio aviso na etapa dela. */
export async function carregarComeco(administra: boolean): Promise<void> {
  const bots = api.estado().then((e) => {
    useComeco.setState((s) => ({
      bots: e.bots,
      escolhido: s.escolhido ?? e.preferencias.motorPadrao,
    }));
  });
  const modelos = api.modelos().then((m) => useComeco.setState({ modelos: m }), () => useComeco.setState({ modelos: [] }));
  await Promise.all([
    bots.catch(nada),
    modelos,
    carregarIa(),
    administra ? central.computador().then((caixa) => useComeco.setState({ caixa }), nada) : null,
  ]);
}

export async function carregarIa(conferir = false): Promise<void> {
  const [motores, chaves] = await Promise.all([
    (conferir ? api.atualizarMotores() : api.motores()).catch(() => [] as MotorNaTela[]),
    api.chaves().catch(() => [] as ChaveIa[]),
  ]);
  // O servidor confere os programas em segundo plano ao ligar: lista vazia é "ainda não sei".
  const lista = motores.length === 0 && !conferir ? await api.atualizarMotores().catch(() => motores) : motores;
  useComeco.setState((s) => {
    return { motores: lista, chaves, escolhido: iaMarcada(s.escolhido, iasProntas(lista, chaves, true)) };
  });
}

const noPalco = (id: string, b: { forma: string; cor: string; nome: string }): PersonagemNoPalco => ({
  id,
  forma: formaSegura(b.forma) as FormaId,
  cor: (b.cor.startsWith("#") ? corHexBot(b.cor) : b.cor) as CorId,
  nome: b.nome,
});

const TIMO: PersonagemNoPalco = { id: "timo", forma: "bolinha", cor: "preto", nome: "Timo" };
const LUGARES = 7;

/** A turma que está em cena. O mesmo personagem mantém o id da primeira à última etapa: é a continuidade da história. */
export function elencoDoComeco(etapa: EtapaNaTela, s: EstadoComeco, dormindo: boolean): PersonagemNoPalco[] {
  const principal = s.bots.find((b) => b.principal);
  const timo = principal ? noPalco("timo", principal) : TIMO;
  if (etapa === "conta") return [timo];
  const outros: PersonagemNoPalco[] = [];
  const vistos = new Set<string>();
  for (const b of s.bots) {
    if (b.principal || b.oculto) continue;
    if (b.modeloOrigem) vistos.add(b.modeloOrigem);
    outros.push(noPalco(b.modeloOrigem ?? b.id, b));
  }
  for (const id of s.ligados) {
    const m = s.modelos?.find((x) => x.id === id);
    if (m && !vistos.has(id)) outros.push(noPalco(id, m));
  }
  const humor: Humor = dormindo ? "dormindo" : "atento";
  return [{ ...timo, humor }, ...outros].slice(0, LUGARES);
}

export const pessoasNoPalco = (pessoas: Membro[], eu: string): PessoaNoPalco[] =>
  pessoas.filter((p) => p.id !== eu).slice(0, 5).map(({ id, nome, cor, foto }) => ({ id, nome, cor, foto }));
