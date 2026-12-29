import fs from "node:fs";
import path from "node:path";
import type { Hono } from "hono";
import { abrirArquivoBotParaLeitura, ErroArquivo } from "../computador/arquivos.ts";
import { pastaDoBot } from "../config.ts";
import { obterPreviaComCache } from "../documentos/cache.ts";
import { type AmbienteDoEspaco, exigirPapel } from "./ambiente.ts";
import type { DependenciasRotas } from "./comum.ts";

/** Rotas de prévia estruturada: itens da biblioteca, anexos de mensagens e arquivos do computador do bot. */
export function registrarDocumentos(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  api.get("/itens/:id/previa", async (c) => {
    const id = c.req.param("id");
    const item = deps.biblioteca.buscar(id);
    if (!item) {
      return c.json({ erro: "Item não encontrado." }, 404);
    }
    const resolvido = deps.biblioteca.resolverArquivo(id);
    if (!resolvido) {
      return c.json({ erro: "Arquivo do item não encontrado." }, 404);
    }
    const nome = path.extname(item.nome) ? item.nome : item.arquivo;
    const previa = await obterPreviaComCache(deps.config.pastaDados, resolvido.caminho, nome);
    return c.json(previa);
  });

  api.get("/anexos/:id/previa", async (c) => {
    const id = c.req.param("id");
    const anexo = deps.repoMensagens.buscarAnexo(id);
    if (!anexo) {
      return c.json({ erro: "Anexo não encontrado." }, 404);
    }
    const caminho = path.join(deps.config.pastaAnexos, anexo.caminho);
    if (!fs.existsSync(caminho)) {
      return c.json({ erro: "Arquivo do anexo não encontrado." }, 404);
    }
    const previa = await obterPreviaComCache(deps.config.pastaDados, caminho, anexo.nome);
    return c.json(previa);
  });

  api.get("/bots/:id/arquivos/previa", exigirPapel("membro"), async (c) => {
    const id = c.req.param("id");
    if (!deps.repoBots.buscar(id)) return c.json({ erro: "Bot não encontrado." }, 404);
    const pasta = pastaDoBot(deps.config, id);
    const relativo = c.req.query("caminho") ?? "";
    let aberto: ReturnType<typeof abrirArquivoBotParaLeitura>;
    try {
      aberto = abrirArquivoBotParaLeitura(pasta, relativo);
    } catch (erro) {
      if (erro instanceof ErroArquivo) return c.json({ erro: erro.message }, erro.status);
      throw erro;
    }
    try {
      // O descritor aponta para o arquivo já conferido, mesmo que o bot troque o nome por um atalho agora.
      const conferido = process.platform === "linux" ? `/proc/self/fd/${aberto.fd}` : path.join(pasta, relativo);
      return c.json(await obterPreviaComCache(deps.config.pastaDados, conferido, aberto.nome));
    } finally {
      fs.closeSync(aberto.fd);
    }
  });
}
