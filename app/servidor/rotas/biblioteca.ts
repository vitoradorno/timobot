import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Hono } from "hono";
import type { Anexo } from "../../compartilhado/tipos.ts";
import { ErroPaginaRecusada } from "../biblioteca.ts";
import { cabecalhoDownload } from "../computador/arquivos.ts";
import { conferirPagina } from "../paginas/conferir.ts";
import { ErroDadosPagina } from "../paginas/dados.ts";
import { injetarKit } from "../paginas/injetar.ts";
import { type AmbienteDoEspaco, pessoaDe } from "./ambiente.ts";
import { type DependenciasRotas, lerCorpoJson } from "./comum.ts";

/**
 * Página de bot não busca nada fora daqui. Imagem de outro endereço também não: ela levaria dados no próprio endereço,
 * e o cartão da conversa abre a página sozinho, sem ninguém clicar.
 */
const CSP_ARQUIVOS = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
].join("; ");

const CSP_CASCA = "default-src 'none'; frame-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'";

const LIMITE_ANEXO_BYTES = 25 * 1024 * 1024;

function escaparHtml(texto: string): string {
  return texto
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

interface OpcoesDaPagina {
  versao?: number | null;
  tema?: "claro" | "escuro";
  solta?: boolean;
  quadro?: boolean;
  baixar?: boolean;
  /** `Sec-Fetch-Dest`: o navegador só manda em HTTPS e no localhost */
  destino?: string;
}

function parametrosDaPagina(opcoes: OpcoesDaPagina): URLSearchParams {
  const params = new URLSearchParams();
  if (opcoes.versao) params.set("versao", String(opcoes.versao));
  if (opcoes.tema) params.set("tema", opcoes.tema);
  return params;
}

/**
 * Página de bot só roda dentro de um quadro, que não consegue levar a aba para outro endereço. Aberta direto, vem a
 * casca com o quadro dentro. Quando o navegador não diz para onde é o pedido, vale o que está no endereço, e a página
 * que mesmo assim abrir sozinha volta para a casca antes de rodar qualquer coisa.
 */
function servirPagina(nome: string, htmlBruto: string, dadosIniciais: Record<string, unknown> | undefined, opcoes: OpcoesDaPagina): Response {
  const { tema, baixar } = opcoes;
  const mime = "text/html; charset=utf-8";
  if (baixar) {
    return new Response(injetarKit(htmlBruto, { dadosIniciais, tema, solta: true }), {
      status: 200,
      headers: { ...cabecalhosArquivo(mime), "Content-Disposition": cabecalhoDownload(`${nome || "Página"}.html`) },
    });
  }
  const noQuadro = opcoes.destino ? opcoes.destino === "iframe" : opcoes.quadro || opcoes.solta;
  if (!noQuadro) return respostaCasca(nome, opcoes);
  let html = injetarKit(htmlBruto, { dadosIniciais, tema, solta: opcoes.solta });
  if (!opcoes.destino) {
    const casca = JSON.stringify(`?${parametrosDaPagina(opcoes)}`);
    html = html.replace(/^\s*(<!doctype[^>]*>)?/i, (inicio) => `${inicio}<script>if(window.top===window)location.replace(${casca})</script>`);
  }
  return new Response(html, { status: 200, headers: cabecalhosArquivo(mime) });
}

function respostaCasca(nome: string, opcoes: OpcoesDaPagina): Response {
  const params = parametrosDaPagina(opcoes);
  params.set("solta", "1");
  const src = `?${params.toString()}`;
  const fundo =
    opcoes.tema === "escuro"
      ? "html,body{background:#121212;color-scheme:dark}"
      : opcoes.tema === "claro"
        ? "html,body{background:#fcfcfc;color-scheme:light}"
        : "html,body{background:#fcfcfc;color-scheme:light dark}@media(prefers-color-scheme:dark){html,body{background:#121212}}";
  const titulo = escaparHtml(nome || "Página");
  const html =
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${titulo}</title>` +
    `<style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden}${fundo}iframe{display:block;width:100%;height:100%;border:0}</style>` +
    `</head><body><iframe sandbox="allow-scripts allow-forms" src="${escaparHtml(src)}" title="${titulo}"></iframe></body></html>`;
  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": CSP_CASCA,
      "X-Content-Type-Options": "nosniff",
      "X-DNS-Prefetch-Control": "off",
      "Connection-Allowlist": "(response-origin)",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    },
  });
}

function cabecalhosArquivo(mime: string): Record<string, string> {
  // `sandbox` no cabeçalho vale até para quem abre o endereço direto numa aba. Desenho em SVG não precisa de script.
  const isolamento = mime.startsWith("text/html") ? "; sandbox allow-scripts allow-forms" : mime.startsWith("image/svg") ? "; sandbox" : "";
  return {
    "Content-Type": mime,
    "Content-Security-Policy": CSP_ARQUIVOS + isolamento,
    "X-Content-Type-Options": "nosniff",
    "X-DNS-Prefetch-Control": "off",
    "Connection-Allowlist": "(response-origin)",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
  };
}

export function registrarArquivos(app: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  const servirArquivoBiblioteca = (
    itemId: string,
    subcaminho: string | undefined,
    opcoes: OpcoesDaPagina,
  ) => {
    const item = deps.biblioteca.buscar(itemId);
    if (!item) {
      return Response.json({ erro: "Arquivo não encontrado." }, { status: 404 });
    }

    const ehRaiz = !subcaminho || subcaminho === "/" || subcaminho === item.arquivo;
    const dadosIniciais =
      item.tipo === "pagina" && ehRaiz
        ? (() => {
            try {
              return deps.biblioteca.listarDados(itemId).dados;
            } catch {
              return {};
            }
          })()
        : undefined;

    if (ehRaiz && item.tipo === "pagina" && opcoes.versao) {
      const versao = deps.biblioteca.lerVersao(itemId, opcoes.versao);
      if (!versao) {
        return Response.json({ erro: "Versão não encontrada." }, { status: 404 });
      }
      return servirPagina(versao.versao.nome || item.nome, versao.html, dadosIniciais, opcoes);
    }

    const resolvido = deps.biblioteca.resolverArquivo(itemId, subcaminho);
    if (!resolvido) {
      return Response.json({ erro: "Arquivo não encontrado." }, { status: 404 });
    }
    const bytes = fs.readFileSync(resolvido.caminho);
    if (resolvido.mime.startsWith("text/html")) {
      return servirPagina(item.nome, bytes.toString("utf8"), dadosIniciais, opcoes);
    }
    return new Response(bytes, { status: 200, headers: cabecalhosArquivo(resolvido.mime) });
  };

  const opcoesDeRequisicao = (c: { req: { query: (k: string) => string | undefined; header: (k: string) => string | undefined } }) => {
    const versaoQ = c.req.query("versao");
    const temaQ = c.req.query("tema");
    const n = versaoQ ? Number.parseInt(versaoQ, 10) : NaN;
    const versao = Number.isInteger(n) && n > 0 ? n : null;
    const tema: "claro" | "escuro" | undefined =
      temaQ === "escuro" || temaQ === "claro" ? temaQ : undefined;
    return {
      versao,
      tema,
      solta: c.req.query("solta") === "1",
      quadro: c.req.query("quadro") === "1",
      baixar: c.req.query("baixar") === "1",
      destino: c.req.header("sec-fetch-dest")?.toLowerCase(),
    };
  };

  app.get("/arquivos/:itemId", (c) =>
    servirArquivoBiblioteca(c.req.param("itemId"), undefined, opcoesDeRequisicao(c)),
  );
  app.get("/arquivos/:itemId/", (c) =>
    servirArquivoBiblioteca(c.req.param("itemId"), undefined, opcoesDeRequisicao(c)),
  );
  app.get("/arquivos/:itemId/*", (c) => {
    const itemId = c.req.param("itemId");
    const prefixo = `/arquivos/${itemId}/`;
    const sub = c.req.path.startsWith(prefixo) ? c.req.path.slice(prefixo.length) : "";
    return servirArquivoBiblioteca(itemId, sub, opcoesDeRequisicao(c));
  });

  app.get("/anexos/:id", (c) => {
    const reg = deps.repoMensagens.buscarAnexo(c.req.param("id"));
    if (!reg) return c.json({ erro: "Anexo não encontrado." }, 404);
    const caminho = path.join(deps.config.pastaAnexos, reg.caminho);
    if (!fs.existsSync(caminho)) return c.json({ erro: "Arquivo do anexo não encontrado." }, 404);
    const bytes = fs.readFileSync(caminho);
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": reg.mime,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        // O cabeçalho só aceita ASCII: emoji no nome derrubava o download.
        "Content-Disposition": cabecalhoDownload(reg.nome).replace(/^attachment/, "inline"),
      },
    });
  });
}

export function registrarBiblioteca(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  api.get("/biblioteca", (c) => {
    const ordemQ = c.req.query("ordem");
    const ordem =
      ordemQ === "nome" || ordemQ === "tamanho" || ordemQ === "criadoEm" || ordemQ === "atualizadoEm"
        ? ordemQ
        : "atualizadoEm";
    const sentido = c.req.query("sentido") === "asc" ? "asc" : "desc";
    const tipoQ = c.req.query("tipo");
    const tipo = tipoQ === "pagina" || tipoQ === "arquivo" || tipoQ === "imagem" ? tipoQ : undefined;
    const itens = deps.biblioteca.listar({
      botId: c.req.query("botId") || undefined,
      tipo,
      busca: c.req.query("busca") || undefined,
      ordem,
      sentido,
    });
    return c.json(itens);
  });

  api.patch("/itens/:id", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as Partial<{
      nome: string;
      descricao: string;
      fixado: boolean;
    }> | null;
    if (!body) return c.json({ erro: "Corpo JSON inválido." }, 400);
    const item = deps.biblioteca.atualizarMetadados(c.req.param("id"), body);
    if (!item) return c.json({ erro: "Item não encontrado." }, 404);
    deps.barramento.emitir({ tipo: "item", item });
    return c.json(item);
  });

  api.delete("/itens/:id", (c) => {
    const item = deps.biblioteca.remover(c.req.param("id"));
    if (!item) return c.json({ erro: "Item não encontrado." }, 404);
    deps.barramento.emitir({ tipo: "item.removido", id: item.id, botId: item.botId });
    return c.json({ ok: true });
  });

  // Dados persistidos da página (timobot.dados e localStorage real).
  api.get("/itens/:id/dados", (c) => {
    try {
      const resumo = deps.biblioteca.listarDados(c.req.param("id"));
      return c.json(resumo);
    } catch (erro) {
      if (erro instanceof ErroDadosPagina) return c.json({ erro: erro.message }, erro.status as 400 | 404 | 413);
      throw erro;
    }
  });

  api.get("/itens/:id/dados/:chave", (c) => {
    try {
      const entrada = deps.biblioteca.lerDado(c.req.param("id"), c.req.param("chave"));
      if (!entrada) return c.json({ erro: "Chave não encontrada." }, 404);
      return c.json(entrada);
    } catch (erro) {
      if (erro instanceof ErroDadosPagina) return c.json({ erro: erro.message }, erro.status as 400 | 404 | 413);
      throw erro;
    }
  });

  api.put("/itens/:id/dados/:chave", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as { valor?: unknown } | null;
    if (!body || typeof body !== "object" || !("valor" in body)) {
      return c.json({ erro: "Envie um objeto JSON com o campo valor." }, 400);
    }
    const por = pessoaDe(c)?.conta.id ?? "pessoa";
    try {
      const { item, entrada } = deps.biblioteca.guardarDado(c.req.param("id"), c.req.param("chave"), body.valor, por);
      deps.barramento.emitir({ tipo: "item", item });
      return c.json(entrada);
    } catch (erro) {
      if (erro instanceof ErroDadosPagina) return c.json({ erro: erro.message }, erro.status as 400 | 404 | 413);
      throw erro;
    }
  });

  api.delete("/itens/:id/dados/:chave", (c) => {
    try {
      const { item, removida } = deps.biblioteca.removerDado(c.req.param("id"), c.req.param("chave"));
      if (removida) deps.barramento.emitir({ tipo: "item", item });
      return c.json({ ok: true, removida });
    } catch (erro) {
      if (erro instanceof ErroDadosPagina) return c.json({ erro: erro.message }, erro.status as 400 | 404 | 413);
      throw erro;
    }
  });

  // Histórico de versões da página (até 20 anteriores).
  api.get("/itens/:id/versoes", (c) => {
    const item = deps.biblioteca.buscar(c.req.param("id"));
    if (!item || item.tipo !== "pagina") return c.json({ erro: "Página não encontrada." }, 404);
    return c.json(deps.biblioteca.listarVersoes(item.id));
  });

  api.post("/itens/:id/versoes/:numero/restaurar", async (c) => {
    const numero = Number.parseInt(c.req.param("numero"), 10);
    let restaurado;
    try {
      restaurado = deps.biblioteca.restaurarVersao(c.req.param("id"), numero);
    } catch (erro) {
      if (erro instanceof ErroPaginaRecusada) return c.json({ erro: erro.message }, 400);
      throw erro;
    }
    if (!restaurado) return c.json({ erro: "Versão não encontrada." }, 404);
    const arquivo = deps.biblioteca.resolverArquivo(restaurado.item.id);
    if (arquivo) {
      const html = fs.readFileSync(arquivo.caminho, "utf8");
      const dadosIniciais = deps.biblioteca.listarDados(restaurado.item.id).dados;
      void conferirPagina({
        htmlFinal: injetarKit(html, { dadosIniciais }),
        pastaItem: deps.biblioteca.pastaDoItem(restaurado.item.id),
        gerarMiniatura: true,
      });
    }
    deps.barramento.emitir({ tipo: "item", item: restaurado.item });
    return c.json(restaurado);
  });

  api.post("/anexos", async (c) => {
    const buf = Buffer.from(await c.req.arrayBuffer());
    if (buf.length === 0) return c.json({ erro: "Corpo do anexo está vazio." }, 400);
    if (buf.length > LIMITE_ANEXO_BYTES) {
      return c.json({ erro: "Anexo maior que o limite de 25 MB." }, 413);
    }

    const nomeBruto = c.req.header("x-nome") || "anexo";
    let nome = nomeBruto;
    try {
      nome = decodeURIComponent(nomeBruto);
    } catch {
      nome = nomeBruto;
    }
    nome = path.basename(nome).trim() || "anexo";

    const mime = c.req.header("content-type")?.split(";")[0]?.trim() || "application/octet-stream";
    const id = `an_${crypto.randomBytes(6).toString("hex")}`;
    const nomeArquivo = `${id}_${nome.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    fs.writeFileSync(path.join(deps.config.pastaAnexos, nomeArquivo), buf);

    const reg = deps.repoMensagens.criarAnexo({
      id,
      nome,
      mime,
      tamanho: buf.length,
      caminho: nomeArquivo,
    });

    const anexo: Anexo = {
      id: reg.id,
      nome: reg.nome,
      mime: reg.mime,
      tamanho: reg.tamanho,
      url: reg.url,
    };
    return c.json(anexo, 201);
  });
}
