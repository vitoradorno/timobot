import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { ProvedorIa } from "../compartilhado/ia.ts";
import { MotorApi } from "../servidor/motores/api/motor.ts";
import type { EventoMotor, FerramentasDaRodada, PedidoRodada } from "../servidor/motores/tipos.ts";

interface RequisicaoRecebida {
  metodo: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  corpo: unknown;
}

type TratadorRota = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  corpo: unknown,
  indice: number,
) => void | Promise<void>;

async function criarServidorFalso() {
  let tratador: TratadorRota = (_req, res) => {
    res.writeHead(404).end();
  };
  let contador = 0;
  const recebidas: RequisicaoRecebida[] = [];

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const bruto = Buffer.concat(chunks).toString("utf8");
      let corpo: unknown = bruto;
      try {
        corpo = bruto ? JSON.parse(bruto) : null;
      } catch {
        // Mantém texto bruto.
      }
      const indice = contador++;
      recebidas.push({ metodo: req.method ?? "GET", url: req.url ?? "/", headers: req.headers, corpo });
      void Promise.resolve(tratador(req, res, corpo, indice)).catch(() => {
        if (!res.writableEnded) res.destroy();
      });
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  const porta = addr && typeof addr === "object" ? addr.port : 0;

  return {
    url: `http://127.0.0.1:${porta}`,
    recebidas,
    definir(fn: TratadorRota) {
      tratador = fn;
      contador = 0;
      recebidas.length = 0;
    },
    async fechar() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function escreverSse(res: http.ServerResponse, dados: unknown, evento?: string): void {
  if (evento) res.write(`event: ${evento}\n`);
  res.write(`data: ${typeof dados === "string" ? dados : JSON.stringify(dados)}\n\n`);
}

function montarPedido(dados: {
  pasta: string;
  provedor: ProvedorIa;
  chave: string;
  endereco: string | null;
  modelo?: string | null;
  sistema?: string;
  mensagem?: string;
  historico?: PedidoRodada["historico"];
  anexos?: string[];
  ferramentas?: FerramentasDaRodada;
  sinal?: AbortSignal;
}): PedidoRodada {
  return {
    rodadaId: "rod_teste",
    botId: "bot_teste",
    credencial: {
      tipo: "chave",
      id: "chave_teste",
      provedor: dados.provedor,
      chave: dados.chave,
      endereco: dados.endereco,
      pasta: dados.pasta,
    },
    historico: dados.historico,
    ferramentas: dados.ferramentas,
    sessao: null,
    pasta: dados.pasta,
    sistema: dados.sistema ?? "Você é um bot de teste.",
    mensagem: dados.mensagem ?? "Olá!",
    anexos: dados.anexos ?? [],
    modelo: dados.modelo ?? "modelo-teste",
    esforco: null,
    mcpUrl: "http://127.0.0.1:1/mcp/nenhum",
    conectores: [],
    sinal: dados.sinal ?? new AbortController().signal,
  };
}

async function coletarEventos(fluxo: AsyncIterable<EventoMotor>): Promise<EventoMotor[]> {
  const lista: EventoMotor[] = [];
  for await (const ev of fluxo) lista.push(ev);
  return lista;
}

describe("MotorApi: contrato e fluxos Anthropic / OpenAI", () => {
  let pastaTemp: string;
  let srv: Awaited<ReturnType<typeof criarServidorFalso>>;

  before(async () => {
    pastaTemp = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-motor-api-"));
    srv = await criarServidorFalso();
  });

  after(async () => {
    await srv.fechar();
    fs.rmSync(pastaTemp, { recursive: true, force: true });
  });

  it("cumpre contrato de detectar() e exige credencial de chave", async () => {
    const motor = new MotorApi({ atrasoBaseMs: 5 });
    assert.equal(motor.id, "api");
    assert.equal(motor.semSessao, true);

    const estado = await motor.detectar();
    assert.equal(estado.id, "api");
    assert.equal(estado.instalado, true);
    assert.equal(estado.conectado, false);
    assert.equal(estado.fonte, null);

    const eventos = await coletarEventos(
      motor.rodar({
        ...montarPedido({ pasta: pastaTemp, provedor: "anthropic", chave: "sk-ant-1234567890", endereco: srv.url }),
        credencial: { tipo: "conta" },
      }),
    );
    assert.equal(eventos.length, 1);
    assert.equal(eventos[0].tipo, "erro");
    if (eventos[0].tipo === "erro") assert.equal(eventos[0].codigo, "login");
  });

  it("Anthropic: resposta simples, cache_control, UTF-8 cortado no meio e uso com cache", async () => {
    srv.definir((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
      escreverSse(
        res,
        {
          type: "message_start",
          message: {
            usage: { input_tokens: 120, cache_read_input_tokens: 40, cache_creation_input_tokens: 15 },
          },
        },
        "message_start",
      );
      escreverSse(res, { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }, "content_block_start");

      // Corta o evento SSE bem no meio dos bytes UTF-8 de "ç" em "Ação e coração! 🚀".
      const linhaSse = `event: content_block_delta\ndata: ${JSON.stringify({
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: "Ação e coração! 🚀" },
      })}\n\n`;
      const buf = Buffer.from(linhaSse, "utf8");
      const posC = buf.indexOf(Buffer.from("ç", "utf8"));
      res.write(buf.subarray(0, posC + 1));
      res.write(buf.subarray(posC + 1));

      escreverSse(res, { type: "content_block_stop", index: 0 }, "content_block_stop");
      escreverSse(
        res,
        { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 25 } },
        "message_delta",
      );
      escreverSse(res, { type: "message_stop" }, "message_stop");
      res.end();
    });

    const motor = new MotorApi({ atrasoBaseMs: 5 });
    const eventos = await coletarEventos(
      motor.rodar(
        montarPedido({
          pasta: pastaTemp,
          provedor: "anthropic",
          chave: "sk-ant-segredo-999999",
          endereco: srv.url,
          modelo: "claude-sonnet-4-5",
          historico: [
            { autor: "pessoa", nome: "Zacarias", texto: "Oi", em: "2026-12-27T10:00:00Z" },
            { autor: "bot", nome: "Bot", texto: "Olá!", em: "2026-12-27T10:00:05Z" },
          ],
          mensagem: "Tudo bem?",
        }),
      ),
    );

    assert.equal(srv.recebidas.length, 1);
    assert.equal(srv.recebidas[0].url, "/v1/messages");
    assert.equal(srv.recebidas[0].headers["x-api-key"], "sk-ant-segredo-999999");

    const corpo = srv.recebidas[0].corpo as {
      system: Array<{ cache_control?: { type: string } }>;
      tools: Array<{ cache_control?: { type: string } }>;
      messages: Array<{ content: Array<{ cache_control?: { type: string } }> }>;
    };
    assert.equal(corpo.system[0].cache_control?.type, "ephemeral");
    assert.equal(corpo.tools[corpo.tools.length - 1].cache_control?.type, "ephemeral");
    assert.equal(corpo.messages[corpo.messages.length - 2].content.at(-1)?.cache_control?.type, "ephemeral");

    const texto = eventos
      .filter((e): e is Extract<EventoMotor, { tipo: "texto" }> => e.tipo === "texto")
      .map((e) => e.acrescimo)
      .join("");
    assert.equal(texto, "Ação e coração! 🚀");
    assert.ok(eventos.some((e) => e.tipo === "texto.fim"));

    const usoEv = eventos.find((e): e is Extract<EventoMotor, { tipo: "uso" }> => e.tipo === "uso");
    assert.ok(usoEv);
    assert.equal(usoEv.uso.entrada, 120);
    assert.equal(usoEv.uso.saida, 25);
    assert.equal(usoEv.uso.cache, 55);
  });

  it("Anthropic: duas ferramentas somente leitura na mesma volta em paralelo e tool_result com imagem", async () => {
    srv.definir((_req, res, _corpo, indice) => {
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
      if (indice === 0) {
        escreverSse(res, { type: "message_start", message: { usage: { input_tokens: 50 } } }, "message_start");
        escreverSse(
          res,
          { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "tu_1", name: "listar_notas", input: {} } },
          "content_block_start",
        );
        escreverSse(
          res,
          { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"filtro":' } },
          "content_block_delta",
        );
        escreverSse(
          res,
          { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '"hoje"}' } },
          "content_block_delta",
        );
        escreverSse(res, { type: "content_block_stop", index: 0 }, "content_block_stop");
        escreverSse(
          res,
          { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "tu_2", name: "computador_foto", input: {} } },
          "content_block_start",
        );
        escreverSse(
          res,
          { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "{}" } },
          "content_block_delta",
        );
        escreverSse(res, { type: "content_block_stop", index: 1 }, "content_block_stop");
        escreverSse(res, { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 12 } }, "message_delta");
        escreverSse(res, { type: "message_stop" }, "message_stop");
      } else {
        escreverSse(res, { type: "message_start", message: { usage: { input_tokens: 90 } } }, "message_start");
        escreverSse(res, { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }, "content_block_start");
        escreverSse(res, { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Vi as notas e a foto." } }, "content_block_delta");
        escreverSse(res, { type: "content_block_stop", index: 0 }, "content_block_stop");
        escreverSse(res, { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 10 } }, "message_delta");
        escreverSse(res, { type: "message_stop" }, "message_stop");
      }
      res.end();
    });

    let ativasAgora = 0;
    let maxConcorrentes = 0;
    const ferramentas: FerramentasDaRodada = {
      listar: () => [
        { nome: "listar_notas", descricao: "Lista notas.", esquema: { type: "object", properties: { filtro: { type: "string" } } } },
        { nome: "computador_foto", descricao: "Tira foto da tela.", esquema: { type: "object", properties: {} } },
      ],
      async chamar(nome, args) {
        ativasAgora += 1;
        maxConcorrentes = Math.max(maxConcorrentes, ativasAgora);
        await new Promise((r) => setTimeout(r, 40));
        ativasAgora -= 1;
        if (nome === "listar_notas") {
          return { conteudo: [{ type: "text", text: `Notas (${String(args.filtro)})` }], erro: false };
        }
        return {
          conteudo: [
            { type: "text", text: "Captura pronta" },
            { type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" },
          ],
          erro: false,
        };
      },
    };

    const motor = new MotorApi({ atrasoBaseMs: 5 });
    const eventos = await coletarEventos(
      motor.rodar(
        montarPedido({
          pasta: pastaTemp,
          provedor: "anthropic",
          chave: "sk-ant-paralelo-1234",
          endereco: srv.url,
          ferramentas,
        }),
      ),
    );

    assert.equal(maxConcorrentes, 2, "ferramentas somente leitura devem rodar em paralelo");
    assert.equal(srv.recebidas.length, 2);

    const segunda = srv.recebidas[1].corpo as {
      messages: Array<{ role: string; content: Array<Record<string, unknown>> }>;
    };
    const ultimaUser = segunda.messages[segunda.messages.length - 1];
    assert.equal(ultimaUser.role, "user");
    const toolResults = ultimaUser.content.filter((b) => b.type === "tool_result");
    assert.equal(toolResults.length, 2);
    const resultadoFoto = toolResults.find((b) => b.tool_use_id === "tu_2");
    assert.ok(resultadoFoto);
    const blocosFoto = resultadoFoto.content as Array<Record<string, unknown>>;
    assert.ok(blocosFoto.some((b) => b.type === "image"));

    const texto = eventos
      .filter((e): e is Extract<EventoMotor, { tipo: "texto" }> => e.tipo === "texto")
      .map((e) => e.acrescimo)
      .join("");
    assert.equal(texto, "Vi as notas e a foto.");
  });

  it("Chat compatível: argumentos em pedaços, JSON quebrado, escrita sequencial, imagem na entrada e sem usage", async () => {
    const imgPath = path.join(pastaTemp, "mini.png");
    fs.writeFileSync(
      imgPath,
      Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"),
    );

    srv.definir((_req, res, _corpo, indice) => {
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
      if (indice === 0) {
        escreverSse(res, {
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: "call_ok", type: "function", function: { name: "gravar_nota", arguments: '{"valor":' } },
                ],
              },
            },
          ],
        });
        escreverSse(res, {
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, function: { arguments: '"primeiro"}' } },
                  { index: 1, id: "call_quebrado", type: "function", function: { name: "gravar_nota", arguments: '{"valor": quebrado' } },
                  { index: 2, id: "call_seg", type: "function", function: { name: "gravar_nota", arguments: '{"valor":"segundo"}' } },
                ],
              },
            },
          ],
        });
        escreverSse(res, { choices: [{ delta: {}, finish_reason: "tool_calls" }] });
        escreverSse(res, "[DONE]");
      } else {
        const chunk = `data: ${JSON.stringify({
          choices: [{ delta: { content: "Concluído com êxito!" } }],
        })}\n\n`;
        const buf = Buffer.from(chunk, "utf8");
        const pos = buf.indexOf(Buffer.from("ê", "utf8"));
        res.write(buf.subarray(0, pos + 1));
        res.write(buf.subarray(pos + 1));
        escreverSse(res, { choices: [{ delta: {}, finish_reason: "stop" }] });
        escreverSse(res, "[DONE]");
      }
      res.end();
    });

    const ordem: string[] = [];
    let emExecucao = 0;
    let concorrenciaEscrita = 0;
    const ferramentas: FerramentasDaRodada = {
      listar: () => [
        { nome: "gravar_nota", descricao: "Grava uma nota.", esquema: { type: "object", properties: { valor: { type: "string" } } } },
      ],
      async chamar(_nome, args) {
        emExecucao += 1;
        concorrenciaEscrita = Math.max(concorrenciaEscrita, emExecucao);
        ordem.push(`inicio:${String(args.valor)}`);
        await new Promise((r) => setTimeout(r, 25));
        ordem.push(`fim:${String(args.valor)}`);
        emExecucao -= 1;
        return { conteudo: [{ type: "text", text: `Gravado ${String(args.valor)}` }], erro: false };
      },
    };

    const motor = new MotorApi({ atrasoBaseMs: 5 });
    const eventos = await coletarEventos(
      motor.rodar(
        montarPedido({
          pasta: pastaTemp,
          provedor: "compativel",
          chave: "sk-openai-teste-12345",
          endereco: `${srv.url}/v1`,
          anexos: [imgPath],
          ferramentas,
        }),
      ),
    );

    assert.equal(concorrenciaEscrita, 1);
    assert.deepEqual(ordem, ["inicio:primeiro", "fim:primeiro", "inicio:segundo", "fim:segundo"]);

    const primeira = srv.recebidas[0].corpo as {
      stream_options?: { include_usage?: boolean };
      messages: Array<{ role: string; content: unknown }>;
    };
    assert.equal(primeira.stream_options?.include_usage, true);
    const userMsg = primeira.messages.find((m) => m.role === "user");
    assert.ok(Array.isArray(userMsg?.content));
    assert.ok((userMsg.content as Array<{ type: string }>).some((p) => p.type === "image_url"));

    const fimQuebrado = eventos.find((e) => e.tipo === "passo.fim" && e.id === "call_quebrado");
    assert.ok(fimQuebrado && fimQuebrado.tipo === "passo.fim" && fimQuebrado.ok === false);

    const texto = eventos
      .filter((e): e is Extract<EventoMotor, { tipo: "texto" }> => e.tipo === "texto")
      .map((e) => e.acrescimo)
      .join("");
    assert.equal(texto, "Concluído com êxito!");
    assert.equal(eventos.some((e) => e.tipo === "erro"), false);
  });

  it("na última volta do laço avisa o modelo para responder sem ferramentas", async () => {
    srv.definir((_req, res, _corpo, indice) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      if (indice === 0) {
        escreverSse(res, {
          choices: [
            {
              delta: {
                tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "arquivo_listar", arguments: "{}" } }],
              },
            },
          ],
        });
        escreverSse(res, { choices: [{ delta: {}, finish_reason: "tool_calls" }] });
      } else {
        escreverSse(res, { choices: [{ delta: { content: "Resposta final." } }] });
        escreverSse(res, { choices: [{ delta: {}, finish_reason: "stop" }] });
      }
      escreverSse(res, "[DONE]");
      res.end();
    });

    const motor = new MotorApi({ atrasoBaseMs: 5, maxVoltas: 2 });
    const eventos = await coletarEventos(
      motor.rodar(montarPedido({ pasta: pastaTemp, provedor: "compativel", chave: "sk-voltas-12345", endereco: `${srv.url}/v1` })),
    );

    assert.equal(srv.recebidas.length, 2);
    const segunda = srv.recebidas[1].corpo as { tool_choice?: string; tools?: unknown[]; messages: Array<{ role: string; content: string }> };
    assert.deepEqual(segunda.tools, (srv.recebidas[0].corpo as { tools: unknown[] }).tools);
    assert.equal(segunda.tool_choice, "none");
    assert.match(segunda.messages.at(-1)!.content, /limite de passos/i);
    assert.equal(
      eventos.filter((e): e is Extract<EventoMotor, { tipo: "texto" }> => e.tipo === "texto").map((e) => e.acrescimo).join(""),
      "Resposta final.",
    );
  });
});

describe("resposta que não coube nem com as continuações", () => {
  it("guarda o que saiu e avisa que ficou incompleta", async () => {
    let chamadas = 0;
    const motor = new MotorApi({
      buscar: async () => {
        chamadas++;
        const pedaco = { choices: [{ delta: { content: "parte " }, finish_reason: "length" }] };
        return new Response(`data: ${JSON.stringify(pedaco)}\n\ndata: [DONE]\n\n`, {
          headers: { "Content-Type": "text/event-stream" },
        });
      },
    });
    const eventos: EventoMotor[] = [];
    const credencial = { tipo: "chave", id: "k", provedor: "compativel", chave: "", endereco: "https://simulado.invalid/v1" };
    for await (const ev of motor.rodar({
      sinal: new AbortController().signal, pasta: os.tmpdir(), sistema: "s", mensagem: "um relatório longo",
      modelo: "teste", anexos: [], conectores: [], credencial,
    } as unknown as PedidoRodada)) eventos.push(ev);
    assert.equal(chamadas, 4);
    assert.equal(eventos.filter((e) => e.tipo === "texto").length, 4);
    const fim = eventos.at(-1)!;
    assert.ok(fim.tipo === "erro");
    assert.match(fim.texto, /antes do fim/);
  });
});
