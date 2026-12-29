// Uma falha numa tarefa, num motor ou num aplicativo não derruba o servidor nem deixa o bot preso.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough, Readable } from "node:stream";
import { test, type TestContext } from "node:test";
import { setTimeout as esperar } from "node:timers/promises";
// O servidor vem primeiro: os módulos do aplicativo têm um ciclo que só fecha nesta ordem.
import { subirServidor } from "./apoio/servidor.ts";
import { ClienteMcpHttp } from "../servidor/aplicativos/cliente.ts";
import type { Rede } from "../servidor/aplicativos/rede.ts";
import type { ServidorMcp } from "../servidor/mcp.ts";
import { MotorClaude } from "../servidor/motores/claude.ts";
import { MotorCodex } from "../servidor/motores/codex.ts";
import type { PedidoRodada } from "../servidor/motores/tipos.ts";

test("pasta do bot que não dá para criar vira erro na conversa, e o bot continua atendendo", async (t) => {
  const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-quedas-"));
  const s = await subirServidor({ pastaDados });
  t.after(async () => { await s.fechar(); fs.rmSync(pastaDados, { recursive: true, force: true }); });
  const bot = s.repoBots.criar({ nome: "Bia", motor: "simulado" });
  const pasta = path.join(s.config.pastaBots, bot.id);
  fs.mkdirSync(s.config.pastaBots, { recursive: true });
  fs.writeFileSync(pasta, "um arquivo no lugar da pasta");

  let avisos = 0;
  const mandar = (mensagem: string) =>
    new Promise<string>((resolve) => {
      s.rodadas.enfileirar({
        conversaId: bot.id, botId: bot.id, origem: "conversa", mensagem,
        aoTerminar: (r) => { avisos++; resolve(r); },
      });
    });

  assert.equal(await mandar("bom dia"), "");
  assert.equal(s.repoRodadas.listarPorBot(bot.id)[0].estado, "erro");
  assert.equal(s.repoBots.buscar(bot.id)?.estado, "erro");
  assert.equal(s.repoMensagens.listar(bot.id).mensagens.at(-1)?.tipo, "erro");

  fs.rmSync(pasta);
  assert.notEqual(await mandar("e agora?"), "");
  assert.equal(avisos, 2);
});

/** Põe um programa falso na frente do PATH só durante o teste. */
function programaFalso(t: TestContext, nome: string, roteiro: string): string {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-falso-"));
  fs.writeFileSync(path.join(pasta, nome), `#!/bin/sh\n${roteiro}\n`, { mode: 0o755 });
  const antes = process.env.PATH;
  process.env.PATH = `${pasta}${path.delimiter}/usr/bin:/bin`;
  t.after(() => { process.env.PATH = antes; fs.rmSync(pasta, { recursive: true, force: true }); });
  return pasta;
}

function pedido(pasta: string, sinal: AbortSignal): PedidoRodada {
  return {
    botId: "b", pasta, sinal, sistema: "s", mensagem: "oi", conectores: [], mcpUrl: "http://127.0.0.1/mcp/x",
  } as unknown as PedidoRodada;
}

test("Claude que fechou a entrada vira erro da vez, sem derrubar o servidor", async (t) => {
  const pasta = programaFalso(t, "claude", [
    "read -r entrada",
    "exec 0<&-",
    `echo '{"type":"result","result":"ok","is_error":false}'`,
    "sleep 2",
  ].join("\n"));
  const motor = new MotorClaude({ vincularApelido() {}, desvincularApelido() {} } as unknown as ServidorMcp);
  t.after(() => motor.encerrar());
  const sinal = new AbortController().signal;
  const rodar = async () => {
    const tipos: string[] = [];
    for await (const ev of motor.rodar(pedido(pasta, sinal))) tipos.push(ev.tipo);
    return tipos;
  };
  await rodar();
  assert.deepEqual(await rodar(), ["erro"]);
});

test("Codex que não obedece à parada é morto e a vez acaba", async (t) => {
  const pasta = programaFalso(t, "codex", [
    "trap '' TERM",
    `echo '{"type":"thread.started","thread_id":"x"}'`,
    "sleep 20",
  ].join("\n"));
  const parar = new AbortController();
  const inicio = Date.now();
  for await (const ev of new MotorCodex().rodar(pedido(pasta, parar.signal))) {
    if (ev.tipo === "sessao") parar.abort();
  }
  assert.ok(Date.now() - inicio < 10_000, "a vez não acabou");
});

/** Aplicativo de mentira no transporte antigo (SSE). `direto` responde no próprio POST. */
function aplicativoAntigo(modo: { direto?: boolean; demora?: number }): Rede {
  let fluxo: PassThrough;
  const resposta = (statusCode: number, corpo = "", tipo = "application/json") =>
    Object.assign(Readable.from(corpo ? [corpo] : []), { statusCode, headers: { "content-type": tipo } });
  return {
    conferir: async () => "127.0.0.1",
    abrir: async (url: string, p: { metodo?: string; corpo?: string; sinal: AbortSignal }) => {
      if (p.metodo === "GET") {
        if (modo.demora) await esperar(modo.demora);
        fluxo = Object.assign(new PassThrough(), { statusCode: 200, headers: { "content-type": "text/event-stream" } });
        p.sinal.addEventListener("abort", () => fluxo.destroy(), { once: true });
        fluxo.write("event: endpoint\ndata: /envios\n\n");
        return fluxo;
      }
      if (url.endsWith("/sse")) return resposta(405);
      const { id, method } = JSON.parse(p.corpo!);
      if (!id) return resposta(202);
      const corpo = JSON.stringify({ jsonrpc: "2.0", id, result: method === "initialize" ? {} : { tools: [] } });
      if (modo.direto) return resposta(200, corpo);
      fluxo.write(`data: ${corpo}\n\n`);
      return resposta(202);
    },
  } as unknown as Rede;
}

test("aplicativo antigo que responde no próprio envio não derruba o servidor quando o prazo vence", async () => {
  const cliente = new ClienteMcpHttp({ endereco: "https://app.invalid/sse", rede: aplicativoAntigo({ direto: true }), tempoLimiteMs: 100 });
  await cliente.inicializar();
  assert.deepEqual(await cliente.listarFerramentas(), []);
  await esperar(200); // o teste falha sozinho se sobrar uma promessa rejeitada
  await cliente.fechar();
});

test("o prazo para abrir a conexão antiga vale também para os cabeçalhos", async () => {
  const cliente = new ClienteMcpHttp({ endereco: "https://app.invalid/sse", rede: aplicativoAntigo({ demora: 250 }), tempoLimiteMs: 100 });
  await assert.rejects(cliente.inicializar(), /demor|tempo/i);
  await cliente.fechar();
});
