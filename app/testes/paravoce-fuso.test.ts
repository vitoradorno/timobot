import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { decidir, type Fato } from "../servidor/avisos/decidir.ts";
import { GuardaDeAvisos } from "../servidor/avisos/guarda.ts";

test("silêncio segue o aparelho de cada conta, inclusive ao passar da meia-noite", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE instalacao(chave TEXT PRIMARY KEY, valor TEXT);
    CREATE TABLE contas(id TEXT, preferencias TEXT);
    INSERT INTO contas VALUES ('a','{}'),('b','{}')`);
  const guarda = new GuardaDeAvisos(db);
  assert.equal(guarda.preferencias("a").fuso, "America/Sao_Paulo");
  const fato: Fato = { tipo: "rotina", pessoa: null, conversa: "c", nome: "Lua", texto: "Oi" };
  const entrega = (id: string) => {
    const { preferencias, fuso } = guarda.preferencias(id);
    return decidir(fato, preferencias, fuso, false, false, Date.parse("2026-12-01T04:00:00Z"));
  };
  guarda.mudar("a", { silencio: true, fuso: "America/Manaus" });
  guarda.mudar("b", { silencio: true, fuso: "Asia/Tokyo" });
  assert.equal(entrega("a"), null);
  assert.ok(entrega("b"));
  assert.equal(guarda.mudar("b", { fuso: "Fuso/Inexistente" }), null);
  guarda.mudar("b", { som: false });
  assert.equal(guarda.preferencias("b").fuso, "Asia/Tokyo");
  guarda.mudar("b", { fuso: "America/Manaus" });
  assert.equal(entrega("b"), null);
});
