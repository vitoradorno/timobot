import ExcelJS from "exceljs";
import {
  letraColuna,
  type AbaCriarPlanilha,
  type ColunaCriarPlanilha,
  type EntradaCriarPlanilha,
  type ValorCelulaEntrada,
} from "../../../compartilhado/documento.ts";

const FORMATO_POR_TIPO: Record<ColunaCriarPlanilha["tipo"], string | undefined> = {
  texto: "@",
  numero: "#,##0.##",
  moeda: "[$R$-416] #,##0.00;-[$R$-416] #,##0.00",
  porcentagem: "0.0%",
  data: "dd/mm/yyyy",
  logico: undefined,
  formula: "#,##0.##",
};

function limparNomeAba(nome: string, indice: number, usados: Set<string>): string {
  const base = (nome.trim().replace(/[\\/*?:[\]]/g, " ") || `Aba ${indice + 1}`).slice(0, 31).trim();
  let candidato = base || `Aba ${indice + 1}`;
  let sufixo = 2;
  while (usados.has(candidato.toLowerCase())) {
    const tag = ` (${sufixo++})`;
    candidato = `${base.slice(0, 31 - tag.length)}${tag}`;
  }
  usados.add(candidato.toLowerCase());
  return candidato;
}

function ehObjetoFormula(v: ValorCelulaEntrada): v is { formula: string; resultado?: string | number | boolean } {
  return typeof v === "object" && v !== null && "formula" in v && typeof v.formula === "string";
}

function converterData(valor: string | number): Date | string {
  if (typeof valor === "number") return new Date(valor);
  const limpo = valor.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(limpo);
  if (iso) {
    return new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
  }
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(limpo);
  if (br) {
    return new Date(Date.UTC(Number(br[3]), Number(br[2]) - 1, Number(br[1])));
  }
  const parsed = Date.parse(limpo);
  if (Number.isFinite(parsed)) return new Date(parsed);
  return limpo;
}

function converterNumero(valor: ValorCelulaEntrada): number | null {
  if (typeof valor === "number" && Number.isFinite(valor)) return valor;
  if (typeof valor !== "string") return null;
  const limpo = valor.trim().replace(/^R\$\s*/i, "").replace(/%$/, "").trim();
  if (!limpo) return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(limpo) || /^-?\d+,\d+$/.test(limpo)) {
    const n = Number(limpo.replace(/\./g, "").replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  const n = Number(limpo);
  return Number.isFinite(n) ? n : null;
}

/**
 * Converte um valor de entrada para o valor da célula ExcelJS.
 * Regra de segurança: texto comum começando com =, +, -, @ NUNCA vira fórmula,
 * salvo quando a coluna é do tipo "formula" ou o valor é o objeto `{ formula }`.
 */
function prepararValorCelula(
  bruto: ValorCelulaEntrada,
  tipoColuna: ColunaCriarPlanilha["tipo"],
): { valor: ExcelJS.CellValue; numericoParaTotal?: number; ehFormula?: boolean } {
  if (bruto === null || bruto === undefined || bruto === "") {
    return { valor: null };
  }

  if (ehObjetoFormula(bruto)) {
    const formulaLimpa = bruto.formula.trim().replace(/^=/, "");
    const resultado = bruto.resultado;
    return {
      valor: resultado !== undefined ? { formula: formulaLimpa, result: resultado } : { formula: formulaLimpa },
      numericoParaTotal: typeof resultado === "number" ? resultado : undefined,
      ehFormula: true,
    };
  }

  if (tipoColuna === "formula") {
    const s = String(bruto).trim();
    if (s.startsWith("=")) {
      return { valor: { formula: s.slice(1) }, ehFormula: true };
    }
    const n = converterNumero(bruto);
    return n !== null ? { valor: n, numericoParaTotal: n } : { valor: s };
  }

  if (tipoColuna === "texto") {
    return { valor: String(bruto) };
  }

  if (tipoColuna === "numero" || tipoColuna === "moeda") {
    const n = converterNumero(bruto);
    return n !== null ? { valor: n, numericoParaTotal: n } : { valor: String(bruto) };
  }

  if (tipoColuna === "porcentagem") {
    const s = typeof bruto === "string" ? bruto.trim() : "";
    const n = converterNumero(bruto);
    if (n !== null) {
      const ajustado = s.endsWith("%") ? n / 100 : n;
      return { valor: ajustado, numericoParaTotal: ajustado };
    }
    return { valor: String(bruto) };
  }

  if (tipoColuna === "data") {
    if (typeof bruto === "string" || typeof bruto === "number") {
      return { valor: converterData(bruto) };
    }
    return { valor: String(bruto) };
  }

  if (tipoColuna === "logico") {
    if (typeof bruto === "boolean") return { valor: bruto };
    const baixo = String(bruto).trim().toLowerCase();
    if (baixo === "true" || baixo === "sim" || baixo === "verdadeiro" || baixo === "1") return { valor: true };
    if (baixo === "false" || baixo === "não" || baixo === "nao" || baixo === "falso" || baixo === "0") return { valor: false };
    return { valor: String(bruto) };
  }

  return { valor: String(bruto) };
}

function alinhamentoPorTipo(tipo: ColunaCriarPlanilha["tipo"]): "left" | "center" | "right" {
  if (tipo === "numero" || tipo === "moeda" || tipo === "porcentagem" || tipo === "formula") return "right";
  if (tipo === "data" || tipo === "logico") return "center";
  return "left";
}

function preencherAba(wb: ExcelJS.Workbook, aba: AbaCriarPlanilha, nomeLimpo: string): void {
  const ws = wb.addWorksheet(nomeLimpo, {
    views: [{ state: "frozen", ySplit: 1, showGridLines: true }],
  });

  const colunas = aba.colunas.length > 0 ? aba.colunas : [{ titulo: "Coluna 1", tipo: "texto" as const }];
  const largurasMax = colunas.map((c) => Math.max(10, c.titulo.length + 4));

  // Cabeçalho
  const linhaCab = ws.addRow(colunas.map((c) => c.titulo));
  linhaCab.height = 24;
  linhaCab.eachCell((celula, colNum) => {
    const col = colunas[colNum - 1]!;
    celula.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FF1C1C1C" } };
    celula.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F4F6" } };
    celula.alignment = { vertical: "middle", horizontal: alinhamentoPorTipo(col.tipo), wrapText: false };
    celula.border = {
      bottom: { style: "medium", color: { argb: "FFD4D4D4" } },
      top: { style: "thin", color: { argb: "FFE6E6E6" } },
    };
  });

  // Dados
  const somasPorColuna = new Array<number>(colunas.length).fill(0);
  const contagensPorColuna = new Array<number>(colunas.length).fill(0);

  for (let i = 0; i < aba.linhas.length; i++) {
    const entradaLinha = aba.linhas[i] ?? [];
    const linha = ws.addRow([]);
    linha.height = 20;
    const zebra = i % 2 === 1;

    for (let c = 0; c < colunas.length; c++) {
      const col = colunas[c]!;
      const prep = prepararValorCelula(entradaLinha[c], col.tipo);
      const celula = linha.getCell(c + 1);
      celula.value = prep.valor;
      celula.font = { name: "Calibri", size: 11, color: { argb: "FF1C1C1C" } };
      celula.alignment = { vertical: "middle", horizontal: alinhamentoPorTipo(col.tipo) };

      const fmt = FORMATO_POR_TIPO[col.tipo];
      if (fmt && !prep.ehFormula) {
        celula.numFmt = fmt;
      } else if (prep.ehFormula && (col.tipo === "moeda" || col.tipo === "porcentagem" || col.tipo === "numero")) {
        celula.numFmt = fmt ?? "#,##0.##";
      }

      if (zebra) {
        celula.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFAFAFA" } };
      }
      celula.border = {
        bottom: { style: "hair", color: { argb: "FFEDEDED" } },
      };

      if (prep.numericoParaTotal !== undefined) {
        somasPorColuna[c]! += prep.numericoParaTotal;
        contagensPorColuna[c]! += 1;
      }

      const tamTexto =
        prep.valor instanceof Date
          ? 12
          : typeof prep.valor === "number"
            ? col.tipo === "moeda"
              ? Math.max(14, String(Math.round(prep.valor)).length + 8)
              : String(prep.valor).length + 3
            : typeof prep.valor === "string"
              ? prep.valor.length + 2
              : 10;
      if (tamTexto > largurasMax[c]!) largurasMax[c] = Math.min(48, tamTexto);
    }
  }

  // Filtro automático no cabeçalho
  if (colunas.length > 0) {
    const ultimaLinhaDados = Math.max(1, aba.linhas.length + 1);
    ws.autoFilter = `A1:${letraColuna(colunas.length - 1)}${ultimaLinhaDados}`;
  }

  // Linha de total com fórmulas reais
  if (aba.total && aba.linhas.length > 0) {
    const linhaTotal = ws.addRow([]);
    linhaTotal.height = 24;
    const linhaInicioDados = 2;
    const linhaFimDados = aba.linhas.length + 1;
    let colocouRotulo = false;

    for (let c = 0; c < colunas.length; c++) {
      const col = colunas[c]!;
      const celula = linhaTotal.getCell(c + 1);
      const letra = letraColuna(c);
      const faixa = `${letra}${linhaInicioDados}:${letra}${linhaFimDados}`;

      let operacao: "soma" | "media" | "contagem" | "rotulo" | null = null;
      if (Array.isArray(aba.total)) {
        operacao = aba.total[c] ?? null;
      } else {
        if (c === 0 && (col.tipo === "texto" || col.tipo === "data")) {
          operacao = "rotulo";
        } else if (col.tipo === "moeda" || col.tipo === "numero" || (col.tipo === "formula" && (contagensPorColuna[c] ?? 0) > 0)) {
          operacao = "soma";
        } else if (col.tipo === "porcentagem") {
          operacao = "media";
        }
      }

      if (operacao === "rotulo") {
        celula.value = "Total";
        colocouRotulo = true;
      } else if (operacao === "soma") {
        celula.value = { formula: `SUM(${faixa})`, result: somasPorColuna[c] ?? 0 };
        celula.numFmt = FORMATO_POR_TIPO[col.tipo] ?? "#,##0.##";
      } else if (operacao === "media") {
        const qtd = contagensPorColuna[c] ?? 0;
        const media = qtd > 0 ? (somasPorColuna[c] ?? 0) / qtd : 0;
        celula.value = { formula: `AVERAGE(${faixa})`, result: media };
        celula.numFmt = FORMATO_POR_TIPO[col.tipo] ?? "#,##0.##";
      } else if (operacao === "contagem") {
        celula.value = { formula: `COUNTA(${faixa})`, result: aba.linhas.length };
        celula.numFmt = "#,##0";
      }

      celula.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FF1C1C1C" } };
      celula.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F4F6" } };
      celula.alignment = { vertical: "middle", horizontal: alinhamentoPorTipo(col.tipo) };
      celula.border = {
        top: { style: "thin", color: { argb: "FF9E9E9E" } },
        bottom: { style: "double", color: { argb: "FF636363" } },
      };
    }

    if (!colocouRotulo && !Array.isArray(aba.total)) {
      const primeira = linhaTotal.getCell(1);
      if (primeira.value === null || primeira.value === undefined) {
        primeira.value = "Total";
      }
    }
  }

  // Larguras das colunas
  for (let c = 0; c < colunas.length; c++) {
    const colDef = colunas[c]!;
    const largura = colDef.largura && colDef.largura > 4 ? Math.min(60, colDef.largura) : largurasMax[c]!;
    ws.getColumn(c + 1).width = Math.max(10, largura);
  }
}

export async function criarPlanilha(entrada: EntradaCriarPlanilha): Promise<Buffer> {
  if (!entrada.abas || entrada.abas.length === 0) {
    throw new Error("Informe pelo menos uma aba para criar a planilha.");
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = "Timobot";
  wb.created = new Date();
  wb.modified = new Date();

  const nomesUsados = new Set<string>();
  for (let i = 0; i < entrada.abas.length; i++) {
    const aba = entrada.abas[i]!;
    const nomeLimpo = limparNomeAba(aba.nome || `Aba ${i + 1}`, i, nomesUsados);
    preencherAba(wb, aba, nomeLimpo);
  }

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}
