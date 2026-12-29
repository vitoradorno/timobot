/** Tipos compartilhados de prévia, leitura e criação de documentos (Excel, Word, PowerPoint e PDF). */

export type TipoCelulaPlanilha =
  | "texto"
  | "numero"
  | "moeda"
  | "porcentagem"
  | "data"
  | "logico"
  | "erro";

export type AlinhamentoHorizontal = "esquerda" | "centro" | "direita";

export interface CelulaPlanilha {
  texto: string;
  valor?: string | number | boolean | null;
  tipo: TipoCelulaPlanilha;
  negrito?: boolean;
  fundo?: string;
  alinhar?: AlinhamentoHorizontal;
  formula?: string;
}

export interface JuncaoPlanilha {
  linhaInicio: number;
  colunaInicio: number;
  linhaFim: number;
  colunaFim: number;
}

export interface AbaPlanilha {
  nome: string;
  /** Largura aproximada de cada coluna em pixels. */
  larguras: number[];
  linhas: CelulaPlanilha[][];
  juncoes: JuncaoPlanilha[];
  linhasCongeladas: number;
  colunasCongeladas: number;
  cortada: boolean;
  totalLinhas: number;
  totalColunas: number;
}

export interface PreviaPlanilha {
  tipo: "planilha";
  abas: AbaPlanilha[];
}

export interface TrechoTexto {
  texto: string;
  negrito?: boolean;
  italico?: boolean;
  sublinhado?: boolean;
  codigo?: boolean;
  link?: string;
}

export interface ItemListaDocumento {
  nivel: number;
  trechos: TrechoTexto[];
}

export interface CelulaTabelaDocumento {
  trechos: TrechoTexto[];
  negrito?: boolean;
  fundo?: string;
  alinhar?: AlinhamentoHorizontal;
  colSpan?: number;
  rowSpan?: number;
}

export interface LinhaTabelaDocumento {
  celulas: CelulaTabelaDocumento[];
}

export type BlocoDocumento =
  | {
      tipo: "titulo";
      nivel: 1 | 2 | 3 | 4 | 5 | 6;
      id: string;
      trechos: TrechoTexto[];
    }
  | {
      tipo: "paragrafo";
      alinhar?: AlinhamentoHorizontal;
      trechos: TrechoTexto[];
    }
  | {
      tipo: "lista";
      ordenada: boolean;
      itens: ItemListaDocumento[];
    }
  | {
      tipo: "tabela";
      cabecalho?: boolean;
      linhas: LinhaTabelaDocumento[];
    }
  | {
      tipo: "imagem";
      dadosUri: string;
      alt?: string;
      largura?: number;
      altura?: number;
    }
  | {
      tipo: "citacao";
      trechos: TrechoTexto[];
    }
  | {
      tipo: "codigo";
      linguagem?: string;
      texto: string;
    }
  | {
      tipo: "quebra_pagina";
    };

export interface PreviaTexto {
  tipo: "texto";
  titulo?: string;
  blocos: BlocoDocumento[];
  imagensOmitidas?: number;
}

export interface TrechoSlide {
  texto: string;
  tamanhoPt?: number;
  negrito?: boolean;
  italico?: boolean;
  cor?: string;
}

export interface ParagrafoSlide {
  alinhar?: AlinhamentoHorizontal;
  marcador?: boolean;
  trechos: TrechoSlide[];
}

export interface CelulaTabelaSlide {
  texto: string;
  negrito?: boolean;
  fundo?: string;
  cor?: string;
  alinhar?: AlinhamentoHorizontal;
}

export type CaixaSlide =
  | {
      tipo: "texto";
      x: number;
      y: number;
      largura: number;
      altura: number;
      fundo?: string;
      borda?: string;
      alinharVertical?: "topo" | "meio" | "base";
      paragrafos: ParagrafoSlide[];
    }
  | {
      tipo: "imagem";
      x: number;
      y: number;
      largura: number;
      altura: number;
      dadosUri: string;
      alt?: string;
    }
  | {
      tipo: "tabela";
      x: number;
      y: number;
      largura: number;
      altura: number;
      linhas: Array<{ celulas: CelulaTabelaSlide[] }>;
    };

export interface SlidePrevia {
  numero: number;
  fundo?: string;
  caixas: CaixaSlide[];
  notas?: string;
}

export interface PreviaSlides {
  tipo: "slides";
  /** Largura dividida pela altura (ex.: 16 / 9). */
  proporcao: number;
  slides: SlidePrevia[];
}

