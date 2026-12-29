import { chromium } from "playwright-core";
import type { BlocoDocumento, EntradaCriarPdf, TrechoTexto } from "../../../compartilhado/documento.ts";
import { lerMarkdownOuTexto } from "../ler/texto.ts";
import { acharChrome } from "../../computador/achar-chrome.ts";

export interface OpcoesImpressaoPdf {
  tamanho?: "A4" | "carta";
  deitado?: boolean;
  titulo?: string;
}

export interface Impressora {
  pdf(html: string, opcoes?: OpcoesImpressaoPdf): Promise<Buffer>;
}


function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function trechosParaHtml(trechos: TrechoTexto[]): string {
  return trechos
    .map((t) => {
      let s = escaparHtml(t.texto);
      if (t.codigo) s = `<code>${s}</code>`;
      else {
        if (t.negrito) s = `<strong>${s}</strong>`;
        if (t.italico) s = `<em>${s}</em>`;
        if (t.sublinhado) s = `<u>${s}</u>`;
      }
      if (t.link) s = `<a href="${escaparHtml(t.link)}">${s}</a>`;
      return s;
    })
    .join("");
}

function blocoParaHtml(bloco: BlocoDocumento): string {
  switch (bloco.tipo) {
    case "titulo":
      return `<h${bloco.nivel}>${trechosParaHtml(bloco.trechos)}</h${bloco.nivel}>`;
    case "paragrafo":
      return `<p>${trechosParaHtml(bloco.trechos)}</p>`;
    case "citacao":
      return `<blockquote>${trechosParaHtml(bloco.trechos)}</blockquote>`;
    case "codigo":
      return `<pre><code>${escaparHtml(bloco.texto)}</code></pre>`;
    case "lista": {
      const tag = bloco.ordenada ? "ol" : "ul";
      const itens = bloco.itens
        .map((it) => `<li style="margin-left:${it.nivel * 18}px">${trechosParaHtml(it.trechos)}</li>`)
        .join("");
      return `<${tag}>${itens}</${tag}>`;
    }
    case "tabela": {
      if (bloco.linhas.length === 0) return "";
      const linhas = bloco.linhas
        .map((linha, idx) => {
          const tag = bloco.cabecalho && idx === 0 ? "th" : "td";
          const cels = linha.celulas.map((c) => `<${tag}>${trechosParaHtml(c.trechos)}</${tag}>`).join("");
          return `<tr>${cels}</tr>`;
        })
        .join("");
      return `<table><tbody>${linhas}</tbody></table>`;
    }
    case "imagem":
      return `<figure><img src="${escaparHtml(bloco.dadosUri)}" alt="${escaparHtml(bloco.alt ?? "")}" /></figure>`;
    case "quebra_pagina":
      return `<div class="quebra-pagina"></div>`;
  }
}

/** Remove tags perigosas quando o bot fornece HTML direto para PDF (além do Chrome rodar sem JS e sem rede). */
function limparHtmlEntrada(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
}

