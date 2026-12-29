import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { test, type TestContext } from "node:test";
import { MotorClaude } from "../servidor/motores/claude.ts";
import { MotorCodex } from "../servidor/motores/codex.ts";
import { MotorSimulado } from "../servidor/motores/simulado.ts";
import { MotorAntigravity } from "../servidor/motores/antigravity.ts";
import { aceitaRecados } from "../servidor/motores/acp/recados.ts";
import { MotorApi } from "../servidor/motores/api/motor.ts";
import { ajustarEsforco } from "../servidor/motores/esforco.ts";
import type { EventoMotor, Motor, PedidoRodada } from "../servidor/motores/tipos.ts";
import { programaDeMentira } from "./apoio/programa.ts";

function ambiente(t: TestContext) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "recados-"));
  const antes = { ...process.env };
  t.after(() => {
    process.env.PATH = antes.PATH;
    for (const nome of ["REGISTRO_DO_FALSO", "ACP_FALSO_CENARIO"]) {
      if (antes[nome]) process.env[nome] = antes[nome];
      else delete process.env[nome];
    }
    fs.rmSync(pasta, { recursive: true, force: true });
  });
  for (const nome of ["claude", "codex", "acp"]) {
    programaDeMentira(pasta, nome, path.join(import.meta.dirname, "apoio", nome + "-falso.mjs"));
  }
  process.env.PATH = pasta + path.delimiter + antes.PATH;
  process.env.REGISTRO_DO_FALSO = path.join(pasta, "registro");
  process.env.ACP_FALSO_CENARIO = "recados";
  fs.writeFileSync(path.join(pasta, "foto.png"), "imagem");
  fs.writeFileSync(path.join(pasta, "guia.txt"), "arquivo");
  const pedido = (id: string, mensagem: string, ctrl = new AbortController()): PedidoRodada => ({
    botId: "b_1", conversaId: "c_" + id, rodadaId: id, sessao: null, pasta, mensagem, sistema: "",
    anexos: [], modelo: null, esforco: "max", sinal: ctrl.signal, mcpUrl: "http://127.0.0.1:9/mcp/" + id,
    conectores: [], credencial: { tipo: "conta" },
  });
  return { pasta, pedido };
}

const recado = { id: "m_1", texto: "use verde", anexos: ["foto.png", "guia.txt"] };
const lidos = (eventos: EventoMotor[]) => eventos.filter(e => e.tipo === "recado").map(e => e.id);
const texto = (eventos: EventoMotor[]) => eventos.filter(e => e.tipo === "texto").map(e => e.acrescimo).join("");

async function acompanhar(m: Motor, p: PedidoRodada, aoComecar: () => Promise<void>) {
  const eventos: EventoMotor[] = [];
  let chamou = false;
  for await (const ev of m.rodar(p)) {
    eventos.push(ev);
    if (!chamou && ev.tipo === (m.id === "codex" ? "sessao" : "texto")) {
      chamou = true;
      await aoComecar();
    }
  }
  assert.ok(chamou, JSON.stringify(eventos));
  return eventos;
}

function claude() {
  return new MotorClaude({ vincularApelido() {}, desvincularApelido() {} });
}

