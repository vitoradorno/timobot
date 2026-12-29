import type {
  BlocoDocumento,
  ItemListaDocumento,
  LinhaTabelaDocumento,
  PreviaTexto,
  TrechoTexto,
} from "../../../compartilhado/documento.ts";
import { decodificarTextoSeguro } from "./csv.ts";
import { sanitizarLink } from "./xml.ts";

export function slugTituloDocumento(texto: string, indice: number): string {
  const base = texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${base || "secao"}-${indice}`;
}

export function fundirTrechosTexto(trechos: TrechoTexto[]): TrechoTexto[] {
  const saida: TrechoTexto[] = [];
  for (const t of trechos) {
    if (!t.texto) continue;
    const ant = saida[saida.length - 1];
    if (
      ant &&
      Boolean(ant.negrito) === Boolean(t.negrito) &&
      Boolean(ant.italico) === Boolean(t.italico) &&
      Boolean(ant.sublinhado) === Boolean(t.sublinhado) &&
      Boolean(ant.codigo) === Boolean(t.codigo) &&
      ant.link === t.link
    ) {
      ant.texto += t.texto;
    } else {
      saida.push({ ...t });
    }
  }
  return saida;
}

export function parsearInlineMarkdown(linha: string): TrechoTexto[] {
  const trechos: TrechoTexto[] = [];
  const regex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let pos = 0;
  let m: RegExpExecArray | null;

  while ((m = regex.exec(linha)) !== null) {
    if (m.index > pos) trechos.push({ texto: linha.slice(pos, m.index) });
    const token = m[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      trechos.push({ texto: token.slice(2, -2), negrito: true });
    } else if (token.startsWith("*") && token.endsWith("*")) {
      trechos.push({ texto: token.slice(1, -1), italico: true });
    } else if (token.startsWith("`") && token.endsWith("`")) {
      trechos.push({ texto: token.slice(1, -1), codigo: true });
    } else if (token.startsWith("[")) {
      const mLink = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (mLink) {
        const link = sanitizarLink(mLink[2]);
        trechos.push({ texto: mLink[1]!, ...(link ? { link } : {}) });
      } else {
        trechos.push({ texto: token });
      }
    }
    pos = m.index + token.length;
  }
  if (pos < linha.length) trechos.push({ texto: linha.slice(pos) });
  return fundirTrechosTexto(trechos);
}

const MIME_IMAGEM_MD = /^data:image\/(png|jpeg|jpg|gif|webp|bmp);base64,[A-Za-z0-9+/=]+$/i;
const MAX_DATA_URI_CHARS = 2_800_000;

export function lerMarkdownOuTexto(bytes: Uint8Array, ehMarkdown: boolean): PreviaTexto {
  const texto = decodificarTextoSeguro(bytes).replace(/\r\n/g, "\n");
  if (!ehMarkdown) {
    const blocos: BlocoDocumento[] = texto
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => ({ tipo: "paragrafo", trechos: [{ texto: p }] }));
    return { tipo: "texto", blocos };
  }

  const linhas = texto.split("\n");
  const blocos: BlocoDocumento[] = [];
  let tituloDoc: string | undefined;
  let contadorTitulos = 0;
  let i = 0;

  while (i < linhas.length) {
    const linha = linhas[i]!;
    if (!linha.trim()) {
      i++;
      continue;
    }

    const mCodigo = /^```(\w*)\s*$/.exec(linha.trim());
    if (mCodigo) {
      const linguagem = mCodigo[1] || undefined;
      const corpo: string[] = [];
      i++;
      while (i < linhas.length && !linhas[i]!.trim().startsWith("```")) {
        corpo.push(linhas[i]!);
        i++;
      }
      if (i < linhas.length) i++;
      blocos.push({ tipo: "codigo", linguagem, texto: corpo.join("\n") });
      continue;
    }

    const mTitulo = /^(#{1,6})\s+(.+?)\s*#*$/.exec(linha.trim());
    if (mTitulo) {
      contadorTitulos++;
      const nivel = mTitulo[1]!.length as 1 | 2 | 3 | 4 | 5 | 6;
      const trechos = parsearInlineMarkdown(mTitulo[2]!);
      const plano = trechos.map((t) => t.texto).join("").trim();
      if (!tituloDoc && nivel === 1) tituloDoc = plano;
      blocos.push({ tipo: "titulo", nivel, id: slugTituloDocumento(plano, contadorTitulos), trechos });
      i++;
      continue;
    }

    if (/^(?:---|\*\*\*|___)\s*$/.test(linha.trim())) {
      blocos.push({ tipo: "quebra_pagina" });
      i++;
      continue;
    }

    if (linha.trim().startsWith(">")) {
      const partes: string[] = [];
      while (i < linhas.length && linhas[i]!.trim().startsWith(">")) {
        partes.push(linhas[i]!.trim().replace(/^>\s?/, ""));
        i++;
      }
      blocos.push({ tipo: "citacao", trechos: parsearInlineMarkdown(partes.join(" ")) });
      continue;
    }

    if (linha.includes("|") && i + 1 < linhas.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(linhas[i + 1]!)) {
      const parsearLinhaTab = (l: string): string[] =>
        l
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());

      const cab = parsearLinhaTab(linha);
      const linhasTab: LinhaTabelaDocumento[] = [
        { celulas: cab.map((c) => ({ trechos: parsearInlineMarkdown(c), negrito: true })) },
      ];
      i += 2;
      while (i < linhas.length && linhas[i]!.includes("|") && linhas[i]!.trim().length > 0) {
        const cols = parsearLinhaTab(linhas[i]!);
        linhasTab.push({ celulas: cols.map((c) => ({ trechos: parsearInlineMarkdown(c) })) });
        i++;
      }
      blocos.push({ tipo: "tabela", cabecalho: true, linhas: linhasTab });
      continue;
    }

    const mLista = /^(\s*)([-*+]|\d+\.)\s+(.+)$/.exec(linha);
    if (mLista) {
      const ordenada = /\d+\./.test(mLista[2]!);
      const itens: ItemListaDocumento[] = [];
      while (i < linhas.length) {
        const ml = /^(\s*)([-*+]|\d+\.)\s+(.+)$/.exec(linhas[i]!);
        if (!ml) break;
        const ordAtual = /\d+\./.test(ml[2]!);
        if (ordAtual !== ordenada && ml[1]!.length === 0) break;
        const nivel = Math.min(5, Math.floor(ml[1]!.length / 2));
        itens.push({ nivel, trechos: parsearInlineMarkdown(ml[3]!) });
        i++;
      }
      blocos.push({ tipo: "lista", ordenada, itens });
      continue;
    }

    // Imagem embutida em data URI: ![alt](data:image/png;base64,...)
    const mImg = /^!\[([^\]]*)\]\(([^)]+)\)\s*$/.exec(linha.trim());
    if (mImg) {
      const uri = mImg[2]!.trim();
      if (uri.length <= MAX_DATA_URI_CHARS && MIME_IMAGEM_MD.test(uri)) {
        blocos.push({ tipo: "imagem", dadosUri: uri, ...(mImg[1]?.trim() ? { alt: mImg[1].trim() } : {}) });
        i++;
        continue;
      }
    }

    // Parágrafo normal
    const parag: string[] = [];
    while (
      i < linhas.length &&
      linhas[i]!.trim().length > 0 &&
      !/^(?:#{1,6}\s|```|>|[-*+]\s|\d+\.\s|---|\*\*\*|!\[[^\]]*\]\(data:image\/)/.test(linhas[i]!.trim())
    ) {
      parag.push(linhas[i]!.trim());
      i++;
    }
    if (parag.length > 0) {
      blocos.push({ tipo: "paragrafo", trechos: parsearInlineMarkdown(parag.join(" ")) });
    }
  }

  return { tipo: "texto", ...(tituloDoc ? { titulo: tituloDoc } : {}), blocos };
}
