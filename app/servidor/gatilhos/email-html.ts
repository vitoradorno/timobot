/** Um e-mail enorme é lido só no começo: a limpeza não pode segurar o servidor de todo mundo. */
const LIMITE_HTML = 2_000_000;
const LIMITE_ATRIBUTOS = 20_000;
const LIMITE_ESTILO = 4_000;
const LIMITE_LINK = 1_000;
const LIMITE_TODOS_OS_LINKS = 5_000;

const DESCARTADAS = new Set(["noscript", "template", "head", "object", "svg", "math"]);
/** O que está dentro delas não é HTML: só o fechamento da própria tag conta. */
const CRUAS = new Set(["script", "style", "title", "iframe", "noembed", "noframes", "xmp"]);
const VAZIAS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr",
]);
const BLOCOS = new Set([
  "address", "article", "aside", "blockquote", "br", "dd", "div", "dl", "dt", "fieldset",
  "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header",
  "hr", "li", "main", "nav", "ol", "p", "pre", "section", "table", "tr", "ul",
]);
/** O navegador fecha sozinho quando começa outra igual. */
const FECHA_SOZINHA = new Set(["p", "li", "td", "th", "tr", "dt", "dd"]);

const ACENTOS: Record<string, string> = {
  acute: "\u0301", grave: "\u0300", circ: "\u0302", tilde: "\u0303", uml: "\u0308", cedil: "\u0327", ring: "\u030a",
};
const ENTIDADES: Record<string, string> = {
  nbsp: " ", ensp: " ", emsp: " ", thinsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
  ordm: "º", ordf: "ª", deg: "°", copy: "©", reg: "®", trade: "™", ndash: "\u2013", mdash: "\u2014", hellip: "…",
  bull: "•", middot: "·", laquo: "«", raquo: "»", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  euro: "€", pound: "£", sect: "§", times: "×", frac12: "½", rarr: "→", larr: "←", check: "✓",
  shy: "", zwnj: "", zwj: "",
};

/** Remove caracteres invisíveis e de controle usados para esconder texto em prompt injection. */
export function limparCaracteresInvisiveis(texto: string): string {
  return texto
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "")
    .replace(/[\u{E0000}-\u{E007F}]/gu, "")
    .toWellFormed();
}

