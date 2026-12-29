import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { AchadoNaBusca } from "../compartilhado/paravoce.ts";
import type { Mensagem } from "../compartilhado/tipos.ts";
import { IndiceDeBusca, montarConsulta, semMarcacao, textoParaBusca } from "../servidor/dados/busca.ts";
import { RepoMensagens } from "../servidor/dados/mensagens.ts";
import { type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";

describe("o que a pessoa digita vira consulta", () => {
  it("usa todas as palavras e só o começo da última", () => {
    assert.equal(montarConsulta("  relatório de vend "), '"relatório" "de" "vend"*');
  });

  it("não deixa nada virar operador do banco", () => {
    assert.equal(montarConsulta('a" OR NEAR(x) -y *'), '"a" "OR" "NEAR" "x" "y"*');
    assert.equal(montarConsulta('"""  ** ()'), null);
  });
});

describe("o texto que vai para o índice", () => {
  it("tira a marcação e junta pergunta e nomes de arquivo", () => {
    const texto = textoParaBusca({
      tipo: "pergunta",
      texto: "## Título\n\n- **um** item com [link](https://exemplo.com/abc)",
      pergunta: JSON.stringify({ titulo: "Qual canal?", opcoes: [{ rotulo: "WhatsApp" }] }),
      anexos: JSON.stringify([{ nome: "orçamento final (2).pdf" }]),
    });
    assert.equal(texto, "Título um item com link Qual canal? WhatsApp orçamento final (2).pdf");
  });

  it("deixa de fora aviso de sistema e pedido de licença", () => {
    for (const tipo of ["evento", "aprovacao"]) {
      assert.equal(textoParaBusca({ tipo, texto: "segredo", anexos: "[]", pergunta: null }), "");
    }
  });

  it("não separa nome de arquivo com sublinhado", () => {
    assert.equal(semMarcacao("veja nota_fiscal_2026.pdf e _isto_"), "veja nota_fiscal_2026.pdf e isto");
  });
});

describe("GET /busca/mensagens", () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-busca-"));
  let s: ServidorDeTeste;
  let botId: string;
  let outroId: string;

  before(async () => {
    s = await subirServidor({ pastaDados: pasta });
    botId = s.repoBots.listar()[0].id;
    outroId = s.repoBots.criar({ nome: "Bento Figueiredo de Albuquerque", forma: "feijao", cor: "laranja" }).id;
  });

  after(async () => {
    await s.fechar();
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  const dizer = (conversaId: string, texto: string, extra: Partial<Parameters<typeof s.repoMensagens.criar>[0]> = {}): Mensagem =>
    s.repoMensagens.criar({ conversaId, autor: "voce", botId: null, tipo: "texto", texto, ...extra });

  async function procurar(q: string, extra = ""): Promise<AchadoNaBusca[]> {
    const r = await s.fetch(`${s.url}/api/busca/mensagens?q=${encodeURIComponent(q)}${extra}`);
    assert.equal(r.status, 200);
    return (await r.json()) as AchadoNaBusca[];
  }

  it("acha sem diferença de acento e de maiúscula, pelo começo da última palavra, e marca o trecho", async () => {
    const m = dizer(botId, "A programação da Confraternização ficou para sexta.");
    const achados = await procurar("programacao da confraterniz");
    assert.deepEqual(achados.map((a) => a.mensagemId), [m.id]);
    assert.equal(achados[0].autorNome, "Você");
    assert.equal(achados[0].conversaId, botId);
    assert.ok(achados[0].trecho.includes("\u0001Confraternização\u0002"), achados[0].trecho);
  });

  it("diz o nome do bot e filtra pela conversa", async () => {
    dizer(botId, "orçamento da reforma");
    const doOutro = dizer(outroId, "Orçamento aprovado.", { autor: "bot", botId: outroId });
    assert.equal((await procurar("orcamento")).length, 2);
    const so = await procurar("orcamento", `&conversa=${outroId}`);
    assert.deepEqual(so.map((a) => [a.mensagemId, a.autorNome]), [[doOutro.id, "Bento Figueiredo de Albuquerque"]]);
  });

  it("vem em páginas de 30, do mais novo para o mais antigo, sem repetir", async () => {
    const ids: string[] = [];
    // Metade no mesmo instante: a ordem não pode depender só do relógio.
    for (let i = 0; i < 65; i++) {
      ids.push(dizer(botId, `lote número ${i} da fornada`, { criadaEm: `2026-03-0${1 + Math.floor(i / 33)}T10:00:00.000Z` }).id);
    }
    const um = await procurar("fornada");
    const dois = await procurar("fornada", `&antes=${um.at(-1)!.mensagemId}`);
    const tres = await procurar("fornada", `&antes=${dois.at(-1)!.mensagemId}`);
    assert.deepEqual([um.length, dois.length, tres.length], [30, 30, 5]);
    assert.deepEqual([...um, ...dois, ...tres].map((a) => a.mensagemId), [...ids].reverse());
  });

  it("só entra no índice quando o bot termina de escrever", async () => {
    const m = dizer(botId, "Vou ver", { autor: "bot", botId, parcial: true });
    s.repoMensagens.acrescentarTexto(m.id, " o jabuticabal amanhã.");
    assert.equal((await procurar("jabuticabal")).length, 0);
    s.repoMensagens.finalizarParcial(m.id);
    assert.equal((await procurar("jabuticabal")).length, 1);
  });

  it("acompanha texto trocado e mensagem apagada", async () => {
    const m = dizer(botId, "cupuaçu");
    s.repoMensagens.atualizarTexto(m.id, "graviola", false);
    assert.equal((await procurar("cupuacu")).length, 0);
    assert.equal((await procurar("graviola")).length, 1);
    s.repoMensagens.remover(m.id);
    assert.equal((await procurar("graviola")).length, 0);
  });

  it("acha pelo nome do arquivo mandado", async () => {
    dizer(botId, "", { anexos: [{ id: "anx_1", nome: "Balancete_Março_2026.xlsx", mime: "x", tamanho: 1, url: "" }] });
    assert.equal((await procurar("balancete marco")).length, 1);
  });

  it("não responde nada para busca vazia ou só de sinais", async () => {
    assert.deepEqual(await procurar(""), []);
    assert.deepEqual(await procurar('"*()'), []);
  });

  it("conversa de grupo apagada some da busca e do índice", async () => {
    const grupo = s.repoBots.criarGrupo({ nome: "Fornada", membros: [botId, outroId] });
    dizer(grupo.id, "pitaya madura");
    const r = await s.fetch(`${s.url}/api/grupos/${grupo.id}`, { method: "DELETE" });
    assert.equal(r.status, 200);
    assert.equal((await procurar("pitaya")).length, 0);
    assert.equal(new IndiceDeBusca(s.db, { preencherSozinho: false }).limparOrfas(), 0);
  });

  it("preenche o que já existia, em lotes", () => {
    // Como num banco de antes da busca: as mensagens estão lá e o índice não.
    const antigo = new RepoMensagens(s.db);
    antigo.criar({ conversaId: botId, autor: "voce", texto: "maracujá antigo" });
    const indice = new IndiceDeBusca(s.db, { preencherSozinho: false });
    assert.equal(indice.procurar("maracuja").length, 0);
    let voltas = 0;
    while (indice.preencherLote(7)) voltas++;
    assert.ok(voltas > 3);
    assert.equal(indice.procurar("maracuja").length, 1);
  });
});
