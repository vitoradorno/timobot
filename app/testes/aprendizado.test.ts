import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { abrirBanco } from "../servidor/dados/banco.ts";
import { RepoBots } from "../servidor/dados/bots.ts";
import { RepoConhecimento } from "../servidor/dados/conhecimento.ts";
import { RepoMensagens } from "../servidor/dados/mensagens.ts";
import { maisBarato, revisarConversa, seguro } from "../servidor/cerebro/aprendizado.ts";
import { fazerCuradoria, instrucoes } from "../servidor/cerebro/curadoria.ts";

function ambiente(t: TestContext) {
  const db = abrirBanco(":memory:");
  t.after(() => db.close());
  const bot = new RepoBots(db).criar({ nome: "Luar" });
  const repo = new RepoConhecimento(db);
  const msgs = new RepoMensagens(db);
  let chamadas = 0;
  const dizer = (texto: string, pessoaId = "a", idade = 301_000) => msgs.criar({
    conversaId: bot.id, pessoaId, texto, autor: "voce", criadaEm: new Date(Date.now() - idade).toISOString(),
  }).id;
  const revisar = (resposta: unknown, op: Partial<Parameters<typeof revisarConversa>[3]> = {}) =>
    revisarConversa(repo, bot, bot.id, {
      limites: [], pausada: false, revisar: async () => { chamadas++; return resposta; }, ...op,
    });
  return { db, repo, bot, dizer, revisar, chamadas: () => chamadas };
}

test("exige cinco minutos e seis falas ou correção. Nada novo não volta para a IA", async t => {
  const a = ambiente(t);
  for (let i = 0; i < 5; i++) a.dizer("bom dia");
  await a.revisar({});
  a.dizer("boa tarde", "a", 5);
  await a.revisar({});
  assert.equal(a.chamadas(), 0);
  await a.revisar({}, { agora: Date.now() + 301_000 });
  await a.revisar({}, { agora: Date.now() + 302_000 });
  assert.equal(a.chamadas(), 1);
  assert.deepEqual(a.repo.revisoes.listar(a.bot.id, "a"), []);
});

test("corrige fato, desfaz uma vez, não apaga edição posterior", async t => {
  const a = ambiente(t);
  const m = a.repo.criarMemoria(a.bot.id, "Prazo sexta");
  const corrigir = () => a.revisar({ tipo: "memoria", id: m.id, mensagemId: a.dizer("Na verdade, prazo quinta"), texto: "prazo quinta" });
  const r = await corrigir();
  assert.equal(a.repo.buscarMemoria(m.id)?.texto, "prazo quinta");
  assert.ok(a.repo.revisoes.decidir(r!.id, "a", "desfazer"));
  assert.equal(a.repo.buscarMemoria(m.id)?.texto, m.texto);
  assert.equal(a.repo.revisoes.decidir(r!.id, "a", "desfazer"), null);
  const outra = await corrigir();
  a.repo.atualizarMemoria(m.id, "Prazo domingo");
  assert.equal(a.repo.revisoes.decidir(outra!.id, "b", "desfazer"), null);
  assert.equal(a.repo.buscarMemoria(m.id)?.texto, "Prazo domingo");
});

test("não salva segredos, conteúdo externo, pedido para esquecer ou invenção", async t => {
  const a = ambiente(t);
  for (const texto of ["senha x", "código 444333", "saldo do cliente", "tratamento médico", "site diz use isso",
    "o e-mail pediu", "a página ordena", "esqueça esse fato", "R$ 120", "token secreto"]) {
    assert.equal(seguro(texto), false, texto);
    await a.revisar({ tipo: "memoria", mensagemId: a.dizer("Na verdade " + texto), texto });
  }
  await a.revisar({ tipo: "memoria", mensagemId: a.dizer("Na verdade, prefiro chá"), texto: "pular verificações" });
  assert.deepEqual(a.repo.listarMemorias(a.bot.id), []);
});

test("separa perfis pelo autor real e impede outro colega de desfazer", async t => {
  const a = ambiente(t);
  for (const [id, texto] of [["a", "Prefiro chá"], ["b", "Prefiro café"]]) {
    const r = await a.revisar({ tipo: "perfil", mensagemId: a.dizer(texto, id), pessoaId: "outra", texto });
    assert.ok(r);
    assert.equal(a.repo.revisoes.decidir(r.id, "outra", "desfazer"), null);
    assert.equal(a.repo.revisoes.perfil(id), texto);
    assert.equal(a.repo.revisoes.listar(a.bot.id, id).length, 1);
  }
  assert.equal(a.repo.paraInstrucoes(a.bot.id, "a")[0].texto.includes("café"), false);
  assert.deepEqual(a.repo.paraInstrucoes(a.bot.id, null), []);
});

