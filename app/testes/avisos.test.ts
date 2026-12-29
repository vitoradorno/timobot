import { Barramento } from "../servidor/barramento.ts";
import { abrirBanco } from "../servidor/dados/banco.ts";
import { RepoBots } from "../servidor/dados/bots.ts";
import { RepoMensagens } from "../servidor/dados/mensagens.ts";
import { RepoRodadas } from "../servidor/dados/rodadas.ts";
import { ServicoDeAvisos } from "../servidor/avisos/servico.ts";
import { registrarAvisos } from "../servidor/rotas/avisos.ts";
import type { AmbienteDoEspaco } from "../servidor/rotas/ambiente.ts";

import test from "node:test";
import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { abrirBancoCentral } from "../servidor/central/banco.ts";
import { GuardaDeAvisos } from "../servidor/avisos/guarda.ts";
import { criarPar, autorizar } from "../servidor/avisos/vapid.ts";
import { cifrar } from "../servidor/avisos/cifrar.ts";
import { enviar, validarEndereco } from "../servidor/avisos/enviar.ts";
import { decidir, destinatarios, juntar, padrao, type Fato, type Recente } from "../servidor/avisos/decidir.ts";

// Vetor público da RFC 8291, seção 5 e apêndice A.
const chaves = {
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
};
const endereco = "https://fcm.googleapis.com/teste";
test("RFC 8291, registro completo", () => {
  const resultado = cifrar("When I grow up, I want to be a watermelon", chaves,
    Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url"),
    Buffer.from("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", "base64url"));
  assert.equal(resultado.toString("base64url"), "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
    "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
});

test("VAPID usa ES256 e a origem do serviço", () => {
  const par = criarPar();
  const [cab, carga, sig] = autorizar(par, new URL(endereco)).slice(8).split(",")[0].split(".");
  assert.equal(JSON.parse(Buffer.from(carga, "base64url").toString()).aud, "https://fcm.googleapis.com");
  assert.ok(verify("sha256", Buffer.from(cab + "." + carga), {
    key: createPublicKey(par.privada), dsaEncoding: "ieee-p1363",
  }, Buffer.from(sig, "base64url")));
});

test("rejeita rede interna, imitações e porta alternativa", () => {
  for (const alvo of ["http://fcm.googleapis.com", "https://127.0.0.1", "https://outro.test", "https://fcm.googleapis.com.test",
    "https://malpush.apple.com", "https://push.apple.com@localhost", "https://fcm.googleapis.com:8080"]) {
    assert.throws(() => validarEndereco(alvo));
  }
  for (const dominio of ["updates.push.services.mozilla.com", "web.push.apple.com", "a.notify.windows.com"])
    validarEndereco("https://" + dominio);
});

for (const estados of [[201], [404], [410], [429, 500, 201], [500, 500, 500, 500], [307]]) {
  test("serviço em memória " + estados.join(", "), async () => {
    const api = new Hono();
    let n = 0;
    let removido = false;
    const pausas: number[] = [];
    api.post("/teste", async c => {
      assert.equal(c.req.header("urgency"), "high");
      assert.ok(c.req.header("ttl"));
      assert.equal(c.req.header("topic")?.length, 32);
      assert.ok((await c.req.arrayBuffer()).byteLength > 100);
      return new Response(null, { status: estados[n++], headers: n === 1 ? { "Retry-After": "2" } : {} });
    });
    const ok = await enviar({ id: "a", endereco, chaves }, criarPar(),
      { titulo: "Timo", texto: "Oi", tag: "uma", destino: "/", som: true, pedido: true },
      () => { removido = true; }, {
        buscar: async (url, init) => { assert.equal(init?.redirect, "manual"); return api.request(String(url), init); },
        pausa: async ms => { pausas.push(ms); },
      });
    assert.equal(n, estados.length);
    assert.equal(ok, estados.at(-1) === 201);
    assert.equal(removido, [404, 410].includes(estados[0]));
    assert.deepEqual(pausas, [2000, 2000, 4000].slice(0, n - 1));
  });
}

const fato: Fato = { nome: "Nina", conversa: "n", tipo: "resposta", texto: "Pronto", pessoa: "a", criador: "b" };
const agora = Date.parse("2026-12-27T02:00:00Z");
test("respostas, presença, privacidade e limite estrito", () => {
  assert.deepEqual(destinatarios(fato, ["x"]), ["a"]);
  assert.equal(decidir({ ...fato, duracao: 15000 }, padrao, "UTC", false, true, agora), null);
  assert.equal(decidir({ ...fato, duracao: 15001 }, padrao, "UTC", false, true, agora)?.texto, "");
  assert.equal(decidir(fato, { ...padrao, texto: true }, "UTC", false, false, agora)?.texto, "Pronto");
  assert.equal(decidir(fato, padrao, "UTC", true, true, agora), null);
  assert.equal(decidir(fato, { ...padrao, respostas: false }, "UTC", false, false, agora), null);
});
test("pedidos e escalonamento no time", () => {
  for (const tipo of ["ajuda", "pergunta", "aprovacao", "login"] as const) {
    const f = { ...fato, tipo };
    assert.deepEqual(destinatarios(f, ["x"], 9), ["a"]);
    assert.deepEqual(destinatarios({ ...f, rotinaId: "r" }, ["x"]), ["b"]);
    assert.deepEqual(destinatarios(f, ["a", "x"], 10), ["x"]);
    assert.deepEqual(destinatarios(f, [], 10), []);
    assert.equal(decidir(f, padrao, "UTC", true, true, agora), null);
    assert.equal(decidir(f, { ...padrao, pedidos: false }, "UTC", false, false, agora), null);
  }
});
test("novidades da rotina e iniciativa vão para quem criou", () => {
  for (const tipo of ["rotina", "iniciativa", "falha"] as const) {
    assert.deepEqual(destinatarios({ ...fato, tipo }, []), ["b"]);
    assert.equal(decidir({ ...fato, tipo }, { ...padrao, rotinas: false }, "UTC", false, false, agora), null);
  }
});
test("silêncio local atravessa meia-noite e preserva a exceção", () => {
  const p = { ...padrao, silencio: true };
  assert.equal(decidir(fato, p, "America/Sao_Paulo", false, false, agora), null);
  assert.equal(decidir(fato, p, "UTC", false, false, agora), null);
  assert.ok(decidir(fato, p, "Asia/Tokyo", false, false, agora));
  assert.ok(decidir({ ...fato, tipo: "login" }, p, "UTC", false, false, agora));
  assert.equal(decidir({ ...fato, tipo: "login" }, { ...p, excecao: false }, "UTC", false, false, agora), null);
  assert.ok(decidir(fato, p, "UTC", false, false, agora + 5 * 3600000));
});
test("conta conversas distintas em uma janela de um minuto", () => {
  let lista: Recente[] = [];
  for (const nome of ["Pesquisa", "Pesquisa", "Vendas", "Time"]) {
    const r = juntar(lista, { conversa: nome, nome, em: 0 });
    assert.equal(r.titulo, null);
    lista = r.lista;
  }
  assert.equal(juntar(lista, { conversa: "4", nome: "Lia", em: 59999 }).titulo, "Pesquisa, Vendas e mais 2 têm novidade");
  assert.equal(juntar(lista, { conversa: "4", nome: "Lia", em: 60000 }).lista.length, 1);
});
test("chaves duráveis, preferências pessoais e inscrição isolada por conta", t => {
  const pasta = mkdtempSync(join(tmpdir(), "avisos-"));
  const db = abrirBancoCentral(pasta);
  t.after(() => { db.close(); rmSync(pasta, { recursive: true }); });
  for (const id of ["a", "b"]) db.prepare("INSERT INTO contas(id,nome,email,senha,cor,criada_em) VALUES(?,?,?,'','','')").run(id,id,id);
  const g = new GuardaDeAvisos(db);
  assert.deepEqual(g.par, new GuardaDeAvisos(db).par);
  const dados = { endpoint: endereco, keys: chaves, aparelho: "Chrome no computador da Sala Azul" };
  const id = g.inscrever("a", dados);
  assert.equal(g.inscrever("a", dados), id);
  assert.throws(() => g.inscrever("b", dados));
  assert.throws(() => g.inscrever("b", { ...dados, endpoint: "http://localhost" }));
  assert.equal(g.remover("b", id), false);
  assert.deepEqual(g.aparelhos("b", id), []);
  assert.equal(g.aparelhos("a", id)[0].atual, true);
  assert.equal(g.mudar("a", { inicio: "27:00" }), null);
  assert.equal(g.mudar("a", { texto: 1 }), null);
  assert.equal(g.mudar("a", { som: false })?.som, false);
  assert.equal(g.preferencias("b").preferencias.som, true);
  assert.equal(g.remover("a", id), true);
});

test("rotas, sessão, presença de duas abas e eventos do espaço", async t => {
  const pasta = mkdtempSync(join(tmpdir(), "avisos-"));
  const central = abrirBancoCentral(pasta);
  const db = abrirBanco(":memory:");
  const guarda = new GuardaDeAvisos(central);
  const barramento = new Barramento();
  const repoBots = new RepoBots(db);
  const repoMensagens = new RepoMensagens(db);
  const repoRodadas = new RepoRodadas(db);
  const recebidos: string[] = [];
  const avisos = new ServicoDeAvisos({ id: "e", db, barramento, repoBots, repoMensagens, repoRodadas },
    guarda, true, undefined, async (_i, _p, aviso) => { recebidos.push(aviso.destino); return true; });
  t.after(() => { avisos.fechar(); central.close(); db.close(); rmSync(pasta, { recursive: true }); });
  central.exec(`
    INSERT INTO contas(id,nome,email,senha,cor,criada_em) VALUES ('a','Azul','a','','',''),('b','Rosa','b','','','');
    INSERT INTO sessoes VALUES ('s','hash','a',1,'','','','','','','2999-01-01');
    INSERT INTO espacos VALUES ('e','Pomar','time','','','',NULL);
    INSERT INTO membros VALUES ('e','a','membro',''), ('e','b','admin','');`);
  const api = new Hono<AmbienteDoEspaco>();
  registrarAvisos(api, { avisos });
  const ambiente = (id: string) => ({ pessoa: { conta: { id, nome: id, cor: "", foto: null, email: "", administraInstalacao: false,
    suspensa: false, criadaEm: "", vistaEm: null }, papel: "membro" as const, sessaoId: "s" } });
  assert.equal((await api.request("/avisos/chave")).status, 401);
  const inscricao = await api.request("/avisos/inscricao", { method: "POST",
    body: JSON.stringify({ endpoint: endereco, keys: chaves, aparelho: "Firefox no Linux" }) }, ambiente("a"));
  assert.equal(inscricao.status, 201);
  const { id } = await inscricao.json() as { id: string };
  await api.request("/avisos/inscricao/" + id, { method: "DELETE" }, ambiente("b"));
  assert.deepEqual(await (await api.request("/avisos/aparelhos", {}, ambiente("b"))).json(), []);
  assert.equal(guarda.aparelhos("a").length, 1);
  const bot = repoBots.criar({ nome: "Timo" });
  const rodada = repoRodadas.criar({ pessoaId: "a", conversaId: bot.id, botId: bot.id, motor: "simulado", origem: "conversa" });
  const mensagem = repoMensagens.criar({ autor: "bot", conversaId: bot.id, botId: bot.id, rodadaId: rodada.id, texto: "Tudo certo." });
  const pronta = { ...rodada, estado: "concluida" as const, terminadaEm: new Date(Date.parse(rodada.iniciadaEm) + 20000).toISOString() };
  avisos.presenca("a", "1", bot.id, true);
  avisos.presenca("a", "2", "outra", true);
  barramento.emitir({ tipo: "rodada", rodada: pronta });
  assert.equal(recebidos.length, 0);
  avisos.presenca("a", "1", bot.id, false);
  barramento.emitir({ tipo: "rodada", rodada: pronta });
  assert.deepEqual(recebidos, ["/e/e/c/" + bot.id + "?m=" + mensagem.id]);
  guarda.inscrever("b", { endpoint: endereco + "/b", keys: chaves, aparelho: "Segundo aparelho" });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const perguntar = () => repoMensagens.criar({ autor: "bot", conversaId: bot.id, botId: bot.id, rodadaId: rodada.id,
    tipo: "pergunta", pergunta: { titulo: "Qual sala?", opcoes: [], multipla: false, respostas: null } });
  const pergunta = perguntar();
  barramento.emitir({ tipo: "mensagem", mensagem: pergunta });
  assert.equal(recebidos.length, 2);
  t.mock.timers.tick(599999);
  assert.equal(recebidos.length, 2);
  t.mock.timers.tick(1);
  assert.equal(recebidos.length, 3);
  const segunda = perguntar();
  barramento.emitir({ tipo: "mensagem", mensagem: segunda });
  barramento.emitir({ tipo: "mensagem", mensagem: { ...segunda, pergunta: { ...segunda.pergunta!, respostas: ["Azul"] } } });
  t.mock.timers.tick(600000);
  assert.equal(recebidos.length, 4);
  central.exec("DELETE FROM sessoes");
  assert.equal(guarda.inscricoes("a").length, 0);
});
