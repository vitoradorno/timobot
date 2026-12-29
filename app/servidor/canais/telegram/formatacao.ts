/**
 * Conversão de Markdown dos bots para HTML seguro do Telegram e corte em 4.096 caracteres
 * mantendo tags abertas fechadas e reabertas entre pedaços.
 */

export const LIMITE_TEXTO_TELEGRAM = 4096;

export function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escaparAtributo(valor: string): string {
  return escaparHtml(valor).replace(/"/g, "&quot;");
}

function linkSeguro(url: string): string | null {
  const limpa = url.trim();
  if (/^https?:\/\/[^\s<>"]+$/i.test(limpa)) return limpa;
  return null;
}

/** Formata uma tabela Markdown em bloco monoespaçado alinhado ou lista limpa quando for larga demais. */
function formatarTabela(linhas: string[]): string {
  const parseLinha = (l: string): string[] =>
    l
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim());

  const cabecalho = parseLinha(linhas[0]);
  const corpo = linhas.slice(2).map(parseLinha);
  const numCols = Math.max(cabecalho.length, ...corpo.map((r) => r.length));
  const normalizar = (r: string[]) => Array.from({ length: numCols }, (_, i) => r[i] ?? "");

  const cab = normalizar(cabecalho);
  const rows = corpo.map(normalizar);
  const larguras = cab.map((c, i) => Math.max(c.length, ...rows.map((r) => r[i].length), 1));
  const larguraTotal = larguras.reduce((a, b) => a + b, 0) + (numCols - 1) * 3;

  if (larguraTotal <= 56) {
    const formatarLinha = (r: string[]) => r.map((c, i) => c.padEnd(larguras[i], " ")).join(" | ");
    const separador = larguras.map((w) => "-".repeat(w)).join("-+-");
    const tabela = [formatarLinha(cab), separador, ...rows.map(formatarLinha)].join("\n");
    return `<pre>${escaparHtml(tabela)}</pre>`;
  }

  // Tabela larga demais para tela de celular: vira lista estruturada.
  return rows
    .map((r) =>
      r
        .map((valor, i) => `<b>${escaparHtml(cab[i] || `Coluna ${i + 1}`)}</b>: ${escaparHtml(valor)}`)
        .join("\n"),
    )
    .join("\n\n");
}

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

function formatarInline(linha: string): string {
  const espacosReservados: string[] = [];
  const guardar = (html: string): string => {
    const idx = espacosReservados.push(html) - 1;
    return `\u0000T${idx}\u0000`;
  };

  // 1. Código em linha primeiro, para não interpretar marcação dentro dele.
  let texto = linha.replace(/`([^`\n]+)`/g, (_m, codigo: string) =>
    guardar(`<code>${escaparHtml(codigo)}</code>`),
  );

  // 2. Links [rotulo](url)
  texto = texto.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_m, rotulo: string, url: string) => {
    const segura = linkSeguro(url);
    if (!segura) return rotulo;
    return guardar(`<a href="${escaparAtributo(segura)}">${escaparHtml(rotulo)}</a>`);
  });

  // 3. Escapa HTML restante no texto livre.
  texto = escaparHtml(texto);

  // 4. Negrito, tachado e itálico.
  texto = texto.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, "<b>$1</b>");
  texto = texto.replace(/__(?=\S)([\s\S]*?\S)__/g, "<b>$1</b>");
  texto = texto.replace(/~~(?=\S)([\s\S]*?\S)~~/g, "<s>$1</s>");
  texto = texto.replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?=[^*\w]|$)/g, "$1<i>$2</i>");
  texto = texto.replace(/(^|[^_\w])_(?=\S)([^_\n]*?\S)_(?=[^_\w]|$)/g, "$1<i>$2</i>");

  // 5. Restaura trechos protegidos (código e links).
  return texto.replace(/\u0000T(\d+)\u0000/g, (_m, i: string) => espacosReservados[Number(i)] ?? "");
}

/** Converte Markdown comum do bot para o subconjunto de HTML aceito pela Bot API do Telegram. */
export function markdownParaHtmlTelegram(markdown: string): string {
  const normalizado = markdown.replace(/\r\n?/g, "\n");
  const linhas = normalizado.split("\n");
  const saida: string[] = [];

  let i = 0;
  while (i < linhas.length) {
    const linha = linhas[i];

    // Bloco de código cercado por ```
    const inicioCodigo = linha.match(/^```([A-Za-z0-9_+-]*)\s*$/);
    if (inicioCodigo) {
      const linguagem = inicioCodigo[1];
      const codigo: string[] = [];
      i++;
      while (i < linhas.length && !/^```\s*$/.test(linhas[i])) {
        codigo.push(linhas[i]);
        i++;
      }
      if (i < linhas.length) i++;
      const corpo = escaparHtml(codigo.join("\n"));
      const classe = linguagem ? ` class="language-${escaparAtributo(linguagem)}"` : "";
      saida.push(`<pre><code${classe}>${corpo}</code></pre>`);
      continue;
    }

    // Tabela GFM
    if (linha.includes("|") && i + 1 < linhas.length && ehSeparadorTabela(linhas[i + 1])) {
      const blocoTabela = [linha, linhas[i + 1]];
      i += 2;
      while (i < linhas.length && linhas[i].trim() !== "" && linhas[i].includes("|")) {
        blocoTabela.push(linhas[i]);
        i++;
      }
      saida.push(formatarTabela(blocoTabela));
      continue;
    }

    // Citação (bloco contíguo de linhas começando com >)
    if (/^\s*>\s?/.test(linha)) {
      const citacao: string[] = [];
      while (i < linhas.length && /^\s*>\s?/.test(linhas[i])) {
        citacao.push(formatarInline(linhas[i].replace(/^\s*>\s?/, "")));
        i++;
      }
      saida.push(`<blockquote>${citacao.join("\n")}</blockquote>`);
      continue;
    }

    // Título (# .. ######)
    const titulo = linha.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*$/);
    if (titulo) {
      saida.push(`<b>${formatarInline(titulo[1])}</b>`);
      i++;
      continue;
    }

    // Lista com marcador (- ou *)
    const itemLista = linha.match(/^(\s*)[-*]\s+(.+)$/);
    if (itemLista) {
      const recuo = itemLista[1].length >= 2 ? "  " : "";
      saida.push(`${recuo}• ${formatarInline(itemLista[2])}`);
      i++;
      continue;
    }

    // Linha horizontal
    if (/^\s*([-*_])\1{2,}\s*$/.test(linha)) {
      saida.push("────────");
      i++;
      continue;
    }

    saida.push(formatarInline(linha));
    i++;
  }

  return saida.join("\n").trim();
}

