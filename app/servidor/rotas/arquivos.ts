import fs from "node:fs";
import { Readable } from "node:stream";
import type { Context, Hono } from "hono";
import {
  ErroArquivo,
  LIMITE_ENVIO_ARQUIVO_BYTES,
  abrirArquivoBotParaLeitura,
  apagarNoBot,
  cabecalhoDownload,
  criarPastaNoBot,
  listarPastaBot,
  moverNoBot,
  salvarUploadNoBot,
} from "../computador/arquivos.ts";
import { DadosDasPastas } from "../computador/pasta-dados.ts";
import { pastaDoBot } from "../config.ts";
import { type AmbienteDoEspaco, exigirPapel } from "./ambiente.ts";
import { type DependenciasRotas, lerCorpoJson } from "./comum.ts";

function responderErroArquivo(c: Context<AmbienteDoEspaco>, erro: unknown): Response {
  // O resto do envio recusado ainda está a caminho: a conexão não serve para o próximo pedido.
  if (erro instanceof ErroArquivo && erro.status === 413) c.header("Connection", "close");
  if (erro instanceof ErroArquivo) {
    return c.json({ erro: erro.message }, erro.status);
  }
  const msg = erro instanceof Error ? erro.message : "Não foi possível completar a operação nos arquivos.";
  return c.json({ erro: msg }, 500);
}

async function lerBytesAteLimite(req: Request, limite: number): Promise<Buffer> {
  const tamanhoDeclarado = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(tamanhoDeclarado) && tamanhoDeclarado > limite) {
    throw new ErroArquivo(413, "Envie arquivos de até 25 MB.");
  }
  if (!req.body) return Buffer.alloc(0);
  const pedacos: Uint8Array[] = [];
  let total = 0;
  for await (const pedaco of req.body) {
    total += pedaco.byteLength;
    if (total > limite) throw new ErroArquivo(413, "Envie arquivos de até 25 MB.");
    pedacos.push(pedaco);
  }
  return Buffer.concat(pedacos);
}

export function registrarArquivosComputador(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  const dadosDasPastas = new DadosDasPastas(deps.config);
  const exigirMembro = exigirPapel("membro");

  const pastaVerificada = (id: string): string | null => {
    if (!deps.repoBots.buscar(id)) return null;
    return pastaDoBot(deps.config, id);
  };

  api.get("/bots/:id/arquivos", exigirMembro, (c) => {
    const pasta = pastaVerificada(c.req.param("id"));
    if (!pasta) return c.json({ erro: "Bot não encontrado." }, 404);
    try {
      const caminho = c.req.query("caminho") ?? "";
      return c.json(listarPastaBot(pasta, caminho));
    } catch (erro) {
      return responderErroArquivo(c, erro);
    }
  });

  api.get("/bots/:id/arquivos/baixar", exigirMembro, (c) => {
    const pasta = pastaVerificada(c.req.param("id"));
    if (!pasta) return c.json({ erro: "Bot não encontrado." }, 404);
    try {
      const caminho = c.req.query("caminho") ?? "";
      const { fd, nome, mime, tamanho } = abrirArquivoBotParaLeitura(pasta, caminho);
      // O bot pode criar arquivo de qualquer tamanho: vai em fluxo, sem carregar na memória.
      const corpo = Readable.toWeb(fs.createReadStream("", { fd, start: 0, end: Math.max(0, tamanho - 1) }));
      if (tamanho === 0) void corpo.cancel();
      return new Response(tamanho === 0 ? null : (corpo as unknown as ReadableStream<Uint8Array>), {
        status: 200,
        headers: {
          "Content-Length": String(tamanho),
          "Content-Type": mime,
          "Content-Disposition": cabecalhoDownload(nome),
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'; sandbox",
          "Referrer-Policy": "no-referrer",
          "Cache-Control": "no-store",
        },
      });
    } catch (erro) {
      return responderErroArquivo(c, erro);
    }
  });

  api.post("/bots/:id/arquivos", exigirMembro, async (c) => {
    const pasta = pastaVerificada(c.req.param("id"));
    if (!pasta) return c.json({ erro: "Bot não encontrado." }, 404);
    try {
      const caminho = c.req.query("caminho") ?? "";
      const nome = c.req.header("x-nome") ?? "";
      if (!nome.trim()) return c.json({ erro: "Informe o nome do arquivo no cabeçalho X-Nome." }, 400);
      const bytes = await lerBytesAteLimite(c.req.raw, LIMITE_ENVIO_ARQUIVO_BYTES);
      const item = salvarUploadNoBot(pasta, caminho, nome, bytes);
      return c.json({ ok: true, item }, 201);
    } catch (erro) {
      return responderErroArquivo(c, erro);
    }
  });

  api.post("/bots/:id/arquivos/pasta", exigirMembro, async (c) => {
    const pasta = pastaVerificada(c.req.param("id"));
    if (!pasta) return c.json({ erro: "Bot não encontrado." }, 404);
    const body = (await lerCorpoJson(c.req.raw)) as { caminho?: unknown } | null;
    if (!body || typeof body.caminho !== "string" || !body.caminho.trim()) {
      return c.json({ erro: "Informe o caminho da nova pasta." }, 400);
    }
    try {
      const item = criarPastaNoBot(pasta, body.caminho);
      return c.json({ ok: true, item }, 201);
    } catch (erro) {
      return responderErroArquivo(c, erro);
    }
  });

  api.patch("/bots/:id/arquivos", exigirMembro, async (c) => {
    const pasta = pastaVerificada(c.req.param("id"));
    if (!pasta) return c.json({ erro: "Bot não encontrado." }, 404);
    const body = (await lerCorpoJson(c.req.raw)) as { caminho?: unknown; novo?: unknown } | null;
    if (!body || typeof body.caminho !== "string" || typeof body.novo !== "string") {
      return c.json({ erro: "Informe o caminho atual e o novo caminho." }, 400);
    }
    try {
      const item = moverNoBot(pasta, body.caminho, body.novo);
      return c.json({ ok: true, item });
    } catch (erro) {
      return responderErroArquivo(c, erro);
    }
  });

  api.delete("/bots/:id/arquivos", exigirMembro, (c) => {
    const id = c.req.param("id");
    const pasta = pastaVerificada(id);
    if (!pasta) return c.json({ erro: "Bot não encontrado." }, 404);
    try {
      const caminho = c.req.query("caminho") ?? "";
      const { pastaFicouVazia } = apagarNoBot(pasta, caminho);
      if (pastaFicouVazia) dadosDasPastas.limpar(id);
      return c.json({ ok: true });
    } catch (erro) {
      return responderErroArquivo(c, erro);
    }
  });

  api.get("/bots/:id/computador/dados", exigirMembro, (c) => {
    const id = c.req.param("id");
    const pasta = pastaVerificada(id);
    if (!pasta) return c.json({ erro: "Bot não encontrado." }, 404);
    return c.json({ fontes: dadosDasPastas.fontes(id) });
  });

  api.delete("/bots/:id/computador/dados", exigirMembro, (c) => {
    const id = c.req.param("id");
    if (!deps.repoBots.buscar(id)) return c.json({ erro: "Bot não encontrado." }, 404);
    dadosDasPastas.limpar(id);
    return c.json({ ok: true });
  });
}
