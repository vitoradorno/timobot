/**
 * Transforma a lista de mensagens no que aparece na tela: separadores de dia, balões, blocos de leitura e cartões,
 * já com quem fala, de que lado fica e quanto respiro leva em cima. Só regra, sem React, para dar para testar.
 */
import type { Mensagem } from "@comum/tipos";
import { ehTrabalho, falhaEncerrou } from "./Trabalho.logica";

export type Lado = "eu" | "colega" | "bot";
/** junto: continua o mesmo assunto; assunto: começa outro, com mais respiro */
export type Respiro = "junto" | "assunto";
export type Posicao = "unico" | "inicio" | "meio" | "fim";

interface Base {
  /** estável enquanto a mensagem for a mesma, para a linha não remontar */
  chave: string;
  respiro: Respiro;
}

export type Item =
  | (Base & { tipo: "data"; iso: string })
  | (Base & { tipo: "naolida" })
  | (Base & { tipo: "evento"; msg: Mensagem })
  | (Base & { tipo: "cartao"; msg: Mensagem; lado: Lado; primeiro: boolean })
  | (Base & { tipo: "balao"; msg: Mensagem; lado: Lado; posicao: Posicao; primeiro: boolean })
  | (Base & { tipo: "leitura"; msgs: Mensagem[]; lado: "bot"; primeiro: boolean })
  | (Base & { tipo: "trabalho"; msgs: Mensagem[]; lado: "bot"; primeiro: boolean; falhou: boolean });

export const INTERVALO_QUE_SEPARA = 90 * 60_000;

export function ladoDe(msg: Mensagem, eu: string | null): Lado {
  if (msg.autor !== "voce") return "bot";
  if (msg.canal) return "colega";
  return msg.pessoa && eu && msg.pessoa.id !== eu ? "colega" : "eu";
}

/** Quem está com a palavra: mensagens seguidas da mesma voz formam uma sequência. */
function voz(msg: Mensagem, eu: string | null): string {
  const lado = ladoDe(msg, eu);
  if (lado === "bot") return `bot:${msg.botId ?? ""}`;
  if (lado === "eu") return "eu";
  return `colega:${msg.pessoa?.id ?? msg.canal?.contato ?? ""}`;
}

export function mudouODia(a: string, b: string): boolean {
  return new Date(a).toDateString() !== new Date(b).toDateString();
}

export function precisaData(anterior: Mensagem | undefined, atual: Mensagem): boolean {
  if (!anterior) return true;
  if (mudouODia(anterior.criadaEm, atual.criadaEm)) return true;
  return new Date(atual.criadaEm).getTime() - new Date(anterior.criadaEm).getTime() > INTERVALO_QUE_SEPARA;
}

const ehFala = (m: Mensagem) => (m.tipo === "texto" || m.tipo === "erro") && !m.pergunta;

