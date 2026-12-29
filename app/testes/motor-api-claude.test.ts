import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { converterMensagensAnthropic, montarBaseAnthropic } from "../servidor/motores/api/anthropic.ts";
import { capacidadesClaude, custoClaude, esforcoAceito } from "../servidor/motores/api/capacidades.ts";
import { MotorApi } from "../servidor/motores/api/motor.ts";
import type { OpcoesInternasApi } from "../servidor/motores/api/tipos.ts";
import type { EventoMotor, PedidoRodada } from "../servidor/motores/tipos.ts";

interface Enviado {
  url: string;
  headers: Headers;
  // biome-ignore lint: corpo livre só no teste
  corpo: any;
}

type Quadro = Record<string, unknown> & { type: string };

const usoInicial = { input_tokens: 1000, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };

function abertura(modelo = "claude-opus-5-5"): Quadro {
  return {
    type: "message_start",
    message: { id: "msg_1", type: "message", role: "assistant", model: modelo, content: [], stop_reason: null, usage: usoInicial },
  };
}
function fim(motivo: string, saida = 100): Quadro[] {
  return [
    { type: "message_delta", delta: { stop_reason: motivo, stop_sequence: null }, usage: { ...usoInicial, output_tokens: saida } },
    { type: "message_stop" },
  ];
}
function texto(indice: number, conteudo: string): Quadro[] {
  return [
    { type: "content_block_start", index: indice, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: indice, delta: { type: "text_delta", text: conteudo } },
    { type: "content_block_stop", index: indice },
  ];
}
function raciocinio(indice: number, recado: string, assinatura: string): Quadro[] {
  return [
    { type: "content_block_start", index: indice, content_block: { type: "thinking", thinking: "", signature: "" } },
    ...(recado ? [{ type: "content_block_delta", index: indice, delta: { type: "thinking_delta", thinking: recado } }] : []),
    { type: "content_block_delta", index: indice, delta: { type: "signature_delta", signature: assinatura } },
    { type: "content_block_stop", index: indice },
  ];
}
function ferramenta(indice: number, id: string, nome: string, pedacos: string[], fechar = true): Quadro[] {
  return [
    { type: "content_block_start", index: indice, content_block: { type: "tool_use", id, name: nome, input: {} } },
    ...pedacos.map((p) => ({ type: "content_block_delta", index: indice, delta: { type: "input_json_delta", partial_json: p } })),
    ...(fechar ? [{ type: "content_block_stop", index: indice }] : []),
  ];
}

