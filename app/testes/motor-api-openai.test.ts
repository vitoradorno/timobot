import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import { it, type TestContext } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { chamarOpenAi } from "../servidor/motores/api/openai.ts";
import { custoDaChamada, precoDoModelo } from "../servidor/motores/api/precos.ts";
import type { EventoFluxoModelo, PedidoChamadaModelo } from "../servidor/motores/api/tipos.ts";

interface Corpo {
  input: unknown[];
  messages: Record<string, unknown>[];
  tools?: unknown[];
  tool_choice?: string;
  reasoning?: { effort: string };
  reasoning_effort?: string;
  store?: boolean;
  include?: string[];
}

async function servidor(t: TestContext, responder: (corpo: Corpo, i: number) => unknown[] | string) {
  const pedidos: { corpo: Corpo; url?: string; headers: http.IncomingHttpHeaders }[] = [];
  const srv = http.createServer(async (req, res) => {
    let dados = "";
    for await (const trecho of req) dados += trecho;
    const corpo: Corpo = JSON.parse(dados);
    const i = pedidos.push({ corpo, headers: req.headers, url: req.url }) - 1;
    const eventos = responder(corpo, i);
    if (typeof eventos === "string") {
      res.writeHead(400).end(JSON.stringify({ error: { message: eventos } }));
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const evento of eventos) res.write(`data: ${typeof evento === "string" ? evento : JSON.stringify(evento)}\n\n`);
    res.end();
  });
  srv.listen(0, "127.0.0.1");
  await once(srv, "listening");
  t.after(() => { srv.close(); srv.closeAllConnections(); });
  const local = srv.address();
  assert.ok(local && typeof local !== "string");
  const p: PedidoChamadaModelo = {
    provedor: "openai", modelo: "gpt-6.3-astra", chave: "", endereco: `http://127.0.0.1:${local.port}/v1`,
    mensagens: [{ papel: "usuario", conteudo: [{ tipo: "texto", texto: "Confira" }] }],
    sistema: "Teste", esforco: "max", sinal: new AbortController().signal,
    ferramentas: [{ nome: "ler", descricao: "Lê", esquema: { type: "object", properties: {} } }],
  };
  async function chamar() {
    const eventos: EventoFluxoModelo[] = [];
    for await (const ev of chamarOpenAi(p)) eventos.push(ev);
    return eventos;
  }
  return { p, pedidos, chamar };
}

function continuar(p: PedidoChamadaModelo, eventos: EventoFluxoModelo[]) {
  const brutos = eventos.filter(e => e.tipo === "bruto");
  assert.equal(brutos.length, 1);
  assert.equal(eventos.at(-1)?.tipo, "parada");
  const chamadas = eventos.filter(e => e.tipo === "chamada").map(e => e.chamada);
  p.mensagens.push({ papel: "assistente", texto: "", chamadas, bruto: brutos[0].bruto });
  for (const ch of chamadas) p.mensagens.push({
    papel: "ferramenta", nome: ch.nome, chamadaId: ch.id, erro: false, conteudo: [{ tipo: "texto", texto: "ok" }],
  });
}

it("Responses preserva os itens cifrados e a fase em duas ferramentas sucessivas", async t => {
  const voltas = [0, 1].map(i => [
    { type: "reasoning", id: "rs_" + i, encrypted_content: "cifra" + i, summary: [] },
    { type: "message", role: "assistant", phase: "commentary", content: [{ type: "output_text", text: "Conferindo" }] },
    { type: "function_call", call_id: "c" + i, name: "ler", arguments: "{ }", status: "completed" },
  ]);
  const { p, chamar, pedidos } = await servidor(t, (corpo, i) => {
    if (i < 3) {
      for (let j = 0; j < i; j++) {
        const inicio = 1 + 4 * j;
        if (!isDeepStrictEqual(corpo.input.slice(inicio, inicio + 3), voltas[j])) return "Histórico inválido";
      }
    }
    const output = voltas[i] ?? [];
    return [
      ...(output.length ? [
        { type: "response.output_item.added", output_index: 1, item: { ...output[1], content: [] } },
        { type: "response.output_text.delta", output_index: 1, delta: "Conferindo" },
        { type: "response.output_item.done", output_index: 1, item: output[1] },
      ] : []),
      { type: "response.completed", response: { output, usage: {
        input_tokens: 100, input_tokens_details: { cached_tokens: 65 }, output_tokens: 50,
        output_tokens_details: { reasoning_tokens: 30 },
      } } },
    ];
  });
  for (let i = 0; i < 2; i++) {
    const eventos = await chamar();
    assert.equal(eventos.filter(e => e.tipo === "nota").length, 1);
    assert.ok(!eventos.some(e => e.tipo === "texto"));
    continuar(p, eventos);
  }
  p.semUsarFerramentas = true;
  const fim = await chamar();
  assert.deepEqual(fim.find(e => e.tipo === "uso")?.uso, { entrada: 35, saida: 50, cacheLeitura: 65, cacheEscrita: 0, custoUsd: 0 });
  const { corpo, url } = pedidos[2];
  assert.equal(url, "/v1/responses");
  assert.equal(corpo.store, false);
  assert.deepEqual(corpo.include, ["reasoning.encrypted_content"]);
  assert.equal(corpo.reasoning?.effort, "max");
  assert.equal(corpo.tool_choice, "none");
  assert.deepEqual(corpo.tools, pedidos[0].corpo.tools);
  p.semRaciocinioAntigo = true;
  await chamar();
  assert.doesNotMatch(JSON.stringify(pedidos[3].corpo.input), /cifra|commentary/);
});

