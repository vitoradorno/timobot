import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { Espaco } from "../compartilhado/contas.ts";
import { atendendo } from "../servidor/dados/leitura.ts";
import { MIGRACOES, rodarMigracoes } from "../servidor/dados/migracoes.ts";
import { RepoSessoes } from "../servidor/dados/sessoes.ts";
import { retomar } from "../servidor/cerebro/retomada.ts";
import type { EventoMotor, PedidoRodada } from "../servidor/motores/tipos.ts";
import { subirServidor } from "./apoio/servidor.ts";

test("a migração só retoma a conta da conversa original e não repete falas antigas", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(MIGRACOES[0].sql + MIGRACOES[1].sql);
  db.exec(`CREATE TABLE migracoes(versao INTEGER PRIMARY KEY, aplicada_em TEXT);
    INSERT INTO migracoes VALUES (1,'ontem'),(2,'ontem');
    INSERT INTO bots(id,nome,forma,cor,voz,criado_em,sessao_claude) VALUES ('b','Bolinha','bola','azul','{}','2026-03-01','original');
    INSERT INTO mensagens(id,conversa_id,autor,tipo,texto,criada_em) VALUES ('m','b','voce','texto','Já lida','2026-03-02');`);
  rodarMigracoes(db);
  const repo = new RepoSessoes(db);
  const d = { botId: "b", conversaId: "b", motor: "claude" as const, credencial: "conta" };
  assert.equal(repo.buscar(d).sessao, "original");
  assert.equal(repo.ler("b", repo.buscar(d).vistaAte, []).linhas.length, 0);
  for (const outro of [{ conversaId: "g_1" }, { credencial: "chave" }, { motor: "codex" as const }]) {
    assert.equal(repo.buscar({ ...d, ...outro }).sessao, null);
  }
  db.close();
});

test("o time aparece por nome, mensagens na fila se juntam, grupo e rotina entram uma vez", async (t) => {
  const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "ia-grupo-"));
  const s = await subirServidor({ pastaDados });
  t.after(async () => { await s.fechar(); fs.rmSync(pastaDados, { recursive: true }); });
  const time = (await s.dona.pedir<Espaco>("/api/espacos", { nome: "Asas de Papel & Cia", cor: "azul" })).corpo;
  const e = await s.servidor.espaco(time.id);
  const pessoa = s.servidor.central.contas.listar()[0];
  const bot = e.repoBots.listar()[0];
  const colega = e.repoBots.criar({ nome: "Clarinha dos Mapas Coloridos", motor: "simulado" });
  const pedidos: PedidoRodada[] = [];
  let liberar!: () => void;
  const pausa = new Promise<void>((resolve) => { liberar = resolve; });
  t.mock.method(e.motores.simulado, "rodar", async function* (p: PedidoRodada): AsyncGenerator<EventoMotor> {
    pedidos.push(p);
    yield { tipo: "sessao", id: p.sessao ?? "sessao-" + pedidos.length };
    if (pedidos.length === 1) await pausa;
    yield { tipo: "texto", acrescimo: "Já respondi" };
  });
  function mandar(texto: string, conversaId = bot.id) {
    return atendendo(pessoa.id, () => new Promise<string>((resolve) => {
      e.repoMensagens.criar({ conversaId, autor: "voce", texto });
      e.rodadas.enfileirar({ conversaId, botId: bot.id, origem: conversaId === bot.id ? "conversa" : "grupo", mensagem: texto, aoTerminar: resolve });
    }));
  }
  const primeira = mandar("Bom dia");
  const segunda = mandar("Outra dúvida");
  const terceira = mandar("Ainda tem café?");
  liberar();
  await Promise.all([primeira, segunda, terceira]);
  assert.equal(pedidos.length, 2);
  assert.ok(pedidos[0].sistema.includes(pessoa.nome));
  assert.ok(pedidos[1].mensagem.includes(pessoa.nome + ": Outra dúvida\nAinda tem café?"));
  assert.equal(pedidos[1].sessao, "sessao-1");
  assert.doesNotMatch(pedidos[1].mensagem, /enquanto_isso|Já respondi/);
  assert.equal(e.repoRodadas.listarPorBot(bot.id)[0].pessoaId, pessoa.id);
  const conversaId = "g_chuva";
  const rotina = e.repoConhecimento.criarRotina({ botId: bot.id, nome: "Cedinho", instrucoes: "Leia", cron: "0 9 * * *", fuso: "UTC", quando: "9h" });
  const rodada = e.repoRodadas.criar({ conversaId, botId: bot.id, motor: "simulado", origem: "rotina", rotinaId: rotina.id });
  e.repoMensagens.criar({ conversaId, autor: "voce", pessoaId: pessoa.id, texto: "Veja isto" });
  e.repoMensagens.criar({ conversaId, autor: "bot", botId: colega.id, texto: "O total é 71" });
  e.repoMensagens.criar({ conversaId, autor: "bot", botId: bot.id, texto: "Choveu", rodadaId: rodada.id });
  e.repoMensagens.criar({ conversaId, autor: "bot", botId: colega.id, tipo: "pergunta",
    pergunta: { titulo: "Qual?", opcoes: [{ id: "1", rotulo: "Laranja" }], multipla: false, respostas: ["1"] } });
  await mandar("Como foi?", conversaId);
  assert.equal(pedidos[2].sessao, null);
  assert.match(pedidos[2].mensagem, /^<enquanto_isso>/);
  assert.ok(pedidos[2].mensagem.includes(pessoa.nome + ": Veja isto"));
  assert.match(pedidos[2].mensagem, /Clarinha dos Mapas Coloridos \(bot\): O total é 71/);
  assert.match(pedidos[2].mensagem, /Rotina "Cedinho": Choveu/);
  assert.match(pedidos[2].mensagem, /escolheu Laranja/);
  await mandar("E agora?", conversaId);
  assert.equal(pedidos[3].sessao, "sessao-3");
  assert.doesNotMatch(pedidos[3].mensagem, /enquanto_isso/);
  const contexto = () => retomar(e.repoRodadas.sessoes.ler(conversaId, null, []).linhas, e.repoMensagens, bot.id, "UTC");
  for (let i = 0; i < 32; i++) e.repoMensagens.criar({ conversaId, autor: "voce", texto: "Medida " + i });
  assert.equal(contexto().historico.length, 30);
  assert.match(contexto().bloco, /cortadas/);
  e.repoMensagens.criar({ conversaId, autor: "voce", texto: "a".repeat(8000) + "fim" });
  assert.ok(contexto().bloco.length <= 6000);
  assert.match(contexto().bloco, /fim\n<\/enquanto_isso>/);
});