export interface PreviaPdf {
  tipo: "pdf";
  paginas: number;
  titulo?: string;
  /** Largura da primeira página em pontos PDF. */
  largura: number;
  /** Altura da primeira página em pontos PDF. */
  altura: number;
}

export interface PreviaSemPrevia {
  tipo: "sem_previa";
  motivo: string;
}

export type PreviaDeDocumento =
  | PreviaPlanilha
  | PreviaTexto
  | PreviaSlides
  | PreviaPdf
  | PreviaSemPrevia;

// --- Tipos para criação de documentos ---

export type TipoColunaPlanilha =
  | "texto"
  | "numero"
  | "moeda"
  | "porcentagem"
  | "data"
  | "logico"
  | "formula";

export interface ColunaCriarPlanilha {
  titulo: string;
  tipo: TipoColunaPlanilha;
  largura?: number;
}

export type ValorCelulaEntrada =
  | string
  | number
  | boolean
  | null
  | undefined
  | { formula: string; resultado?: string | number | boolean };

export interface GraficoCriarPlanilha {
  titulo?: string;
  tipo: "colunas" | "linhas" | "pizza";
  colunaRotulo: number;
  colunasValor: number[];
}

export interface AbaCriarPlanilha {
  nome: string;
  colunas: ColunaCriarPlanilha[];
  linhas: ValorCelulaEntrada[][];
  total?: boolean | Array<"soma" | "media" | "contagem" | "rotulo" | null>;
  grafico?: GraficoCriarPlanilha;
}

export interface EntradaCriarPlanilha {
  abas: AbaCriarPlanilha[];
}

export interface EntradaCriarTexto {
  titulo: string;
  subtitulo?: string;
  markdown: string;
  capa?: boolean;
}

export type SlideCriar =
  | {
      tipo: "capa";
      titulo: string;
      subtitulo?: string;
      rodape?: string;
      notas?: string;
    }
  | {
      tipo: "secao";
      titulo: string;
      subtitulo?: string;
      numero?: string;
      notas?: string;
    }
  | {
      tipo: "topicos";
      titulo: string;
      subtitulo?: string;
      itens: string[];
      notas?: string;
    }
  | {
      tipo: "duas_colunas";
      titulo: string;
      esquerda: { titulo?: string; itens: string[] };
      direita: { titulo?: string; itens: string[] };
      notas?: string;
    }
  | {
      tipo: "numeros";
      titulo: string;
      subtitulo?: string;
      itens: Array<{ valor: string; rotulo: string; detalhe?: string }>;
      notas?: string;
    }
  | {
      tipo: "tabela";
      titulo: string;
      colunas: string[];
      linhas: string[][];
      notas?: string;
    }
  | {
      tipo: "imagem";
      titulo: string;
      legenda?: string;
      /** Data URI (data:image/png;base64,...) ou caminho relativo na pasta do bot resolvido antes da geração. */
      imagem: string;
      notas?: string;
    }
  | {
      tipo: "citacao";
      texto: string;
      autor?: string;
      contexto?: string;
      notas?: string;
    };

export interface EntradaCriarApresentacao {
  titulo: string;
  subtitulo?: string;
  /** Cor de destaque em hexadecimal (ex.: "#016ee4"). */
  cor?: string;
  slides: SlideCriar[];
}

export interface EntradaCriarPdf {
  titulo: string;
  subtitulo?: string;
  markdown?: string;
  html?: string;
  capa?: boolean;
  tamanho?: "A4" | "carta";
  deitado?: boolean;
}

const EXTENSOES_DOCUMENTO = new Set([
  ".xlsx",
  ".xls",
  ".csv",
  ".tsv",
  ".docx",
  ".doc",
  ".md",
  ".markdown",
  ".txt",
  ".pptx",
  ".ppt",
  ".pdf",
]);

/** Diz se o arquivo costuma abrir no visor de documentos (incluindo antigos que explicam como converter). */
export function ehDocumentoVisualizavel(nome: string): boolean {
  const ponto = nome.lastIndexOf(".");
  if (ponto < 0) return false;
  return EXTENSOES_DOCUMENTO.has(nome.slice(ponto).toLowerCase());
}

/** Letra de coluna do Excel (0 -> "A", 25 -> "Z", 26 -> "AA"). */
export function letraColuna(indice: number): string {
  let n = indice;
  let resultado = "";
  while (n >= 0) {
    resultado = String.fromCharCode((n % 26) + 65) + resultado;
    n = Math.floor(n / 26) - 1;
  }
  return resultado;
}
