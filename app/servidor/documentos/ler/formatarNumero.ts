import type { TipoCelulaPlanilha } from "../../../compartilhado/documento.ts";

/** Formatos embutidos padrão do OOXML (ECMA-376). */
const FORMATOS_PADRAO: Record<number, string> = {
  0: "General",
  1: "0",
  2: "0.00",
  3: "#,##0",
  4: "#,##0.00",
  9: "0%",
  10: "0.00%",
  11: "0.00E+00",
  12: "# ?/?",
  13: "# ??/??",
  14: "dd/mm/yyyy",
  15: "d-mmm-yy",
  16: "d-mmm",
  17: "mmm-yy",
  18: "h:mm AM/PM",
  19: "h:mm:ss AM/PM",
  20: "hh:mm",
  21: "hh:mm:ss",
  22: "dd/mm/yyyy hh:mm",
  37: "#,##0 ;(#,##0)",
  38: "#,##0 ;[Red](#,##0)",
  39: "#,##0.00;(#,##0.00)",
  40: "#,##0.00;[Red](#,##0.00)",
  44: 'R$ #,##0.00',
  45: "mm:ss",
  46: "[h]:mm:ss",
  47: "mmss.0",
  48: "##0.0E+0",
  49: "@",
};

const MESES_CURTOS_PT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MESES_LONGOS_PT = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

export function obterCodigoFormato(numFmtId: number, personalizados: Map<number, string>): string {
  return personalizados.get(numFmtId) ?? FORMATOS_PADRAO[numFmtId] ?? "General";
}

/** Limpa marcações de cor, condição e espaçamento do formato do Excel para análise. */
function limparMascaraFormato(codigo: string): string {
  return codigo
    .replace(/"[^"]*"/g, "")
    .replace(/\\./g, "")
    .replace(/_./g, "")
    .replace(/\*./g, "")
    .replace(/\[[^\]]*\]/g, "");
}

export function formatoEhData(numFmtId: number, codigo: string): boolean {
  if ((numFmtId >= 14 && numFmtId <= 22) || (numFmtId >= 45 && numFmtId <= 47)) return true;
  if (!codigo || codigo.toLowerCase() === "general" || codigo === "@") return false;
  const secao = codigo.split(";")[0] ?? codigo;
  const limpo = limparMascaraFormato(secao).toLowerCase();
  if (/[#0?%]/.test(limpo) && !/[ymdhs]/.test(limpo)) return false;
  return /(^|[^a-z])(y+|d+|h+|s+|m{2,4})/.test(limpo) || /d[\/\-. ]m|m[\/\-. ]d|m[\/\-. ]y|h:m|m:s/.test(limpo);
}

/** Converte número serial do Excel (sistema 1900 ou 1904) para partes de data/hora em UTC. */
export function serialExcelParaPartes(
  serial: number,
  sistema1904: boolean,
): { ano: number; mes: number; dia: number; hora: number; minuto: number; segundo: number } {
  let diasInteiros = Math.floor(serial);
  const fracaoDia = serial - diasInteiros;

  let msBase: number;
  if (sistema1904) {
    msBase = Date.UTC(1904, 0, 1);
  } else {
    // O Excel considera 1900 bissexto (dia 60 = 29/02/1900). Para seriais >= 60, subtrai 1 dia.
    if (diasInteiros >= 60) diasInteiros -= 1;
    msBase = Date.UTC(1899, 11, 31);
  }

  const segundosTotais = Math.round(fracaoDia * 86_400);
  const carryDias = Math.floor(segundosTotais / 86_400);
  const segundosNoDia = ((segundosTotais % 86_400) + 86_400) % 86_400;

  const data = new Date(msBase + (diasInteiros + carryDias) * 86_400_000);
  const hora = Math.floor(segundosNoDia / 3600);
  const minuto = Math.floor((segundosNoDia % 3600) / 60);
  const segundo = segundosNoDia % 60;

  return {
    ano: data.getUTCFullYear(),
    mes: data.getUTCMonth() + 1,
    dia: data.getUTCDate(),
    hora,
    minuto,
    segundo,
  };
}

function dois(n: number): string {
  return String(n).padStart(2, "0");
}

function formatarDataExcel(serial: number, codigo: string, sistema1904: boolean): string {
  const { ano, mes, dia, hora, minuto, segundo } = serialExcelParaPartes(serial, sistema1904);
  const secao = (codigo.split(";")[0] ?? codigo)
    .replace(/\[[^\]]*\]/g, "")
    .replace(/"([^"]*)"/g, "$1")
    .replace(/\\(.)/g, "$1");

  const temHora = /[hHsS]/.test(secao);
  const temData = /[dDyY]/.test(secao);
  const amPm = /am\/pm|a\/p/i.test(secao);

  if (!temData && temHora) {
    const h = amPm ? hora % 12 || 12 : hora;
    const sufixo = amPm ? (hora >= 12 ? " PM" : " AM") : "";
    if (/s/i.test(secao)) return `${dois(h)}:${dois(minuto)}:${dois(segundo)}${sufixo}`;
    return `${dois(h)}:${dois(minuto)}${sufixo}`;
  }

  const lower = secao.toLowerCase();
  if (lower.includes("mmmm")) {
    return `${dois(dia)} de ${MESES_LONGOS_PT[mes - 1]} de ${ano}`;
  }
  if (lower.includes("mmm")) {
    const base = lower.includes("d") ? `${dois(dia)}/${MESES_CURTOS_PT[mes - 1]}/${ano}` : `${MESES_CURTOS_PT[mes - 1]}/${String(ano).slice(-2)}`;
    return base;
  }
  if (/yyyy[-/]mm[-/]dd/.test(lower)) {
    const base = `${ano}-${dois(mes)}-${dois(dia)}`;
    return temHora ? `${base} ${dois(hora)}:${dois(minuto)}` : base;
  }

  const dataStr = `${dois(dia)}/${dois(mes)}/${ano}`;
  if (temHora) {
    return /s/i.test(secao)
      ? `${dataStr} ${dois(hora)}:${dois(minuto)}:${dois(segundo)}`
      : `${dataStr} ${dois(hora)}:${dois(minuto)}`;
  }
  return dataStr;
}

