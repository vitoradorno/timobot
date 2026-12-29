import PptxGenJS from "pptxgenjs";
import type { EntradaCriarApresentacao, SlideCriar } from "../../../compartilhado/documento.ts";

const FONTE = "Calibri";
const COR_FUNDO = "FFFFFF";
const COR_TEXTO = "1C1C1C";
const COR_SECUNDARIA = "636363";
const COR_CARTAO = "F5F6F8";
const COR_BORDA = "E6E6E6";
const MAX_TOPICOS_POR_SLIDE = 5;
const MAX_LINHAS_TABELA_POR_SLIDE = 8;
const MAX_NUMEROS_POR_SLIDE = 4;

function limparCorHex(cor: string | undefined, padrao = "016EE4"): string {
  if (!cor) return padrao;
  const limpo = cor.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(limpo)) return limpo.toUpperCase();
  return padrao;
}

/** Divide automaticamente slides carregados demais para preservar respiro e hierarquia. */
export function desdobrarSlides(slides: SlideCriar[]): SlideCriar[] {
  const saida: SlideCriar[] = [];

  for (const s of slides) {
    if (s.tipo === "topicos" && s.itens.length > MAX_TOPICOS_POR_SLIDE) {
      const totalPartes = Math.ceil(s.itens.length / MAX_TOPICOS_POR_SLIDE);
      for (let i = 0; i < totalPartes; i++) {
        saida.push({
          ...s,
          titulo: `${s.titulo} (${i + 1}/${totalPartes})`,
          itens: s.itens.slice(i * MAX_TOPICOS_POR_SLIDE, (i + 1) * MAX_TOPICOS_POR_SLIDE),
          notas: i === 0 ? s.notas : undefined,
        });
      }
      continue;
    }

    if (s.tipo === "duas_colunas" && (s.esquerda.itens.length > MAX_TOPICOS_POR_SLIDE || s.direita.itens.length > MAX_TOPICOS_POR_SLIDE)) {
      const totalPartes = Math.ceil(
        Math.max(s.esquerda.itens.length, s.direita.itens.length) / MAX_TOPICOS_POR_SLIDE,
      );
      for (let i = 0; i < totalPartes; i++) {
        saida.push({
          ...s,
          titulo: `${s.titulo} (${i + 1}/${totalPartes})`,
          esquerda: {
            ...s.esquerda,
            itens: s.esquerda.itens.slice(i * MAX_TOPICOS_POR_SLIDE, (i + 1) * MAX_TOPICOS_POR_SLIDE),
          },
          direita: {
            ...s.direita,
            itens: s.direita.itens.slice(i * MAX_TOPICOS_POR_SLIDE, (i + 1) * MAX_TOPICOS_POR_SLIDE),
          },
          notas: i === 0 ? s.notas : undefined,
        });
      }
      continue;
    }

    if (s.tipo === "numeros" && s.itens.length > MAX_NUMEROS_POR_SLIDE) {
      const totalPartes = Math.ceil(s.itens.length / MAX_NUMEROS_POR_SLIDE);
      for (let i = 0; i < totalPartes; i++) {
        saida.push({
          ...s,
          titulo: `${s.titulo} (${i + 1}/${totalPartes})`,
          itens: s.itens.slice(i * MAX_NUMEROS_POR_SLIDE, (i + 1) * MAX_NUMEROS_POR_SLIDE),
          notas: i === 0 ? s.notas : undefined,
        });
      }
      continue;
    }

    if (s.tipo === "tabela" && s.linhas.length > MAX_LINHAS_TABELA_POR_SLIDE) {
      const totalPartes = Math.ceil(s.linhas.length / MAX_LINHAS_TABELA_POR_SLIDE);
      for (let i = 0; i < totalPartes; i++) {
        saida.push({
          ...s,
          titulo: `${s.titulo} (${i + 1}/${totalPartes})`,
          linhas: s.linhas.slice(i * MAX_LINHAS_TABELA_POR_SLIDE, (i + 1) * MAX_LINHAS_TABELA_POR_SLIDE),
          notas: i === 0 ? s.notas : undefined,
        });
      }
      continue;
    }

    saida.push(s);
  }

  return saida;
}

