import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { WebSocket } from "ws";
import { Barramento } from "../servidor/barramento.ts";
import { abrirBanco } from "../servidor/dados/banco.ts";
import { RepoBots } from "../servidor/dados/bots.ts";
import { RepoMensagens } from "../servidor/dados/mensagens.ts";
import { RepoRodadas } from "../servidor/dados/rodadas.ts";
import { abrirBancoCentral } from "../servidor/central/banco.ts";
import { GuardaDeAvisos } from "../servidor/avisos/guarda.ts";
import { ServicoDeAvisos } from "../servidor/avisos/servico.ts";
import { registrarAvisos } from "../servidor/rotas/avisos.ts";
import type { AmbienteDoEspaco } from "../servidor/rotas/ambiente.ts";
import type { EventoServidor } from "../compartilhado/tipos.ts";

function montar(t: import("node:test").TestContext) {
  const pasta = mkdtempSync(join(tmpdir(), "avisos-aparelho-"));
  const central = abrirBancoCentral(pasta);
  const db = abrirBanco(":memory:");
  const guarda = new GuardaDeAvisos(central);
  const barramento = new Barramento();
  const repoBots = new RepoBots(db);
  const repoMensagens = new RepoMensagens(db);
  const repoRodadas = new RepoRodadas(db);
  const avisos = new ServicoDeAvisos({ id: "e", db, barramento, repoBots, repoMensagens, repoRodadas }, guarda, true);
  central.exec(`
    INSERT INTO contas(id,nome,email,senha,cor,criada_em) VALUES ('a','Azul','a','','',''),('b','Rosa','b','','','');
    INSERT INTO espacos VALUES ('e','Pomar','time','','','',NULL);
    INSERT INTO membros VALUES ('e','a','membro',''), ('e','b','admin','');`);
  const janela = (conta: string) => {
    const vistos: EventoServidor[] = [];
    barramento.adicionarCliente({ OPEN: 1, readyState: 1, on() {}, close() {},
      send: (carga: string) => vistos.push(JSON.parse(carga) as EventoServidor) } as unknown as WebSocket, "1.0.0", conta);
    return () => vistos.filter(e => e.tipo === "notificacao");
  };
  const api = new Hono<AmbienteDoEspaco>();
  registrarAvisos(api, { avisos });
  const ambiente = (id: string) => ({ pessoa: { conta: { id, nome: id, cor: "", foto: null, email: "",
    administraInstalacao: false, suspensa: false, criadaEm: "", vistaEm: null }, papel: "membro" as const, sessaoId: "s" } });
  const bot = repoBots.criar({ nome: "Berenice das Planilhas" });
  const resposta = (conversa: string, origem: "conversa" | "rotina" = "conversa") => {
    const rodada = repoRodadas.criar({ pessoaId: "a", conversaId: conversa, botId: bot.id, motor: "simulado", origem });
    const mensagem = repoMensagens.criar({ autor: "bot", conversaId: conversa, botId: bot.id, rodadaId: rodada.id,
      texto: "**Pronto**, está na [planilha](https://exemplo.test)." });
    barramento.emitir({ tipo: "rodada", rodada: { ...rodada, estado: "concluida",
      terminadaEm: new Date(Date.parse(rodada.iniciadaEm) + 20_000).toISOString() } });
    return mensagem;
  };
  t.after(() => { avisos.fechar(); central.close(); db.close(); rmSync(pasta, { recursive: true }); });
  return { avisos, guarda, barramento, janela, api, ambiente, bot, resposta, repoRodadas, repoMensagens };
}

/** Lê os eventos do fluxo até juntar `quantos`. */
async function ler(leitor: ReadableStreamDefaultReader<Uint8Array>, quantos: number) {
  let texto = "";
  const eventos = () => [...texto.matchAll(/id: (\d+)\ndata: (.*)\n\n/g)];
  while (eventos().length < quantos) {
    const { value, done } = await leitor.read();
    if (done) break;
    texto += new TextDecoder().decode(value);
  }
  return eventos().map(e => ({ numero: e[1], aviso: JSON.parse(e[2]) as Record<string, unknown> }));
}