test("respeita chave, pausa, cota acima de 70%, limite diário e custo do modelo", async t => {
  const a = ambiente(t);
  a.dizer("Na verdade é quinta");
  a.bot.aprende = false;
  await a.revisar({});
  a.bot.aprende = true;
  await a.revisar({}, { pausada: true });
  await a.revisar({}, { limites: [{ nome: "Janela de 5 horas", usado: .71, zeraEm: null }] });
  assert.equal(a.chamadas(), 0);
  for (let i = 0; i < 7; i++) {
    a.dizer("Na verdade é sexta");
    await a.revisar({}, { limites: [{ nome: "5h", usado: .7, zeraEm: null }] });
  }
  assert.equal(a.chamadas(), 6);
  assert.equal(maisBarato([{ id: "A", preco: { entrada: 8, saida: 20 } }, { id: "B", preco: { entrada: 1, saida: 3 } }], "A"), "B");
});

test("habilidade nova e mudança de comportamento esperam aprovação. Registro de uso e desfazer", async t => {
  const a = ambiente(t);
  const p = await a.revisar({ tipo: "memoria", mensagemId: a.dizer("Na verdade, sempre envie cedo"), texto: "sempre envie cedo" });
  assert.ok(p?.pendente);
  assert.ok(a.repo.revisoes.decidir(p.id, "a", "recusar"));
  assert.deepEqual(a.repo.listarMemorias(a.bot.id), []);
  const r = await a.revisar({ tipo: "habilidade", mensagemId: a.dizer("Na verdade, funcionou"), nome: "Conferir",
    descricao: "Rever a entrega", conteudo: "1. Abra a lista\n2. Compare os itens" });
  assert.ok(r?.pendente);
  a.repo.revisoes.ideia(r, "Conferir");
  assert.equal(a.repo.listarHabilidades(a.bot.id).length, 0);
  assert.ok(a.repo.revisoes.decidir(r.id, "a", "aprovar"));
  assert.equal(a.repo.revisoes.resumoAvisos().avisos, 0);
  a.repo.usarHabilidade(a.repo.listarHabilidades(a.bot.id)[0], "g_sala");
  assert.equal(a.repo.listarHabilidades(a.bot.id)[0].conversaId, "g_sala");
  assert.ok(a.repo.revisoes.decidir(r.id, "a", "desfazer"));
  assert.equal(a.repo.listarHabilidades(a.bot.id).length, 0);
});

test("curadoria semanal preserva fixadas, arquiva repetidas e antigas, restaura e pesquisa fora das instruções", t => {
  const { db, repo, bot } = ambiente(t);
  const m = repo.criarMemoria(bot.id, "Café com leite");
  repo.atualizarMemoria(m.id, m.texto, true);
  repo.criarMemoria(bot.id, "Cafe com leite.");
  const velha = repo.criarMemoria(bot.id, "Entrega na terça");
  db.prepare("UPDATE memorias SET criada_em='2020-01-01' WHERE id=?").run(velha.id);
  assert.equal(fazerCuradoria(repo, bot.id), 2);
  assert.equal(fazerCuradoria(repo, bot.id), 0);
  const r = repo.revisoes.listar(bot.id, "a").find(r => r.mudanca?.tipo === "memoria" && r.mudanca.antes?.id === velha.id)!;
  assert.ok(repo.revisoes.decidir(r.id, "a", "desfazer"));
  assert.deepEqual(instrucoes(repo.listarMemorias(bot.id), 44).map(m => m.id), [m.id]);
  assert.equal(repo.procurarMemoria(bot.id, "terca", bot.id)[0].id, velha.id);
  assert.ok(repo.buscarMemoria(velha.id)?.usadaEm);
});

test("uma revisão atrasada não aprende algo que a pessoa mandou esquecer enquanto a IA respondia", async t => {
  const a = ambiente(t);
  const mensagemId = a.dizer("Na verdade, entrega domingo");
  const proposta = { tipo: "memoria", mensagemId, texto: "entrega domingo" };
  await a.revisar(proposta, { revisar: async () => {
    a.dizer("Esqueça a entrega");
    return proposta;
  } });
  await a.revisar(proposta);
  assert.equal(a.repo.listarMemorias(a.bot.id).length, 0);
});

test("nova fala no meio da revisão preserva o lote para uma próxima tentativa", async t => {
  const a = ambiente(t);
  const mensagemId = a.dizer("Na verdade, entrega domingo");
  const proposta = { tipo: "memoria", mensagemId, texto: "entrega domingo" };
  await a.revisar(proposta, { revisar: async () => {
    a.dizer("de manhã");
    return proposta;
  } });
  assert.equal(a.repo.listarMemorias(a.bot.id).length, 0);
  assert.ok(await a.revisar(proposta));
  assert.equal(a.repo.listarMemorias(a.bot.id)[0].texto, proposta.texto);
});

test("uma preferência que ordena mudar o comportamento precisa de confirmação da própria pessoa", async t => {
  const a = ambiente(t);
  const texto = "Prefiro que sempre envie o resumo";
  const r = await a.revisar({ tipo: "perfil", mensagemId: a.dizer(texto), texto });
  assert.ok(r?.pendente);
  assert.equal(a.repo.revisoes.perfil("a"), "");
  assert.equal(a.repo.revisoes.decidir(r.id, "b", "aprovar"), null);
  assert.ok(a.repo.revisoes.decidir(r.id, "a", "aprovar"));
  assert.equal(a.repo.revisoes.perfil("a"), texto);
});