function adicionarCabecalho(slide: PptxGenJS.Slide, titulo: string, subtitulo: string | undefined, cor: string): void {
  slide.addShape("rect", {
    x: 0.75,
    y: 0.52,
    w: 0.45,
    h: 0.06,
    fill: { color: cor },
    line: { type: "none" },
  });
  slide.addText(titulo, {
    x: 0.75,
    y: 0.68,
    w: 11.8,
    h: 0.7,
    margin: 0,
    fontFace: FONTE,
    fontSize: 28,
    bold: true,
    color: COR_TEXTO,
    valign: "top",
  });
  if (subtitulo) {
    slide.addText(subtitulo, {
      x: 0.75,
      y: 1.38,
      w: 11.8,
      h: 0.42,
      margin: 0,
      fontFace: FONTE,
      fontSize: 15,
      color: COR_SECUNDARIA,
      valign: "top",
    });
  }
}

function adicionarRodape(slide: PptxGenJS.Slide, tituloGeral: string, numero: number, total: number): void {
  slide.addText(`${tituloGeral}   ·   ${numero} / ${total}`, {
    x: 0.75,
    y: 6.95,
    w: 11.8,
    h: 0.3,
    margin: 0,
    fontFace: FONTE,
    fontSize: 10,
    color: "8A8A8A",
    align: "right",
  });
}

