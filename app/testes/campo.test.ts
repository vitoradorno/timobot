import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  aplicarEscolha,
  chamadosNoTexto,
  exemploDoCampo,
  filtrar,
  gatilhoNoCursor,
  nomeQueCabe, partesDoNome,
  pedacosComSkill,
  skillsDaBarra,
  vezNoGrupo,
} from "../web/src/telas/CampoMensagem.logica.ts";
import { pedacosDoTrecho, quandoFoi } from "../web/src/telas/PaletaBusca.trecho.ts";
import { falaPorCima, semEco } from "../web/src/estado/voz.ts";

const fim = (t: string) => gatilhoNoCursor(t, t.length);

describe("o que abre uma lista no campo", () => {
  it('"@" no começo de palavra, inclusive com nome de duas palavras', () => {
    assert.deepEqual(fim("@"), { tipo: "@", inicio: 0, termo: "" });
    assert.deepEqual(fim("pede pro @Bento Fig"), { tipo: "@", inicio: 9, termo: "Bento Fig" });
    assert.deepEqual(fim("(@ni"), { tipo: "@", inicio: 1, termo: "ni" });
  });

  it("não abre em e-mail, depois de espaço solto nem em outra linha", () => {
    assert.equal(fim("ana@padaria.com"), null);
    assert.equal(fim("custa R$ 2 @ unidade"), null);
    assert.equal(fim("@Nina\nvê isso"), null);
  });

  it('"/" no começo do texto ou depois de um espaço, nunca em endereço, caminho ou fração', () => {
    assert.deepEqual(fim("/rot"), { tipo: "/", inicio: 0, termo: "rot" });
    assert.deepEqual(fim("faça o /rela"), { tipo: "/", inicio: 7, termo: "rela" });
    assert.deepEqual(fim("oi\n/"), { tipo: "/", inicio: 3, termo: "" });
    for (const texto of ["//", "https://", "/etc/hosts", "1/2", "e/ou", "/rotina agora"]) assert.equal(fim(texto), null, texto);
  });

  it("olha só até onde está o cursor", () => {
    assert.deepEqual(gatilhoNoCursor("@ni depois", 3), { tipo: "@", inicio: 0, termo: "ni" });
  });

  it("troca o que foi digitado pelo escolhido sem dobrar o espaço", () => {
    assert.deepEqual(aplicarEscolha("oi @ni tudo bem", 3, 6, "@Nina "), { texto: "oi @Nina tudo bem", cursor: 9 });
  });
});

describe("filtro das listas", () => {
  const nomes = ["Marina", "Nina", "Antônio Carlos", "Bento"];
  it("ignora acento e põe quem começa antes de quem só contém", () => {
    assert.deepEqual(filtrar(nomes, "nin", (n) => n), ["Nina"]);
    assert.deepEqual(filtrar(nomes, "in", (n) => n), ["Marina", "Nina"]);
    assert.deepEqual(filtrar(nomes, "antonio", (n) => n), ["Antônio Carlos"]);
    assert.deepEqual(filtrar(nomes, "car", (n) => n), ["Antônio Carlos"]);
  });
});

describe("skills pela barra", () => {
  const skill = (apelido: string, nome = apelido) => ({ id: "h_" + apelido, apelido, nome, descricao: "", ligada: true });
  const donos = [{ id: "a", nome: "Nina" }, { id: "b", nome: "Bento Figueiredo" }];
  const porBot = { a: [skill("relatorio-mensal", "Relatório mensal"), skill("ata")], b: [skill("ata")] };
  const nomes = (texto: string, grupo = true) => skillsDaBarra(donos, porBot, texto, grupo).map((s) => [s.apelido, s.deQuem]);

  it("no grupo, junta as repetidas e diz de quem são; quem foi chamado com @ manda", () => {
    assert.deepEqual(nomes("/"), [["ata", ["Nina", "Bento Figueiredo"]], ["relatorio-mensal", ["Nina"]]]);
    assert.deepEqual(nomes("@Bento Figueiredo /"), [["ata", ["Bento Figueiredo"]]]);
    // Falar de alguém sem o "@" não esconde a skill dos outros.
    assert.deepEqual(nomes("fala da Nina /").length, 2);
  });

  it("destaca só skill que existe, com a pontuação de fora, e nunca dentro de código ou caminho", () => {
    const apelidos = new Set(["ata", "relatorio-mensal"]);
    assert.deepEqual(pedacosComSkill("faz a /ata, e depois /relatorio-mensal", apelidos), [
      { texto: "faz a ", skill: false },
      { texto: "/ata", skill: true },
      { texto: ", e depois ", skill: false },
      { texto: "/relatorio-mensal", skill: true },
    ]);
    for (const texto of ["veja /nada", "/ata/2026", "`/ata`", "https://site.com/ata", "sem barra"]) assert.equal(pedacosComSkill(texto, apelidos), null, texto);
  });

  it("com o bot trabalhando, o exemplo do campo diz para que serve escrever", () => {
    assert.equal(exemploDoCampo("Nina", 500, false), "Mensagem para Nina");
    assert.equal(exemploDoCampo("Nina", 500, true), "Escreva para corrigir o rumo");
    assert.equal(exemploDoCampo("Nina", 180, true), "Corrigir o rumo");
  });
});