/** Resposta que se lê como texto, e não como conversa: tem estrutura ou é comprida. */
export function ehLeitura(texto: string): boolean {
  if (/^\s*(```|~~~)/m.test(texto)) return true;
  if (/^#{1,6}\s+\S/m.test(texto)) return true;
  if (/^\s*\|?\s*:?-{2,}:?\s*\|[\s|:-]*$/m.test(texto)) return true;
  if ((texto.match(/^\s*([-*+]|\d+[.)])\s+\S/gm)?.length ?? 0) >= 2) return true;
  if (texto.split(/\n\s*\n/).filter((p) => p.trim()).length > 3) return true;
  return texto.length > 900;
}

/** Pedaços de uma mesma resposta, que o servidor guarda separados. */
function mesmaResposta(a: Mensagem, b: Mensagem): boolean {
  return (
    a.tipo === "texto" &&
    b.tipo === "texto" &&
    a.autor === "bot" &&
    b.autor === "bot" &&
    a.botId === b.botId &&
    a.rodadaId !== null &&
    a.rodadaId === b.rodadaId &&
    !b.citacao &&
    !b.anexos.length &&
    !a.anexos.length
  );
}

export function montarItens(mensagens: Mensagem[], eu: string | null, divisorNaoLida: string | null): Item[] {
  const itens: Item[] = [];
  /** a voz de quem veio antes; data, "não lida" e evento quebram a sequência */
  let vozAnterior: string | null = null;
  let i = 0;

  while (i < mensagens.length) {
    const msg = mensagens[i];
    const anterior = mensagens[i - 1];

    if (precisaData(anterior, msg)) {
      itens.push({ tipo: "data", chave: `data:${msg.id}`, iso: msg.criadaEm, respiro: "assunto" });
      vozAnterior = null;
    }
    if (divisorNaoLida === msg.id) {
      itens.push({ tipo: "naolida", chave: "naolida", respiro: "assunto" });
      vozAnterior = null;
    }

    if (msg.tipo === "evento" && msg.evento) {
      itens.push({ tipo: "evento", chave: msg.id, msg, respiro: "assunto" });
      vozAnterior = null;
      i += 1;
      continue;
    }

    const quem = voz(msg, eu);
    const lado = ladoDe(msg, eu);
    const primeiro = vozAnterior !== quem;
    const respiro: Respiro = primeiro ? "assunto" : "junto";
    vozAnterior = quem;

    // Dois ou mais passos seguidos da mesma resposta viram um bloco.
    if (ehTrabalho(msg)) {
      let ultimo = i + 1;
      while (
        ultimo < mensagens.length &&
        ehTrabalho(mensagens[ultimo]) &&
        mensagens[ultimo].botId === msg.botId &&
        mensagens[ultimo].rodadaId === msg.rodadaId &&
        !precisaData(mensagens[ultimo - 1], mensagens[ultimo]) &&
        divisorNaoLida !== mensagens[ultimo].id
      ) {
        ultimo += 1;
      }
      if (ultimo - i > 1) {
        const msgs = mensagens.slice(i, ultimo);
        const falhou = falhaEncerrou(msgs, mensagens.slice(ultimo));
        itens.push({ tipo: "trabalho", chave: msg.id, msgs, lado: "bot", primeiro, respiro, falhou });
        i = ultimo;
        continue;
      }
    }

    if (!ehFala(msg)) {
      itens.push({ tipo: "cartao", chave: msg.id, msg, lado, primeiro, respiro });
      i += 1;
      continue;
    }

    // Junta os pedaços seguidos da mesma resposta, sem passar por cima de um separador.
    let fim = i + 1;
    while (
      fim < mensagens.length &&
      mesmaResposta(msg, mensagens[fim]) &&
      !precisaData(mensagens[fim - 1], mensagens[fim]) &&
      divisorNaoLida !== mensagens[fim].id
    ) {
      fim += 1;
    }
    const grupo = mensagens.slice(i, fim);
    if (lado === "bot" && msg.tipo === "texto" && ehLeitura(grupo.map((m) => m.texto).join("\n\n"))) {
      itens.push({ tipo: "leitura", chave: msg.id, msgs: grupo, lado, primeiro, respiro });
      i = fim;
      continue;
    }

    itens.push({ tipo: "balao", chave: msg.id, msg, lado, posicao: "unico", primeiro, respiro });
    i += 1;
  }

  marcarPosicoes(itens, eu);
  return itens;
}

/** Os cantos que se encostam entre balões seguidos ficam quase retos. */
function marcarPosicoes(itens: Item[], eu: string | null): void {
  for (let i = 0; i < itens.length; i++) {
    const item = itens[i];
    if (item.tipo !== "balao") continue;
    const junta = (outro: Item | undefined) =>
      outro?.tipo === "balao" && voz(outro.msg, eu) === voz(item.msg, eu) && !outro.msg.citacao;
    const acima = !item.msg.citacao && junta(itens[i - 1]);
    const abaixo = junta(itens[i + 1]);
    item.posicao = acima ? (abaixo ? "meio" : "fim") : abaixo ? "inicio" : "unico";
  }
}

/** A última fala de um bot: é nela que "refazer" aparece e que as ações ficam à vista. */
export function ultimaRespostaDoBot(mensagens: Mensagem[]): string | null {
  for (let i = mensagens.length - 1; i >= 0; i--) {
    const m = mensagens[i];
    if (m.autor === "voce") return null;
    if (m.autor === "bot" && ehFala(m)) return m.parcial ? null : m.id;
  }
  return null;
}

/**
 * Um cartão ao vivo (navegador ou terminal) já diz o que o bot está fazendo desde o último pedido: a linha de
 * atividade embaixo só repetiria a mesma coisa.
 */
export function contaNoCartao(mensagens: Mensagem[], botId: string): boolean {
  for (let i = mensagens.length - 1; i >= 0; i--) {
    const m = mensagens[i];
    if (m.autor === "voce") return false;
    if (m.botId !== botId) continue;
    if (m.navegador?.estado === "trabalhando") return true;
    if (m.cartao?.tipo === "terminal" && m.cartao.estado === "rodando") return true;
  }
  return false;
}

/** "Rafael está digitando", "Rafael e Beatriz estão digitando", "Rafael e mais 2 estão digitando". */
export function fraseDeQuemDigita(nomes: string[]): string {
  const primeiros = nomes.map((n) => n.trim().split(/\s+/)[0]);
  if (primeiros.length === 0) return "";
  if (primeiros.length === 1) return `${primeiros[0]} está digitando`;
  if (primeiros.length === 2) return `${primeiros[0]} e ${primeiros[1]} estão digitando`;
  return `${primeiros[0]} e mais ${primeiros.length - 1} estão digitando`;
}
