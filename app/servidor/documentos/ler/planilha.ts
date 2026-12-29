import type {
  AbaPlanilha,
  AlinhamentoHorizontal,
  CelulaPlanilha,
  JuncaoPlanilha,
  PreviaPlanilha,
} from "../../../compartilhado/documento.ts";
import { ErroDocumento } from "./erros.ts";
import { formatarNumeroExcel } from "./formatarNumero.ts";
import {
  analisarXml,
  decodificarEntidadesBasicas,
  lerRelacoes,
  listaObjetos,
  resolverDestinoRelacao,
} from "./xml.ts";
import { ATRIBUTO_LINHA, lerLinhasDaAba, separarDadosDaAba, textosCompartilhados } from "./planilhaXml.ts";
import { abrirZipSeguro, type ArquivoZipSeguro } from "./zip.ts";

export const MAX_LINHAS_PREVIA = 5_000;
export const MAX_COLUNAS_PREVIA = 200;

export interface OpcoesLeituraPlanilha {
  maxLinhas?: number;
  maxColunas?: number;
  /** Intervalo 1-based opcional para leitura sob demanda (ex.: IA pedindo linhas 501 a 1000). */
  abaAlvo?: string;
  linhaInicio?: number;
  linhaFim?: number;
}

interface EstiloCelula {
  numFmtId: number;
  negrito: boolean;
  fundo?: string;
  alinhar?: AlinhamentoHorizontal;
}

interface EstilosPlanilha {
  formatos: Map<number, string>;
  xfs: EstiloCelula[];
}

const CORES_INDEXADAS_PADRAO: Record<number, string> = {
  0: "#000000",
  1: "#ffffff",
  2: "#ff0000",
  3: "#00ff00",
  4: "#0000ff",
  5: "#ffff00",
  6: "#ff00ff",
  7: "#00ffff",
  8: "#000000",
  9: "#ffffff",
  22: "#c0c0c0",
  23: "#808080",
};

