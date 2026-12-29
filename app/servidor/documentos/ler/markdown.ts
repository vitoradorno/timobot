import type {
  BlocoDocumento,
  PreviaDeDocumento,
  PreviaPlanilha,
  PreviaSlides,
  PreviaTexto,
  TrechoTexto,
} from "../../../compartilhado/documento.ts";

export interface ParteSolicitadaPlanilha {
  aba?: string;
  linhaInicio: number;
  linhaFim: number;
}

const LINHAS_PADRAO_IA = 500;
const PAGINAS_PADRAO_PDF = 20;
const LIMITE_CHARS_PADRAO = 32_000;

export function parsearPartePlanilha(parte?: string, maxPadrao = LINHAS_PADRAO_IA): ParteSolicitadaPlanilha {
  if (!parte || !parte.trim()) {
    return { linhaInicio: 1, linhaFim: maxPadrao };
  }
  const limpo = parte.trim();
  const excl = limpo.indexOf("!");
  if (excl >= 0) {
    const aba = limpo.slice(0, excl).replace(/^['"]|['"]$/g, "").trim() || undefined;
    const faixa = limpo.slice(excl + 1).trim();
    const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(faixa);
    if (m) {
      const a = Math.max(1, Number.parseInt(m[1]!, 10));
      const b = m[2] ? Math.max(a, Number.parseInt(m[2], 10)) : a + maxPadrao - 1;
      return { aba, linhaInicio: a, linhaFim: b };
    }
    return { aba, linhaInicio: 1, linhaFim: maxPadrao };
  }

  const mFaixa = /^(\d+)\s*-\s*(\d+)$/.exec(limpo);
  if (mFaixa) {
    const a = Math.max(1, Number.parseInt(mFaixa[1]!, 10));
    const b = Math.max(a, Number.parseInt(mFaixa[2]!, 10));
    return { linhaInicio: a, linhaFim: b };
  }

  return { aba: limpo.replace(/^['"]|['"]$/g, ""), linhaInicio: 1, linhaFim: maxPadrao };
}

export function parsearIntervaloNumerico(
  parte: string | undefined,
  padraoFim: number,
): { inicio: number; fim: number } {
  if (!parte || !parte.trim()) return { inicio: 1, fim: padraoFim };
  const m = /(\d+)(?:\s*-\s*(\d+))?/.exec(parte.trim());
  if (!m) return { inicio: 1, fim: padraoFim };
  const inicio = Math.max(1, Number.parseInt(m[1]!, 10));
  const fim = m[2] ? Math.max(inicio, Number.parseInt(m[2], 10)) : inicio;
  return { inicio, fim };
}

function escaparCelulaMd(texto: string): string {
  return texto.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

function formatarTrechosMd(trechos: TrechoTexto[]): string {
  return trechos
    .map((t) => {
      let s = t.texto;
      if (!s) return "";
      if (t.codigo) s = `\`${s}\``;
      else {
        if (t.negrito) s = `**${s}**`;
        if (t.italico) s = `*${s}*`;
      }
      if (t.link) s = `[${s}](${t.link})`;
      return s;
    })
    .join("");
}

function blocoParaMd(bloco: BlocoDocumento): string {
  switch (bloco.tipo) {
    case "titulo":
      return `${"#".repeat(bloco.nivel)} ${formatarTrechosMd(bloco.trechos)}`;
    case "paragrafo":
      return formatarTrechosMd(bloco.trechos);
    case "citacao":
      return `> ${formatarTrechosMd(bloco.trechos)}`;
    case "codigo":
      return `\`\`\`${bloco.linguagem ?? ""}\n${bloco.texto}\n\`\`\``;
    case "lista":
      return bloco.itens
        .map((it, idx) => {
          const recuo = "  ".repeat(it.nivel);
          const marcador = bloco.ordenada ? `${idx + 1}.` : "-";
          return `${recuo}${marcador} ${formatarTrechosMd(it.trechos)}`;
        })
        .join("\n");
    case "tabela": {
      if (bloco.linhas.length === 0) return "";
      const cols = Math.max(...bloco.linhas.map((l) => l.celulas.length), 1);
      const formatarLinha = (idx: number) => {
        const cels = bloco.linhas[idx]?.celulas ?? [];
        const textos = Array.from({ length: cols }, (_, c) =>
          escaparCelulaMd(formatarTrechosMd(cels[c]?.trechos ?? [])),
        );
        return `| ${textos.join(" | ")} |`;
      };
      const saida = [formatarLinha(0), `| ${Array.from({ length: cols }, () => "---").join(" | ")} |`];
      for (let i = 1; i < bloco.linhas.length; i++) {
        saida.push(formatarLinha(i));
      }
      return saida.join("\n");
    }
    case "imagem":
      return `![${bloco.alt || "Imagem embutida"}](imagem-embutida)`;
    case "quebra_pagina":
      return "---";
  }
}

export function planilhaParaMarkdown(
  previa: PreviaPlanilha,
  parte: ParteSolicitadaPlanilha,
  limiteChars = LIMITE_CHARS_PADRAO,
): string {
  if (previa.abas.length === 0) return "A planilha não tem abas.";

  const nomesAbas = previa.abas.map((a) => a.nome);
  const aba = parte.aba
    ? previa.abas.find((a) => a.nome.toLowerCase() === parte.aba!.toLowerCase()) ?? previa.abas[0]!
    : previa.abas[0]!;

  const partes: string[] = [];
  if (nomesAbas.length > 1) {
    partes.push(`Abas disponíveis: ${nomesAbas.join(", ")}`);
  }
  partes.push(`## Aba: ${aba.nome} (${aba.totalLinhas.toLocaleString("pt-BR")} linhas, ${aba.totalColunas} colunas)`);

  if (aba.linhas.length === 0) {
    partes.push("Esta aba está vazia.");
    return partes.join("\n\n");
  }

  const numCols = Math.min(aba.totalColunas || aba.linhas[0]?.length || 0, 50);
  const linhasMd: string[] = [];
  let usadas = 0;
  let tamanhoAtual = partes.join("\n\n").length;

  for (let i = 0; i < aba.linhas.length; i++) {
    const linha = aba.linhas[i]!;
    const textos = Array.from({ length: numCols }, (_, c) => escaparCelulaMd(linha[c]?.texto ?? ""));
    const mdLinha = `| ${textos.join(" | ")} |`;

    if (i === 0) {
      linhasMd.push(mdLinha);
      linhasMd.push(`| ${Array.from({ length: numCols }, () => "---").join(" | ")} |`);
      tamanhoAtual += mdLinha.length + numCols * 6;
      usadas++;
      continue;
    }

    if (tamanhoAtual + mdLinha.length + 2 > limiteChars && usadas > 1) {
      break;
    }
    linhasMd.push(mdLinha);
    tamanhoAtual += mdLinha.length + 1;
    usadas++;
  }

  partes.push(linhasMd.join("\n"));

  const linhaInicialMostrada = parte.linhaInicio;
  const linhaFinalMostrada = parte.linhaInicio + usadas - 1;
  if (linhaFinalMostrada < aba.totalLinhas) {
    const proxInicio = linhaFinalMostrada + 1;
    const proxFim = Math.min(aba.totalLinhas, proxInicio + Math.max(usadas, LINHAS_PADRAO_IA) - 1);
    partes.push(
      `Mostrei as linhas ${linhaInicialMostrada.toLocaleString("pt-BR")} a ${linhaFinalMostrada.toLocaleString("pt-BR")} de ${aba.totalLinhas.toLocaleString("pt-BR")}. Peça \`parte: "${aba.nome}!${proxInicio}-${proxFim}"\` para continuar.`,
    );
  }
  if (aba.totalColunas > numCols) {
    partes.push(`Mostrei as primeiras ${numCols} colunas de ${aba.totalColunas}.`);
  }

  return partes.join("\n\n");
}

export function textoParaMarkdown(
  previa: PreviaTexto,
  parte?: string,
  limiteChars = LIMITE_CHARS_PADRAO,
): string {
  const total = previa.blocos.length;
  if (total === 0) return "O documento está vazio.";
  const { inicio, fim } = parsearIntervaloNumerico(parte, total);
  const idxInicio = Math.max(0, Math.min(total - 1, inicio - 1));
  const idxFim = Math.max(idxInicio, Math.min(total - 1, fim - 1));

  const saida: string[] = [];
  let tamanho = 0;
  let ultimo = idxInicio - 1;

  for (let i = idxInicio; i <= idxFim; i++) {
    const md = blocoParaMd(previa.blocos[i]!);
    if (!md) {
      ultimo = i;
      continue;
    }
    if (tamanho + md.length + 2 > limiteChars && saida.length > 0) {
      break;
    }
    saida.push(md);
    tamanho += md.length + 2;
    ultimo = i;
  }

  if (ultimo + 1 < total) {
    const prox = ultimo + 2;
    saida.push(
      `Mostrei os blocos ${idxInicio + 1} a ${ultimo + 1} de ${total}. Peça \`parte: "${prox}-${total}"\` para continuar.`,
    );
  }

  return saida.join("\n\n");
}

export function slidesParaMarkdown(
  previa: PreviaSlides,
  parte?: string,
  limiteChars = LIMITE_CHARS_PADRAO,
): string {
  const total = previa.slides.length;
  if (total === 0) return "A apresentação não tem slides.";
  const { inicio, fim } = parsearIntervaloNumerico(parte, total);
  const idxInicio = Math.max(0, Math.min(total - 1, inicio - 1));
  const idxFim = Math.max(idxInicio, Math.min(total - 1, fim - 1));

  const saida: string[] = [];
  let tamanho = 0;
  let ultimo = idxInicio - 1;

  for (let i = idxInicio; i <= idxFim; i++) {
    const slide = previa.slides[i]!;
    const linhasSlide: string[] = [`## Slide ${slide.numero} de ${total}`];

    for (const caixa of slide.caixas) {
      if (caixa.tipo === "texto") {
        for (const p of caixa.paragrafos) {
          const t = p.trechos.map((tr) => tr.texto).join("").trim();
          if (t) linhasSlide.push(p.marcador ? `- ${t}` : t);
        }
      } else if (caixa.tipo === "tabela") {
        if (caixa.linhas.length > 0) {
          const cols = Math.max(...caixa.linhas.map((l) => l.celulas.length), 1);
          const fmt = (idx: number) =>
            `| ${Array.from({ length: cols }, (_, c) => escaparCelulaMd(caixa.linhas[idx]?.celulas[c]?.texto ?? "")).join(" | ")} |`;
          linhasSlide.push(fmt(0));
          linhasSlide.push(`| ${Array.from({ length: cols }, () => "---").join(" | ")} |`);
          for (let r = 1; r < caixa.linhas.length; r++) linhasSlide.push(fmt(r));
        }
      } else if (caixa.tipo === "imagem") {
        linhasSlide.push(`![${caixa.alt || "Imagem no slide"}](imagem-embutida)`);
      }
    }

    if (slide.notas) {
      linhasSlide.push(`*Notas do apresentador:* ${slide.notas}`);
    }

    const blocoSlide = linhasSlide.join("\n\n");
    if (tamanho + blocoSlide.length + 2 > limiteChars && saida.length > 0) break;
    saida.push(blocoSlide);
    tamanho += blocoSlide.length + 2;
    ultimo = i;
  }

  if (ultimo + 1 < total) {
    saida.push(
      `Mostrei os slides ${idxInicio + 1} a ${ultimo + 1} de ${total}. Peça \`parte: "${ultimo + 2}-${total}"\` para continuar.`,
    );
  }

  return saida.join("\n\n---\n\n");
}

export function pdfPaginasParaMarkdown(
  dados: { totalPaginas: number; paginas: Array<{ numero: number; texto: string }> },
  limiteChars = LIMITE_CHARS_PADRAO,
): string {
  const { totalPaginas, paginas } = dados;
  if (paginas.length === 0) return "Este PDF não tem texto legível.";

  const saida: string[] = [];
  let tamanho = 0;
  let ultimaMostrada = paginas[0]!.numero - 1;
  const primeiraMostrada = paginas[0]!.numero;

  for (const pag of paginas) {
    const bloco = `## Página ${pag.numero} de ${totalPaginas}\n\n${pag.texto || "(Sem texto nesta página)"}`;
    if (tamanho + bloco.length + 2 > limiteChars && saida.length > 0) break;
    saida.push(bloco);
    tamanho += bloco.length + 2;
    ultimaMostrada = pag.numero;
  }

  if (ultimaMostrada < totalPaginas) {
    const proxFim = Math.min(totalPaginas, ultimaMostrada + PAGINAS_PADRAO_PDF);
    saida.push(
      `Mostrei as páginas ${primeiraMostrada} a ${ultimaMostrada} de ${totalPaginas}. Peça \`parte: "${ultimaMostrada + 1}-${proxFim}"\` para continuar.`,
    );
  }

  return saida.join("\n\n");
}

export function previaParaMarkdown(previa: PreviaDeDocumento, parte?: string, limite?: number): string {
  const lim = limite ?? LIMITE_CHARS_PADRAO;
  switch (previa.tipo) {
    case "planilha":
      return planilhaParaMarkdown(previa, parsearPartePlanilha(parte), lim);
    case "texto":
      return textoParaMarkdown(previa, parte, lim);
    case "slides":
      return slidesParaMarkdown(previa, parte, lim);
    case "pdf":
      return `PDF com ${previa.paginas} páginas.`;
    case "sem_previa":
      return previa.motivo;
  }
}
