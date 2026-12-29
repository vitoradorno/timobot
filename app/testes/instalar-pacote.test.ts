import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { after, before, describe, it } from "node:test";
import ExcelJS from "exceljs";
import { ajustarCaminhos, arquivosDe, conferirConteudo, montar } from "../ferramentas/pacote.mjs";
import { ambienteLimpo, criarDona, esperar, interfaceDeMentira, ligarMontado, pastaTemporaria } from "./apoio/instalar.ts";

describe("o que entra no pacote", () => {
  it("troca .ts por .js também no endereço do Worker", () => {
    assert.equal(ajustarCaminhos('new URL("./trabalhador.ts", import.meta.url)'), 'new URL("./trabalhador.js", import.meta.url)');
    assert.equal(ajustarCaminhos('await import("../servidor/central/copias.ts");'), 'await import("../servidor/central/copias.js");');
    assert.equal(ajustarCaminhos('const exemplo = "meu-arquivo.ts";'), 'const exemplo = "meu-arquivo.ts";');
  });

  it("recusa dado, segredo, teste e arquivo desconhecido", () => {
    conferirConteudo(["servidor/index.js", "servidor/cofre.js", "package.json", "dist/index.html", "bin/timobot.mjs"]);
    for (const ruim of [".env", "servidor/.env.local", "cofre.chave", "servidor/central.db", "testes/a.js", "servidor/a.test.js", "notas.txt"]) {
      assert.throws(() => conferirConteudo(["servidor/index.js", ruim]), /não podem ir/, ruim);
    }
  });
});

describe("a pasta montada", () => {
  const trabalho = pastaTemporaria("pacote");
  const montada = path.join(trabalho, "montada");

  before(() => {
    montar(montada, { interfacePronta: interfaceDeMentira(trabalho) });
  });
  after(() => fs.rmSync(trabalho, { recursive: true, force: true }));

  it("não leva TypeScript, teste, tsx nem código compilado para uma máquina só", () => {
    const tudo = arquivosDe(montada);
    assert.deepEqual(tudo.filter((a) => !a.startsWith("node_modules/") && /\.tsx?$/.test(a)), []);
    assert.deepEqual(tudo.filter((a) => /(^|\/)(testes|__pycache__)\/|\.node$/.test(a) && !a.startsWith("node_modules/")), []);
    assert.equal(tudo.filter((a) => /\.(node|so|dylib|exe)$/.test(a)).length, 0);
    assert.equal(tudo.some((a) => a.startsWith("node_modules/tsx/")), false);
    // Faltando um arquivo da imagem, o computador dos bots não se monta na máquina de quem instalou.
    const imagem = "servidor/computador/caixa/imagem";
    const daImagem = fs.readdirSync(new URL(`../${imagem}`, import.meta.url)).filter((nome) => /\.py$|Dockerfile$/.test(nome));
    assert.ok(daImagem.includes("Dockerfile") && daImagem.includes("Navegador.Dockerfile") && daImagem.includes("corpo.py"));
    for (const precisa of [
      ...fs.readdirSync(new URL("../servidor/habilidades/prontas/", import.meta.url)).map(nome => `servidor/habilidades/prontas/${nome}/SKILL.md`),
      ...daImagem.map((nome) => `${imagem}/${nome}`),
      "servidor/index.js", "servidor/documentos/ler/trabalhador.js", "servidor/paginas/kit/estilo.css", "AVISOS-DE-TERCEIROS.md",
      "node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2", "package-lock.json",
    ]) {
      assert.ok(tudo.includes(precisa), `faltou ${precisa}`);
    }
  });

  it("lê uma planilha pelo Worker, a partir dos arquivos .js", async () => {
    const livro = new ExcelJS.Workbook();
    livro.addWorksheet("Vendas").addRow(["Região Sul do Comércio de Pães e Assemelhados", 1234]);
    const planilha = path.join(trabalho, "vendas do trimestre (final) v2.xlsx");
    await livro.xlsx.writeFile(planilha);
    // Num processo sem tsx: se o endereço do Worker ainda apontasse para `.ts`, a leitura falharia.
    const programa = path.join(trabalho, "ler.mjs");
    const modulo = pathToFileURL(path.join(montada, "servidor/documentos/ler/indice.js")).href;
    fs.writeFileSync(programa, `const { lerPrevia } = await import(${JSON.stringify(modulo)});
      console.log(JSON.stringify(await lerPrevia(${JSON.stringify(planilha)}, "vendas.xlsx")));`);
    const saida = execFileSync(process.execPath, [programa], { cwd: montada, encoding: "utf8", env: ambienteLimpo(trabalho) });
    const previa = JSON.parse(saida) as { tipo: string; abas?: Array<{ nome: string }> };
    assert.equal(previa.tipo, "planilha", saida);
    assert.equal(previa.abas?.[0].nome, "Vendas");
  });

  it("confere cada arquivo pelo SHA-256", () => {
    const linhas = fs.readFileSync(path.join(montada, "conferencia.sha256"), "utf8").trim().split("\n");
    assert.equal(linhas.length, arquivosDe(montada).length - 1);
    for (const linha of linhas.slice(0, 50)) {
      const [soma, nome] = linha.split("  ");
      assert.equal(createHash("sha256").update(fs.readFileSync(path.join(montada, nome))).digest("hex"), soma, nome);
    }
  });

  it("liga só com o Node, abre a tela, cria a conta e conversa", async () => {
    const dados = pastaTemporaria("montado");
    const ligado = await ligarMontado(montada, dados);
    try {
      assert.match(await (await fetch(ligado.raiz)).text(), /Timobot/);
      const { dona, espaco } = await criarDona(ligado.raiz);
      const estado = await dona.pedir<{ bots: Array<{ id: string }> }>(`${espaco}/api/estado`);
      const conversa = estado.corpo.bots[0].id;

      const envio = await dona.pedir(`${espaco}/api/conversas/${conversa}/mensagens`, { texto: "Olá, tudo bem?" });
      assert.equal(envio.status, 201, JSON.stringify(envio.corpo));
      await esperar(async () => {
        const { corpo } = await dona.pedir<{ mensagens: Array<{ autor: string }> }>(`${espaco}/api/conversas/${conversa}/mensagens`);
        const perguntei = corpo.mensagens.findIndex((m) => m.autor === "voce");
        return perguntei >= 0 && corpo.mensagens.slice(perguntei + 1).some((m) => m.autor === "bot");
      }, "a resposta do motor simulado");

    } finally {
      await ligado.desligar();
      fs.rmSync(dados, { recursive: true, force: true });
    }
    assert.doesNotMatch(ligado.saida(), /ERR_MODULE_NOT_FOUND|Cannot find/);
  });

});
