import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { Document, ExternalHyperlink, HeadingLevel, ImageRun, LevelFormat, Packer, Paragraph, Table, TableCell, TableRow, TextRun, AlignmentType } from "docx";
import ExcelJS from "exceljs";
import { Hono } from "hono";
import PptxGenJS from "pptxgenjs";
import { Barramento } from "../servidor/barramento.ts";
import { Biblioteca } from "../servidor/biblioteca.ts";
import { DadosDaTarefa } from "../servidor/cerebro/trava.ts";
import { carregarConfig } from "../servidor/config.ts";
import { abrirBanco } from "../servidor/dados/banco.ts";
import { RepoMensagens } from "../servidor/dados/mensagens.ts";
import { obterPreviaComCache } from "../servidor/documentos/cache.ts";
import {
  criarApresentacao,
  criarImpressoraChrome,
  criarPdf,
  criarPlanilha,
  criarTexto,
  desdobrarSlides,
} from "../servidor/documentos/criar/indice.ts";
import { lerPrevia, textoDoDocumento } from "../servidor/documentos/ler/indice.ts";
import { lerLinhasDaAba, textosCompartilhados } from "../servidor/documentos/ler/planilhaXml.ts";
import { faltaNasAbas, faltaNosSlides } from "../servidor/documentos/criar/conferir.ts";
import { DOCUMENTOS, definirImpressoraPdf } from "../servidor/mcp/ferramentas/documentos.ts";
import type { ContextoRodadaMcp, ServicosMcp } from "../servidor/mcp/tipos.ts";
import type { AmbienteDoEspaco } from "../servidor/rotas/ambiente.ts";
import type { DependenciasRotas } from "../servidor/rotas/comum.ts";
import { registrarDocumentos } from "../servidor/rotas/documentos.ts";

/** PNG 1x1 azul válido para embutir em docx e pptx nos testes. */
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