interface TagAberta {
  nome: string;
  abertura: string;
}

interface TokenHtml {
  tipo: "abre" | "fecha" | "texto";
  bruto: string;
  nome?: string;
}

function tokenizarHtml(html: string): TokenHtml[] {
  const tokens: TokenHtml[] = [];
  const regex = /(<\/?([a-zA-Z0-9]+)(?:\s[^<>]*)?>|&[a-zA-Z0-9#]+;|[\s\S])/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const bruto = match[0];
    const nomeTag = match[2];
    if (nomeTag) {
      if (bruto.startsWith("</")) {
        tokens.push({ tipo: "fecha", bruto, nome: nomeTag.toLowerCase() });
      } else {
        tokens.push({ tipo: "abre", bruto, nome: nomeTag.toLowerCase() });
      }
    } else {
      tokens.push({ tipo: "texto", bruto });
    }
  }
  return tokens;
}

function fechamentoDe(pilha: readonly TagAberta[]): string {
  let out = "";
  for (let i = pilha.length - 1; i >= 0; i--) {
    out += `</${pilha[i].nome}>`;
  }
  return out;
}

function aberturaDe(pilha: readonly TagAberta[]): string {
  return pilha.map((t) => t.abertura).join("");
}

function atualizarPilha(pilha: TagAberta[], token: TokenHtml): void {
  if (token.tipo === "abre" && token.nome) {
    pilha.push({ nome: token.nome, abertura: token.bruto });
  } else if (token.tipo === "fecha" && token.nome) {
    for (let i = pilha.length - 1; i >= 0; i--) {
      if (pilha[i].nome === token.nome) {
        pilha.splice(i, 1);
        break;
      }
    }
  }
}

/**
 * Divide HTML do Telegram em partes de no máximo `limite` caracteres, preferindo fim de frase
 * ou quebra de parágrafo e fechando/reabrindo qualquer tag que ficou aberta no corte.
 */
export function dividirHtmlTelegram(html: string, limite = LIMITE_TEXTO_TELEGRAM): string[] {
  const texto = html.trim();
  if (!texto) return [];
  if (texto.length <= limite) return [texto];

  const tokens = tokenizarHtml(texto);
  const partes: string[] = [];
  const pilhaGlobal: TagAberta[] = [];

  let inicio = 0;
  while (inicio < tokens.length) {
    const prefixo = aberturaDe(pilhaGlobal);
    const pilhaAtual: TagAberta[] = [...pilhaGlobal];

    let cursor = inicio;
    let tamanho = prefixo.length;

    // Pontos preferidos para corte: fim de parágrafo > fim de frase > quebra de linha > espaço.
    let melhorParagrafo = -1;
    let melhorFrase = -1;
    let melhorQuebra = -1;
    let melhorEspaco = -1;
    let pilhaParagrafo: TagAberta[] | null = null;
    let pilhaFrase: TagAberta[] | null = null;
    let pilhaQuebra: TagAberta[] | null = null;
    let pilhaEspaco: TagAberta[] | null = null;

    while (cursor < tokens.length) {
      const tok = tokens[cursor];
      const proxPilha = [...pilhaAtual];
      atualizarPilha(proxPilha, tok);
      const tamanhoComFecho = tamanho + tok.bruto.length + fechamentoDe(proxPilha).length;

      if (tamanhoComFecho > limite) {
        break;
      }

      tamanho += tok.bruto.length;
      pilhaAtual.length = 0;
      pilhaAtual.push(...proxPilha);

      if (tok.tipo === "texto") {
        const ch = tok.bruto;
        const prox = tokens[cursor + 1];
        const ant = cursor > inicio ? tokens[cursor - 1] : undefined;

        if (ch === "\n" && ant?.tipo === "texto" && ant.bruto === "\n") {
          melhorParagrafo = cursor + 1;
          pilhaParagrafo = [...pilhaAtual];
        } else if (ch === "\n") {
          melhorQuebra = cursor + 1;
          pilhaQuebra = [...pilhaAtual];
        } else if (
          (ch === "." || ch === "!" || ch === "?") &&
          (!prox || (prox.tipo === "texto" && /\s/.test(prox.bruto)))
        ) {
          melhorFrase = cursor + 1;
          pilhaFrase = [...pilhaAtual];
        } else if (ch === " " || ch === "\t") {
          melhorEspaco = cursor + 1;
          pilhaEspaco = [...pilhaAtual];
        }
      }

      cursor++;
    }

    // Se coube tudo até o fim, fecha e encerra.
    if (cursor >= tokens.length) {
      const miolo = tokens
        .slice(inicio)
        .map((t) => t.bruto)
        .join("");
      const trecho = `${prefixo}${miolo}${fechamentoDe(pilhaAtual)}`.trim();
      if (trecho) partes.push(trecho);
      break;
    }

    // Escolhe o ponto de corte mais natural que avance pelo menos 1 token.
    let corte = cursor;
    let pilhaNoCorte = pilhaAtual;
    const minimoAvanco = inicio + Math.max(1, Math.floor((cursor - inicio) * 0.35));

    if (melhorParagrafo >= minimoAvanco && pilhaParagrafo) {
      corte = melhorParagrafo;
      pilhaNoCorte = pilhaParagrafo;
    } else if (melhorFrase >= minimoAvanco && pilhaFrase) {
      corte = melhorFrase;
      pilhaNoCorte = pilhaFrase;
    } else if (melhorQuebra >= minimoAvanco && pilhaQuebra) {
      corte = melhorQuebra;
      pilhaNoCorte = pilhaQuebra;
    } else if (melhorEspaco >= minimoAvanco && pilhaEspaco) {
      corte = melhorEspaco;
      pilhaNoCorte = pilhaEspaco;
    } else if (corte === inicio) {
      // Token único maior que o limite: avança 1 token para não entrar em loop infinito.
      corte = inicio + 1;
      atualizarPilha(pilhaNoCorte, tokens[inicio]);
    }

    const miolo = tokens
      .slice(inicio, corte)
      .map((t) => t.bruto)
      .join("")
      .trimEnd();

    const pedaco = `${prefixo}${miolo}${fechamentoDe(pilhaNoCorte)}`.trim();
    if (pedaco) partes.push(pedaco);

    pilhaGlobal.length = 0;
    pilhaGlobal.push(...pilhaNoCorte);

    // Pula espaços em branco sobrando logo após o corte.
    inicio = corte;
    while (inicio < tokens.length && tokens[inicio].tipo === "texto" && /^[ \t\n]+$/.test(tokens[inicio].bruto)) {
      inicio++;
    }
  }

  return partes;
}