function extrairMoeda(secao: string): { simbolo: string; idioma: string } | null {
  const colchete = secao.match(/\[\$([^\]-]+)(?:-([0-9a-fA-F]+))?\]/);
  if (colchete && colchete[1]?.trim()) {
    const simbolo = colchete[1].trim();
    const lcid = (colchete[2] ?? "").toLowerCase();
    const idioma = lcid === "409" ? "en-US" : "pt-BR";
    return { simbolo, idioma };
  }
  if (secao.includes("R$")) return { simbolo: "R$", idioma: "pt-BR" };
  if (secao.includes("€")) return { simbolo: "€", idioma: "pt-BR" };
  if (secao.includes("£")) return { simbolo: "£", idioma: "en-GB" };
  if (secao.includes("$")) return { simbolo: "US$", idioma: "en-US" };
  return null;
}

function contarCasasDecimais(mascaraLimpa: string): { min: number; max: number } {
  const ponto = mascaraLimpa.indexOf(".");
  if (ponto < 0) return { min: 0, max: 0 };
  const depois = mascaraLimpa.slice(ponto + 1).replace(/[^0#?]/g, "");
  let min = 0;
  for (const c of depois) {
    if (c === "0") min++;
  }
  return { min, max: Math.min(8, Math.max(min, depois.length)) };
}

export function formatarNumeroExcel(
  valor: number,
  numFmtId: number,
  personalizados: Map<number, string>,
  sistema1904: boolean,
): { texto: string; tipo: TipoCelulaPlanilha } {
  if (!Number.isFinite(valor)) {
    return { texto: String(valor), tipo: "erro" };
  }

  const codigo = obterCodigoFormato(numFmtId, personalizados);
  if (formatoEhData(numFmtId, codigo)) {
    return { texto: formatarDataExcel(valor, codigo, sistema1904), tipo: "data" };
  }

  const secoes = codigo.split(";");
  const secao = valor < 0 && secoes[1] ? secoes[1] : valor === 0 && secoes[2] ? secoes[2] : (secoes[0] ?? "General");
  const usaParenteses = valor < 0 && secao.includes("(") && secao.includes(")");
  const valorAbs = secoes.length > 1 && valor < 0 ? Math.abs(valor) : valor;

  if (!secao || secao.toLowerCase() === "general" || secao === "@") {
    const texto = new Intl.NumberFormat("pt-BR", {
      maximumFractionDigits: 6,
      useGrouping: false,
    }).format(valor);
    return { texto, tipo: "numero" };
  }

  const limpa = limparMascaraFormato(secao);
  const moeda = extrairMoeda(secao);
  const ehPorcentagem = limpa.includes("%");
  const temMilhar = limpa.includes(",");
  const { min, max } = contarCasasDecimais(limpa);

  if (ehPorcentagem) {
    const numeroFmt = new Intl.NumberFormat("pt-BR", {
      minimumFractionDigits: min,
      maximumFractionDigits: max,
      useGrouping: temMilhar,
    }).format(valor * 100);
    return { texto: `${numeroFmt}%`, tipo: "porcentagem" };
  }

  if (moeda) {
    const numeroFmt = new Intl.NumberFormat(moeda.idioma, {
      minimumFractionDigits: min || 2,
      maximumFractionDigits: Math.max(min || 2, max),
      useGrouping: true,
    }).format(Math.abs(valor));
    const prefixo = moeda.simbolo === "R$" ? "R$ " : `${moeda.simbolo} `;
    if (usaParenteses) {
      return { texto: `(${prefixo}${numeroFmt})`, tipo: "moeda" };
    }
    return { texto: `${valor < 0 ? "-" : ""}${prefixo}${numeroFmt}`, tipo: "moeda" };
  }

  const numeroFmt = new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: min,
    maximumFractionDigits: max,
    useGrouping: temMilhar,
  }).format(valorAbs);

  if (usaParenteses) {
    return { texto: `(${numeroFmt})`, tipo: "numero" };
  }
  const sinal = valor < 0 && secoes.length > 1 && !secao.includes("-") ? "-" : "";
  return { texto: `${sinal}${numeroFmt}`, tipo: "numero" };
}