const fimChat = [{ choices: [{ delta: {}, finish_reason: "stop" }] }, "[DONE]"];

for (const provedor of ["openrouter", "gemini", "compativel"] as const) {
  it(`${provedor} preserva o raciocínio no chat até o corte de histórico`, async t => {
    const extra = { google: { thought_signature: "assinatura" } };
    const detalhes = [{ type: "reasoning.encrypted", data: "cifra", index: 0 }];
    const chamada = { id: "c", type: "function", function: { name: "ler", arguments: "{ }" },
      ...(provedor === "gemini" ? { extra_content: extra } : {}) };
    const campos = provedor === "openrouter" ? { reasoning_details: detalhes }
      : provedor === "compativel" ? { reasoning_content: "pensamento" } : {};
    const esperado = { role: "assistant", content: null, ...campos, tool_calls: [chamada] };
    const { p, chamar, pedidos } = await servidor(t, (corpo, i) => {
      if (i === 1 && !isDeepStrictEqual(corpo.messages[2], esperado)) return "Assinatura perdida";
      if (i) return fimChat;
      return [
        { choices: [{ delta: { ...campos, tool_calls: [{ index: 0, ...chamada }] }, finish_reason: "tool_calls" }] },
        { choices: [], usage: { prompt_tokens: 40, prompt_tokens_details: { cached_tokens: 25 }, completion_tokens: 12, cost: 0.01 } },
        "[DONE]",
      ];
    });
    p.provedor = provedor;
    p.modelo = { openrouter: "openai/gpt-6.2-sol", gemini: "gemini-4-neon", compativel: "deepseek-v4-pro" }[provedor];
    const eventos = await chamar();
    assert.deepEqual(eventos.find(e => e.tipo === "uso")?.uso, { entrada: 15, saida: 12, cacheLeitura: 25, cacheEscrita: 0, custoUsd: 0.01 });
    continuar(p, eventos);
    await chamar();
    const { headers, corpo } = pedidos[0];
    assert.equal(headers["http-referer"], undefined);
    if (provedor === "openrouter") {
      assert.equal(headers["x-title"], "Timobot");
      assert.equal(corpo.reasoning?.effort, "max");
    } else assert.equal(corpo.reasoning_effort, provedor === "gemini" ? "xhigh" : "max");
    p.semRaciocinioAntigo = true;
    await chamar();
    const historico = JSON.stringify(pedidos[2].corpo.messages);
    assert.doesNotMatch(historico, /assinatura|cifra|pensamento/);
    if (provedor === "gemini") assert.match(historico, /skip_thought_signature_validator/);
  });
}

it("lembra a recusa de esforço por modelo e remove ferramentas só quando necessário", async t => {
  const { p, chamar, pedidos } = await servidor(t, (_, i) =>
    i === 0 ? "Unsupported reasoning_effort" : i === 1 ? "Unsupported tool_choice" : fimChat);
  p.provedor = "compativel";
  p.semUsarFerramentas = true;
  await chamar();
  await chamar();
  p.modelo = "gpt-4o";
  await chamar();
  assert.deepEqual(pedidos.map(x => x.corpo.reasoning_effort), ["max", undefined, undefined, undefined, undefined]);
  assert.deepEqual(pedidos.map(x => x.corpo.tools?.length), [1, 1, undefined, 1, 1]);
});

it("corte interrompe chamadas incompletas e recusa não vira texto", async t => {
  const { p, chamar } = await servidor(t, (_, i) => [
    [{ type: "response.output_item.added", output_index: 0, item: { type: "function_call", call_id: "c", name: "ler" } },
     { type: "response.function_call_arguments.delta", output_index: 0, delta: "{" },
     { type: "response.incomplete", response: { output: [], incomplete_details: { reason: "max_output_tokens" } } }],
    [{ type: "response.completed", response: { output: [{ type: "message", content: [{ type: "refusal", refusal: "x" }] }] } }],
    [{ choices: [{ delta: { tool_calls: [{ index: 0, id: "c", function: { name: "ler", arguments: "{" } }] }, finish_reason: "length" }] }],
    [{ choices: [{ delta: { refusal: "x" }, finish_reason: "stop" }] }],
  ][i]);
  for (const provedor of ["openai", "compativel"] as const) {
    p.provedor = provedor;
    const corte = await chamar();
    assert.ok(corte.find(e => e.tipo === "chamada")?.chamada.erroParse);
    assert.deepEqual(corte.at(-1), { tipo: "parada", motivo: "tamanho" });
    const filtro = await chamar();
    assert.deepEqual(filtro.at(-1), { tipo: "parada", motivo: "filtro" });
    assert.ok(!filtro.some(e => e.tipo === "texto"));
  }
});

it("custo: vale o que o provedor informou; sem isso, a conta pela tabela; sem preço conhecido, zero", () => {
  const uso = { entrada: 1_000_000, saida: 100_000, cacheLeitura: 1_000_000, cacheEscrita: 0, custoUsd: 0 };
  assert.equal(custoDaChamada("openrouter", "openai/gpt-6.2-sol", { ...uso, custoUsd: 0.42 }), 0.42);
  assert.equal(Number(custoDaChamada("openai", "gpt-6.2-sol", uso).toFixed(4)), 3.2);
  assert.equal(Number(custoDaChamada("gemini", "gemini-4-neon", uso).toFixed(4)), 4.8);
  assert.equal(custoDaChamada("compativel", "modelo-de-casa", uso), 0);
  assert.equal(precoDoModelo("openai", "gpt-99-novo"), null);
});