for (const nome of ["claude", "antigravity", "simulado", "codex", "api"]) {
  test(nome + " separa conversas, anexo, cancelamento, repetição e recado atrasado", { timeout: 15000 }, async t => {
    const { pasta, pedido } = ambiente(t);
    const corpos: string[] = [];
    const motor: Motor = nome === "claude" ? claude() : nome === "antigravity"
      ? new MotorAntigravity({ comando: path.join(pasta, "acp"), pastaPerfil: pasta })
      : nome === "codex" ? new MotorCodex() : nome === "simulado" ? new MotorSimulado()
      : new MotorApi({ buscar: async (_, op) => { corpos.push(String(op?.body)); return resposta("ok"); } });
    t.after(() => motor.encerrar?.());
    const ctrl = new AbortController();
    const mensagem = nome === "claude" ? "falar sem parar" : nome === "simulado" ? "/demorar" : "começar";
    const a = pedido("a", mensagem, ctrl);
    const b = pedido("b", mensagem);
    if (nome === "api") a.credencial = b.credencial = { tipo: "chave", provedor: "compativel", chave: "",
      pasta, id: "teste", endereco: "http://127.0.0.1:9" };
    const [parou, seguiu] = await Promise.all([
      acompanhar(motor, a, async () => {
        ctrl.abort();
        assert.equal(await motor.orientar!("a", recado), false);
      }),
      acompanhar(motor, b, async () => {
        assert.equal(await motor.orientar!("b", { ...recado, id: "fora", anexos: ["../fora.png"] }), false);
        for (let i = 0; i < 2; i++) assert.equal(await motor.orientar!("b", recado), nome !== "codex");
      }),
    ]);
    assert.deepEqual(lidos(parou), []);
    assert.deepEqual(lidos(seguiu), nome === "codex" ? [] : ["m_1"]);
    assert.equal(await motor.orientar!("b", recado), false);
    if (nome === "codex") assert.equal(texto(seguiu), "xhigh");
    else if (nome === "api") {
      assert.match(corpos.at(-1)!, /data:image\/png;base64/);
      assert.match(corpos.at(-1)!, /guia.txt/);
      assert.equal(corpos.length, 3);
    } else {
      assert.match(texto(seguiu), /use verde[\s\S]*guia.txt/);
      if (nome !== "simulado") assert.match(texto(seguiu), /blocos=2/);
    }
    if (nome === "claude") assert.deepEqual(seguiu.find(e => e.tipo === "uso")?.uso,
      { entrada: 8, saida: 0, cache: 0, custoUsd: 3 });
  });
}

for (const caso of ["sem eco", "cair"]) {
  test("Claude não confirma quando termina " + caso, async t => {
    const { pedido } = ambiente(t);
    const motor = claude();
    t.after(() => motor.encerrar());
    const ev = await acompanhar(motor, pedido("a", "falar sem parar"), async () => {
      assert.ok(await motor.orientar("a", { ...recado, texto: caso, anexos: [] }));
    });
    assert.deepEqual(lidos(ev), []);
    assert.equal(ev.some(e => e.tipo === "erro"), caso === "cair");
  });
}

test("Codex encerrado sem resultado informa falha mesmo com código zero", async t => {
  const { pedido } = ambiente(t);
  const ev = await acompanhar(new MotorCodex(), pedido("a", "cair"), async () => {});
  assert.ok(ev.some(e => e.tipo === "erro"));
});

test("só o agy nativo com versão conhecida aceita a segunda mensagem", () => {
  const name = "Antigravity ACP Server";
  for (const version of [undefined, "1.4.9", "1.5", "desconhecida"]) assert.equal(aceitaRecados({ name, version }), false);
  assert.equal(aceitaRecados({ name: "agy_acp_server", version: "1.5.2" }), false);
  assert.equal(aceitaRecados({ name, version: "v1.5.0" }), true);
});

test("esforço desce até a opção mais próxima, mesmo com opções fora de ordem", () => {
  assert.equal(ajustarEsforco("max", ["high", "low", "medium"]), "high");
  assert.equal(ajustarEsforco("low", ["high"]), null);
  assert.equal(ajustarEsforco("medium", ["low", "high"]), "low");
});

