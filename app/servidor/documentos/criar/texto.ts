import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type { BlocoDocumento, EntradaCriarTexto, TrechoTexto } from "../../../compartilhado/documento.ts";
import { lerMarkdownOuTexto } from "../ler/texto.ts";

const FONTE_TEXTO = "Calibri";
const FONTE_CODIGO = "Consolas";
const COR_TEXTO = "1C1C1C";
const COR_SECUNDARIA = "636363";
const COR_ACENTO = "016EE4";
const COR_BORDA = "E2E2E2";

function trechosParaRuns(trechos: TrechoTexto[], opcoes?: { cor?: string; tamanho?: number; italico?: boolean }): (TextRun | ExternalHyperlink)[] {
  const filhos: (TextRun | ExternalHyperlink)[] = [];
  for (const t of trechos) {
    const run = new TextRun({
      text: t.texto,
      bold: t.negrito,
      italics: t.italico || opcoes?.italico,
      underline: t.sublinhado || t.link ? {} : undefined,
      font: t.codigo ? FONTE_CODIGO : FONTE_TEXTO,
      size: t.codigo ? 20 : (opcoes?.tamanho ?? 22),
      color: t.link ? COR_ACENTO : (opcoes?.cor ?? COR_TEXTO),
      shading: t.codigo ? { type: ShadingType.CLEAR, fill: "F0F0F0" } : undefined,
    });
    if (t.link) {
      filhos.push(new ExternalHyperlink({ link: t.link, children: [run] }));
    } else {
      filhos.push(run);
    }
  }
  return filhos;
}

function nivelHeading(nivel: 1 | 2 | 3 | 4 | 5 | 6) {
  switch (nivel) {
    case 1:
      return HeadingLevel.HEADING_1;
    case 2:
      return HeadingLevel.HEADING_2;
    case 3:
      return HeadingLevel.HEADING_3;
    case 4:
      return HeadingLevel.HEADING_4;
    case 5:
      return HeadingLevel.HEADING_5;
    case 6:
      return HeadingLevel.HEADING_6;
  }
}

function blocoParaDocx(bloco: BlocoDocumento): (Paragraph | Table)[] {
  switch (bloco.tipo) {
    case "titulo": {
      const tamanhos: Record<number, number> = { 1: 34, 2: 28, 3: 24, 4: 22, 5: 22, 6: 22 };
      return [
        new Paragraph({
          heading: nivelHeading(bloco.nivel),
          spacing: { before: bloco.nivel === 1 ? 320 : 240, after: 120 },
          children: trechosParaRuns(bloco.trechos, { tamanho: tamanhos[bloco.nivel] ?? 24 }),
        }),
      ];
    }

    case "paragrafo":
      return [
        new Paragraph({
          spacing: { after: 140, line: 300 },
          children: trechosParaRuns(bloco.trechos),
        }),
      ];

    case "lista":
      return bloco.itens.map(
        (item) =>
          new Paragraph({
            numbering: {
              reference: bloco.ordenada ? "lista-numerada" : "lista-marcadores",
              level: Math.min(3, Math.max(0, item.nivel)),
            },
            spacing: { after: 80, line: 280 },
            children: trechosParaRuns(item.trechos),
          }),
      );

    case "citacao":
      return [
        new Paragraph({
          indent: { left: 420 },
          border: {
            left: { style: BorderStyle.SINGLE, size: 18, color: COR_ACENTO, space: 10 },
          },
          shading: { type: ShadingType.CLEAR, fill: "F7F9FC" },
          spacing: { before: 140, after: 160, line: 290 },
          children: trechosParaRuns(bloco.trechos, { cor: COR_SECUNDARIA, italico: true }),
        }),
      ];

    case "codigo":
      return bloco.texto.split("\n").map(
        (linha, idx, arr) =>
          new Paragraph({
            shading: { type: ShadingType.CLEAR, fill: "F5F5F5" },
            indent: { left: 200, right: 200 },
            spacing: {
              before: idx === 0 ? 120 : 0,
              after: idx === arr.length - 1 ? 160 : 20,
              line: 240,
            },
            children: [
              new TextRun({
                text: linha || " ",
                font: FONTE_CODIGO,
                size: 19,
                color: COR_TEXTO,
              }),
            ],
          }),
      );

    case "tabela": {
      if (bloco.linhas.length === 0) return [];
      const maxCols = Math.max(...bloco.linhas.map((l) => l.celulas.length), 1);
      const larguraCelula = Math.floor(9000 / maxCols);
      const linhas = bloco.linhas.map((linha, idxLinha) => {
        const ehCab = Boolean(bloco.cabecalho && idxLinha === 0);
        const celulas = Array.from({ length: maxCols }, (_, c) => {
          const cel = linha.celulas[c];
          const trechos = cel?.trechos ?? [{ texto: "" }];
          return new TableCell({
            width: { size: larguraCelula, type: WidthType.DXA },
            shading: ehCab
              ? { type: ShadingType.CLEAR, fill: "F3F4F6" }
              : idxLinha % 2 === 0
                ? { type: ShadingType.CLEAR, fill: "FAFAFA" }
                : undefined,
            margins: { top: 90, bottom: 90, left: 130, right: 130 },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: COR_BORDA },
              bottom: { style: BorderStyle.SINGLE, size: ehCab ? 8 : 4, color: ehCab ? "C8C8C8" : COR_BORDA },
              left: { style: BorderStyle.SINGLE, size: 4, color: COR_BORDA },
              right: { style: BorderStyle.SINGLE, size: 4, color: COR_BORDA },
            },
            children: [
              new Paragraph({
                spacing: { after: 0, line: 260 },
                children: trechosParaRuns(
                  ehCab ? trechos.map((t) => ({ ...t, negrito: true })) : trechos,
                  { tamanho: 20 },
                ),
              }),
            ],
          });
        });
        return new TableRow({ tableHeader: ehCab, children: celulas });
      });

      return [
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: linhas,
        }),
        new Paragraph({ spacing: { after: 140 }, children: [] }),
      ];
    }

    case "quebra_pagina":
      return [new Paragraph({ children: [new PageBreak()] })];

    case "imagem": {
      const m = /^data:image\/(png|jpeg|jpg|gif|bmp);base64,([A-Za-z0-9+/=]+)$/i.exec(bloco.dadosUri);
      if (!m) return [];
      const ext = m[1]!.toLowerCase();
      const tipo = ext === "jpeg" ? "jpg" : (ext as "png" | "jpg" | "gif" | "bmp");
      const dados = Buffer.from(m[2]!, "base64");
      const largura = Math.min(540, Math.max(80, bloco.largura ?? 460));
      const altura = Math.min(420, Math.max(60, bloco.altura ?? 260));
      const itens: Paragraph[] = [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 140, after: bloco.alt ? 60 : 160 },
          children: [new ImageRun({ data: dados, transformation: { width: largura, height: altura }, type: tipo })],
        }),
      ];
      if (bloco.alt) {
        itens.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 160 },
            children: [new TextRun({ text: bloco.alt, font: FONTE_TEXTO, size: 18, italics: true, color: COR_SECUNDARIA })],
          }),
        );
      }
      return itens;
    }
  }
}

