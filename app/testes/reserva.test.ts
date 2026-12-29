import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import type { OrigemRodada } from "../compartilhado/tipos.ts";
import { Pausas } from "../servidor/cerebro/reservas.ts";
import type { EventoMotor, PedidoRodada } from "../servidor/motores/tipos.ts";
import { subirServidor } from "./apoio/servidor.ts";

async function preparar(t: TestContext, parcial?: "texto" | "passo") {
  const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "ia-reserva-"));
  const s = await subirServidor({ pastaDados });
  t.after(async () => { await s.fechar(); fs.rmSync(pastaDados, { recursive: true }); });
  const bot = s.repoBots.criar({ nome: "Café & Canela, revisão especial", motor: "claude" });
  s.repoBots.atualizarPreferencias({ trocaAutomatica: true, reservas: [
    { motor: "api", modelo: "inexistente/a" }, { motor: "codex", modelo: "leve" },
  ] });
  const principal: PedidoRodada[] = [];
  const reserva: PedidoRodada[] = [];
  const zeraEm = new Date(Date.now() + 60_000).toISOString();
  t.mock.method(s.motores.claude, "rodar", async function* (p: PedidoRodada): AsyncGenerator<EventoMotor> {
    principal.push(p);
    yield { tipo: "sessao", id: "primeira" };
    if (principal.length > 1) {
      yield { tipo: "texto", acrescimo: "Voltei" };
      return;
    }
    if (parcial === "texto") yield { tipo: "texto", acrescimo: "Conferi a capa" };
    if (parcial === "passo") yield { tipo: "passo", id: "passo", ferramenta: "arquivo_ler", entrada: { caminho: "capa.txt" } };
    yield { tipo: "limites", limites: [{ nome: "Plano", usado: 1, zeraEm }] };
    yield { tipo: "erro", codigo: "limite", texto: "rate limit" };
  });
  t.mock.method(s.motores.codex, "rodar", async function* (p: PedidoRodada): AsyncGenerator<EventoMotor> {
    reserva.push(p);
    yield { tipo: "sessao", id: "segunda" };
    yield { tipo: "texto", acrescimo: "Concluído" };
  });
  const mandar = (mensagem = "Revise este texto", origem: OrigemRodada = "conversa") => new Promise<string>((resolve) => {
    if (origem === "conversa") s.repoMensagens.criar({ conversaId: bot.id, autor: "voce", texto: mensagem });
    s.rodadas.enfileirar({ conversaId: bot.id, botId: bot.id, origem, mensagem, aoTerminar: resolve });
  });
  const mensagens = () => s.repoMensagens.listar(bot.id).mensagens;
  return { s, bot, mandar, mensagens, principal, reserva, zeraEm };
}

test("passa para a primeira pronta na mesma rodada, avisa uma vez, respeita a pausa e volta", async (t) => {
  const { s, bot, mandar, mensagens, principal, reserva, zeraEm } = await preparar(t);
  assert.equal(await mandar(), "Concluído");
  assert.equal(s.repoRodadas.listarPorBot(bot.id).length, 1);
  const r = s.repoRodadas.listarPorBot(bot.id)[0];
  assert.equal(r.motor, "codex");
  assert.equal(r.modelo, "leve");
  assert.equal(r.estado, "concluida");
  assert.equal(r.id, principal[0].rodadaId);
  assert.equal(await mandar("Mais um"), "Concluído");
  assert.equal(await mandar("Rotina", "rotina"), "Concluído");
  assert.equal(await mandar("Iniciativa", "iniciativa"), "");
  assert.equal(principal.length, 1);
  assert.equal(reserva.length, 3);
  assert.equal(reserva[1].sessao, "segunda");
  assert.equal(reserva[2].sessao, null);
  assert.equal(mensagens().filter((m) => m.cartao?.tipo === "troca").length, 1);
  t.mock.method(Date, "now", () => Date.parse(zeraEm) + 1);
  assert.equal(await mandar("Tudo certo?"), "Voltei");
  assert.match(principal[1].mensagem, /<enquanto_isso>[\s\S]*Concluído/);
});

