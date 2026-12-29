import test from "node:test";
import assert from "node:assert/strict";
import { paraOndeVoltar, type OndeEsta } from "../web/src/telas/celular/voltar.ts";

const conversa: OndeEsta = { porCima: false, celular: true, lista: false, painel: false, noHistorico: false };

test("no celular, voltar leva da conversa para a lista e da lista para fora do app", () => {
  assert.equal(paraOndeVoltar(conversa), "lista");
  assert.equal(paraOndeVoltar({ ...conversa, lista: true }), "sair");
});

test("o que está por cima fecha antes, uma coisa de cada vez", () => {
  assert.equal(paraOndeVoltar({ ...conversa, porCima: true, painel: true, noHistorico: true }), "fechar");
  assert.equal(paraOndeVoltar({ ...conversa, porCima: true, lista: true }), "fechar");
  assert.equal(paraOndeVoltar({ ...conversa, painel: true, noHistorico: true }), "historico");
  assert.equal(paraOndeVoltar({ ...conversa, painel: true }), "painel");
});

test("no tablet a lista já está ao lado, e voltar segue o histórico", () => {
  assert.equal(paraOndeVoltar({ ...conversa, celular: false }), "historico");
  assert.equal(paraOndeVoltar({ ...conversa, celular: false, lista: true }), "historico");
  assert.equal(paraOndeVoltar({ ...conversa, celular: false, porCima: true }), "fechar");
});
