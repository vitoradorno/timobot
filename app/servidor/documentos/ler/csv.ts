import type { CelulaPlanilha, PreviaPlanilha } from "../../../compartilhado/documento.ts";

export const MAX_LINHAS_CSV = 5_000;
export const MAX_COLUNAS_CSV = 200;

export interface OpcoesLeituraCsv {
  maxLinhas?: number;
  maxColunas?: number;
  linhaInicio?: number;
  linhaFim?: number;
}

/** Decodifica UTF-8 (com ou sem BOM) e cai para Windows-1252 quando houver bytes inválidos em UTF-8. */
export function decodificarTextoSeguro(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function detectarSeparadorCsv(texto: string): string {
  const amostra = texto
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0)
    .slice(0, 20);
  if (amostra.length === 0) return ",";
  const candidatos = [";", ",", "\t"];
  let melhor = ",";
  let melhorScore = -1;

  for (const sep of candidatos) {
    const contagens = amostra.map((linha) => {
      let emAspas = false;
      let count = 0;
      for (let i = 0; i < linha.length; i++) {
        const ch = linha[i];
        if (ch === '"') emAspas = !emAspas;
        else if (ch === sep && !emAspas) count++;
      }
      return count;
    });
    const media = contagens.reduce((a, b) => a + b, 0) / contagens.length;
    if (media === 0) continue;
    const consistentes = contagens.filter((c) => c === contagens[0]).length;
    const score = media * (consistentes / contagens.length) + (sep === ";" ? 0.05 : 0);
    if (score > melhorScore) {
      melhorScore = score;
      melhor = sep;
    }
  }
  return melhor;
}

function parsearTabelaSeparada(texto: string, sep: string): string[][] {
  const linhas: string[][] = [];
  let atual: string[] = [];
  let campo = "";
  let emAspas = false;

  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i]!;
    if (emAspas) {
      if (ch === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i++;
        } else {
          emAspas = false;
        }
      } else {
        campo += ch;
      }
    } else if (ch === '"' && campo.length === 0) {
      emAspas = true;
    } else if (ch === sep) {
      atual.push(campo);
      campo = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && texto[i + 1] === "\n") i++;
      atual.push(campo);
      campo = "";
      linhas.push(atual);
      atual = [];
    } else {
      campo += ch;
    }
  }

  if (campo.length > 0 || atual.length > 0) {
    atual.push(campo);
    linhas.push(atual);
  }
  while (linhas.length > 0 && linhas[linhas.length - 1]!.every((c) => c === "")) {
    linhas.pop();
  }
  return linhas;
}

function tiparCelulaCsv(bruto: string, ehCabecalho: boolean): CelulaPlanilha {
  const texto = bruto.trim();
  if (!texto) return { texto: "", tipo: "texto" };
  if (ehCabecalho) return { texto, valor: texto, tipo: "texto", negrito: true };

  const mMoeda = /^(-?)\s*R\$\s*(-?)(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d+))?$/.exec(texto);
  if (mMoeda) {
    const neg = Boolean(mMoeda[1] || mMoeda[2]);
    const num = Number(`${neg ? "-" : ""}${mMoeda[3]!.replace(/\./g, "")}.${mMoeda[4] ?? "0"}`);
    if (Number.isFinite(num)) {
      return { texto, valor: num, tipo: "moeda", alinhar: "direita" };
    }
  }

  const mPct = /^(-?\d+(?:[.,]\d+)?)\s*%$/.exec(texto);
  if (mPct) {
    const num = Number(mPct[1]!.replace(",", ".")) / 100;
    if (Number.isFinite(num)) {
      return { texto, valor: num, tipo: "porcentagem", alinhar: "direita" };
    }
  }

  if (/^-?(?:\d{1,3}(?:\.\d{3})+,\d+|\d+,\d+)$/.test(texto)) {
    const num = Number(texto.replace(/\./g, "").replace(",", "."));
    if (Number.isFinite(num)) {
      return { texto, valor: num, tipo: "numero", alinhar: "direita" };
    }
  }

  if (/^-?\d+(?:\.\d+)?$/.test(texto) && !(texto.length > 1 && texto.startsWith("0") && !texto.includes("."))) {
    const num = Number(texto);
    if (Number.isFinite(num)) {
      return { texto, valor: num, tipo: "numero", alinhar: "direita" };
    }
  }

  if (/^(?:\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})$/.test(texto)) {
    return { texto, valor: texto, tipo: "data", alinhar: "centro" };
  }

  const baixo = texto.toLowerCase();
  if (baixo === "true" || baixo === "verdadeiro") {
    return { texto, valor: true, tipo: "logico", alinhar: "centro" };
  }
  if (baixo === "false" || baixo === "falso") {
    return { texto, valor: false, tipo: "logico", alinhar: "centro" };
  }

  return { texto, valor: texto, tipo: "texto" };
}

function calcularLargurasCsv(linhas: CelulaPlanilha[][], numCols: number): number[] {
  const larguras: number[] = [];
  for (let c = 0; c < numCols; c++) {
    let maxChars = 6;
    const amostra = Math.min(linhas.length, 60);
    for (let l = 0; l < amostra; l++) {
      const txt = linhas[l]?.[c]?.texto ?? "";
      if (txt.length > maxChars) maxChars = txt.length;
    }
    larguras.push(Math.max(68, Math.min(300, Math.round(Math.min(maxChars, 38) * 7.6 + 22))));
  }
  return larguras;
}

export function lerCsvOuTsv(
  bytes: Uint8Array,
  nomeArquivo: string,
  opcoes?: OpcoesLeituraCsv,
): PreviaPlanilha {
  const texto = decodificarTextoSeguro(bytes);
  const sep = nomeArquivo.toLowerCase().endsWith(".tsv") ? "\t" : detectarSeparadorCsv(texto);
  const bruto = parsearTabelaSeparada(texto, sep);

  const maxLinhas = opcoes?.maxLinhas ?? MAX_LINHAS_CSV;
  const maxColunas = opcoes?.maxColunas ?? MAX_COLUNAS_CSV;
  const inicioLinha = Math.max(0, (opcoes?.linhaInicio ?? 1) - 1);
  const fimLinha = opcoes?.linhaFim ? Math.max(inicioLinha, opcoes.linhaFim - 1) : inicioLinha + maxLinhas - 1;

  const totalLinhas = bruto.length;
  const totalColunas = bruto.reduce((m, l) => Math.max(m, l.length), 0);
  const colsVisiveis = Math.min(totalColunas, maxColunas);
  const fatia = bruto.slice(inicioLinha, fimLinha + 1);

  const linhas: CelulaPlanilha[][] = fatia.map((row, idx) => {
    const ehCabecalho = inicioLinha + idx === 0 && totalLinhas > 1;
    const celulas: CelulaPlanilha[] = [];
    for (let c = 0; c < colsVisiveis; c++) {
      celulas.push(tiparCelulaCsv(row[c] ?? "", ehCabecalho));
    }
    return celulas;
  });

  const nomeBase = nomeArquivo.replace(/\.[^.]+$/, "") || "Dados";
  return {
    tipo: "planilha",
    abas: [
      {
        nome: nomeBase.slice(0, 31),
        larguras: calcularLargurasCsv(linhas, colsVisiveis),
        linhas,
        juncoes: [],
        linhasCongeladas: totalLinhas > 1 ? 1 : 0,
        colunasCongeladas: 0,
        cortada: totalLinhas > maxLinhas || totalColunas > maxColunas,
        totalLinhas,
        totalColunas,
      },
    ],
  };
}