function respostaSse(quadros: Quadro[]): Response {
  const corpo = quadros.map((q) => `event: ${q.type}\ndata: ${JSON.stringify(q)}\n\n`).join("");
  return new Response(corpo, { status: 200, headers: { "content-type": "text/event-stream" } });
}
function respostaErro(status: number, tipo: string, mensagem: string): Response {
  return new Response(JSON.stringify({ type: "error", error: { type: tipo, message: mensagem } }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Troca a internet por respostas prontas, na ordem. */
function internetFalsa(respostas: Array<(enviado: Enviado) => Response>) {
  const enviados: Enviado[] = [];
  const buscar = (async (alvo: string | URL | Request, init?: RequestInit) => {
    const enviado: Enviado = {
      url: String(alvo instanceof Request ? alvo.url : alvo),
      headers: new Headers(init?.headers),
      corpo: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    };
    enviados.push(enviado);
    const responder = respostas[enviados.length - 1];
    assert.ok(responder, `pedido a mais: nº ${enviados.length}`);
    return responder(enviado);
  }) as typeof fetch;
  return { enviados, buscar };
}

describe("MotorApi com Claude", () => {
  let pasta: string;
  before(() => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-claude-"));
    fs.writeFileSync(path.join(pasta, "nota.txt"), "tema: verão\n");
  });
  after(() => fs.rmSync(pasta, { recursive: true, force: true }));

  async function rodar(
    internet: { buscar: typeof fetch },
    extra: Partial<PedidoRodada> = {},
    opcoes: OpcoesInternasApi = {},
  ): Promise<EventoMotor[]> {
    const motor = new MotorApi({ atrasoBaseMs: 1, buscar: internet.buscar, ...opcoes });
    const eventos: EventoMotor[] = [];
    const pedido: PedidoRodada = {
      rodadaId: "rod_teste",
      botId: "bot_teste",
      credencial: { tipo: "chave", id: "c1", provedor: "anthropic", chave: "sk-ant-teste-000000", endereco: null, pasta },
      sessao: null,
      pasta,
      sistema: "Você é um bot de teste.",
      mensagem: "Leia a nota e me conte o tema.",
      anexos: [],
      modelo: "claude-opus-5-5",
      esforco: null,
      mcpUrl: "http://127.0.0.1:1/mcp/nenhum",
      conectores: [],
      sinal: new AbortController().signal,
      ...extra,
    };
    for await (const ev of motor.rodar(pedido)) eventos.push(ev);
    return eventos;
  }

  const falas = (eventos: EventoMotor[]) => {
    const baloes: string[] = [];
    let atual = "";
    for (const ev of eventos) {
      if (ev.tipo === "texto") atual += ev.acrescimo;
      if (ev.tipo === "texto.fim") {
        baloes.push(atual);
        atual = "";
      }
    }
    return atual ? [...baloes, atual] : baloes;
  };

  it("devolve o raciocínio assinado sem mexer, mostra o recado entre ferramentas e manda o esforço", async () => {
    const net = internetFalsa([
      () =>
        respostaSse([
          abertura(),
          ...raciocinio(0, "", "ass-1"),
          ...raciocinio(1, "Vou abrir a nota para conferir.", "ass-2"),
          ...ferramenta(2, "tu_1", "arquivo_ler", ['{"cami', 'nho":"nota.txt"}']),
          ...fim("tool_use"),
        ]),
      () => respostaSse([abertura(), ...texto(0, "O tema é verão."), ...fim("end_turn")]),
    ]);
    const eventos = await rodar(net, { esforco: "high" });

    assert.deepEqual(falas(eventos), ["Vou abrir a nota para conferir.", "O tema é verão."]);
    assert.equal(eventos.some((e) => e.tipo === "erro"), false);

    const [primeiro, segundo] = net.enviados;
    assert.match(primeiro.url, /^https:\/\/api\.anthropic\.com\/v1\/messages(\?|$)/);
    assert.deepEqual(primeiro.corpo.thinking, { type: "adaptive", display: "updates" });
    assert.deepEqual(primeiro.corpo.output_config, { effort: "high" });
    assert.equal(primeiro.corpo.fallbacks, "default");
    assert.match(primeiro.headers.get("anthropic-beta") ?? "", /server-side-fallback-2026-07-01/);
    assert.ok(primeiro.corpo.tools.every((t: { eager_input_streaming?: boolean }) => t.eager_input_streaming === true));
    for (const proibido of ["temperature", "top_p", "top_k", "betas"]) assert.equal(proibido in primeiro.corpo, false);

    // Mesma lista de ferramentas e mesmas instruções: é o que mantém o raciocínio e o cache valendo.
    assert.deepEqual(segundo.corpo.tools, primeiro.corpo.tools);
    assert.deepEqual(segundo.corpo.system, primeiro.corpo.system);
    const [, assistente, resultado] = segundo.corpo.messages;
    assert.equal(assistente.role, "assistant");
    assert.deepEqual(assistente.content.slice(0, 2), [
      { type: "thinking", thinking: "", signature: "ass-1" },
      { type: "thinking", thinking: "Vou abrir a nota para conferir.", signature: "ass-2" },
    ]);
    assert.deepEqual(
      { id: assistente.content[2].id, input: assistente.content[2].input },
      { id: "tu_1", input: { caminho: "nota.txt" } },
    );
    assert.equal(resultado.content[0].type, "tool_result");
    assert.match(resultado.content[0].content[0].text, /verão/);
    const marcas = JSON.stringify(segundo.corpo).match(/cache_control/g) ?? [];
    assert.ok(marcas.length <= 4, `marcas de cache: ${marcas.length}`);
  });

  it("recusa do modelo nunca roda a ferramenta e chega como aviso claro", async () => {
    const net = internetFalsa([
      () =>
        respostaSse([
          abertura(),
          ...ferramenta(0, "tu_1", "arquivo_escrever", ['{"caminho":"proibido.txt","conteudo":"x"}']),
          ...fim("refusal"),
        ]),
    ]);
    const eventos = await rodar(net);
    assert.equal(eventos.some((e) => e.tipo === "passo"), false);
    assert.equal(fs.existsSync(path.join(pasta, "proibido.txt")), false);
    const erro = eventos.find((e) => e.tipo === "erro");
    assert.match(erro?.tipo === "erro" ? erro.texto : "", /recusou este pedido/);
  });

  it("resposta cortada no tamanho continua no mesmo balão; pedido de ferramenta cortado não roda e é refeito", async () => {
    const texto1 = internetFalsa([
      () => respostaSse([abertura(), ...texto(0, "Primeira parte, "), ...fim("max_tokens")]),
      () => respostaSse([abertura(), ...texto(0, "segunda parte."), ...fim("end_turn")]),
    ]);
    assert.deepEqual(falas(await rodar(texto1)), ["Primeira parte, segunda parte."]);
    assert.match(texto1.enviados[1].corpo.messages.at(-1).content[0].text, /cortada no limite de tamanho/);

    const pedido = internetFalsa([
      () =>
        respostaSse([
          abertura(),
          ...ferramenta(0, "tu_1", "arquivo_escrever", ['{"caminho":"meio.txt","conteudo":"come'], false),
          ...fim("max_tokens"),
        ]),
      () => respostaSse([abertura(), ...texto(0, "Refiz em partes."), ...fim("end_turn")]),
    ]);
    const eventos = await rodar(pedido);
    assert.equal(eventos.some((e) => e.tipo === "passo"), false);
    assert.equal(fs.existsSync(path.join(pasta, "meio.txt")), false);
    assert.equal(pedido.enviados[1].corpo.messages.length, 1);
    assert.match(JSON.stringify(pedido.enviados[1].corpo.messages), /não rodou/);
  });

  it("modelo que não conhece um recurso novo recebe o pedido simples, e continua simples depois", async () => {
    const net = internetFalsa([
      () => respostaErro(400, "invalid_request_error", "output_config.effort: this model does not support effort"),
      () => respostaSse([abertura("claude-novo-9"), ...texto(0, "ok"), ...fim("end_turn")]),
      () => respostaSse([abertura("claude-novo-9"), ...texto(0, "ok de novo"), ...fim("end_turn")]),
    ]);
    assert.deepEqual(falas(await rodar(net, { modelo: "claude-novo-9", esforco: "high" })), ["ok"]);
    assert.deepEqual(falas(await rodar(net, { modelo: "claude-novo-9", esforco: "high" })), ["ok de novo"]);
    assert.equal(net.enviados.length, 3);
    for (const enviado of net.enviados.slice(1)) {
      for (const campo of ["thinking", "output_config", "fallbacks"]) assert.equal(campo in enviado.corpo, false);
    }
  });

  it("assinatura recusada: tenta de novo sem o raciocínio velho em vez de falhar", async () => {
    const net = internetFalsa([
      () =>
        respostaSse([
          abertura(),
          ...raciocinio(0, "", "ass-velha"),
          ...ferramenta(1, "tu_1", "arquivo_ler", ['{"caminho":"nota.txt"}']),
          ...fim("tool_use"),
        ]),
      () => respostaErro(400, "invalid_request_error", "messages.1.content.0: Invalid `signature` in `thinking` block"),
      () => respostaSse([abertura(), ...texto(0, "Verão."), ...fim("end_turn")]),
    ]);
    assert.deepEqual(falas(await rodar(net)), ["Verão."]);
    const tipos = (i: number) => net.enviados[i].corpo.messages[1].content.map((b: { type: string }) => b.type);
    assert.deepEqual(tipos(1), ["thinking", "tool_use"]);
    assert.deepEqual(tipos(2), ["tool_use"]);
    // Tirar o raciocínio não é motivo para perder os outros recursos.
    assert.deepEqual(net.enviados[2].corpo.thinking, { type: "adaptive", display: "updates" });
  });

  it("última volta mantém as ferramentas declaradas, proíbe o uso e avisa por mensagem", async () => {
    const net = internetFalsa([
      () => respostaSse([abertura(), ...ferramenta(0, "tu_1", "arquivo_listar", ["{}"]), ...fim("tool_use")]),
      () => respostaSse([abertura(), ...texto(0, "É isto que deu tempo."), ...fim("end_turn")]),
    ]);
    assert.deepEqual(falas(await rodar(net, {}, { maxVoltas: 2 })), ["É isto que deu tempo."]);
    const [primeiro, ultimo] = net.enviados;
    assert.equal(primeiro.corpo.tool_choice, undefined);
    assert.deepEqual(ultimo.corpo.tool_choice, { type: "none" });
    assert.deepEqual(ultimo.corpo.tools, primeiro.corpo.tools);
    assert.deepEqual(ultimo.corpo.system, primeiro.corpo.system);
    assert.match(ultimo.corpo.messages.at(-1).content.at(-1).text, /limite de passos/i);
  });

  it("outro Claude assume no meio: vale só o que ele pediu, e o custo é o dele", async () => {
    const net = internetFalsa([
      () =>
        respostaSse([
          abertura("claude-opus-4-8"),
          ...ferramenta(0, "tu_velha", "arquivo_ler", ['{"caminho":"nota.txt"}']),
          { type: "content_block_start", index: 1, content_block: { type: "fallback", from: { model: "claude-opus-5-5" }, to: { model: "claude-opus-4-8" } } },
          { type: "content_block_stop", index: 1 },
          ...texto(2, "Resposta do reserva."),
          ...fim("end_turn", 1000),
        ]),
    ]);
    const eventos = await rodar(net);
    assert.deepEqual(falas(eventos), ["Resposta do reserva."]);
    assert.equal(eventos.some((e) => e.tipo === "passo"), false);
    const uso = eventos.find((e) => e.tipo === "uso");
    // US$ 5 e US$ 25 por milhão: 1000 de entrada + 1000 de saída.
    assert.equal(uso?.tipo === "uso" ? Number(uso.uso.custoUsd.toFixed(4)) : null, 0.03);
  });

  it("endereço de outro serviço recebe só o que todo mundo entende", async () => {
    const net = internetFalsa([() => respostaSse([abertura(), ...texto(0, "oi"), ...fim("end_turn")])]);
    await rodar(net, {
      credencial: { tipo: "chave", id: "c1", provedor: "anthropic", chave: "chave-do-servico", endereco: "https://ia.exemplo.com/v1/messages", pasta },
    });
    const [unico] = net.enviados;
    assert.match(unico.url, /^https:\/\/ia\.exemplo\.com\/v1\/messages/);
    assert.equal(unico.headers.get("x-api-key"), "chave-do-servico");
    assert.equal("fallbacks" in unico.corpo, false);
    assert.equal(unico.corpo.tools.some((t: object) => "eager_input_streaming" in t), false);
  });
});

describe("Claude: conversa e capacidades", () => {
  it("fala só com raciocínio não volta, e a conversa começa por quem pede", () => {
    const convertidas = converterMensagensAnthropic([
      { papel: "assistente", texto: "Oi, sou a Clara.", chamadas: [] },
      { papel: "usuario", conteudo: [{ tipo: "texto", texto: "Oi" }] },
      { papel: "assistente", texto: "", chamadas: [], bruto: { de: "anthropic", blocos: [{ type: "thinking", thinking: "", signature: "a" }] } },
      { papel: "usuario", conteudo: [{ tipo: "texto", texto: "Continue" }] },
    ]);
    assert.deepEqual(convertidas.map((m) => m.role), ["user", "assistant", "user"]);
    assert.equal((convertidas[2].content as unknown[]).length, 2);
  });

  it("bruto de outro provedor é ignorado e vale o texto", () => {
    const [, fala] = converterMensagensAnthropic([
      { papel: "usuario", conteudo: [{ tipo: "texto", texto: "Oi" }] },
      { papel: "assistente", texto: "Olá", chamadas: [], bruto: { de: "openai", itens: [1] } },
    ]);
    assert.equal((fala.content as Array<{ text: string }>)[0].text, "Olá");
  });

  it("endereço vira base do jeito que vier; esforço cai para o que o modelo aceita; preço conhecido", () => {
    for (const endereco of [null, "", "https://api.anthropic.com/", "https://api.anthropic.com/v1", "https://api.anthropic.com/v1/messages"]) {
      assert.equal(montarBaseAnthropic(endereco), "https://api.anthropic.com");
    }
    assert.equal(montarBaseAnthropic("https://ia.exemplo.com/anthropic/v1/"), "https://ia.exemplo.com/anthropic");
    assert.equal(esforcoAceito("high", capacidadesClaude("claude-opus-5-5").esforcos), "high");
    assert.equal(esforcoAceito("high", capacidadesClaude("claude-haiku-4-5").esforcos), null);
    assert.ok(custoClaude("claude-opus-5-5", { entrada: 1_000_000, saida: 0, cacheLeitura: 0, cacheEscrita: 0 }) > 3.9);
  });
});
