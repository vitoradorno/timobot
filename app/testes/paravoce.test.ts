import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Hono } from "hono";
import type { Mensagem } from "../compartilhado/tipos.ts";
import { Barramento } from "../servidor/barramento.ts";
import { abrirBanco } from "../servidor/dados/banco.ts";
import { RepoBots } from "../servidor/dados/bots.ts";
import { atendendo } from "../servidor/dados/leitura.ts";
import { RepoMensagens } from "../servidor/dados/mensagens.ts";
import { RepoRodadas } from "../servidor/dados/rodadas.ts";
import { RepoRotinas } from "../servidor/dados/rotinas.ts";
import { ParaVoce } from "../servidor/paravoce.ts";
import type { AmbienteDoEspaco } from "../servidor/rotas/ambiente.ts";
import type { DependenciasRotas } from "../servidor/rotas/comum.ts";
import { registrarConversas } from "../servidor/rotas/conversas.ts";
import { registrarParaVoce } from "../servidor/rotas/paravoce.ts";
import { enderecoDe, lerRota } from "../web/src/estado/rota.ts";

function montar(t: TestContext) {
  const db = abrirBanco(":memory:");
  const b = new Barramento();
  const mensagens = new RepoMensagens(db);
  const bots = new RepoBots(db);
  const bot = bots.criar({ nome: "Nuvem" });
  const comum = { botId: bot.id, conversaId: bot.id };
  const servico = new ParaVoce(db, mensagens, b);
  const repo = servico.repo;
  const api = new Hono<AmbienteDoEspaco>();
  registrarParaVoce(api, { barramento: b });
  const emitir = (mensagem: Mensagem) => b.emitir({ tipo: "mensagem", mensagem });
  const aviso = { ...comum, rotinaId: null, titulo: "Resumo", texto: "Pronto", tipo: "aviso" as const };
  const rotina = new RepoRotinas(db).criar({ botId: bot.id, nome: "Compras", instrucoes: "Confira",
    cron: "0 8 * * *", quando: "8h", fuso: "UTC", proximaEm: "2999-01-01T08:00:00Z" });
  const ambiente = (id: string) => ({ pessoa: { conta: { id, nome: id, cor: "", foto: null, email: "", administraInstalacao: false,
    suspensa: false, criadaEm: "", vistaEm: null }, papel: "membro" as const, sessaoId: "s" } });
  t.after(() => { servico.parar(); db.close(); });
  return { b, db, mensagens, bots, comum, servico, repo, api, emitir, aviso, rotina, ambiente };
}

for (const tipo of ["pergunta", "aprovacao", "login", "ajuda"] as const) {
  test(`${tipo}: uma entrada, mensagem original e primeira resposta para todo o time`, (t) => {
    const { comum, mensagens, emitir, repo } = montar(t);
    const m = mensagens.criar({ ...comum, autor: "bot", tipo: tipo === "ajuda" ? "cartao" : tipo === "login" ? "aprovacao" : tipo,
      pergunta: tipo === "pergunta" ? { titulo: "Qual?", respostas: null, multipla: false, opcoes: [] } : null,
      aprovacao: tipo === "aprovacao" || tipo === "login" ? { ferramenta: "enviar", titulo: "Enviar?", detalhe: "Olá",
        entrada: null, decisao: "pendente", login: tipo === "login" ? { site: "loja.example", usuario: "", aviso: null } : undefined } : null,
      cartao: tipo === "ajuda" ? { tipo: "ajuda", estado: "esperando", pedido: "Confira", recado: null } : null });
    emitir(m);
    emitir(m);
    repo.visto("a");
    assert.deepEqual(repo.resumo("a"), { pedidos: 1, avisos: 0 });
    assert.equal(repo.listar("a")[0].tipo, tipo);
    assert.equal(repo.listar("a")[0].mensagem?.id, m.id);
    const depois: Mensagem = { ...m, pergunta: m.pergunta && { ...m.pergunta, respostas: ["um"] },
      aprovacao: m.aprovacao && { ...m.aprovacao, decisao: "permitida" },
      cartao: m.cartao?.tipo === "ajuda" ? { ...m.cartao, estado: "feito" } : null };
    atendendo("a", () => emitir(depois));
    atendendo("b", () => emitir(depois));
    assert.equal(repo.listar("b").length, 0);
    assert.equal(repo.listar("b", "resolvido")[0].respondidoPor, "a");
  });
}

test("respostas concorrentes à pergunta só iniciam uma tarefa", async (t) => {
  const { comum, mensagens, bots, emitir, repo, api, b, ambiente } = montar(t);
  let tarefas = 0;
  registrarConversas(api, { repoMensagens: mensagens, repoBots: bots, barramento: b,
    rodadas: { enfileirar: () => tarefas++ } } as unknown as DependenciasRotas);
  const m = mensagens.criar({ ...comum, autor: "bot", tipo: "pergunta",
    pergunta: { titulo: "Qual?", respostas: null, multipla: false, opcoes: [{ id: "a", rotulo: "A" }, { id: "b", rotulo: "B" }] } });
  emitir(m);
  const respostas = await Promise.all(["a","b"].map((id) => atendendo(id, () =>
    api.request(`/mensagens/${m.id}/resposta`, { method: "POST", body: JSON.stringify({ opcoes: [id] }) }, ambiente(id)))));
  assert.deepEqual(respostas.map((r) => r.status).sort(), [200,409]);
  assert.equal(tarefas, 1);
  assert.equal(repo.listar("a","resolvido")[0].respondidoPor, mensagens.buscar(m.id)?.pergunta?.respostas?.[0]);
});