for (const parcial of ["texto", "passo"] as const) {
  test("depois de " + parcial + " aguarda escolha sem repetir a ação", async (t) => {
    const { s, mandar, mensagens, principal, reserva } = await preparar(t, parcial);
    assert.equal(await mandar(), "");
    assert.equal(reserva.length, 0);
    const m = mensagens().find((m) => m.pergunta)!;
    assert.match(m.pergunta!.opcoes[0].rotulo, /Continuar com o Codex/);
    assert.match(m.pergunta!.opcoes[1].rotulo, /Esperar o Claude voltar às/);
    const opcoes = [parcial === "texto" ? "continuar_ia" : "esperar_ia"];
    const resposta = await s.dona.pedir(s.url + "/api/mensagens/" + m.id + "/resposta", { opcoes });
    assert.equal(resposta.status, 200);
    assert.equal(principal.length, 1);
    if (parcial === "texto") {
      assert.equal(reserva.length, 1);
      assert.match(reserva[0].mensagem, /Conferi a capa/);
      assert.match(reserva[0].mensagem, /Continuar com o Codex/);
    } else assert.equal(reserva.length, 0);
  });
}

test("sem reserva habilitada, explica a volta e não tenta de novo antes da hora", async (t) => {
  const { s, bot, mandar, mensagens, principal, reserva } = await preparar(t);
  s.repoBots.atualizar(bot.id, { trocaIa: false });
  await mandar();
  await mandar("Agora?");
  assert.equal(principal.length, 1);
  assert.equal(reserva.length, 0);
  assert.match(mensagens().at(-1)!.texto, /Volta às/);
});

test("bot com IA própria cai primeiro na IA do espaço, mesmo sem reserva montada", async (t) => {
  const { s, mandar, principal, reserva } = await preparar(t);
  s.repoBots.atualizarPreferencias({ motorPadrao: "codex", modeloPadrao: "do-espaço", reservas: [] });
  await mandar();
  assert.equal(principal.length, 1);
  assert.equal(reserva.length, 1);
  assert.equal(reserva[0].modelo, "do-espaço");
});

test("sem data, a pausa dobra até quatro horas por credencial e zera no sucesso", (t) => {
  let agora = 100;
  t.mock.method(Date, "now", () => agora);
  const pausas = new Pausas();
  const falha = { tipo: "erro" as const, codigo: "login" as const, texto: "Entre" };
  for (const minutos of [30, 60, 120, 240, 240]) {
    const p = pausas.parar("api/1", falha, null);
    assert.equal(p.ate, agora + minutos * 60_000);
    assert.equal(pausas.atual("api/2"), undefined);
    agora = p.ate;
    assert.equal(pausas.atual("api/1"), undefined);
  }
  pausas.voltou("api/1");
  assert.equal(pausas.parar("api/1", falha, null).espera, 30);
});

test("login vencido antes da resposta também leva à reserva sem repetir o pedido", async (t) => {
  const { s, mandar, reserva, mensagens } = await preparar(t);
  let tentativas = 0;
  t.mock.method(s.motores.claude, "rodar", async function* (): AsyncGenerator<EventoMotor> {
    tentativas++;
    yield { tipo: "erro", codigo: "login", texto: "Acesso expirado" };
  });
  assert.equal(await mandar("Confira as entregas"), "Concluído");
  assert.equal(await mandar("E as de maio?"), "Concluído");
  assert.equal(tentativas, 1);
  assert.equal(reserva.length, 2);
  assert.equal(reserva[0].mensagem.split("Confira as entregas").length, 2);
  assert.equal(mensagens().filter((m) => m.cartao?.tipo === "troca").length, 1);
});

test("reserva recebe o esforço escolhido e cada sessão recupera só o que ainda não viu", async t => {
  const { s, bot, mandar, principal, reserva, zeraEm } = await preparar(t);
  s.repoBots.atualizar(bot.id, { esforco: "high" });
  await mandar("primeiro pedido");
  assert.equal(reserva[0].esforco, "high");
  t.mock.method(Date, "now", () => Date.parse(zeraEm) + 1);
  await mandar("segundo pedido");
  assert.equal(principal[1].sessao, null);
  assert.equal(principal[1].mensagem.split("primeiro pedido").length, 2);
  s.repoBots.atualizar(bot.id, { motor: "codex", modelo: "leve" });
  await mandar("terceiro pedido");
  assert.equal(reserva[1].sessao, "segunda");
  assert.doesNotMatch(reserva[1].mensagem, /primeiro pedido/);
  assert.equal(reserva[1].mensagem.split("segundo pedido").length, 2);
  assert.equal(reserva[1].mensagem.split("Voltei").length, 2);
});