function aplicarTint(hex: string, tint: number): string {
  const limpo = hex.replace(/^#/, "");
  if (limpo.length !== 6) return hex;
  const r = Number.parseInt(limpo.slice(0, 2), 16);
  const g = Number.parseInt(limpo.slice(2, 4), 16);
  const b = Number.parseInt(limpo.slice(4, 6), 16);
  const ajustar = (c: number) =>
    Math.max(0, Math.min(255, Math.round(tint < 0 ? c * (1 + tint) : c + (255 - c) * tint)));
  const paraHex = (c: number) => ajustar(c).toString(16).padStart(2, "0");
  return `#${paraHex(r)}${paraHex(g)}${paraHex(b)}`;
}

function extrairTemaCores(zip: ArquivoZipSeguro): string[] {
  const padrao = [
    "#ffffff",
    "#000000",
    "#e7e6e6",
    "#44546a",
    "#4472c4",
    "#ed7d31",
    "#a5a5a5",
    "#ffc000",
    "#5b9bd5",
    "#70ad47",
  ];
  const xml = zip.lerTexto("xl/theme/theme1.xml");
  if (!xml) return padrao;
  try {
    const doc = analisarXml(xml);
    const theme = doc["a:theme"] as Record<string, unknown> | undefined;
    const elements = theme?.["a:themeElements"] as Record<string, unknown> | undefined;
    const clr = elements?.["a:clrScheme"] as Record<string, unknown> | undefined;
    if (!clr) return padrao;
    const ordem = ["a:lt1", "a:dk1", "a:lt2", "a:dk2", "a:accent1", "a:accent2", "a:accent3", "a:accent4", "a:accent5", "a:accent6"];
    return ordem.map((chave, idx) => {
      const no = clr[chave] as Record<string, unknown> | undefined;
      const srgb = (no?.["a:srgbClr"] as Record<string, unknown> | undefined)?.["@_val"];
      const sys = (no?.["a:sysClr"] as Record<string, unknown> | undefined)?.["@_lastClr"];
      const val = typeof srgb === "string" ? srgb : typeof sys === "string" ? sys : null;
      return val && /^[0-9a-fA-F]{6}$/.test(val) ? `#${val.toLowerCase()}` : padrao[idx]!;
    });
  } catch {
    return padrao;
  }
}

function corDeNo(no: Record<string, unknown> | undefined, tema: string[]): string | undefined {
  if (!no) return undefined;
  let hex: string | undefined;
  const rgb = no["@_rgb"];
  if (typeof rgb === "string" && /^[0-9a-fA-F]{6,8}$/.test(rgb)) {
    const semAlfa = rgb.length === 8 ? rgb.slice(2) : rgb;
    if (rgb.length === 8 && rgb.slice(0, 2) === "00") return undefined;
    hex = `#${semAlfa.toLowerCase()}`;
  } else if (no["@_theme"] !== undefined) {
    const idx = Number.parseInt(String(no["@_theme"]), 10);
    if (Number.isFinite(idx) && tema[idx]) hex = tema[idx];
  } else if (no["@_indexed"] !== undefined) {
    const idx = Number.parseInt(String(no["@_indexed"]), 10);
    hex = CORES_INDEXADAS_PADRAO[idx];
  }
  if (!hex) return undefined;
  const tintBruto = no["@_tint"];
  if (tintBruto !== undefined) {
    const tint = Number.parseFloat(String(tintBruto));
    if (Number.isFinite(tint) && tint !== 0) return aplicarTint(hex, tint);
  }
  return hex;
}

function lerEstilos(zip: ArquivoZipSeguro, tema: string[]): EstilosPlanilha {
  const formatos = new Map<number, string>();
  const xfs: EstiloCelula[] = [];
  const xml = zip.lerTexto("xl/styles.xml");
  if (!xml) return { formatos, xfs };

  const doc = analisarXml(xml);
  const sheet = doc["styleSheet"] as Record<string, unknown> | undefined;
  if (!sheet) return { formatos, xfs };

  const numFmts = listaObjetos((sheet["numFmts"] as Record<string, unknown> | undefined)?.["numFmt"]);
  for (const nf of numFmts) {
    const id = Number.parseInt(String(nf["@_numFmtId"] ?? ""), 10);
    const code = decodificarEntidadesBasicas(String(nf["@_formatCode"] ?? ""));
    if (Number.isFinite(id) && code) formatos.set(id, code);
  }

  const fontes = listaObjetos((sheet["fonts"] as Record<string, unknown> | undefined)?.["font"]).map((f) => {
    const b = f["b"];
    if (b === undefined) return false;
    if (typeof b === "object" && b !== null && "@_val" in b) {
      const val = String((b as Record<string, unknown>)["@_val"]).toLowerCase();
      return val !== "0" && val !== "false";
    }
    return true;
  });

  const fundos = listaObjetos((sheet["fills"] as Record<string, unknown> | undefined)?.["fill"]).map((f) => {
    const pat = f["patternFill"] as Record<string, unknown> | undefined;
    if (!pat) return undefined;
    const tipo = String(pat["@_patternType"] ?? "").toLowerCase();
    if (!tipo || tipo === "none") return undefined;
    const fg = corDeNo(pat["fgColor"] as Record<string, unknown> | undefined, tema);
    if (fg && fg !== "#ffffff" && fg !== "#000000") return fg;
    if (tipo === "solid") return fg;
    return undefined;
  });

  const listaXfs = listaObjetos((sheet["cellXfs"] as Record<string, unknown> | undefined)?.["xf"]);
  for (const xf of listaXfs) {
    const numFmtId = Number.parseInt(String(xf["@_numFmtId"] ?? "0"), 10) || 0;
    const fontId = Number.parseInt(String(xf["@_fontId"] ?? "0"), 10) || 0;
    const fillId = Number.parseInt(String(xf["@_fillId"] ?? "0"), 10) || 0;
    const align = xf["alignment"] as Record<string, unknown> | undefined;
    const h = String(align?.["@_horizontal"] ?? "").toLowerCase();
    const alinhar: AlinhamentoHorizontal | undefined =
      h === "center" || h === "centercontinuous"
        ? "centro"
        : h === "right"
          ? "direita"
          : h === "left"
            ? "esquerda"
            : undefined;
    xfs.push({
      numFmtId,
      negrito: Boolean(fontes[fontId]),
      fundo: fundos[fillId],
      alinhar,
    });
  }

  return { formatos, xfs };
}

function extrairTextoObjetoXml(no: unknown): string {
  if (typeof no === "string" || typeof no === "number") {
    return decodificarEntidadesBasicas(String(no));
  }
  if (Array.isArray(no)) {
    return no.map(extrairTextoObjetoXml).join("");
  }
  if (no && typeof no === "object") {
    const rec = no as Record<string, unknown>;
    if ("#text" in rec) return decodificarEntidadesBasicas(String(rec["#text"] ?? ""));
    if ("t" in rec) return extrairTextoObjetoXml(rec["t"]);
    if ("r" in rec) return extrairTextoObjetoXml(rec["r"]);
  }
  return "";
}

/** Converte referência A1 ("C12") em índices 0-based { linha: 11, coluna: 2 }. */
function parsearRefCelula(ref: string): { linha: number; coluna: number } | null {
  const m = /^([A-Za-z]+)(\d+)$/.exec(ref.trim());
  if (!m) return null;
  const letras = m[1]!.toUpperCase();
  let col = 0;
  for (let i = 0; i < letras.length; i++) {
    col = col * 26 + (letras.charCodeAt(i) - 64);
  }
  const linha = Number.parseInt(m[2]!, 10) - 1;
  if (linha < 0 || col <= 0) return null;
  return { linha, coluna: col - 1 };
}

function parsearIntervalo(ref: string): JuncaoPlanilha | null {
  const partes = ref.split(":");
  if (partes.length !== 2) return null;
  const a = parsearRefCelula(partes[0]!);
  const b = parsearRefCelula(partes[1]!);
  if (!a || !b) return null;
  return {
    linhaInicio: Math.min(a.linha, b.linha),
    colunaInicio: Math.min(a.coluna, b.coluna),
    linhaFim: Math.max(a.linha, b.linha),
    colunaFim: Math.max(a.coluna, b.coluna),
  };
}

function celulaVazia(): CelulaPlanilha {
  return { texto: "", tipo: "texto" };
}

function calcularLarguras(largurasDeclaradas: Map<number, number>, linhas: CelulaPlanilha[][], numCols: number): number[] {
  const larguras: number[] = [];
  for (let c = 0; c < numCols; c++) {
    const declarada = largurasDeclaradas.get(c);
    if (declarada !== undefined) {
      larguras.push(Math.max(56, Math.min(420, Math.round(declarada * 7.8 + 14))));
      continue;
    }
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

export function lerXlsx(bytes: Uint8Array, opcoes?: OpcoesLeituraPlanilha): PreviaPlanilha {
  const zip = abrirZipSeguro(bytes, { extensao: ".xlsx" });
  const wbXml = zip.lerTexto("xl/workbook.xml");
  if (!wbXml) {
    throw new ErroDocumento("invalido", "Este arquivo não parece ser uma planilha Excel (.xlsx) válida.");
  }

  const wbDoc = analisarXml(wbXml);
  const workbook = wbDoc["workbook"] as Record<string, unknown> | undefined;
  const wbPr = workbook?.["workbookPr"] as Record<string, unknown> | undefined;
  const sistema1904 = String(wbPr?.["@_date1904"] ?? "0") === "1" || String(wbPr?.["@_date1904"] ?? "").toLowerCase() === "true";

  const rels = lerRelacoes(zip, "xl/_rels/workbook.xml.rels");
  const tema = extrairTemaCores(zip);
  const estilos = lerEstilos(zip, tema);
  const textoCompartilhado = textosCompartilhados(zip.lerTexto("xl/sharedStrings.xml"));

  const sheetsNode = workbook?.["sheets"] as Record<string, unknown> | undefined;
  const listaAbas = listaObjetos(sheetsNode?.["sheet"]);
  if (listaAbas.length === 0) {
    return { tipo: "planilha", abas: [] };
  }

  const maxLinhas = opcoes?.maxLinhas ?? MAX_LINHAS_PREVIA;
  const maxColunas = opcoes?.maxColunas ?? MAX_COLUNAS_PREVIA;
  const inicioLinha = Math.max(0, (opcoes?.linhaInicio ?? 1) - 1);
  const fimLinha = opcoes?.linhaFim ? Math.max(inicioLinha, opcoes.linhaFim - 1) : inicioLinha + maxLinhas - 1;

  const abas: AbaPlanilha[] = [];

  for (const sheetMeta of listaAbas) {
    const nome = decodificarEntidadesBasicas(String(sheetMeta["@_name"] ?? "Planilha"));
    if (opcoes?.abaAlvo && nome.toLowerCase() !== opcoes.abaAlvo.toLowerCase()) {
      continue;
    }

    const rId = String(sheetMeta["@_r:id"] ?? sheetMeta["@_id"] ?? "");
    const rel = rels.get(rId);
    if (!rel || rel.externo) continue;
    const caminhoAba = resolverDestinoRelacao("xl", rel.destino);
    if (!caminhoAba) continue;
    const abaXml = zip.lerTexto(caminhoAba);
    if (!abaXml) continue;

    const { resto, dados } = separarDadosDaAba(abaXml);
    const abaDoc = analisarXml(resto);
    const ws = abaDoc["worksheet"] as Record<string, unknown> | undefined;
    if (!ws) continue;

    // Larguras declaradas nas colunas
    const largurasDeclaradas = new Map<number, number>();
    const colsNode = ws["cols"] as Record<string, unknown> | undefined;
    for (const col of listaObjetos(colsNode?.["col"])) {
      const min = Number.parseInt(String(col["@_min"] ?? ""), 10);
      const max = Number.parseInt(String(col["@_max"] ?? ""), 10);
      const w = Number.parseFloat(String(col["@_width"] ?? ""));
      if (Number.isFinite(min) && Number.isFinite(max) && Number.isFinite(w)) {
        const limiteMax = Math.min(max, maxColunas + 50);
        for (let c = min - 1; c < limiteMax; c++) {
          if (c >= 0) largurasDeclaradas.set(c, w);
        }
      }
    }

    // Painéis congelados
    let linhasCongeladas = 0;
    let colunasCongeladas = 0;
    const viewsNode = ws["sheetViews"] as Record<string, unknown> | undefined;
    const primeiraView = listaObjetos(viewsNode?.["sheetView"])[0];
    const pane = primeiraView?.["pane"] as Record<string, unknown> | undefined;
    if (pane) {
      const estado = String(pane["@_state"] ?? "").toLowerCase();
      if (estado === "frozen" || estado === "frozensplit" || !estado) {
        const ySplit = Number.parseInt(String(pane["@_ySplit"] ?? "0"), 10);
        const xSplit = Number.parseInt(String(pane["@_xSplit"] ?? "0"), 10);
        if (Number.isFinite(ySplit) && ySplit > 0) linhasCongeladas = ySplit;
        if (Number.isFinite(xSplit) && xSplit > 0) colunasCongeladas = xSplit;
      }
    }

    // Junções (mergeCells)
    const juncoes: JuncaoPlanilha[] = [];
    const mergeNode = ws["mergeCells"] as Record<string, unknown> | undefined;
    for (const mc of listaObjetos(mergeNode?.["mergeCell"])) {
      const parsed = parsearIntervalo(String(mc["@_ref"] ?? ""));
      if (parsed && parsed.linhaInicio <= fimLinha && parsed.colunaInicio < maxColunas) {
        juncoes.push({
          linhaInicio: Math.max(0, parsed.linhaInicio - inicioLinha),
          colunaInicio: parsed.colunaInicio,
          linhaFim: Math.min(fimLinha - inicioLinha, parsed.linhaFim - inicioLinha),
          colunaFim: Math.min(maxColunas - 1, parsed.colunaFim),
        });
      }
    }

    // Linhas e células: fora da janela só contam para o tamanho da aba.
    const janela = lerLinhasDaAba(dados, inicioLinha, fimLinha);
    const { totalLinhas } = janela;
    let { totalColunas } = janela;
    const mapaLinhas = new Map<number, Map<number, CelulaPlanilha>>();

    for (const row of janela.linhas) {
      const linhaIdx = Number(row[`@_${ATRIBUTO_LINHA}`]);
      const celulasXml = listaObjetos(row["c"]);

      for (let idxC = 0; idxC < celulasXml.length; idxC++) {
        const c = celulasXml[idxC]!;
        const ref = String(c["@_r"] ?? "");
        const pos = ref ? parsearRefCelula(ref) : { linha: linhaIdx, coluna: idxC };
        if (!pos) continue;
        if (pos.coluna + 1 > totalColunas) totalColunas = pos.coluna + 1;

        if (pos.coluna >= maxColunas) continue;

        const tipoBruto = String(c["@_t"] ?? "");
        const estiloIdx = Number.parseInt(String(c["@_s"] ?? "-1"), 10);
        const estilo = estiloIdx >= 0 ? estilos.xfs[estiloIdx] : undefined;

        let formula: string | undefined;
        const fNode = c["f"];
        if (fNode !== undefined && fNode !== null) {
          const textoF = extrairTextoObjetoXml(fNode).trim();
          if (textoF) formula = textoF.startsWith("=") ? textoF : `=${textoF}`;
        }

        const vBruto = c["v"];
        let celula: CelulaPlanilha;

        if (tipoBruto === "s") {
          const idxStr = Number.parseInt(String(vBruto ?? ""), 10);
          const texto = textoCompartilhado(idxStr);
          celula = { texto, valor: texto, tipo: "texto" };
        } else if (tipoBruto === "inlineStr") {
          const texto = extrairTextoObjetoXml(c["is"]);
          celula = { texto, valor: texto, tipo: "texto" };
        } else if (tipoBruto === "str") {
          const texto = extrairTextoObjetoXml(vBruto);
          celula = { texto, valor: texto, tipo: "texto" };
        } else if (tipoBruto === "b") {
          const v = String(vBruto ?? "0") === "1" || String(vBruto ?? "").toLowerCase() === "true";
          celula = { texto: v ? "VERDADEIRO" : "FALSO", valor: v, tipo: "logico" };
        } else if (tipoBruto === "e") {
          const texto = extrairTextoObjetoXml(vBruto) || "#ERRO!";
          celula = { texto, valor: texto, tipo: "erro" };
        } else if (tipoBruto === "d") {
          const texto = extrairTextoObjetoXml(vBruto);
          celula = { texto, valor: texto, tipo: "data" };
        } else if (vBruto !== undefined && vBruto !== null && String(vBruto).trim() !== "") {
          const num = Number(String(vBruto));
          if (Number.isFinite(num)) {
            const fmt = formatarNumeroExcel(num, estilo?.numFmtId ?? 0, estilos.formatos, sistema1904);
            celula = { texto: fmt.texto, valor: num, tipo: fmt.tipo };
          } else {
            const texto = extrairTextoObjetoXml(vBruto);
            celula = { texto, valor: texto, tipo: "texto" };
          }
        } else {
          celula = { texto: "", tipo: "texto" };
        }

        if (estilo?.negrito) celula.negrito = true;
        if (estilo?.fundo) celula.fundo = estilo.fundo;
        if (estilo?.alinhar) {
          celula.alinhar = estilo.alinhar;
        } else if (celula.tipo === "numero" || celula.tipo === "moeda" || celula.tipo === "porcentagem") {
          celula.alinhar = "direita";
        } else if (celula.tipo === "logico" || celula.tipo === "data") {
          celula.alinhar = "centro";
        }
        if (formula) celula.formula = formula;

        let mapaLinha = mapaLinhas.get(linhaIdx);
        if (!mapaLinha) {
          mapaLinha = new Map();
          mapaLinhas.set(linhaIdx, mapaLinha);
        }
        mapaLinha.set(pos.coluna, celula);
      }
    }

    const linhasVisiveis = Math.max(0, Math.min(totalLinhas, fimLinha + 1) - inicioLinha);
    const colsVisiveis = Math.min(totalColunas, maxColunas);
    const linhas: CelulaPlanilha[][] = [];

    for (let l = 0; l < linhasVisiveis; l++) {
      const realIdx = inicioLinha + l;
      const mapaLinha = mapaLinhas.get(realIdx);
      const linha: CelulaPlanilha[] = [];
      for (let c = 0; c < colsVisiveis; c++) {
        linha.push(mapaLinha?.get(c) ?? celulaVazia());
      }
      linhas.push(linha);
    }

    const cortada = totalLinhas > maxLinhas || totalColunas > maxColunas;
    abas.push({
      nome,
      larguras: calcularLarguras(largurasDeclaradas, linhas, colsVisiveis),
      linhas,
      juncoes,
      linhasCongeladas: Math.min(linhasCongeladas, linhas.length),
      colunasCongeladas: Math.min(colunasCongeladas, colsVisiveis),
      cortada,
      totalLinhas,
      totalColunas,
    });
  }

  return { tipo: "planilha", abas };
}

export { decodificarTextoSeguro, lerCsvOuTsv } from "./csv.ts";