export function normalizarEspacos(texto: string): string {
  return texto
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((linha) => linha.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function decodificarEntidades(texto: string): string {
  if (!texto.includes("&")) return texto;
  return texto.replace(/&(#x[0-9a-f]{1,8}|#\d{1,8}|[a-z][a-z0-9]{1,10});/gi, (todo, ent: string) => {
    if (ent.startsWith("#")) {
      const codigo = /^#x/i.test(ent) ? Number.parseInt(ent.slice(2), 16) : Number.parseInt(ent.slice(1), 10);
      return codigo > 0 && codigo <= 0x10ffff ? String.fromCodePoint(codigo) : "";
    }
    const acentuada = /^([a-z])(acute|grave|circ|tilde|uml|cedil|ring)$/i.exec(ent);
    if (acentuada) return (acentuada[1] + ACENTOS[acentuada[2].toLowerCase()]).normalize("NFC");
    return ENTIDADES[ent.toLowerCase()] ?? todo;
  });
}

/** Onde a tag termina. O ">" dentro de um valor entre aspas não conta. */
function fimDaTag(html: string, de: number): number {
  let depoisDoIgual = false;
  for (let i = de; i < html.length; i++) {
    const c = html[i];
    if (c === ">") return i;
    if ((c === '"' || c === "'") && depoisDoIgual) {
      const fecha = html.indexOf(c, i + 1);
      if (fecha >= 0) i = fecha;
    }
    if (!/\s/.test(c)) depoisDoIgual = c === "=";
  }
  return -1;
}

const atributo = (nome: string) => new RegExp(`(?:^|[\\s"'])${nome}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i");
const ATRIBUTOS = { style: atributo("style"), href: atributo("href"), bgcolor: atributo("bgcolor") };

function valorDoAtributo(atributos: string, nome: keyof typeof ATRIBUTOS): string {
  const achado = ATRIBUTOS[nome].exec(atributos);
  return achado ? decodificarEntidades(achado[1] ?? achado[2] ?? achado[3] ?? "") : "";
}

function semComentarios(css: string): string {
  let saida = "";
  for (let i = 0; ; ) {
    const abre = css.indexOf("/*", i);
    if (abre < 0) return saida + css.slice(i);
    saida += css.slice(i, abre);
    const fecha = css.indexOf("*/", abre + 2);
    if (fecha < 0) return saida;
    i = fecha + 2;
  }
}

function lerEstilo(bruto: string): Map<string, string> {
  const css = semComentarios(bruto.slice(0, LIMITE_ESTILO)).replace(/\\([0-9a-f]{1,6})\s?/gi, (_, h: string) => {
    const codigo = Number.parseInt(h, 16);
    return codigo > 0 && codigo <= 0x10ffff ? String.fromCodePoint(codigo) : "";
  });
  const regras = new Map<string, string>();
  for (const parte of css.toLowerCase().split(";")) {
    const meio = parte.indexOf(":");
    if (meio > 0) regras.set(parte.slice(0, meio).trim(), parte.slice(meio + 1).replace("!important", "").trim());
  }
  return regras;
}

const BRANCO = /^(?:white|#fff(?:fff)?|rgba?\(\s*255\s*,\s*255\s*,\s*255\s*(?:,\s*1(?:\.0+)?\s*)?\))$/;
const SEM_FUNDO = /^(?:none|transparent|initial|inherit|unset)?$/;

/** null quando a tag não diz nada sobre o fundo: vale o de quem está em volta. */
function fundoPintado(regras: Map<string, string>, bgcolor: string): boolean | null {
  const cor = regras.get("background-color") ?? regras.get("background") ?? bgcolor.trim().toLowerCase();
  if (regras.get("background-image")?.includes("url(")) return true;
  if (SEM_FUNDO.test(cor)) return null;
  return !BRANCO.test(cor);
}

function estiloEsconde(regras: Map<string, string>, fundo: boolean): boolean {
  const numero = (nome: string) => Number.parseFloat(regras.get(nome) ?? "");
  if (regras.get("display") === "none") return true;
  if (/^(?:hidden|collapse)$/.test(regras.get("visibility") ?? "")) return true;
  if (numero("opacity") < 0.05) return true;
  // Um pixel ou menos ninguém lê. "1em" é o tamanho normal.
  if (/^(?:0*(?:\.\d+)?|1(?:\.0+)?)(?:px|pt)$|^0+(?:\.0*)?[a-z%]*$/.test(regras.get("font-size") ?? "x")) return true;
  if (/^0(?:px|pt)?[\s/]/.test(regras.get("font") ?? "")) return true;
  const cortado = /hidden|clip/.test(regras.get("overflow") ?? "");
  if (cortado && ["height", "max-height", "width", "max-width"].some((lado) => numero(lado) === 0)) return true;
  if (["text-indent", "left", "top", "margin-left", "margin-top"].some((lado) => numero(lado) <= -100)) return true;
  if (/^rect\(\s*[01](?:px)?[\s,]/.test(regras.get("clip") ?? "")) return true;
  if (/^(?:inset\(\s*(?:50|100)%|circle\(\s*0)/.test(regras.get("clip-path") ?? "")) return true;
  const cor = regras.get("color") ?? "";
  if (cor === "transparent" || /^rgba\([^)]*,\s*0?(?:\.0+)?\s*\)$/.test(cor) || /^#[0-9a-f]{6}00$/.test(cor)) return true;
  // Texto branco em fundo que ninguém pintou é texto escondido; num botão colorido, é o texto do botão.
  return BRANCO.test(cor) && !fundo;
}

function atributoEsconde(atributos: string): boolean {
  if (/(?:^|\s)aria-hidden\s*=\s*["']?true/i.test(atributos)) return true;
  return /(?:^|\s)hidden(?:\s|=|\/|$)/i.test(atributos.replace(/"[^"]*"|'[^']*'/g, '""'));
}

interface TagAberta {
  tag: string;
  oculta: boolean;
  fundo: boolean;
  link: string;
  /** onde o texto dela começou, para não repetir um link que já está escrito */
  desde: number;
}

/**
 * Converte o HTML de um e-mail no texto que a pessoa veria: sai o que está escondido por estilo ou atributo
 * (onde se esconde ordem para o bot), saem scripts e rastreadores, e cada link aparece depois do texto dele.
 * Passa uma vez só pelo conteúdo, para um e-mail feito de propósito não travar o servidor.
 */
export function limparHtmlParaTexto(bruto: string): string {
  const html = bruto.slice(0, LIMITE_HTML);
  const pilha: TagAberta[] = [];
  const abertas = new Map<string, number>();
  const partes: string[] = [];
  const inicioDaTag = /<(?:(\/?)([a-z][a-z0-9:-]*)|[!?/])/iy;
  let escondidas = 0;
  let sobraDeLinks = LIMITE_TODOS_OS_LINKS;

  const escrever = (texto: string) => {
    if (texto && escondidas === 0) partes.push(texto);
  };
  const fecharUltima = () => {
    const ultima = pilha.pop()!;
    abertas.set(ultima.tag, abertas.get(ultima.tag)! - 1);
    if (ultima.oculta) escondidas--;
    if (!ultima.link || escondidas > 0 || ultima.link.length > sobraDeLinks) return;
    const jaEscrito = partes.length - ultima.desde <= 3 && partes.slice(ultima.desde).join("").trim() === ultima.link;
    if (jaEscrito) return;
    sobraDeLinks -= ultima.link.length;
    partes.push(` (${ultima.link})`);
  };
  const fecharAte = (tag: string) => {
    if (!abertas.get(tag)) return;
    while (pilha.at(-1)!.tag !== tag) fecharUltima();
    fecharUltima();
  };

  let i = 0;
  while (i < html.length) {
    const abre = html.indexOf("<", i);
    escrever(decodificarEntidades(html.slice(i, abre < 0 ? undefined : abre)));
    if (abre < 0) break;

    if (html.startsWith("<!--", abre)) {
      const vazio = html.startsWith(">", abre + 4) ? 5 : html.startsWith("->", abre + 4) ? 6 : 0;
      const fim = vazio ? abre + vazio - 3 : html.indexOf("-->", abre + 4);
      if (fim < 0) break;
      i = fim + 3;
      continue;
    }

    inicioDaTag.lastIndex = abre;
    const lida = inicioDaTag.exec(html);
    if (!lida) {
      escrever("<");
      i = abre + 1;
      continue;
    }
    const depoisDoNome = inicioDaTag.lastIndex;
    const fim = fimDaTag(html, depoisDoNome);
    if (fim < 0) break;
    i = fim + 1;
    const tag = lida[2]?.toLowerCase();
    if (!tag) continue;

    if (lida[1]) {
      fecharAte(tag);
      if (tag === "td" || tag === "th") escrever(" ");
      else if (BLOCOS.has(tag)) escrever("\n");
      continue;
    }

    if (CRUAS.has(tag)) {
      const fechamento = new RegExp(`</${tag}`, "gi");
      fechamento.lastIndex = i;
      const achado = fechamento.exec(html);
      if (!achado) break;
      i = achado.index;
      continue;
    }

    const topo = pilha.at(-1)?.tag;
    if (topo && FECHA_SOZINHA.has(topo) && (topo === tag || (topo === "p" && BLOCOS.has(tag) && tag !== "br"))) fecharUltima();
    // Quem esquece de fechar o cabeçalho não pode esconder o e-mail inteiro.
    if (tag === "body") fecharAte("head");
    if (BLOCOS.has(tag)) escrever("\n");
    if (VAZIAS.has(tag) || ((tag === "svg" || tag === "math") && html[fim - 1] === "/")) continue;

    const atributos = html.slice(depoisDoNome, Math.min(fim, depoisDoNome + LIMITE_ATRIBUTOS));
    const regras = lerEstilo(valorDoAtributo(atributos, "style"));
    const fundo = fundoPintado(regras, valorDoAtributo(atributos, "bgcolor")) ?? pilha.at(-1)?.fundo ?? false;
    const oculta = DESCARTADAS.has(tag) || atributoEsconde(atributos) || estiloEsconde(regras, fundo);
    const href = tag === "a" && !oculta ? valorDoAtributo(atributos, "href").trim() : "";
    pilha.push({
      tag, oculta, fundo, desde: partes.length,
      link: /^https?:\/\/\S+$/i.test(href) && href.length <= LIMITE_LINK ? href : "",
    });
    abertas.set(tag, (abertas.get(tag) ?? 0) + 1);
    if (oculta) escondidas++;
  }

  return normalizarEspacos(limparCaracteresInvisiveis(partes.join("")));
}
