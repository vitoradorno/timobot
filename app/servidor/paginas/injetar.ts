import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PASTA_ATUAL = path.dirname(fileURLToPath(import.meta.url));
const PASTA_KIT = path.join(PASTA_ATUAL, "kit");
const PASTA_APP = path.resolve(PASTA_ATUAL, "..", "..");

export interface OpcoesInjecao {
  dadosIniciais?: Record<string, unknown>;
  tema?: "claro" | "escuro";
  solta?: boolean;
}

interface AtivosKit {
  css: string;
  ponteJs: string;
  corpoJs: string;
}

let cacheAtivos: AtivosKit | null = null;

function carregarFonteBase64(relativo: string): string | null {
  const caminho = path.join(PASTA_APP, "node_modules", relativo);
  try {
    return fs.readFileSync(caminho).toString("base64");
  } catch {
    return null;
  }
}

function montarCssFontes(): string {
  const blocos: string[] = [];
  const geistLatin = carregarFonteBase64("@fontsource-variable/geist/files/geist-latin-wght-normal.woff2");
  const geistExt = carregarFonteBase64("@fontsource-variable/geist/files/geist-latin-ext-wght-normal.woff2");
  const monoLatin = carregarFonteBase64("@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2");

  if (geistExt) {
    blocos.push(
      `@font-face{font-family:"Geist Variable";font-style:normal;font-display:swap;font-weight:100 900;src:url(data:font/woff2;base64,${geistExt}) format("woff2-variations");unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF;}`,
    );
  }
  if (geistLatin) {
    blocos.push(
      `@font-face{font-family:"Geist Variable";font-style:normal;font-display:swap;font-weight:100 900;src:url(data:font/woff2;base64,${geistLatin}) format("woff2-variations");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}`,
    );
  }
  if (monoLatin) {
    blocos.push(
      `@font-face{font-family:"Geist Mono Variable";font-style:normal;font-display:swap;font-weight:100 900;src:url(data:font/woff2;base64,${monoLatin}) format("woff2-variations");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122;}`,
    );
  }
  return blocos.join("\n");
}

function obterAtivos(): AtivosKit {
  if (cacheAtivos) return cacheAtivos;
  const estilo = fs.readFileSync(path.join(PASTA_KIT, "estilo.css"), "utf8");
  const compCss = fs.readFileSync(path.join(PASTA_KIT, "componentes.css"), "utf8");
  const ponteJs = fs.readFileSync(path.join(PASTA_KIT, "ponte.js"), "utf8");
  const graficosJs = fs.readFileSync(path.join(PASTA_KIT, "graficos.js"), "utf8");
  const componentesJs = fs.readFileSync(path.join(PASTA_KIT, "componentes.js"), "utf8");
  const fontes = montarCssFontes();
  cacheAtivos = {
    css: `${fontes ? `${fontes}\n` : ""}${estilo}\n${compCss}`,
    ponteJs,
    corpoJs: `${graficosJs}\n${componentesJs}`,
  };
  return cacheAtivos;
}

/** Evita que texto guardado em `dados_paginas` feche a tag <script> ou quebre linhas em JS. */
function jsonSeguroParaScript(valor: unknown): string {
  return JSON.stringify(valor)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escaparFechoScript(codigo: string): string {
  return codigo.replace(/<\/script/gi, "<\\/script");
}

/**
 * Injeta o Kit de Página do Timobot (fontes Geist, CSS claro/escuro, ponte `timobot.dados`,
 * `localStorage` real, `timobot.pedir`, gráficos SVG e componentes interativos) no HTML servido.
 */
export function injetarKit(htmlBruto: string, opcoes: OpcoesInjecao = {}): string {
  const ativos = obterAtivos();
  const inicial = {
    tema: opcoes.tema ?? null,
    dados: opcoes.dadosIniciais ?? {},
    solta: opcoes.solta === true,
  };

  let html = htmlBruto;
  const temHtml = /<html[\s>]/i.test(html);
  const temHead = /<head[\s>]/i.test(html);
  const temBody = /<body[\s>]/i.test(html);

  if (!temHtml && !temHead && !temBody) {
    html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${html}</body></html>`;
  } else if (!temHead) {
    const posHtml = /<html[^>]*>/i.exec(html);
    const meta = `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>`;
    if (posHtml) {
      const idx = posHtml.index + posHtml[0].length;
      html = html.slice(0, idx) + meta + html.slice(idx);
    } else {
      html = meta + html;
    }
  }

  const metaViewport = /name=["']viewport["']/i.test(html)
    ? ""
    : `<meta name="viewport" content="width=device-width,initial-scale=1">`;
  const blocoCabeca =
    `${metaViewport}` +
    `<style data-timobot-kit="1">${ativos.css}</style>` +
    `<script data-timobot-ponte="1">window.__TIMOBOT_INICIAL__=${jsonSeguroParaScript(inicial)};\n${escaparFechoScript(ativos.ponteJs)}</script>`;

  const cabeca = /<head[^>]*>/i.exec(html);
  if (cabeca) {
    const fim = cabeca.index + cabeca[0].length;
    html = html.slice(0, fim) + blocoCabeca + html.slice(fim);
  } else {
    html = blocoCabeca + html;
  }

  const blocoCorpo = `<script data-timobot-kit="1">${escaparFechoScript(ativos.corpoJs)}</script>`;
  const fechoBody = /<\/body>/i.exec(html);
  if (fechoBody) {
    html = html.slice(0, fechoBody.index) + blocoCorpo + html.slice(fechoBody.index);
  } else {
    html = html + blocoCorpo;
  }

  return html;
}
