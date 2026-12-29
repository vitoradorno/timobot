import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Passo, Rodada } from "../compartilhado/tipos.ts";
import { passosNoComputador, quandoFoi } from "../web/src/telas/computador/Passos.logica.ts";
import { lugarNoPainel } from "../web/src/telas/entrada/lugares.ts";
import { aplicarTemaNoHtml } from "../web/src/telas/VisorPagina.ponte.ts";

let n = 0;
const passo = (ferramenta: string, rotulo: string, estado: Passo["estado"] = "ok"): Passo => {
  n += 1;
  return { id: `p${n}`, ferramenta, rotulo, detalhe: "", estado, em: new Date(2026, 11, 28, 14, n % 60).toISOString() };
};

const rodada = (passos: Passo[], estado: Rodada["estado"] = "rodando", hora = 14): Rodada => ({
  id: `r${(n += 1)}`,
  conversaId: "bot",
  botId: "bot",
  origem: "conversa",
  rotinaId: null,
  estado,
  motor: "simulado",
  modelo: null,
  fonte: "conta",
  pessoaId: null,
  passos,
  uso: null,
  erro: null,
  iniciadaEm: new Date(2026, 11, 28, hora).toISOString(),
  terminadaEm: null,
});

describe("passos no computador", () => {
  it("vêm da rodada mais nova que usou o computador, sem o que não é dele", () => {
    const lista = passosNoComputador([
      rodada([passo("mcp__timobot__computador_abrir", "Abrindo no computador")], "concluida", 9),
      rodada([passo("lembrar", "Guardando na memória")], "concluida", 15),
      rodada([passo("mcp__timobot__computador_terminal", "Somando as vendas"), passo("lembrar", "Guardando na memória")], "concluida", 10),
    ]);
    assert.deepEqual(
      lista.map((p) => [p.frase, p.sinal, p.leva]),
      [["Somou as vendas", "ok", "terminal"]],
    );
  });

  it("junta repetidos seguidos e guarda a hora do último", () => {
    const passos = [1, 2, 3, 4].map(() => passo("computador_clicar", "Clicando na página"));
    const [um, ...resto] = passosNoComputador([rodada([...passos, passo("arquivo_ler", "Lendo notas.md")])]);
    assert.equal(um.vezes, 4);
    assert.equal(um.frase, "Clicou na página");
    assert.equal(um.em, passos[3].em);
    assert.deepEqual(
      resto.map((p) => p.leva),
      ["arquivos"],
    );
  });

  it("diz a situação do passo de agora", () => {
    const r = rodada([passo("computador_digitar", "Digitando na página", "rodando")]);
    assert.equal(passosNoComputador([r])[0].sinal, "agora");
    assert.equal(passosNoComputador([r], "esperando")[0].sinal, "esperando");
    assert.equal(passosNoComputador([r], "parado")[0].sinal, "parado");
    assert.equal(passosNoComputador([{ ...r, estado: "interrompida" }])[0].sinal, "parado");
    assert.equal(passosNoComputador([r])[0].frase, "Digitando na página");
  });

  it("o erro não vira passado", () => {
    const [p] = passosNoComputador([rodada([passo("computador_terminal", "Somando as vendas", "erro")])]);
    assert.equal(p.frase, "Não deu certo: somando as vendas");
  });

  it("sem rodada, sem lista", () => assert.deepEqual(passosNoComputador([]), []));

  it("mostra a hora de hoje e o dia do que foi antes", () => {
    const agora = new Date(2026, 11, 28, 18);
    assert.equal(quandoFoi(new Date(2026, 11, 28, 14, 31).toISOString(), agora), "14:31");
    assert.equal(quandoFoi(new Date(2026, 11, 27, 14, 31).toISOString(), agora), "27/12");
  });
});

describe("complemento visual", () => {
  it("lugarNoPainel não quebra quando um personagem sai com total 2", () => {
    const l = lugarNoPainel(2, 2, 700, 800, true);
    assert.equal(Number.isFinite(l.x), true);
    assert.equal(Number.isFinite(l.y), true);
    assert.ok(l.tamanho > 0);
  });

  it("aplicarTemaNoHtml aplica e substitui data-tema no html local", () => {
    const base = '<!doctype html><html lang="pt-BR"><head></head><body></body></html>';
    const escuro = aplicarTemaNoHtml(base, "escuro");
    assert.match(escuro ?? "", /<html lang="pt-BR" data-tema="escuro">/);
    const claro = aplicarTemaNoHtml(escuro, "claro");
    assert.match(claro ?? "", /<html lang="pt-BR" data-tema="claro">/);
    assert.equal(aplicarTemaNoHtml(undefined, "escuro"), undefined);
  });
});