describe("documentos: leitura, criação, ida e volta, rotas e MCP", () => {
  let tmpDir: string;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-doc-"));
  });

  after(() => {
    definirImpressoraPdf(null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("lê planilha complexa com fórmulas, junções, datas 1900 e 1904, moeda, 20 mil linhas, aba vazia, acentos e emoji", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Vendas 🚀 & Café");
    ws.views = [{ state: "frozen", ySplit: 1, xSplit: 1 }];
    ws.mergeCells("A1:B1");
    ws.getCell("A1").value = "Relatório Trimestral: Região Sul";
    ws.getCell("A1").font = { bold: true };
    ws.getCell("C1").value = "Valor";
    ws.getCell("D1").value = "Data";
    ws.getCell("E1").value = "Margem";

    ws.getCell("A2").value = "Cliente Ação";
    ws.getCell("B2").value = "São Paulo";
    ws.getCell("C2").value = 1234.56;
    ws.getCell("C2").numFmt = "[$R$-416] #,##0.00";
    ws.getCell("D2").value = new Date(Date.UTC(2026, 2, 15));
    ws.getCell("D2").numFmt = "dd/mm/yyyy";
    ws.getCell("E2").value = 0.275;
    ws.getCell("E2").numFmt = "0.0%";

    ws.getCell("A3").value = "Total";
    ws.getCell("C3").value = { formula: "SUM(C2:C2)", result: 1234.56 };
    ws.getCell("C3").numFmt = "[$R$-416] #,##0.00";

    const wsGrande = wb.addWorksheet("Base 20k");
    wsGrande.addRow(["ID", "Descrição", "Valor"]);
    for (let i = 1; i <= 20_000; i++) {
      wsGrande.addRow([i, `Item ${i}`, i * 10]);
    }

    wb.addWorksheet("Vazia");

    const arq = path.join(tmpDir, "complexa.xlsx");
    await wb.xlsx.writeFile(arq);

    const previa = await lerPrevia(arq, "complexa.xlsx");
    assert.equal(previa.tipo, "planilha");
    assert.equal(previa.abas.length, 3);

    const aba1 = previa.abas[0]!;
    assert.equal(aba1.nome, "Vendas 🚀 & Café");
    assert.equal(aba1.linhasCongeladas, 1);
    assert.equal(aba1.colunasCongeladas, 1);
    assert.equal(aba1.juncoes.length, 1);
    assert.deepEqual(aba1.juncoes[0], { linhaInicio: 0, colunaInicio: 0, linhaFim: 0, colunaFim: 1 });
    assert.equal(aba1.linhas[1]![2]!.tipo, "moeda");
    assert.ok(aba1.linhas[1]![2]!.texto.includes("1.234,56"));
    assert.equal(aba1.linhas[1]![3]!.tipo, "data");
    assert.equal(aba1.linhas[1]![3]!.texto, "15/03/2026");
    assert.equal(aba1.linhas[1]![4]!.tipo, "porcentagem");
    assert.equal(aba1.linhas[1]![4]!.texto, "27,5%");
    assert.equal(aba1.linhas[2]![2]!.formula, "=SUM(C2:C2)");

    const abaGrande = previa.abas[1]!;
    assert.equal(abaGrande.cortada, true);
    assert.equal(abaGrande.totalLinhas, 20_001);
    assert.equal(abaGrande.linhas.length, 5_000);

    const abaVazia = previa.abas[2]!;
    assert.equal(abaVazia.nome, "Vazia");
    assert.equal(abaVazia.linhas.length, 0);

    // Texto Markdown com parte para continuar depois da linha 500
    const md1 = await textoDoDocumento(arq, { parte: "Base 20k!1-500" });
    assert.ok(!md1.erro);
    assert.ok(md1.texto.includes("Peça `parte: \"Base 20k!"));
    const md2 = await textoDoDocumento(arq, { parte: "Base 20k!10001-10005" });
    assert.ok(!md2.erro);
    assert.ok(md2.texto.includes("Item 10000"));

    // Sistema de data 1904
    const wb1904 = new ExcelJS.Workbook();
    wb1904.properties.date1904 = true;
    const ws1904 = wb1904.addWorksheet("Datas");
    ws1904.getCell("A1").value = new Date(Date.UTC(2026, 0, 10));
    ws1904.getCell("A1").numFmt = "dd/mm/yyyy";
    const arq1904 = path.join(tmpDir, "datas1904.xlsx");
    await wb1904.xlsx.writeFile(arq1904);
    const p1904 = await lerPrevia(arq1904, "datas1904.xlsx");
    assert.equal(p1904.tipo, "planilha");
    assert.equal(p1904.abas[0]!.linhas[0]![0]!.texto, "10/01/2026");
  });

  it("fora da janela só conta o tamanho; texto formatado, entidades e leitura fonética saem certos", () => {
    const textos = textosCompartilhados(
      '<sst><si><t>A &amp; B</t></si><si/><si><r><t>meio </t></r><r><rPr><b/></rPr><t xml:space="preserve">a meio</t></r><rPh sb="0" eb="1"><t>ignorar</t></rPh></si></sst>',
    );
    assert.deepEqual([0, 1, 2, 3].map(textos), ["A & B", "", "meio a meio", ""]);

    const dados =
      '<row r="1"><c r="A1"><v>1</v></c></row><row r="2"/><row><c><v>3</v></c><c><v>4</v></c></row><row r="900"><c r="A900"/><c r="AB900" s="1"/></row>';
    const janela = lerLinhasDaAba(dados, 1, 2);
    assert.equal(janela.totalLinhas, 900);
    assert.equal(janela.totalColunas, 28);
    assert.deepEqual(janela.linhas.map((l) => l["@_timobotLinha"]), ["1", "2"]);
  });

  it("lê CSV com ponto e vírgula, vírgula decimal e codificação Windows-1252", async () => {
    // "Região;Descrição;Receita;Margem\nSão Paulo;Café Expresso;1.250,50;35,5%\n" em latin1/windows-1252
    const texto = "Região;Descrição;Receita;Margem\r\nSão Paulo;Café Expresso;1.250,50;35,5%\r\nBelo Horizonte;Pão de Queijo;890,25;42,0%\r\n";
    const bytes = Buffer.from(texto, "latin1");
    const arq = path.join(tmpDir, "vendas-win1252.csv");
    fs.writeFileSync(arq, bytes);

    const previa = await lerPrevia(arq, "vendas-win1252.csv");
    assert.equal(previa.tipo, "planilha");
    const aba = previa.abas[0]!;
    assert.equal(aba.linhas[0]![0]!.texto, "Região");
    assert.equal(aba.linhas[1]![0]!.texto, "São Paulo");
    assert.equal(aba.linhas[1]![1]!.texto, "Café Expresso");
    assert.equal(aba.linhas[1]![2]!.tipo, "numero");
    assert.equal(aba.linhas[1]![2]!.valor, 1250.5);
    assert.equal(aba.linhas[1]![3]!.tipo, "porcentagem");
    assert.equal(aba.linhas[1]![3]!.valor, 0.355);
  });

  it("lê docx com títulos, listas aninhadas, tabela, imagem embutida e link", async () => {
    const doc = new Document({
      numbering: {
        config: [
          {
            reference: "lista-teste",
            levels: [
              { level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT },
              { level: 1, format: LevelFormat.BULLET, text: "◦", alignment: AlignmentType.LEFT },
            ],
          },
        ],
      },
      sections: [
        {
          children: [
            new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun("Relatório de Operações")] }),
            new Paragraph({
              children: [
                new TextRun({ text: "Resumo ", bold: true }),
                new TextRun({ text: "detalhado ", italics: true }),
                new ExternalHyperlink({
                  link: "https://exemplo.com.br/relatorio",
                  children: [new TextRun({ text: "ver painel", underline: {} })],
                }),
              ],
            }),
            new Paragraph({ numbering: { reference: "lista-teste", level: 0 }, children: [new TextRun("Item principal")] }),
            new Paragraph({ numbering: { reference: "lista-teste", level: 1 }, children: [new TextRun("Subitem aninhado")] }),
            new Table({
              rows: [
                new TableRow({
                  tableHeader: true,
                  children: [
                    new TableCell({ children: [new Paragraph("Área")] }),
                    new TableCell({ children: [new Paragraph("Status")] }),
                  ],
                }),
                new TableRow({
                  children: [
                    new TableCell({ children: [new Paragraph("Logística")] }),
                    new TableCell({ children: [new Paragraph("Em dia")] }),
                  ],
                }),
              ],
            }),
            new Paragraph({
              children: [
                new ImageRun({ data: PNG_1X1, transformation: { width: 40, height: 40 }, type: "png" }),
              ],
            }),
          ],
        },
      ],
    });

    const buf = await Packer.toBuffer(doc);
    const arq = path.join(tmpDir, "completo.docx");
    fs.writeFileSync(arq, buf);

    const previa = await lerPrevia(arq, "completo.docx");
    assert.equal(previa.tipo, "texto");
    assert.ok(previa.blocos.some((b) => b.tipo === "titulo" && b.nivel === 1));
    const parag = previa.blocos.find((b) => b.tipo === "paragrafo");
    assert.ok(parag && parag.tipo === "paragrafo");
    assert.ok(parag.trechos.some((t) => t.link === "https://exemplo.com.br/relatorio"));
    const lista = previa.blocos.find((b) => b.tipo === "lista");
    assert.ok(lista && lista.tipo === "lista");
    assert.equal(lista.itens.length, 2);
    assert.equal(lista.itens[0]!.nivel, 0);
    assert.equal(lista.itens[1]!.nivel, 1);
    assert.ok(previa.blocos.some((b) => b.tipo === "tabela"));
    const img = previa.blocos.find((b) => b.tipo === "imagem");
    assert.ok(img && img.tipo === "imagem" && img.dadosUri.startsWith("data:image/png;base64,"));
  });

  it("lê pptx com caixas, imagem embutida, tabela e notas do apresentador", async () => {
    const pptx = new PptxGenJS();
    pptx.layout = "LAYOUT_WIDE";
    const s1 = pptx.addSlide();
    s1.addText("Plano 2027", { x: 1, y: 1, w: 8, h: 1, fontSize: 36, bold: true });
    s1.addImage({ data: `data:image/png;base64,${PNG_1X1.toString("base64")}`, x: 1, y: 2.5, w: 3, h: 2 });
    s1.addNotes("Lembrar de citar a expansão no Nordeste.");

    const out = await pptx.write({ outputType: "nodebuffer" });
    const arq = path.join(tmpDir, "plano.pptx");
    fs.writeFileSync(arq, Buffer.isBuffer(out) ? out : Buffer.from(out as Uint8Array));

    const previa = await lerPrevia(arq, "plano.pptx");
    assert.equal(previa.tipo, "slides");
    assert.equal(previa.slides.length, 1);
    assert.ok(Math.abs(previa.proporcao - 16 / 9) < 0.05);
    assert.ok(previa.slides[0]!.caixas.some((c) => c.tipo === "texto"));
    assert.ok(previa.slides[0]!.caixas.some((c) => c.tipo === "imagem" && c.dadosUri.startsWith("data:image/png;base64,")));
    assert.ok(previa.slides[0]!.notas?.includes("expansão no Nordeste"));
  });

  it("cria e faz ida e volta de planilha (com proteção contra injeção de fórmula), texto, apresentação (com divisão) e PDF real", async () => {
    // 1. Planilha criada + proteção contra fórmula em coluna de texto
    const bufXlsx = await criarPlanilha({
      abas: [
        {
          nome: "Resumo Financeiro",
          colunas: [
            { titulo: "Cliente", tipo: "texto" },
            { titulo: "Observação", tipo: "texto" },
            { titulo: "Receita", tipo: "moeda" },
            { titulo: "Crescimento", tipo: "porcentagem" },
            { titulo: "Projeção", tipo: "formula" },
          ],
          linhas: [
            ["Distribuidora Aurora", "=SUM(A1:A5)", 48500, 0.145, "=C2*1.1"],
            ["Mercadinho Horizonte", "+cmd|' /C calc'!A0", 31200, 0.082, { formula: "=C3*1.1", resultado: 34320 }],
            ["Padaria São Jorge", "@perigo", 19800, 0.21, "=C4*1.1"],
          ],
          total: true,
        },
      ],
    });
    const arqXlsx = path.join(tmpDir, "criada.xlsx");
    fs.writeFileSync(arqXlsx, bufXlsx);
    const pXlsx = await lerPrevia(arqXlsx, "criada.xlsx");
    assert.equal(pXlsx.tipo, "planilha");
    const aba = pXlsx.abas[0]!;
    assert.equal(aba.linhasCongeladas, 1);
    // Texto que começa com =, +, @ em coluna "texto" NÃO virou fórmula!
    assert.equal(aba.linhas[1]![1]!.formula, undefined);
    assert.equal(aba.linhas[1]![1]!.texto, "=SUM(A1:A5)");
    assert.equal(aba.linhas[2]![1]!.formula, undefined);
    assert.equal(aba.linhas[3]![1]!.formula, undefined);
    // Coluna "formula" e linha de total TÊM fórmula real!
    assert.equal(aba.linhas[1]![4]!.formula, "=C2*1.1");
    assert.equal(aba.linhas[4]![0]!.texto, "Total");
    assert.equal(aba.linhas[4]![2]!.formula, "=SUM(C2:C4)");
    assert.ok(aba.linhas[4]![2]!.texto.includes("99.500,00"));

    // 2. Texto .docx criado (com capa, lista, tabela, citação, código e imagem embutida)
    const imgUri = `data:image/png;base64,${PNG_1X1.toString("base64")}`;
    const bufDocx = await criarTexto({
      titulo: "Política de Atendimento",
      subtitulo: "Guia interno da equipe",
      capa: true,
      markdown: `# Visão Geral

Texto com **negrito** e [site](https://exemplo.com.br).

> Atendimento rápido gera confiança.

## Metas

- Responder em até 2 horas
- Registrar no CRM

| Canal | Prazo |
| --- | --- |
| E-mail | 4h |
| Chat | 15min |

![Indicador visual](${imgUri})

\`\`\`json
{
  "prazo": 2
}
\`\`\`
`,
    });
    const arqDocx = path.join(tmpDir, "criado.docx");
    fs.writeFileSync(arqDocx, bufDocx);
    const pDocx = await lerPrevia(arqDocx, "criado.docx");
    assert.equal(pDocx.tipo, "texto");
    assert.ok(pDocx.blocos.some((b) => b.tipo === "quebra_pagina"));
    assert.ok(pDocx.blocos.some((b) => b.tipo === "tabela"));
    assert.ok(pDocx.blocos.some((b) => b.tipo === "lista"));
    assert.ok(pDocx.blocos.some((b) => b.tipo === "citacao"));
    assert.ok(pDocx.blocos.some((b) => b.tipo === "codigo" && b.texto.includes('"prazo": 2')));
    assert.ok(pDocx.blocos.some((b) => b.tipo === "imagem" && b.dadosUri.startsWith("data:image/png;base64,")));

    // 3. Apresentação .pptx criada com 6 slides (e divisão automática quando excede 5 tópicos)
    const slidesEntrada = [
      { tipo: "capa" as const, titulo: "Resultados 2026", subtitulo: "Revisão anual" },
      { tipo: "secao" as const, numero: "01", titulo: "Entregas", subtitulo: "Principais avanços" },
      {
        tipo: "topicos" as const,
        titulo: "Entregas do ano",
        itens: Array.from({ length: 10 }, (_, i) => `Entrega número ${i + 1}`),
      },
      {
        tipo: "numeros" as const,
        titulo: "Indicadores",
        itens: [
          { valor: "R$ 2,4M", rotulo: "Faturamento", detalhe: "+32% no ano" },
          { valor: "98,4%", rotulo: "Satisfação", detalhe: "NPS 76" },
        ],
        notas: "Destacar o salto do segundo semestre.",
      },
      {
        tipo: "citacao" as const,
        texto: "Simplicidade acelera o time inteiro.",
        autor: "Helena Vasconcelos",
      },
    ];
    assert.equal(desdobrarSlides(slidesEntrada).length, 6);
    const bufPptx = await criarApresentacao({ titulo: "Resultados 2026", cor: "#016ee4", slides: slidesEntrada });
    const arqPptx = path.join(tmpDir, "criada.pptx");
    fs.writeFileSync(arqPptx, bufPptx);
    const pPptx = await lerPrevia(arqPptx, "criada.pptx");
    assert.equal(pPptx.tipo, "slides");
    assert.equal(pPptx.slides.length, 6);
    assert.equal(pPptx.slides[4]!.notas, "Destacar o salto do segundo semestre.");

    // 4. PDF real de 3 páginas via Chrome headless (sem rede e sem JS)
    const bufPdf = await criarPdf(
      {
        titulo: "Relatório Mensal de Operações",
        subtitulo: "Dezembro de 2026",
        capa: true,
        markdown:
          "# Resumo\n\nTodos os indicadores fecharam acima da meta.\n\n| Região | Vendas |\n| --- | --- |\n| Sudeste | R$ 420.000 |\n\n---\n\n# Próximo trimestre\n\nExpansão planejada para o Nordeste.\n",
      },
      criarImpressoraChrome(),
    );
    const arqPdf = path.join(tmpDir, "criado.pdf");
    fs.writeFileSync(arqPdf, bufPdf);
    const pPdf = await lerPrevia(arqPdf, "criado.pdf");
    assert.equal(pPdf.tipo, "pdf");
    assert.equal(pPdf.paginas, 3);
    const textoPdf = await textoDoDocumento(arqPdf);
    assert.ok(!textoPdf.erro);
    assert.ok(textoPdf.texto.includes("Relatório Mensal de Operações"));
    assert.ok(textoPdf.texto.includes("Sudeste"));
    assert.ok(textoPdf.texto.includes("Expansão planejada"));
  });

  it("rotas HTTP de prévia (/itens/:id/previa e /anexos/:id/previa) usam cache com limite de pasta", async () => {
    const dadosDir = path.join(tmpDir, "espaco-rotas");
    const config = carregarConfig({ pastaDados: dadosDir, porta: 18480 });
    const db = abrirBanco(config.caminhoBanco);
    const biblioteca = new Biblioteca(db, config);
    const repoMensagens = new RepoMensagens(db);

    const pastaBot = path.join(config.pastaBots, "bot_1");
    fs.mkdirSync(pastaBot, { recursive: true });
    fs.writeFileSync(path.join(pastaBot, "dados.csv"), "Nome;Valor\nAlpha;100,50\nBeta;200,25\n", "utf8");
    const item = biblioteca.guardarArquivo({ botId: "bot_1", pastaBot, caminhoRelativo: "dados.csv" });

    const nomeAnexo = "an_teste_notas.md";
    fs.writeFileSync(path.join(config.pastaAnexos, nomeAnexo), "# Ata\n\nReunião concluída.\n", "utf8");
    repoMensagens.criarAnexo({
      id: "an_teste",
      nome: "notas.md",
      mime: "text/markdown",
      tamanho: 25,
      caminho: nomeAnexo,
    });

    const api = new Hono<AmbienteDoEspaco>();
    registrarDocumentos(api, { config, biblioteca, repoMensagens } as unknown as DependenciasRotas);

    const rItem = await api.request(`/itens/${item.id}/previa`);
    assert.equal(rItem.status, 200);
    const jItem = (await rItem.json()) as { tipo: string; abas: Array<{ linhas: Array<Array<{ texto: string }>> }> };
    assert.equal(jItem.tipo, "planilha");
    assert.equal(jItem.abas[0]!.linhas[1]![0]!.texto, "Alpha");

    const rAnexo = await api.request("/anexos/an_teste/previa");
    assert.equal(rAnexo.status, 200);
    const jAnexo = (await rAnexo.json()) as { tipo: string; titulo?: string };
    assert.equal(jAnexo.tipo, "texto");
    assert.equal(jAnexo.titulo, "Ata");

    const r404 = await api.request("/itens/nao_existe/previa");
    assert.equal(r404.status, 404);

    // Verifica que gravou arquivos em <dados>/previas/ e que a poda por tamanho funciona
    const pastaPrevias = path.join(dadosDir, "previas");
    const arquivosAntes = fs.readdirSync(pastaPrevias).filter((f) => f.endsWith(".json"));
    assert.ok(arquivosAntes.length >= 2);
    await obterPreviaComCache(dadosDir, path.join(config.pastaAnexos, nomeAnexo), "notas.md", {
      limitePastaBytes: 50,
    });
    const arquivosDepois = fs.readdirSync(pastaPrevias).filter((f) => f.endsWith(".json"));
    assert.ok(arquivosDepois.length <= arquivosAntes.length);

    db.close();
  });

  it("ferramentas MCP documento_ler e documento_criar marcam trava de dados, bloqueiam escape por symlink e emitem cartão", async () => {
    const dadosDir = path.join(tmpDir, "espaco-mcp");
    const config = carregarConfig({ pastaDados: dadosDir, porta: 18481 });
    const db = abrirBanco(config.caminhoBanco);
    const biblioteca = new Biblioteca(db, config);
    const repoMensagens = new RepoMensagens(db);
    const barramento = new Barramento();

    const pastaBot = path.join(config.pastaBots, "bot_doc");
    fs.mkdirSync(path.join(pastaBot, "anexos"), { recursive: true });
    fs.writeFileSync(path.join(pastaBot, "anexos", "clientes.csv"), "Empresa;Valor\nNorte;500,00\n", "utf8");

    // Cria arquivo fora da pasta do bot e um symlink apontando para ele
    const fora = path.join(tmpDir, "segredo-fora.txt");
    fs.writeFileSync(fora, "SEGREDO_FORA_DO_BOT", "utf8");
    fs.symlinkSync(fora, path.join(pastaBot, "atalho-fora.txt"));

    const dados = new DadosDaTarefa();
    const ctx: ContextoRodadaMcp = {
      codigo: "c_doc",
      rodadaId: "r_doc",
      botId: "bot_doc",
      conversaId: "bot_doc",
      principal: false,
      profundidade: 0,
      pastaBot,
      sinal: new AbortController().signal,
      ficouQuieto: false,
      mostrouAlgo: false,
      perguntou: false,
      dados,
      navegacao: null,
      emAndamento: new Map(),
      falarComBot: async () => "",
    };
    const servicos = { config, biblioteca, repoMensagens, barramento } as unknown as ServicosMcp;

    const lerTool = DOCUMENTOS.find((f) => f.nome === "documento_ler")!;
    const criarTool = DOCUMENTOS.find((f) => f.nome === "documento_criar")!;

    // Bloqueia symlink para fora da pasta do bot
    const resEscape = await lerTool.executar({ caminho: "atalho-fora.txt" }, ctx, servicos, ctx.sinal);
    assert.equal(resEscape.erro, true);
    assert.equal(dados.fontes().length, 0);

    // Lê anexo legítimo e registra na trava de dados
    const resLer = await lerTool.executar({ caminho: "anexos/clientes.csv" }, ctx, servicos, ctx.sinal);
    assert.ok(!resLer.erro);
    assert.ok(resLer.texto.includes("Norte"));
    assert.ok(dados.fontes().some((f) => f.nome === "o anexo clientes.csv"));

    // Cria documento via documento_criar e verifica biblioteca + mensagem tipo item
    const resCriar = await criarTool.executar(
      {
        tipo: "planilha",
        nome: "proposta-comercial",
        descricao: "Tabela de valores",
        abas: [
          {
            nome: "Proposta",
            colunas: [
              { titulo: "Item", tipo: "texto" },
              { titulo: "Preço", tipo: "moeda" },
            ],
            linhas: [["Implantação", 15000]],
            total: true,
          },
        ],
      },
      ctx,
      servicos,
      ctx.sinal,
    );
    assert.ok(!resCriar.erro);
    assert.equal(ctx.mostrouAlgo, true);
    const criado = JSON.parse(resCriar.texto) as { id: string; nome: string };
    assert.equal(criado.nome, "proposta-comercial.xlsx");
    assert.ok(biblioteca.buscar(criado.id));
    const msgs = repoMensagens.listar("bot_doc").mensagens;
    assert.equal(msgs.length, 1);
    assert.equal(msgs[0]!.tipo, "item");
    assert.equal(msgs[0]!.itemId, criado.id);

    db.close();
  });

  it("slide ou aba com campo errado recusa dizendo o campo certo", () => {
    assert.equal(faltaNosSlides([{ tipo: "numeros", titulo: "Destaques", numeros: [] }]), "Slide 1 (numeros): informe `titulo` e `itens` (lista de { valor, rotulo }).");
    assert.equal(faltaNosSlides([{ tipo: "capa", titulo: "Ok" }, { tipo: "grafico" }])?.startsWith("Slide 2: `tipo` deve ser"), true);
    assert.equal(faltaNosSlides([null])?.startsWith("Slide 1:"), true);
    assert.equal(faltaNosSlides([{ tipo: "topicos", titulo: "Ok", itens: ["um"] }, { tipo: "citacao", texto: "Frase" }]), null);
    assert.equal(faltaNasAbas([{ nome: "Vendas", colunas: ["Unidade"], linhas: [] }]), "Aba 1: informe `colunas` como lista de { titulo, tipo }.");
    assert.equal(faltaNasAbas([{ nome: "Vendas", colunas: [{ titulo: "Unidade" }], linhas: [{ Unidade: "x" }] }])?.includes("lista de listas"), true);
    assert.equal(faltaNasAbas([{ nome: "Vendas", colunas: [{ titulo: "Unidade" }], linhas: [["x"]] }]), null);
  });
});
