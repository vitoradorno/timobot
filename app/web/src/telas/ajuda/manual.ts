/** O manual em si: cabeçalho, blocos, seções e busca. Sem React nem Vite, para os testes usarem direto. */

export const GRUPOS_DA_AJUDA = ["Começar", "Bots", "Trabalho", "Time", "Segurança", "Instalação", "Por dentro"] as const;
export type GrupoDaAjuda = (typeof GRUPOS_DA_AJUDA)[number];
export type PapelDoArtigo = "admin" | "instalacao";

export interface Cabecalho {
  titulo: string;
  resumo: string;
  grupo: GrupoDaAjuda;
  ordem: number;
  papel?: PapelDoArtigo;
  personagem: { cor: string; forma: string };
  procura: string;
}

export interface Secao {
  nivel: 2 | 3;
  texto: string;
  id: string;
}

export interface Artigo extends Cabecalho {
  slug: string;
  corpo: string;
  secoes: Secao[];
}

export type AcaoDoManual = "escrever" | "atalhos" | "modelos" | "conectores" | "novo-bot" | "grupo" | "biblioteca" | "paravoce";
export const ACOES: AcaoDoManual[] = ["escrever", "atalhos", "modelos", "conectores", "novo-bot", "grupo", "biblioteca", "paravoce"];

export type Bloco =
  | { tipo: "texto"; md: string }
  | { tipo: "dica" | "cuidado"; md: string }
  | { tipo: "experimente"; md: string; acao: AcaoDoManual; pedido: string };

/** `07-rotinas.md` vira `rotinas`: o número só serve para o arquivo ficar em ordem na pasta. */
export const slugDoArquivo = (caminho: string) => caminho.split("/").pop()!.replace(/\.md$/, "").replace(/^\d+-/, "");

/** Sem acento e em minúscula, do mesmo tamanho do original: a posição achada vale no texto de verdade. */
export function dobrar(texto: string): string {
  return texto.replace(/[^\x00-\x7f]|[A-Z]/g, (c) => {
    const base = c.normalize("NFD")[0].toLowerCase();
    return base.length === 1 ? base : c;
  });
}

