/** Regras do campo de mensagem sem tela nenhuma, para terem teste. */
import type { SkillDoBot } from "@comum/skills";
import { posicoesDasChamadas } from "@comum/chamadas";

export const semAcento = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export interface Gatilho {
  tipo: "@" | "/";
  /** posição do sinal no texto */
  inicio: number;
  termo: string;
}

const TERMO_MAXIMO = 40;

/**
 * O que abre uma lista: "@" no começo de uma palavra chama um bot; "/" no começo do campo ou depois de um
 * espaço chama uma skill. Endereço (`https://`), caminho e fração não abrem nada.
 */
export function gatilhoNoCursor(texto: string, cursor: number): Gatilho | null {
  const ate = texto.slice(0, cursor);
  const barra = /(?:^|\s)\/([^\s/]{0,40})$/.exec(ate);
  if (barra) return { tipo: "/", inicio: ate.length - barra[1].length - 1, termo: barra[1] };
  const arroba = ate.lastIndexOf("@");
  if (arroba < 0) return null;
  if (arroba > 0 && !/[\s([{"'“]/.test(ate[arroba - 1])) return null;
  const termo = ate.slice(arroba + 1);
  // Nome de bot pode ter espaço, mas não começa com um nem atravessa linha.
  if (termo.length > TERMO_MAXIMO || /^\s|\n|\s{2}/.test(termo)) return null;
  return { tipo: "@", inicio: arroba, termo };
}

/** Quem começa com o que foi digitado vem antes de quem só contém. Sem diferença de acento. */
export function filtrar<T>(opcoes: T[], termo: string, textoDe: (o: T) => string): T[] {
  const t = semAcento(termo).trim();
  if (!t) return opcoes;
  const comeco: T[] = [];
  const meio: T[] = [];
  for (const o of opcoes) {
    const alvo = semAcento(textoDe(o));
    if (alvo.startsWith(t) || alvo.split(/[\s-]+/).some((p) => p.startsWith(t))) comeco.push(o);
    else if (alvo.includes(t)) meio.push(o);
  }
  return [...comeco, ...meio];
}

export function aplicarEscolha(texto: string, inicio: number, cursor: number, inserir: string): { texto: string; cursor: number } {
  const antes = texto.slice(0, inicio);
  const depois = texto.slice(cursor).replace(/^ /, "");
  return { texto: `${antes}${inserir}${depois}`, cursor: antes.length + inserir.length };
}

export interface SkillNoMenu extends SkillDoBot {
  /** no grupo, de quem é: a mesma skill em três bots aparece uma vez só */
  deQuem: string[];
}

/** O que a barra oferece. No grupo, quem foi chamado com "@" manda; sem ninguém chamado, valem as de todos. */
export function skillsDaBarra(donos: Array<{ id: string; nome: string }>, porBot: Record<string, SkillDoBot[]>, texto: string, grupo: boolean): SkillNoMenu[] {
  const chamados = grupo ? chamadosComArroba(texto, donos) : [];
  const valem = chamados.length > 0 ? donos.filter((d) => chamados.includes(d.id)) : donos;
  const juntas = new Map<string, SkillNoMenu>();
  for (const dono of valem) {
    for (const skill of porBot[dono.id] ?? []) {
      const ja = juntas.get(skill.apelido);
      if (ja) ja.deQuem.push(dono.nome);
      else juntas.set(skill.apelido, { ...skill, deQuem: [dono.nome] });
    }
  }
  return [...juntas.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/** O texto em pedaços, com as skills chamadas à parte, para o destaque. `null` quando não há nenhuma. */
export function pedacosComSkill(texto: string, apelidos: ReadonlySet<string>): Array<{ texto: string; skill: boolean }> | null {
  const achados = texto.includes("/") ? posicoesDasChamadas(texto).filter((c) => apelidos.has(c.apelido)) : [];
  if (achados.length === 0) return null;
  const pedacos: Array<{ texto: string; skill: boolean }> = [];
  let ate = 0;
  for (const { inicio, fim } of achados) {
    if (inicio > ate) pedacos.push({ texto: texto.slice(ate, inicio), skill: false });
    pedacos.push({ texto: texto.slice(inicio, fim), skill: true });
    ate = fim;
  }
  if (ate < texto.length) pedacos.push({ texto: texto.slice(ate), skill: false });
  return pedacos;
}

interface GrupoDaVez {
  membros: string[];
  modo: "todos" | "lider" | "mencao";
  liderId: string | null;
}

interface FalaDaVez {
  autor: string;
  botId: string | null;
  texto: string;
}

export interface Vez {
  /** quem está respondendo agora */
  agora: string;
  /** quem ainda vai falar, na ordem */
  depois: string[];
}

/** Quem foi chamado pelo nome no texto, na ordem do grupo. A mesma regra do servidor, sem exigir o "@". */
export function chamadosNoTexto(texto: string, membros: Array<{ id: string; nome: string }>): string[] {
  const alvo = semAcento(texto);
  const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return membros
    .filter((m) => {
      const nome = semAcento(m.nome).trim();
      return nome && new RegExp(`(?<![\\p{L}\\p{N}_@])@?${escapar(nome)}(?![\\p{L}\\p{N}_])`, "u").test(alvo);
    })
    .map((m) => m.id);
}

const chamadosComArroba = (texto: string, membros: Array<{ id: string; nome: string }>) =>
  chamadosNoTexto(texto, membros.filter((m) => semAcento(texto).includes(`@${semAcento(m.nome).trim()}`)));

/**
 * Quem responde agora e quem vem depois, no grupo. O servidor solta um bot de cada vez, na ordem dos
 * membros; quem já falou desde o último pedido sai da fila. `ocupados`: bots trabalhando neste momento.
 */
export function vezNoGrupo(
  grupo: GrupoDaVez,
  membros: Array<{ id: string; nome: string }>,
  mensagens: FalaDaVez[],
  ocupados: ReadonlySet<string>,
): Vez | null {
  const agora = grupo.membros.find((id) => ocupados.has(id));
  if (!agora) return null;
  let ultimoPedido = -1;
  for (let i = mensagens.length - 1; i >= 0; i--) {
    if (mensagens[i].autor === "voce") {
      ultimoPedido = i;
      break;
    }
  }
  // Com líder, quem fala depois é decidido por ele na hora: não há fila para mostrar.
  if (grupo.modo === "lider" || ultimoPedido < 0) return { agora, depois: [] };
  const pedido = mensagens[ultimoPedido].texto;
  const esperados = grupo.modo === "mencao" ? chamadosNoTexto(pedido, membros) : grupo.membros;
  const jaFalaram = new Set(mensagens.slice(ultimoPedido + 1).map((m) => m.botId));
  return { agora, depois: esperados.filter((id) => id !== agora && !jaFalaram.has(id) && membros.some((m) => m.id === id)) };
}

/** O texto de exemplo do campo não ganha reticências sozinho: o nome é cortado antes, pela largura do campo. */
export function nomeQueCabe(nome: string, largura: number): string {
  // Perto de 8,6 px por letra na letra do telefone, menos o "Mensagem para ".
  const cabem = Math.max(8, Math.floor(largura / 8.6) - 14);
  if (largura === 0 || nome.length <= cabem) return nome;
  const corte = nome.slice(0, cabem - 1);
  // Corta entre palavras quando sobra o bastante para reconhecer.
  const espaco = corte.lastIndexOf(" ");
  return `${(espaco >= 4 ? corte.slice(0, espaco) : corte).trimEnd()}…`;
}

/** O texto de exemplo do campo. Com o bot trabalhando, o que se escreve entra no meio da tarefa. */
export function exemploDoCampo(nome: string, largura: number, trabalhando: boolean): string {
  if (!trabalhando) return `Mensagem para ${nomeQueCabe(nome, largura)}`;
  return largura > 0 && largura < 230 ? "Corrigir o rumo" : "Escreva para corrigir o rumo";
}

/** Nome comprido corta no meio, para a extensão continuar à vista. */
export function partesDoNome(nome: string, cauda = 9): [string, string] {
  if (nome.length <= cauda * 2) return [nome, ""];
  return [nome.slice(0, -cauda), nome.slice(-cauda)];
}
