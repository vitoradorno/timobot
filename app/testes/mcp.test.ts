import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";

function parsearSseJson(texto: string): Record<string, unknown> {
  for (const linha of texto.split(/\r?\n/)) {
    if (linha.startsWith("data:")) {
      return JSON.parse(linha.slice(5).trim()) as Record<string, unknown>;
    }
  }
  throw new Error(`SSE sem bloco data: ${texto}`);
}

describe("servidor MCP por HTTP", () => {
  let tmpDir: string;
  let srv: ServidorDeTeste;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-mcp-"));
    srv = await subirServidor({ pastaDados: tmpDir });
  });

  after(async () => {
    await srv.fechar();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("atende initialize, notifications/initialized, ping, tools/list, tools/call em SSE e recusa GET", async () => {
    const timo = srv.repoBots.buscarPrincipal()!;
    const pastaBot = path.join(srv.config.pastaBots, timo.id);
    fs.mkdirSync(pastaBot, { recursive: true });
    fs.writeFileSync(path.join(pastaBot, "relatorio.txt"), "Conteudo do relatorio");

    const ac = new AbortController();
    const ctx = srv.mcp.registrar({
      rodadaId: "r_teste",
      botId: timo.id,
      conversaId: timo.id,
      principal: true,
      profundidade: 0,
      pastaBot,
      sinal: ac.signal,
      falarComBot: async () => "Resposta do colega",
    });

    const url = `${srv.url}/mcp/${ctx.codigo}`;

    // GET responde 405
    const resGet = await srv.fetch(url);
    assert.equal(resGet.status, 405);

    // initialize
    const resInit = await srv.fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }),
    });
    assert.equal(resInit.status, 200);
    const initJson = (await resInit.json()) as { result: { serverInfo: { name: string } } };
    assert.equal(initJson.result.serverInfo.name, "timobot");

    // notifications/initialized -> 202
    const resNotif = await srv.fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    assert.equal(resNotif.status, 202);

    // ping
    const resPing = await srv.fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping" }),
    });
    assert.equal(resPing.status, 200);

    // tools/list (bot principal vê listar_bots e criar_bot)
    const resList = await srv.fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list" }),
    });
    const listJson = (await resList.json()) as { result: { tools: Array<{ name: string }> } };
    const nomes = listJson.result.tools.map((t) => t.name);
    assert.ok(nomes.includes("perguntar"));
    assert.ok(nomes.includes("criar_rotina"));
    assert.ok(nomes.includes("criar_pagina"));
    assert.ok(nomes.includes("listar_bots"));
    assert.ok(nomes.includes("pedir_permissao"));

    // tools/call: lembrar -> text/event-stream
    const resLembrar = await srv.fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "lembrar", arguments: { texto: "Gosta de café sem açúcar" } },
      }),
    });
    assert.equal(resLembrar.status, 200);
    assert.ok(resLembrar.headers.get("content-type")?.includes("text/event-stream"));
    const bodyLembrar = parsearSseJson(await resLembrar.text());
    assert.ok(bodyLembrar.result);
    assert.equal(srv.repoConhecimento.listarMemorias(timo.id).length, 1);

    // tools/call: guardar_arquivo e criar_habilidade + ler_habilidade
    const resArq = await srv.fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "guardar_arquivo", arguments: { caminho: "relatorio.txt", nome: "Relatório" } },
      }),
    });
    assert.equal(resArq.status, 200);
    const resHab = await srv.fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "criar_habilidade",
          arguments: { nome: "resumo", descricao: "Resumo rápido", conteudo: "Passo 1: ler tudo" },
        },
      }),
    });
    assert.equal(resHab.status, 200);

    const resLerHab = await srv.fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "ler_habilidade", arguments: { nome: "resumo" } },
      }),
    });
    const lerHabJson = parsearSseJson(await resLerHab.text()) as {
      result: { content: Array<{ text: string }> };
    };
    assert.ok(lerHabJson.result.content[0].text.includes("Passo 1: ler tudo"));

    // Ao revogar, o código morre com a rodada (404)
    srv.mcp.revogar(ctx.codigo);
    const resMorto = await srv.fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 8, method: "ping" }),
    });
    assert.equal(resMorto.status, 404);
  });
});