test("a notificação do tempo real sai só para quem deve receber", t => {
  const m = montar(t);
  const interno: string[] = [];
  m.barramento.ouvir(e => { if (e.tipo === "notificacao") interno.push(e.titulo); });
  const dela = m.janela("a");
  const outra = m.janela("b");
  m.barramento.emitir({ tipo: "notificacao", titulo: "Solta", texto: "x", conversaId: null });
  assert.deepEqual([dela(), outra()], [[], []]);
  assert.deepEqual(interno, ["Solta"]);
  m.resposta(m.bot.id);
  assert.deepEqual(dela().map(e => e.tipo === "notificacao" && [e.titulo, e.texto, e.conversaId]),
    [["Berenice das Planilhas", "Pronto, está na planilha.", m.bot.id]]);
  assert.equal(outra().length, 0);
});

test("horário de silêncio vale também para a janela e para o celular", async t => {
  const m = montar(t);
  const dela = m.janela("a");
  m.guarda.mudar("a", { fuso: "UTC", silencio: true, inicio: "00:00", fim: "23:59" });
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T12:00:00Z") });
  const saiu: unknown[] = [];
  m.avisos.assinar("a", null, { aviso: (_n, a) => saiu.push(a), fim() {} });
  m.resposta(m.bot.id);
  assert.deepEqual([dela().length, saiu.length], [0, 0]);
});

test("fluxo do Android: conversa extra, texto reservado, o que perdeu e sessão", async t => {
  const m = montar(t);
  assert.equal((await m.api.request("/avisos/fluxo")).status, 401);
  const cortar = new AbortController();
  const fluxo = await m.api.request("/avisos/fluxo", { signal: cortar.signal }, m.ambiente("a"));
  assert.match(fluxo.headers.get("content-type")!, /event-stream/);
  const leitor = fluxo.body!.getReader();
  const primeira = m.resposta("c_extra1");
  const [chegou] = await ler(leitor, 1);
  assert.equal(chegou.aviso.destino, "/e/e/c/c_extra1?m=" + primeira.id);
  assert.equal(chegou.aviso.texto, "", "sem a escolha de mostrar texto, a tela bloqueada não vê a conversa");
  cortar.abort();
  assert.equal((await leitor.read()).done, true);
  // Sem ninguém ouvindo, o aviso fica guardado para quando o aparelho voltar.
  const perdida = m.resposta("c_extra2");
  const volta = await m.api.request("/avisos/fluxo", { headers: { "Last-Event-ID": chegou.numero } }, m.ambiente("a"));
  const [atrasado] = await ler(volta.body!.getReader(), 1);
  assert.equal(atrasado.aviso.destino, "/e/e/c/c_extra2?m=" + perdida.id);
});

test("resultado de rotina avisa quem criou, sem tocar duas vezes", t => {
  const m = montar(t);
  const dela = m.janela("a");
  m.resposta(m.bot.id, "rotina");
  assert.equal(dela().length, 1);
  // O que o bot já pôs em "Para você" nesta rodada não toca de novo quando ela termina.
  const rodada = m.repoRodadas.criar({ pessoaId: "a", conversaId: "c_outra", botId: m.bot.id, motor: "simulado", origem: "rotina" });
  m.repoMensagens.criar({ autor: "bot", conversaId: "c_outra", botId: m.bot.id, rodadaId: rodada.id, texto: "Relatório." });
  m.barramento.emitirPara("a", { tipo: "paravoce", resumo: { pedidos: 0, avisos: 1 }, item: { tipo: "aviso", estado: "aberto",
    botId: m.bot.id, conversaId: "c_outra", rotinaId: null, mensagemId: null, titulo: "Vence amanhã", texto: "O boleto." } as never });
  m.barramento.emitir({ tipo: "rodada", rodada: { ...rodada, estado: "concluida", terminadaEm: new Date().toISOString() } });
  assert.equal(dela().length, 2);
  assert.equal((dela()[1] as { titulo: string }).titulo, "Vence amanhã");
});