export const ancora = (texto: string) => dobrar(texto).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** Tira a marcação e deixa a frase como a pessoa lê. */
export function textoSimples(md: string): string {
  return md
    .replace(/^:::.*$/gm, "")
    .replace(/^```.*$/gm, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\{\{([^}]+|\})\}\}/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s*\|?[\s:|-]{3,}\|?\s*$/gm, "")
    .replace(/^\s*(?:#{1,6}\s+|[-*]\s+|\d+\.\s+|\|\s*)/gm, "")
    .replace(/\s*\|\s*$/gm, "")
    .replace(/\s*\|\s*/g, " · ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/** Seções do corpo, fora dos blocos de código. Títulos repetidos ganham `-2`, `-3`. */
export function lerSecoes(corpo: string): Secao[] {
  const vistas = new Map<string, number>();
  const secoes: Secao[] = [];
  let emCodigo = false;
  for (const linha of corpo.split("\n")) {
    if (linha.startsWith("```")) emCodigo = !emCodigo;
    const achado = emCodigo ? null : /^(##|###)\s+(.+?)\s*$/.exec(linha);
    if (!achado) continue;
    const texto = textoSimples(achado[2]);
    const base = ancora(texto);
    const vez = (vistas.get(base) ?? 0) + 1;
    vistas.set(base, vez);
    secoes.push({ nivel: achado[1].length as 2 | 3, texto, id: vez === 1 ? base : `${base}-${vez}` });
  }
  return secoes;
}

/** Cabeçalho errado lança: o teste lê todos os artigos, e a tela pula o que não abrir. */
export function lerArtigo(caminho: string, fonte: string): Artigo {
  const achado = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(fonte.replace(/\r\n/g, "\n"));
  if (!achado) throw new Error(`${caminho}: falta o cabeçalho entre ---`);
  const campos = new Map<string, string>();
  for (const linha of achado[1].split("\n")) {
    const par = /^([a-z]+):\s*(.*)$/.exec(linha.trim());
    if (!par) throw new Error(`${caminho}: linha de cabeçalho sem "chave: valor": ${linha}`);
    campos.set(par[1], par[2].trim());
  }
  const exigir = (chave: string) => {
    const valor = campos.get(chave);
    if (!valor) throw new Error(`${caminho}: falta "${chave}" no cabeçalho`);
    return valor;
  };
  const grupo = exigir("grupo") as GrupoDaAjuda;
  if (!GRUPOS_DA_AJUDA.includes(grupo)) throw new Error(`${caminho}: grupo "${grupo}" não existe`);
  const ordem = Number(exigir("ordem"));
  if (!Number.isFinite(ordem)) throw new Error(`${caminho}: "ordem" precisa ser um número`);
  const papel = campos.get("papel");
  if (papel && papel !== "admin" && papel !== "instalacao") throw new Error(`${caminho}: papel "${papel}" não existe`);
  const [cor = "preto", forma = "bolinha"] = (campos.get("personagem") ?? "").split(/\s+/).filter(Boolean);
  const corpo = achado[2].trim();
  return {
    slug: slugDoArquivo(caminho),
    titulo: exigir("titulo"),
    resumo: exigir("resumo"),
    grupo,
    ordem,
    papel: papel as PapelDoArtigo | undefined,
    personagem: { cor, forma },
    procura: campos.get("procura") ?? "",
    corpo,
    secoes: lerSecoes(corpo),
  };
}

export function ordenar(artigos: Artigo[]): Artigo[] {
  return [...artigos].sort(
    (a, b) => GRUPOS_DA_AJUDA.indexOf(a.grupo) - GRUPOS_DA_AJUDA.indexOf(b.grupo) || a.ordem - b.ordem || a.titulo.localeCompare(b.titulo, "pt-BR"),
  );
}

export interface Leitor {
  logado: boolean;
  /** papel no espaço aberto é admin ou dono */
  cuidaDoEspaco: boolean;
  cuidaDaInstalacao: boolean;
}

export function podeLer(artigo: Pick<Artigo, "papel">, leitor: Leitor): boolean {
  if (!artigo.papel) return true;
  if (!leitor.logado) return false;
  return artigo.papel === "instalacao" ? leitor.cuidaDaInstalacao : leitor.cuidaDoEspaco || leitor.cuidaDaInstalacao;
}

export function lerBlocos(corpo: string): Bloco[] {
  const blocos: Bloco[] = [];
  let texto: string[] = [];
  const linhas = corpo.split("\n");
  const despejar = () => {
    const md = texto.join("\n").trim();
    if (md) blocos.push({ tipo: "texto", md });
    texto = [];
  };
  for (let i = 0; i < linhas.length; i++) {
    const abre = /^:::(dica|cuidado|experimente)(?:\s+([a-z-]+))?\s*$/.exec(linhas[i]);
    if (!abre) {
      texto.push(linhas[i]);
      continue;
    }
    const fim = linhas.findIndex((l, j) => j > i && l.trim() === ":::");
    if (fim < 0) throw new Error(`bloco :::${abre[1]} sem fechar`);
    despejar();
    const dentro = linhas.slice(i + 1, fim).join("\n").trim();
    i = fim;
    if (abre[1] !== "experimente") {
      blocos.push({ tipo: abre[1] as "dica" | "cuidado", md: dentro });
      continue;
    }
    const acao = abre[2] as AcaoDoManual;
    if (!ACOES.includes(acao)) throw new Error(`:::experimente sem ação conhecida: "${abre[2] ?? ""}"`);
    const pedido = /```pedido\n([\s\S]*?)\n```/.exec(dentro)?.[1] ?? "";
    if (acao === "escrever" && !pedido) throw new Error(":::experimente escrever precisa de um bloco ```pedido");
    blocos.push({ tipo: "experimente", md: dentro, acao, pedido });
  }
  despejar();
  return blocos;
}

export interface Achado {
  artigo: Artigo;
  secao: Secao | null;
  trecho: string;
  /** pedaços do trecho que casaram, como [começo, fim] */
  marcas: Array<[number, number]>;
  pontos: number;
}

const palavrasDe = (consulta: string) => [...new Set(dobrar(consulta).split(/[^a-z0-9]+/).filter(Boolean))];

function marcasEm(texto: string, palavras: string[]): Array<[number, number]> {
  const plano = dobrar(texto);
  const brutas: Array<[number, number]> = [];
  for (const p of palavras) {
    for (let i = plano.indexOf(p); i >= 0; i = plano.indexOf(p, i + p.length)) brutas.push([i, i + p.length]);
  }
  brutas.sort((a, b) => a[0] - b[0]);
  const juntas: Array<[number, number]> = [];
  for (const [de, ate] of brutas) {
    const ultima = juntas[juntas.length - 1];
    if (ultima && de <= ultima[1]) ultima[1] = Math.max(ultima[1], ate);
    else juntas.push([de, ate]);
  }
  return juntas;
}

/** Corta em volta do primeiro pedaço marcado, sem partir palavra. */
export function recortar(texto: string, marcas: Array<[number, number]>, largura = 150): { trecho: string; marcas: Array<[number, number]> } {
  if (texto.length <= largura) return { trecho: texto, marcas };
  const alvo = marcas[0]?.[0] ?? 0;
  let de = Math.max(0, alvo - 50);
  if (de > 0) de = texto.indexOf(" ", de) + 1 || de;
  let ate = Math.min(texto.length, de + largura);
  if (ate < texto.length) ate = texto.lastIndexOf(" ", ate) > alvo ? texto.lastIndexOf(" ", ate) : ate;
  const antes = de > 0 ? "… " : "";
  const trecho = antes + texto.slice(de, ate) + (ate < texto.length ? " …" : "");
  return {
    trecho,
    marcas: marcas.filter(([a, b]) => a >= de && b <= ate).map(([a, b]) => [a - de + antes.length, b - de + antes.length]),
  };
}

/** Todas as palavras precisam estar no artigo. Título pesa mais que seção, que pesa mais que o texto. */
export function buscar(artigos: Artigo[], consulta: string): Achado[] {
  const palavras = palavrasDe(consulta);
  if (!palavras.length) return [];
  const tem = (texto: string) => palavras.filter((p) => dobrar(texto).includes(p)).length;
  const achados: Achado[] = [];
  for (const artigo of artigos) {
    const tudo = [artigo.titulo, artigo.resumo, artigo.procura, textoSimples(artigo.corpo)].join("\n");
    if (tem(tudo) < palavras.length) continue;
    let secao: Secao | null = null;
    let indice = -1;
    let melhor: { texto: string; secao: Secao | null; nota: number } = { texto: artigo.resumo, secao: null, nota: 0 };
    let emCodigo = false;
    for (const linha of artigo.corpo.split("\n")) {
      if (linha.startsWith("```")) emCodigo = !emCodigo;
      if (!emCodigo && /^##/.test(linha)) secao = artigo.secoes[++indice] ?? secao;
      const texto = textoSimples(linha);
      if (texto.length < 3) continue;
      // Na própria linha do título vale mais: leva a pessoa para a seção certa.
      const nota = tem(texto) * (/^##/.test(linha) && !emCodigo ? 3 : 2);
      if (nota > melhor.nota) melhor = { texto, secao, nota };
    }
    const pontos = tem(artigo.titulo) * 100 + tem(artigo.procura) * 40 + tem(artigo.resumo) * 30 + melhor.nota * 5;
    const texto = tem(artigo.resumo) >= palavras.length ? artigo.resumo : melhor.texto;
    const corte = recortar(texto, marcasEm(texto, palavras));
    achados.push({ artigo, secao: texto === melhor.texto ? melhor.secao : null, ...corte, pontos });
  }
  return achados.sort((a, b) => b.pontos - a.pontos);
}