export function montarHtmlParaPdf(entrada: EntradaCriarPdf): string {
  const titulo = entrada.titulo.trim() || "Documento";
  const subtitulo = entrada.subtitulo?.trim() || "";

  let corpo = "";
  if (entrada.html?.trim()) {
    corpo = limparHtmlEntrada(entrada.html);
  } else {
    const previa = lerMarkdownOuTexto(Buffer.from(entrada.markdown ?? "", "utf8"), true);
    corpo = previa.blocos.map(blocoParaHtml).join("\n");
  }

  const blocoCapa = entrada.capa
    ? `<section class="capa">
        <div class="capa-barra"></div>
        <h1 class="capa-titulo">${escaparHtml(titulo)}</h1>
        ${subtitulo ? `<p class="capa-subtitulo">${escaparHtml(subtitulo)}</p>` : ""}
      </section>`
    : `<header class="topo-doc">
        <h1>${escaparHtml(titulo)}</h1>
        ${subtitulo ? `<p class="subtitulo">${escaparHtml(subtitulo)}</p>` : ""}
      </header>`;

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${escaparHtml(titulo)}</title>
  <style>
    @page { margin: 22mm 18mm 22mm 18mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      font-size: 11pt;
      line-height: 1.58;
      color: #1c1c1c;
      background: #ffffff;
    }
    .capa {
      min-height: 210mm;
      display: flex;
      flex-direction: column;
      justify-content: center;
      page-break-after: always;
    }
    .capa-barra { width: 56px; height: 5px; background: #016ee4; border-radius: 3px; margin-bottom: 24px; }
    .capa-titulo { font-size: 32pt; line-height: 1.15; letter-spacing: -0.02em; margin: 0 0 14px; }
    .capa-subtitulo { font-size: 14pt; color: #636363; margin: 0; max-width: 480px; }
    .topo-doc { border-bottom: 1px solid #e6e6e6; padding-bottom: 14px; margin-bottom: 22px; }
    .topo-doc h1 { font-size: 22pt; line-height: 1.2; letter-spacing: -0.02em; margin: 0 0 6px; }
    .topo-doc .subtitulo { font-size: 12pt; color: #636363; margin: 0; }
    h1, h2, h3, h4 { color: #1c1c1c; page-break-after: avoid; margin: 20px 0 8px; line-height: 1.25; }
    h1 { font-size: 18pt; }
    h2 { font-size: 14.5pt; }
    h3 { font-size: 12.5pt; }
    p { margin: 0 0 11px; }
    ul, ol { margin: 0 0 12px; padding-left: 22px; }
    li { margin-bottom: 4px; }
    blockquote {
      margin: 14px 0;
      padding: 10px 16px;
      border-left: 3px solid #016ee4;
      background: #f7f9fc;
      color: #4a4a4a;
      font-style: italic;
    }
    pre {
      margin: 12px 0;
      padding: 12px 14px;
      background: #f5f5f5;
      border-radius: 8px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 9.5pt;
      white-space: pre-wrap;
      word-break: break-word;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 9.5pt;
      background: #f0f0f0;
      padding: 1px 4px;
      border-radius: 4px;
    }
    pre code { background: transparent; padding: 0; }
    table { width: 100%; border-collapse: collapse; margin: 14px 0 18px; font-size: 10pt; }
    th, td { border: 1px solid #e2e2e2; padding: 7px 10px; text-align: left; vertical-align: top; }
    th { background: #f3f4f6; font-weight: 600; }
    tr:nth-child(even) td { background: #fafafa; }
    img { max-width: 100%; height: auto; border-radius: 6px; }
    a { color: #016ee4; text-decoration: none; }
    .quebra-pagina { page-break-after: always; }
  </style>
</head>
<body>
  ${blocoCapa}
  <main>${corpo}</main>
</body>
</html>`;
}

/** Impressora que usa o Chrome da máquina por playwright-core, sem rede e sem JavaScript. */
export function criarImpressoraChrome(): Impressora {
  return {
    async pdf(html: string, opcoes?: OpcoesImpressaoPdf): Promise<Buffer> {
      const executavel = acharChrome();
      const abrir = (chromiumSandbox: boolean) => chromium.launch({
        ...(executavel ? { executablePath: executavel } : {}),
        headless: true,
        chromiumSandbox,
        args: ["--disable-gpu", "--disable-dev-shm-usage"],
      });
      const navegador = await abrir(true).catch(() => abrir(false));

      try {
        const contexto = await navegador.newContext({
          javaScriptEnabled: false,
          offline: true,
        });
        await contexto.route("**/*", (rota) => {
          const url = rota.request().url();
          if (url === "about:blank" || url.startsWith("data:")) {
            return rota.continue();
          }
          return rota.abort();
        });

        const pagina = await contexto.newPage();
        await pagina.setContent(html, { waitUntil: "load" });
        const tituloEscapado = escaparHtml(opcoes?.titulo ?? "");

        const buffer = await pagina.pdf({
          format: opcoes?.tamanho === "carta" ? "Letter" : "A4",
          landscape: Boolean(opcoes?.deitado),
          printBackground: true,
          displayHeaderFooter: true,
          headerTemplate: "<span></span>",
          footerTemplate: `<div style="width:100%;font-family:Arial,sans-serif;font-size:8pt;color:#757575;padding:0 18mm;display:flex;justify-content:space-between;">
            <span>${tituloEscapado}</span>
            <span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span>
          </div>`,
          margin: { top: "22mm", right: "18mm", bottom: "22mm", left: "18mm" },
        });
        await contexto.close();
        return Buffer.from(buffer);
      } finally {
        await navegador.close();
      }
    },
  };
}

export async function criarPdf(entrada: EntradaCriarPdf, impressora: Impressora): Promise<Buffer> {
  const html = montarHtmlParaPdf(entrada);
  return impressora.pdf(html, {
    tamanho: entrada.tamanho ?? "A4",
    deitado: Boolean(entrada.deitado),
    titulo: entrada.titulo,
  });
}