export async function criarTexto(entrada: EntradaCriarTexto): Promise<Buffer> {
  const titulo = entrada.titulo.trim() || "Documento";
  const subtitulo = entrada.subtitulo?.trim() || "";
  const previa = lerMarkdownOuTexto(Buffer.from(entrada.markdown ?? "", "utf8"), true);

  const filhos: (Paragraph | Table)[] = [];

  if (entrada.capa) {
    filhos.push(
      new Paragraph({ spacing: { before: 2400, after: 200 }, children: [] }),
      new Paragraph({
        spacing: { after: 200 },
        children: [
          new TextRun({ text: titulo, font: FONTE_TEXTO, size: 60, bold: true, color: COR_TEXTO }),
        ],
      }),
    );
    if (subtitulo) {
      filhos.push(
        new Paragraph({
          spacing: { after: 320 },
          children: [
            new TextRun({ text: subtitulo, font: FONTE_TEXTO, size: 28, color: COR_SECUNDARIA }),
          ],
        }),
      );
    }
    filhos.push(
      new Paragraph({
        border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: COR_ACENTO, space: 1 } },
        spacing: { after: 400 },
        children: [],
      }),
      new Paragraph({ children: [new PageBreak()] }),
    );
  } else {
    const primeiroEhH1 = previa.blocos[0]?.tipo === "titulo" && previa.blocos[0].nivel === 1;
    if (!primeiroEhH1) {
      filhos.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          spacing: { after: subtitulo ? 80 : 200 },
          children: [new TextRun({ text: titulo, font: FONTE_TEXTO, size: 44, bold: true, color: COR_TEXTO })],
        }),
      );
      if (subtitulo) {
        filhos.push(
          new Paragraph({
            spacing: { after: 240 },
            children: [new TextRun({ text: subtitulo, font: FONTE_TEXTO, size: 24, color: COR_SECUNDARIA })],
          }),
        );
      }
    }
  }

  for (const bloco of previa.blocos) {
    filhos.push(...blocoParaDocx(bloco));
  }

  const doc = new Document({
    creator: "Timobot",
    title: titulo,
    styles: {
      default: {
        document: {
          run: { font: FONTE_TEXTO, size: 22, color: COR_TEXTO },
        },
        heading1: {
          run: { font: FONTE_TEXTO, size: 34, bold: true, color: COR_TEXTO },
          paragraph: { spacing: { before: 320, after: 120 } },
        },
        heading2: {
          run: { font: FONTE_TEXTO, size: 28, bold: true, color: COR_TEXTO },
          paragraph: { spacing: { before: 260, after: 100 } },
        },
        heading3: {
          run: { font: FONTE_TEXTO, size: 24, bold: true, color: COR_TEXTO },
          paragraph: { spacing: { before: 200, after: 80 } },
        },
      },
    },
    numbering: {
      config: [
        {
          reference: "lista-marcadores",
          levels: [0, 1, 2, 3].map((level) => ({
            level,
            format: LevelFormat.BULLET,
            text: level % 2 === 0 ? "•" : "◦",
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 480 + level * 360, hanging: 240 } } },
          })),
        },
        {
          reference: "lista-numerada",
          levels: [0, 1, 2, 3].map((level) => ({
            level,
            format: LevelFormat.DECIMAL,
            text: `%${level + 1}.`,
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 480 + level * 360, hanging: 240 } } },
          })),
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({ text: `${titulo}  ·  Página `, font: FONTE_TEXTO, size: 18, color: COR_SECUNDARIA }),
                  new TextRun({ children: [PageNumber.CURRENT], font: FONTE_TEXTO, size: 18, color: COR_SECUNDARIA }),
                  new TextRun({ text: " de ", font: FONTE_TEXTO, size: 18, color: COR_SECUNDARIA }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONTE_TEXTO, size: 18, color: COR_SECUNDARIA }),
                ],
              }),
            ],
          }),
        },
        children: filhos,
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}