test("expirar, apagar, interromper e reabrir o banco não ressuscitam pedidos", (t) => {
  const { comum, mensagens, emitir, repo, b, db } = montar(t);
  const rodada = new RepoRodadas(db).criar({ ...comum, pessoaId: "a", motor: "simulado", origem: "conversa" });
  const m = mensagens.criar({ ...comum, autor: "bot", tipo: "aprovacao", rodadaId: rodada.id,
    aprovacao: { titulo: "Enviar?", detalhe: "", decisao: "pendente", ferramenta: "enviar", entrada: null } });
  emitir(m);
  emitir({ ...m, aprovacao: { ...m.aprovacao!, decisao: "expirada" } });
  assert.equal(repo.resumo("a").pedidos, 0);
  const outro = mensagens.criar({ ...m, id: "m2" });
  emitir(outro);
  b.emitir({ tipo: "mensagem.removida", id: outro.id, conversaId: comum.conversaId });
  assert.equal(repo.resumo("a").pedidos, 0);
  emitir(mensagens.criar({ ...m, id: "m3" }));
  b.emitir({ tipo: "rodada", rodada: { ...rodada, estado: "interrompida" } });
  repo.restaurar();
  assert.equal(repo.resumo("a").pedidos, 0);
});

test("deduplicação diária, vistos individuais e em lote, resumo personalizado", async (t) => {
  const { api, ambiente, servico, repo, b, aviso } = montar(t);
  const a = servico.avisar(aviso, "2026-10-11T08:00:00Z")!;
  assert.equal(servico.avisar(aviso, "2026-10-11T16:00:00Z"), null);
  servico.avisar(aviso, "2026-10-12T16:00:00Z");
  const post = (caminho: string) => api.request("/paravoce/" + caminho, { method: "POST" }, ambiente("a"));
  assert.equal((await post(a.id + "/visto")).status, 200);
  assert.equal(repo.resumo("a").avisos, 1);
  assert.equal((await post("vistos")).status, 200);
  const evento = b.personalizar!({ tipo: "paravoce", resumo: repo.resumo("b"), item: null }, "a");
  assert.ok(evento.tipo === "paravoce" && evento.resumo.avisos === 0);
  assert.equal(repo.resumo("b").avisos, 2);
  assert.equal((await api.request("/paravoce?estado=invalido")).status, 400);
  assert.equal((await api.request("/paravoce/vistos", { method: "POST" })).status, 401);
  const vistos = await (await api.request("/paravoce?estado=resolvido", {}, ambiente("a"))).json() as unknown[];
  assert.equal(vistos.length, 2);
});

test("falhas chegam por execução e reabrem o mesmo aviso de rotina", (t) => {
  const { b, rotina, repo } = montar(t);
  const falhou = (ultimaEm: string) => b.emitir({ tipo: "rotina", rotina: { ...rotina, ultimoEstado: "erro", ultimaEm } });
  falhou("2026-01-01T00:00:00Z");
  repo.visto("a");
  falhou("2026-01-01T00:00:00Z");
  assert.equal(repo.resumo("a").avisos, 0);
  falhou("2026-01-01T01:00:00Z");
  assert.equal(repo.listar("a").length, 1);
  assert.match(repo.listar("a")[0].titulo, /2 vezes/);
  assert.equal(repo.proxima()?.botId, rotina.botId);
});

test("a terceira avaliação negativa seguida sugere pausa só para a mesma rotina", async (t) => {
  const { servico, aviso, repo, rotina, api, ambiente } = montar(t);
  for (let i = 0; i < 3; i++) {
    const item = servico.avisar({ ...aviso, texto: String(i), rotinaId: rotina.id })!;
    const r = await api.request("/paravoce/" + item.id + "/util", { method: "POST", body: '{"util":false}' }, ambiente("a"));
    assert.deepEqual(await r.json(), { sugerirPausa: i === 2 });
  }
  assert.match(repo.contexto(rotina.botId, rotina.id), /3 avisos/);
  assert.equal(repo.contexto(rotina.botId), "");
  assert.equal(repo.listar("a").filter((i) => i.sugerirPausa).length, 1);
  repo.avaliar(repo.listar("a").find((i) => i.sugerirPausa)!.id, true);
  assert.match(repo.contexto(rotina.botId, rotina.id), /foi útil/);
});

test("paginação estável com horários iguais e rota de volta", (t) => {
  const { servico, aviso, repo } = montar(t);
  for (let i = 0; i < 62; i++) servico.avisar({ ...aviso, titulo: String(i) }, "2026-10-10T08:00:00Z");
  const primeira = repo.listar("a");
  const segunda = repo.listar("a", "aberto", primeira.at(-1)!.id);
  assert.equal(primeira.length, 50);
  assert.equal(new Set([...primeira,...segunda].map((i) => i.id)).size, 62);
  assert.equal(enderecoDe(lerRota("/e/loja/paravoce")), "/e/loja/paravoce");
});
