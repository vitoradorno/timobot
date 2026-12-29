import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { ProvedorIa } from "../compartilhado/ia.ts";
import { testarChave } from "../servidor/motores/api/modelos.ts";
import { MotorApi } from "../servidor/motores/api/motor.ts";
import type { EventoMotor, FerramentasDaRodada, PedidoRodada } from "../servidor/motores/tipos.ts";

type TratadorRota = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  indice: number,
) => void | Promise<void>;

async function criarServidorFalso() {
  let tratador: TratadorRota = (_req, res) => {
    res.writeHead(404).end();
  };
  let contador = 0;
  let totalPedidos = 0;

  const server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const indice = contador++;
      totalPedidos += 1;
      void Promise.resolve(tratador(req, res, indice)).catch(() => {
        if (!res.writableEnded) res.destroy();
      });
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const porta = (server.address() as { port: number }).port;

  return {
    url: `http://127.0.0.1:${porta}`,
    get pedidos() {
      return totalPedidos;
    },
    definir(fn: TratadorRota) {
      tratador = fn;
      contador = 0;
      totalPedidos = 0;
    },
    async fechar() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function escreverSse(res: http.ServerResponse, dados: unknown): void {
  res.write(`data: ${typeof dados === "string" ? dados : JSON.stringify(dados)}\n\n`);
}

function montarPedido(dados: {
  pasta: string;
  provedor: ProvedorIa;
  chave: string;
  endereco: string;
  ferramentas?: FerramentasDaRodada;
  sinal?: AbortSignal;
}): PedidoRodada {
  return {
    rodadaId: "rod_erro",
    botId: "bot_erro",
    credencial: {
      tipo: "chave",
      id: "chave_erro",
      provedor: dados.provedor,
      chave: dados.chave,
      endereco: dados.endereco,
      pasta: dados.pasta,
    },
    ferramentas: dados.ferramentas,
    sessao: null,
    pasta: dados.pasta,
    sistema: "Você é um bot de teste.",
    mensagem: "Teste",
    anexos: [],
    modelo: "modelo-teste",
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

describe("MotorApi: retentativas, erros, quedas, cancelamento e testarChave", () => {
  let pastaTemp: string;
  let srv: Awaited<ReturnType<typeof criarServidorFalso>>;

  before(async () => {
    pastaTemp = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-motor-api-erros-"));
    srv = await criarServidorFalso();
  });

  after(async () => {
    await srv.fechar();
    fs.rmSync(pastaTemp, { recursive: true, force: true });
  });

  it("429 com retry-after curto tenta de novo e conclui; 401 falha na hora sem vazar chave", async () => {
    const chaveSecreta = "sk-segredo-ultra-confidencial-987654321";
    const motor = new MotorApi({ atrasoBaseMs: 5, atrasoMaximoMs: 200 });

    // 429 curto seguido de sucesso.
    srv.definir((_req, res, indice) => {
      if (indice === 0) {
        res.writeHead(429, { "content-type": "application/json", "retry-after": "0.02" });
        res.end(JSON.stringify({ error: { message: "Rate limit exceeded" } }));
        return;
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      escreverSse(res, { type: "response.output_text.delta", output_index: 0, delta: "Passou na segunda!" });
      escreverSse(res, { type: "response.completed", response: { output: [] } });
      escreverSse(res, "[DONE]");
      res.end();
    });

    const ev429 = await coletarEventos(
      motor.rodar(montarPedido({ pasta: pastaTemp, provedor: "openai", chave: chaveSecreta, endereco: `${srv.url}/v1` })),
    );
    assert.equal(srv.pedidos, 2);
    assert.equal(
      ev429.filter((e): e is Extract<EventoMotor, { tipo: "texto" }> => e.tipo === "texto").map((e) => e.acrescimo).join(""),
      "Passou na segunda!",
    );

    // 401 com eco da chave no corpo do provedor -> erro login, sem reintento e sem vazar a chave.
    srv.definir((_req, res) => {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: `Invalid API key provided: ${chaveSecreta}` } }));
    });
    const ev401 = await coletarEventos(
      motor.rodar(montarPedido({ pasta: pastaTemp, provedor: "openai", chave: chaveSecreta, endereco: `${srv.url}/v1` })),
    );
    assert.equal(srv.pedidos, 1);
    const erro401 = ev401.find((e): e is Extract<EventoMotor, { tipo: "erro" }> => e.tipo === "erro");
    assert.ok(erro401);
    assert.equal(erro401.codigo, "login");
    assert.equal(erro401.texto.includes(chaveSecreta), false);

    // 429 persistente após 4 novas tentativas -> erro limite.
    srv.definir((_req, res) => {
      res.writeHead(429, { "content-type": "application/json", "retry-after": "0.01" });
      res.end(JSON.stringify({ error: { message: "Too many requests" } }));
    });
    const ev429Fim = await coletarEventos(
      motor.rodar(montarPedido({ pasta: pastaTemp, provedor: "openai", chave: chaveSecreta, endereco: `${srv.url}/v1` })),
    );
    assert.equal(srv.pedidos, 5, "1 tentativa inicial + 4 novas tentativas");
    const erroLimite = ev429Fim.find((e): e is Extract<EventoMotor, { tipo: "erro" }> => e.tipo === "erro");
    assert.ok(erroLimite);
    assert.equal(erroLimite.codigo, "limite");
  });

  it("queda antes do primeiro pedaço tenta de novo; queda depois de sair texto não recomeça do zero", async () => {
    const motor = new MotorApi({ atrasoBaseMs: 5 });

    // A) Queda antes de qualquer pedaço -> tenta de novo e conclui na 2ª.
    srv.definir((_req, res, indice) => {
      if (indice === 0) {
        res.destroy();
        return;
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      escreverSse(res, { type: "response.output_text.delta", output_index: 0, delta: "Recuperou!" });
      escreverSse(res, { type: "response.completed", response: { output: [] } });
      escreverSse(res, "[DONE]");
      res.end();
    });
    const evAntes = await coletarEventos(
      motor.rodar(montarPedido({ pasta: pastaTemp, provedor: "openai", chave: "sk-antes-1234", endereco: `${srv.url}/v1` })),
    );
    assert.equal(srv.pedidos, 2);
    assert.equal(
      evAntes.filter((e): e is Extract<EventoMotor, { tipo: "texto" }> => e.tipo === "texto").map((e) => e.acrescimo).join(""),
      "Recuperou!",
    );

    // B) Queda depois que o primeiro texto já chegou ao cliente -> não recomeça do zero.
    srv.definir((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      res.flushHeaders();
      escreverSse(res, { type: "response.output_text.delta", output_index: 0, delta: "Começo da frase" });
      // Aguarda o primeiro chunk chegar no leitor do cliente antes de derrubar a conexão.
      setTimeout(() => res.destroy(), 35);
    });

    const evMeio = await coletarEventos(
      motor.rodar(montarPedido({ pasta: pastaTemp, provedor: "openai", chave: "sk-queda-12345", endereco: `${srv.url}/v1` })),
    );

    assert.equal(srv.pedidos, 1, "não deve recomeçar do zero depois que já saiu texto");
    const texto = evMeio
      .filter((e): e is Extract<EventoMotor, { tipo: "texto" }> => e.tipo === "texto")
      .map((e) => e.acrescimo)
      .join("");
    assert.equal(texto, "Começo da frase");
    assert.ok(evMeio.some((e) => e.tipo === "texto.fim"));
    const erro = evMeio.find((e): e is Extract<EventoMotor, { tipo: "erro" }> => e.tipo === "erro");
    assert.ok(erro);
    assert.equal(erro.codigo, "rede");
    assert.match(erro.texto, /caiu no meio/i);
  });

  it("cancelamento via sinal interrompe streaming e ferramenta em curso na hora", async () => {
    const motor = new MotorApi({ atrasoBaseMs: 5 });

    // Parte A: cancelamento durante streaming HTTP.
    const ctrlStream = new AbortController();
    srv.definir((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.flushHeaders();
      escreverSse(res, { type: "response.output_text.delta", output_index: 0, delta: "Parte 1" });
      const t = setTimeout(() => res.end(), 10_000);
      res.on("close", () => clearTimeout(t));
    });

    const recebidos: EventoMotor[] = [];
    const inicioStream = Date.now();
    for await (const ev of motor.rodar(
      montarPedido({
        pasta: pastaTemp,
        provedor: "openai",
        chave: "sk-cancela-1234",
        endereco: `${srv.url}/v1`,
        sinal: ctrlStream.signal,
      }),
    )) {
      recebidos.push(ev);
      if (ev.tipo === "texto") ctrlStream.abort();
    }
    assert.ok(Date.now() - inicioStream < 1500, "cancelamento no fluxo deve ser imediato");
    assert.equal(recebidos.some((e) => e.tipo === "erro"), false);

    // Parte B: cancelamento durante ferramenta em curso.
    const ctrlTool = new AbortController();
    let sinalFerramentaAbortou = false;
    srv.definir((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      escreverSse(res, {
        choices: [
          {
            delta: {
              tool_calls: [{ index: 0, id: "call_lenta", type: "function", function: { name: "acao_lenta", arguments: "{}" } }],
            },
          },
        ],
      });
      escreverSse(res, { choices: [{ delta: {}, finish_reason: "tool_calls" }] });
      escreverSse(res, "[DONE]");
      res.end();
    });

    const ferramentas: FerramentasDaRodada = {
      listar: () => [{ nome: "acao_lenta", descricao: "Demora", esquema: { type: "object", properties: {} } }],
      chamar(_nome, _args, sinal) {
        return new Promise((resolve) => {
          const timer = setTimeout(() => resolve({ conteudo: [{ type: "text", text: "fim" }], erro: false }), 10_000);
          sinal.addEventListener(
            "abort",
            () => {
              sinalFerramentaAbortou = true;
              clearTimeout(timer);
              resolve({ conteudo: [{ type: "text", text: "cancelado" }], erro: true });
            },
            { once: true },
          );
        });
      },
    };

    const inicioTool = Date.now();
    for await (const ev of motor.rodar(
      montarPedido({
        pasta: pastaTemp,
        provedor: "compativel",
        chave: "sk-cancela-tool-1234",
        endereco: `${srv.url}/v1`,
        ferramentas,
        sinal: ctrlTool.signal,
      }),
    )) {
      if (ev.tipo === "passo") setTimeout(() => ctrlTool.abort(), 30);
    }
    assert.equal(sinalFerramentaAbortou, true);
    assert.ok(Date.now() - inicioTool < 1500);
  });

  it("testarChave lista modelos com filtro de conversa e ferramentas e classifica erros", async () => {
    srv.definir((req, res) => {
      if (req.url === "/v1/key") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: { limit_remaining: 10 } }));
        return;
      }
      if (req.url === "/v1/models") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            data: [
              {
                id: "anthropic/claude-sonnet-4",
                name: "Claude Sonnet 4",
                context_length: 200000,
                supported_parameters: ["tools", "temperature"],
                architecture: { input_modalities: ["text", "image"] },
              },
              {
                id: "sem-ferramenta/modelo-simples",
                name: "Sem Ferramentas",
                context_length: 8000,
                supported_parameters: ["temperature"],
              },
            ],
          }),
        );
        return;
      }
      res.writeHead(404).end();
    });

    const okOr = await testarChave({
      provedor: "openrouter",
      chave: "sk-or-teste-123456",
      endereco: `${srv.url}/v1`,
    });
    assert.equal(okOr.estado, "ok");
    assert.equal(okOr.modelos.length, 1);
    assert.equal(okOr.modelos[0].id, "anthropic/claude-sonnet-4");
    assert.equal(okOr.modelos[0].imagem, true);
    assert.equal(okOr.sugerido, "anthropic/claude-sonnet-4");

    srv.definir((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          data: [{ id: "text-embedding-3-large" }, { id: "whisper-1" }, { id: "gpt-4.1" }],
        }),
      );
    });
    const okOai = await testarChave({
      provedor: "openai",
      chave: "sk-openai-123456",
      endereco: `${srv.url}/v1`,
    });
    assert.equal(okOai.estado, "ok");
    assert.deepEqual(
      okOai.modelos.map((m) => m.id),
      ["gpt-4.1"],
    );
    assert.equal(okOai.sugerido, "gpt-4.1");

    srv.definir((_req, res) => {
      res.writeHead(402, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "Insufficient credits" } }));
    });
    const semCredito = await testarChave({
      provedor: "anthropic",
      chave: "sk-ant-sem-saldo-123456",
      endereco: srv.url,
    });
    assert.equal(semCredito.estado, "sem_credito");
    assert.ok(semCredito.aviso);
  });
});
