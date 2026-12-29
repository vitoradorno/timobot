/**
 * Conversão de Markdown para a formatação aceita pelo WhatsApp (*negrito*, _itálico_, ~tachado~, `código`)
 * e corte em pedaços de até 4.096 caracteres.
 */

export const LIMITE_TEXTO_WHATSAPP = 4096;

function ehSeparadorTabela(linha: string): boolean {
  const limpa = linha.trim();
  if (!limpa.includes("|")) return false;
  const celulas = limpa
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
  return celulas.length >= 1 && celulas.every((c) => /^:?-{2,}:?$/.test(c));
}

function formatarTabelaWhatsApp(linhas: string[]): string {
  const parseLinha = (l: string): string[] =>
    l
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim());

  const cab = parseLinha(linhas[0]);
  const corpo = linhas.slice(2).map(parseLinha);
  return corpo
    .map((r) =>
      r
        .map((valor, i) => `*${cab[i] || `Coluna ${i + 1}`}*: ${valor}`)
        .join("\n"),
    )
    .join("\n\n");
}

function formatarInlineWhatsApp(linha: string): string {
  const protegidos: string[] = [];
  const guardar = (trecho: string): string => {
    const idx = protegidos.push(trecho) - 1;
    return `\u0000W${idx}\u0000`;
  };

  // Preserva código em linha.
  let texto = linha.replace(/`([^`\n]+)`/g, (_m, codigo: string) => guardar(`\`${codigo}\``));

  // Links [rotulo](url) -> rotulo (url)
  texto = texto.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_m, rotulo: string, url: string) =>
    rotulo.trim() === url.trim() ? url : `${rotulo} (${url})`,
  );

  // Negrito **x** ou __x__ -> *x* (protegido para não virar itálico depois).
  texto = texto.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, (_m, corpo: string) => guardar(`*${corpo}*`));
  texto = texto.replace(/__(?=\S)([\s\S]*?\S)__/g, (_m, corpo: string) => guardar(`*${corpo}*`));

  // Tachado ~~x~~ -> ~x~
  texto = texto.replace(/~~(?=\S)([\s\S]*?\S)~~/g, "~$1~");

  // Itálico *x* -> _x_
  texto = texto.replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?=[^*\w]|$)/g, "$1_$2_");

  return texto.replace(/\u0000W(\d+)\u0000/g, (_m, i: string) => protegidos[Number(i)] ?? "");
}

export function markdownParaWhatsApp(markdown: string): string {
  const linhas = markdown.replace(/\r\n?/g, "\n").split("\n");
  const saida: string[] = [];

  let i = 0;
  while (i < linhas.length) {
    const linha = linhas[i];

    // Bloco de código
    if (/^```/.test(linha)) {
      const codigo: string[] = [];
      i++;
      while (i < linhas.length && !/^```\s*$/.test(linhas[i])) {
        codigo.push(linhas[i]);
        i++;
      }
      if (i < linhas.length) i++;
      saida.push(`\`\`\`\n${codigo.join("\n")}\n\`\`\``);
      continue;
    }

    // Tabela
    if (linha.includes("|") && i + 1 < linhas.length && ehSeparadorTabela(linhas[i + 1])) {
      const bloco = [linha, linhas[i + 1]];
      i += 2;
      while (i < linhas.length && linhas[i].trim() !== "" && linhas[i].includes("|")) {
        bloco.push(linhas[i]);
        i++;
      }
      saida.push(formatarTabelaWhatsApp(bloco));
      continue;
    }

    // Título
    const titulo = linha.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*$/);
    if (titulo) {
      saida.push(`*${formatarInlineWhatsApp(titulo[1]).replace(/^\*(.*)\*$/, "$1")}*`);
      i++;
      continue;
    }

    // Lista
    const item = linha.match(/^(\s*)[-*]\s+(.+)$/);
    if (item) {
      const recuo = item[1].length >= 2 ? "  " : "";
      saida.push(`${recuo}• ${formatarInlineWhatsApp(item[2])}`);
      i++;
      continue;
    }

    // Citação
    if (/^\s*>\s?/.test(linha)) {
      saida.push(`> ${formatarInlineWhatsApp(linha.replace(/^\s*>\s?/, ""))}`);
      i++;
      continue;
    }

    saida.push(formatarInlineWhatsApp(linha));
    i++;
  }

  return saida.join("\n").trim();
}

export function dividirTextoWhatsApp(texto: string, limite = LIMITE_TEXTO_WHATSAPP): string[] {
  const limpo = texto.trim();
  if (!limpo) return [];
  if (limpo.length <= limite) return [limpo];

  const partes: string[] = [];
  let restante = limpo;

  while (restante.length > limite) {
    const janela = restante.slice(0, limite);
    const minimo = Math.floor(limite * 0.4);
    let corte = janela.lastIndexOf("\n\n");
    if (corte < minimo) {
      const fimFrase = Math.max(janela.lastIndexOf(". "), janela.lastIndexOf("! "), janela.lastIndexOf("? "));
      corte = fimFrase >= minimo ? fimFrase + 1 : -1;
    }
    if (corte < minimo) corte = janela.lastIndexOf("\n");
    if (corte < minimo) corte = janela.lastIndexOf(" ");
    if (corte <= 0) corte = limite;

    const parte = restante.slice(0, corte).trimEnd();
    if (parte) partes.push(parte);
    restante = restante.slice(corte).trimStart();
  }

  if (restante) partes.push(restante);
  return partes;
}

/** Formata número vindo de um JID ("5511999990000:12@s.whatsapp.net") em "+55 11 99999-0000". */
export function formatarNumeroWhatsApp(jid: string | undefined): string | null {
  if (!jid) return null;
  const digitos = jid.split("@")[0]?.split(":")[0]?.replace(/\D/g, "") ?? "";
  if (digitos.length < 8) return null;
  if (digitos.startsWith("55") && digitos.length === 13) {
    return `+55 ${digitos.slice(2, 4)} ${digitos.slice(4, 9)}-${digitos.slice(9)}`;
  }
  if (digitos.startsWith("55") && digitos.length === 12) {
    return `+55 ${digitos.slice(2, 4)} ${digitos.slice(4, 8)}-${digitos.slice(8)}`;
  }
  return `+${digitos}`;
}