describe("vez no grupo", () => {
  const membros = [
    { id: "a", nome: "Nina" },
    { id: "b", nome: "Max" },
    { id: "c", nome: "Lia" },
  ];
  const grupo = { membros: ["a", "b", "c"], modo: "todos" as const, liderId: null };
  const pedido = { autor: "voce", botId: null, texto: "bom dia" };

  it("mostra quem fala agora e quem falta, na ordem dos membros", () => {
    assert.deepEqual(vezNoGrupo(grupo, membros, [pedido], new Set(["a"])), { agora: "a", depois: ["b", "c"] });
    assert.deepEqual(vezNoGrupo(grupo, membros, [pedido, { autor: "bot", botId: "a", texto: "oi" }], new Set(["b"])), {
      agora: "b",
      depois: ["c"],
    });
  });

  it("no modo por chamado, só entra quem foi chamado", () => {
    const chamado = { autor: "voce", botId: null, texto: "@lia e @Nina, vejam" };
    assert.deepEqual(vezNoGrupo({ ...grupo, modo: "mencao" }, membros, [chamado], new Set(["a"])), { agora: "a", depois: ["c"] });
    assert.deepEqual(chamadosNoTexto("Maximiliano veio", membros), []);
  });

  it("com líder não promete ordem, e sem ninguém ocupado não há vez", () => {
    assert.deepEqual(vezNoGrupo({ ...grupo, modo: "lider", liderId: "b" }, membros, [pedido], new Set(["b"])), { agora: "b", depois: [] });
    assert.equal(vezNoGrupo(grupo, membros, [pedido], new Set()), null);
  });
});

describe("nome de arquivo e trecho da busca", () => {
  it("corta o nome no meio, guardando a extensão", () => {
    assert.deepEqual(partesDoNome("nota.pdf"), ["nota.pdf", ""]);
    assert.deepEqual(partesDoNome("Relatorio_de_vendas_2026_final.xlsx"), ["Relatorio_de_vendas_2026_f", "inal.xlsx"]);
  });

  it("separa o que bateu e traz o achado para a vista", () => {
    assert.deepEqual(pedacosDoTrecho("o \u0001pão\u0002 quente"), [
      { texto: "o ", achado: false },
      { texto: "pão", achado: true },
      { texto: " quente", achado: false },
    ]);
    const longo = `${"palavra ".repeat(20)}\u0001aqui\u0002 fim`;
    const pedacos = pedacosDoTrecho(longo);
    assert.ok(pedacos[0].texto.startsWith("…palavra"));
    assert.ok(pedacos[0].texto.length <= 34, String(pedacos[0].texto.length));
    assert.equal(pedacos[1].texto, "aqui");
  });

  it("diz a hora de hoje, ontem, o dia no ano e a data de antes", () => {
    const agora = new Date("2026-12-28T15:00:00");
    assert.equal(quandoFoi("2026-12-28T09:05:00", agora), "09:05");
    assert.equal(quandoFoi("2026-12-27T23:59:00", agora), "ontem");
    assert.match(quandoFoi("2026-03-12T10:00:00", agora), /^12 de mar/);
    assert.equal(quandoFoi("2025-03-12T10:00:00", agora), "12/03/2025");
  });
});

describe("falar por cima do bot", () => {
  const falado = "Hoje saíram quarenta pães e o forno ainda está quente.";

  it("o eco da própria voz não interrompe", () => {
    assert.equal(falaPorCima("hoje sairam quarenta paes", falado), "");
    assert.equal(falaPorCima("e o forno ainda esta quente", falado), "");
    // Uma palavra entendida errado continua sendo eco.
    assert.equal(falaPorCima("o forno ainda está crente", falado), "");
  });

  it("uma fala nova interrompe e chega sem o eco na frente", () => {
    assert.equal(falaPorCima("o forno ainda está quanto custa o sonho", falado), "quanto custa o sonho");
    assert.equal(falaPorCima("espera", falado), "espera");
  });

  it("depois de interromper, o começo repetido do bot continua fora", () => {
    assert.equal(semEco("quarenta pães mas quantos sobraram", falado), "mas quantos sobraram");
  });
});

describe("o nome no texto de exemplo do campo", () => {
  it("fica inteiro quando cabe ou quando a largura ainda não foi medida", () => {
    assert.equal(nomeQueCabe("Nina", 220), "Nina");
    assert.equal(nomeQueCabe("Fechamento do mês da Padaria", 0), "Fechamento do mês da Padaria");
  });

  it("corta com reticências quando o campo é estreito", () => {
    assert.equal(nomeQueCabe("Fechamento do mês da Padaria", 220), "Fechamento…");
  });
});