function resposta(texto: string, ferramenta = false) {
  const delta = ferramenta ? { tool_calls: [{ index: 0, id: "ch", type: "function",
    function: { name: "ler", arguments: "{}" } }] } : { content: texto };
  const dados = { choices: [{ delta, finish_reason: ferramenta ? "tool_calls" : "stop" }] };
  return new Response("data: " + JSON.stringify(dados) + "\n\ndata: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
}

for (const falha of [true, false]) {
  test("API entrega depois da ferramenta e só confirma após resposta, falha=" + falha, async t => {
    const { pasta, pedido } = ambiente(t);
    const p = pedido("a", "começar");
    p.credencial = { tipo: "chave", provedor: "compativel", chave: "", pasta, id: "teste", endereco: "http://127.0.0.1:9" };
    const corpos: string[] = [];
    const motor = new MotorApi({ buscar: async (_, op) => {
      corpos.push(String(op?.body));
      if (corpos.length === 1) return resposta("", true);
      return falha ? new Response("erro", { status: 401 }) : resposta("ok");
    } });
    p.ferramentas = { listar: () => [{ nome: "ler", descricao: "ler", esquema: {} }],
      chamar: async () => ({ erro: false, conteudo: [{ type: "text", text: "resultado" }] }) };
    const eventos: EventoMotor[] = [];
    for await (const ev of motor.rodar(p)) {
      eventos.push(ev);
      if (ev.tipo === "passo") assert.ok(await motor.orientar("a", recado));
    }
    assert.match(corpos[1], /"role":"assistant".*"role":"tool".*resultado.*"role":"user".*use verde/);
    assert.deepEqual(lidos(eventos), falha ? [] : ["m_1"]);
    if (falha) assert.match(eventos.find(e => e.tipo === "erro")!.texto, /Escolha outra IA/);
  });
}

test("ACP que cai com correção pendente não confirma leitura", async t => {
  const { pasta, pedido } = ambiente(t);
  process.env.ACP_FALSO_CENARIO = "morte_meio";
  const motor = new MotorAntigravity({ comando: path.join(pasta, "acp"), pastaPerfil: pasta });
  t.after(() => motor.encerrar());
  const eventos = await acompanhar(motor, pedido("a", "começar"), async () => {
    assert.ok(await motor.orientar("a", recado));
  });
  assert.deepEqual(lidos(eventos), []);
  assert.ok(eventos.some(e => e.tipo === "erro"));
});

test("simulado cancelado com recado aceito deixa a leitura pendente", async t => {
  const { pedido } = ambiente(t);
  const ctrl = new AbortController();
  const motor = new MotorSimulado();
  const eventos = await acompanhar(motor, pedido("a", "/demorar", ctrl), async () => {
    assert.ok(await motor.orientar("a", recado));
    ctrl.abort();
  });
  assert.deepEqual(lidos(eventos), []);
});

for (const provedor of ["anthropic", "openai", "gemini", "openrouter"] as const) {
  test(provedor + " recebe o lote em ordem mesmo na última resposta sem ferramenta", async t => {
    const { pasta, pedido } = ambiente(t);
    const p = pedido("a", "começar");
    p.credencial = { tipo: "chave", provedor, chave: "falsa", pasta, id: "teste", endereco: null };
    const corpos: string[] = [];
    const motor = new MotorApi({ maxVoltas: 1, buscar: async (_, op) => {
      corpos.push(String(op?.body));
      if (provedor === "gemini" || provedor === "openrouter") return resposta("ok");
      const eventos = provedor === "openai" ? [
        { type: "response.output_text.delta", output_index: 0, delta: "ok" },
        { type: "response.completed", response: { output: [
          { type: "message", role: "assistant", content: [{ type: "output_text", text: "ok" }] },
        ] } },
      ] : [
        { type: "message_start", message: { id: "m", role: "assistant", content: [], usage: { input_tokens: 2 } } },
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ok" } },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } },
        { type: "message_stop" },
      ];
      return new Response(eventos.map(e => "event: " + e.type + "\ndata: " + JSON.stringify(e) + "\n\n").join(""),
        { headers: { "content-type": "text/event-stream" } });
    } });
    const eventos = await acompanhar(motor, p, async () => {
      assert.ok(await motor.orientar("a", recado));
      assert.ok(await motor.orientar("a", { id: "m_2", texto: "troque por azul", anexos: [] }));
    });
    assert.deepEqual(lidos(eventos), ["m_1", "m_2"]);
    assert.equal(corpos.length, 2);
    assert.match(corpos[1], /use verde.*aW1hZ2Vt.*troque por azul/);
    assert.equal(corpos[1].split("use verde").length, 2);
  });
}

for (const nome of ["claude", "antigravity"]) {
  test(nome + " preserva a tarefa ativa se outra tenta trocar o modelo na mesma conversa", async t => {
    const { pasta, pedido } = ambiente(t);
    const motor = nome === "claude" ? claude()
      : new MotorAntigravity({ comando: path.join(pasta, "acp"), pastaPerfil: pasta });
    t.after(() => motor.encerrar());
    const p = pedido("a", nome === "claude" ? "falar sem parar" : "começar");
    const eventos = await acompanhar(motor, p, async () => {
      const concorrente = { ...p, rodadaId: "outra", modelo: "novo" };
      const rejeitada: EventoMotor[] = [];
      for await (const ev of motor.rodar(concorrente)) rejeitada.push(ev);
      assert.equal(rejeitada[0]?.tipo, "erro");
      assert.ok(await motor.orientar("a", recado));
    });
    assert.deepEqual(lidos(eventos), ["m_1"]);
  });
}