export async function criarApresentacao(entrada: EntradaCriarApresentacao): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE"; // 13.333 x 7.5 pol (16:9)
  pptx.author = "Timobot";
  pptx.title = entrada.titulo;

  const cor = limparCorHex(entrada.cor);
  const listaBruta: SlideCriar[] =
    entrada.slides.length > 0
      ? entrada.slides
      : [{ tipo: "capa", titulo: entrada.titulo, subtitulo: entrada.subtitulo }];

  const slides = desdobrarSlides(listaBruta);
  const total = slides.length;

  for (let idx = 0; idx < slides.length; idx++) {
    const s = slides[idx]!;
    const slide = pptx.addSlide();
    slide.background = { color: COR_FUNDO };

    switch (s.tipo) {
      case "capa": {
        slide.addShape("rect", {
          x: 0,
          y: 0,
          w: 0.24,
          h: 7.5,
          fill: { color: cor },
          line: { type: "none" },
        });
        slide.addText(s.titulo, {
          x: 1.0,
          y: 2.1,
          w: 11.2,
          h: 1.8,
          margin: 0,
          fontFace: FONTE,
          fontSize: 44,
          bold: true,
          color: COR_TEXTO,
          valign: "bottom",
        });
        if (s.subtitulo) {
          slide.addText(s.subtitulo, {
            x: 1.0,
            y: 4.1,
            w: 10.5,
            h: 1.0,
            margin: 0,
            fontFace: FONTE,
            fontSize: 20,
            color: COR_SECUNDARIA,
            valign: "top",
          });
        }
        if (s.rodape) {
          slide.addText(s.rodape, {
            x: 1.0,
            y: 6.6,
            w: 10.5,
            h: 0.4,
            margin: 0,
            fontFace: FONTE,
            fontSize: 12,
            color: "8A8A8A",
          });
        }
        break;
      }

      case "secao": {
        slide.background = { color: COR_CARTAO };
        if (s.numero) {
          slide.addText(s.numero, {
            x: 1.0,
            y: 2.1,
            w: 4.0,
            h: 0.6,
            margin: 0,
            fontFace: FONTE,
            fontSize: 18,
            bold: true,
            color: cor,
          });
        }
        slide.addText(s.titulo, {
          x: 1.0,
          y: 2.75,
          w: 11.2,
          h: 1.4,
          margin: 0,
          fontFace: FONTE,
          fontSize: 40,
          bold: true,
          color: COR_TEXTO,
        });
        if (s.subtitulo) {
          slide.addText(s.subtitulo, {
            x: 1.0,
            y: 4.25,
            w: 10.5,
            h: 0.9,
            margin: 0,
            fontFace: FONTE,
            fontSize: 18,
            color: COR_SECUNDARIA,
          });
        }
        adicionarRodape(slide, entrada.titulo, idx + 1, total);
        break;
      }

      case "topicos": {
        adicionarCabecalho(slide, s.titulo, s.subtitulo, cor);
        const yInicio = s.subtitulo ? 2.05 : 1.75;
        slide.addText(
          s.itens.map((item) => ({
            text: item,
            options: {
              bullet: { code: "2022" },
              fontSize: 19,
              color: COR_TEXTO,
              paraSpaceAfter: 16,
            },
          })),
          {
            x: 0.75,
            y: yInicio,
            w: 11.8,
            h: 4.7,
            margin: 0,
            fontFace: FONTE,
            valign: "top",
          },
        );
        adicionarRodape(slide, entrada.titulo, idx + 1, total);
        break;
      }

      case "duas_colunas": {
        adicionarCabecalho(slide, s.titulo, undefined, cor);
        const desenharColuna = (col: { titulo?: string; itens: string[] }, x: number) => {
          slide.addShape("roundRect", {
            x,
            y: 1.75,
            w: 5.65,
            h: 4.85,
            fill: { color: COR_CARTAO },
            line: { color: COR_BORDA, pt: 1 },
            rectRadius: 0.12,
          });
          if (col.titulo) {
            slide.addText(col.titulo, {
              x: x + 0.35,
              y: 2.0,
              w: 4.95,
              h: 0.5,
              margin: 0,
              fontFace: FONTE,
              fontSize: 18,
              bold: true,
              color: cor,
            });
          }
          slide.addText(
            col.itens.map((item) => ({
              text: item,
              options: {
                bullet: { code: "2022" },
                fontSize: 15,
                color: COR_TEXTO,
                paraSpaceAfter: 12,
              },
            })),
            {
              x: x + 0.35,
              y: col.titulo ? 2.62 : 2.1,
              w: 4.95,
              h: 3.7,
              margin: 0,
              fontFace: FONTE,
              valign: "top",
            },
          );
        };
        desenharColuna(s.esquerda, 0.75);
        desenharColuna(s.direita, 6.9);
        adicionarRodape(slide, entrada.titulo, idx + 1, total);
        break;
      }

      case "numeros": {
        adicionarCabecalho(slide, s.titulo, s.subtitulo, cor);
        const qtd = Math.max(1, s.itens.length);
        const gap = 0.32;
        const larguraTotal = 11.8;
        const larguraCartao = (larguraTotal - gap * (qtd - 1)) / qtd;
        const yCartao = s.subtitulo ? 2.25 : 2.0;

        for (let i = 0; i < s.itens.length; i++) {
          const item = s.itens[i]!;
          const x = 0.75 + i * (larguraCartao + gap);
          slide.addShape("roundRect", {
            x,
            y: yCartao,
            w: larguraCartao,
            h: 3.7,
            fill: { color: COR_CARTAO },
            line: { color: COR_BORDA, pt: 1 },
            rectRadius: 0.14,
          });
          slide.addText(item.valor, {
            x: x + 0.3,
            y: yCartao + 0.45,
            w: larguraCartao - 0.6,
            h: 1.2,
            margin: 0,
            fontFace: FONTE,
            fontSize: qtd >= 4 ? 32 : 40,
            bold: true,
            color: cor,
            valign: "middle",
          });
          slide.addText(item.rotulo, {
            x: x + 0.3,
            y: yCartao + 1.75,
            w: larguraCartao - 0.6,
            h: 0.7,
            margin: 0,
            fontFace: FONTE,
            fontSize: 16,
            bold: true,
            color: COR_TEXTO,
            valign: "top",
          });
          if (item.detalhe) {
            slide.addText(item.detalhe, {
              x: x + 0.3,
              y: yCartao + 2.45,
              w: larguraCartao - 0.6,
              h: 0.95,
              margin: 0,
              fontFace: FONTE,
              fontSize: 13,
              color: COR_SECUNDARIA,
              valign: "top",
            });
          }
        }
        adicionarRodape(slide, entrada.titulo, idx + 1, total);
        break;
      }

      case "tabela": {
        adicionarCabecalho(slide, s.titulo, undefined, cor);
        const linhasTabela: PptxGenJS.TableRow[] = [
          s.colunas.map((c) => ({
            text: c,
            options: {
              bold: true,
              fill: { color: cor },
              color: "FFFFFF",
              fontSize: 14,
              fontFace: FONTE,
              valign: "middle" as const,
            },
          })),
          ...s.linhas.map((linha, i) =>
            s.colunas.map((_, c) => ({
              text: linha[c] ?? "",
              options: {
                fill: { color: i % 2 === 1 ? COR_CARTAO : COR_FUNDO },
                color: COR_TEXTO,
                fontSize: 13,
                fontFace: FONTE,
                valign: "middle" as const,
              },
            })),
          ),
        ];

        slide.addTable(linhasTabela, {
          x: 0.75,
          y: 1.75,
          w: 11.8,
          h: Math.min(4.8, linhasTabela.length * 0.52),
          border: { type: "solid", pt: 0.75, color: COR_BORDA },
          rowH: 0.5,
          autoPage: false,
        });
        adicionarRodape(slide, entrada.titulo, idx + 1, total);
        break;
      }

      case "imagem": {
        adicionarCabecalho(slide, s.titulo, undefined, cor);
        if (s.imagem.startsWith("data:image/")) {
          slide.addImage({
            data: s.imagem,
            x: 1.2,
            y: 1.75,
            w: 10.9,
            h: 4.5,
            sizing: { type: "contain", w: 10.9, h: 4.5 },
          });
        }
        if (s.legenda) {
          slide.addText(s.legenda, {
            x: 1.2,
            y: 6.38,
            w: 10.9,
            h: 0.4,
            margin: 0,
            fontFace: FONTE,
            fontSize: 13,
            color: COR_SECUNDARIA,
            align: "center",
          });
        }
        adicionarRodape(slide, entrada.titulo, idx + 1, total);
        break;
      }

      case "citacao": {
        slide.addShape("rect", {
          x: 1.2,
          y: 2.1,
          w: 0.12,
          h: 2.8,
          fill: { color: cor },
          line: { type: "none" },
        });
        slide.addText(`“${s.texto}”`, {
          x: 1.65,
          y: 2.05,
          w: 10.2,
          h: 2.5,
          margin: 0,
          fontFace: FONTE,
          fontSize: 30,
          italic: true,
          color: COR_TEXTO,
          valign: "middle",
        });
        const credito = [s.autor, s.contexto].filter(Boolean).join("  ·  ");
        if (credito) {
          slide.addText(credito, {
            x: 1.65,
            y: 4.75,
            w: 10.2,
            h: 0.5,
            margin: 0,
            fontFace: FONTE,
            fontSize: 16,
            bold: true,
            color: COR_SECUNDARIA,
          });
        }
        adicionarRodape(slide, entrada.titulo, idx + 1, total);
        break;
      }
    }

    if (s.notas?.trim()) {
      slide.addNotes(s.notas.trim());
    }
  }

  const out = await pptx.write({ outputType: "nodebuffer" });
  return Buffer.isBuffer(out) ? out : Buffer.from(out as Uint8Array);
}
