import type { ArquivoDoComputador } from "@comum/computador";

export interface Ordem {
  por: "nome" | "data" | "tamanho";
  crescente: boolean;
}

const alfabeto = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });

/** Pastas sempre antes; pasta não tem tamanho, então por tamanho elas ficam em ordem de nome. */
export function ordenar(itens: ArquivoDoComputador[], { por, crescente }: Ordem): ArquivoDoComputador[] {
  const lado = crescente ? 1 : -1;
  return [...itens].sort((a, b) => {
    if (a.tipo !== b.tipo) return a.tipo === "pasta" ? -1 : 1;
    if (por === "data") return lado * a.alteradoEm.localeCompare(b.alteradoEm) || alfabeto.compare(a.nome, b.nome);
    if (por === "tamanho" && a.tipo === "arquivo") return lado * (a.tamanho - b.tamanho) || alfabeto.compare(a.nome, b.nome);
    return (por === "nome" ? lado : 1) * alfabeto.compare(a.nome, b.nome);
  });
}

export const juntar = (pasta: string, nome: string) => (pasta ? `${pasta}/${nome}` : nome);
export const pastaDe = (caminho: string) => caminho.slice(0, Math.max(0, caminho.lastIndexOf("/")));

export function migalhas(caminho: string): Array<{ nome: string; caminho: string }> {
  const partes = caminho.split("/").filter(Boolean);
  return partes.map((nome, i) => ({ nome, caminho: partes.slice(0, i + 1).join("/") }));
}

/** Frase para a tela quando o nome não serve; null quando serve. */
export function problemaNoNome(nome: string, usados: string[]): string | null {
  const limpo = nome.trim();
  if (!limpo) return "Escreva um nome.";
  if (/[/\\]/.test(limpo)) return "O nome não pode ter barra.";
  if (limpo === "." || limpo === "..") return "Escolha outro nome.";
  if (limpo.length > 200) return "O nome ficou comprido demais.";
  if (usados.some((u) => u.toLowerCase() === limpo.toLowerCase())) return "Já existe algo com esse nome aqui.";
  return null;
}

export type TipoDePrevia = "imagem" | "pdf" | "csv" | "pagina" | "texto" | "documento" | "nenhuma" | "grande";

export const extensao = (nome: string) => (/\.([^.\s]{1,8})$/.exec(nome)?.[1] ?? "").toLowerCase();

const DE_TEXTO = new Set(
  "txt md markdown json jsonl yaml yml toml ini env log xml svg css scss js mjs cjs jsx ts tsx py rb go rs java kt c h cpp cs php sh bash sql r lua vue svelte conf gitignore srt vtt".split(" "),
);
const DE_ESCRITORIO = new Set("xlsx xls ods docx doc odt pptx ppt odp".split(" "));
const MAIOR_TEXTO = 2 * 1024 * 1024;
const MAIOR_ARQUIVO = 40 * 1024 * 1024;

export function tipoDePrevia({ nome, mime, tamanho }: Pick<ArquivoDoComputador, "nome" | "mime" | "tamanho">): TipoDePrevia {
  const fim = extensao(nome);
  const tipo: TipoDePrevia = DE_ESCRITORIO.has(fim)
    ? "documento"
    : mime.startsWith("image/") && fim !== "svg" && mime !== "image/svg+xml"
      ? "imagem"
      : fim === "svg"
        ? "imagem"
        : fim === "pdf" || mime === "application/pdf"
          ? "pdf"
          : fim === "csv" || fim === "tsv" || mime === "text/csv"
            ? "csv"
            : fim === "html" || fim === "htm"
              ? "pagina"
              : DE_TEXTO.has(fim) || mime.startsWith("text/") || mime === "application/json"
                ? "texto"
                : "nenhuma";
  if (tipo === "nenhuma" || tipo === "documento") return tipo;
  const limite = tipo === "imagem" || tipo === "pdf" ? MAIOR_ARQUIVO : MAIOR_TEXTO;
  return tamanho > limite ? "grande" : tipo;
}

/** Tabela de um CSV: descobre sozinho o separador (o Excel em português usa ponto e vírgula) e respeita aspas. */
export function lerCsv(texto: string, maximo = 500): { linhas: string[][]; cortada: boolean } {
  const cru = texto.replace(/^\uFEFF/, "");
  const primeira = cru.slice(0, cru.search(/\r?\n|$/)).replace(/"[^"]*"/g, "");
  const quantos = (s: string) => primeira.split(s).length;
  const separador = [";", "\t", ","].reduce((melhor, s) => (quantos(s) > quantos(melhor) ? s : melhor), ",");

  const linhas: string[][] = [];
  let linha: string[] = [];
  let celula = "";
  let entreAspas = false;
  const fecharLinha = () => {
    linha.push(celula);
    if (linha.length > 1 || linha[0].trim()) linhas.push(linha);
    linha = [];
    celula = "";
  };
  for (let i = 0; i < cru.length; i++) {
    const c = cru[i];
    if (entreAspas) {
      if (c !== '"') celula += c;
      else if (cru[i + 1] === '"') celula += cru[i++];
      else entreAspas = false;
    } else if (c === '"' && !celula) entreAspas = true;
    else if (c === separador) {
      linha.push(celula);
      celula = "";
    } else if (c === "\n") {
      fecharLinha();
      if (linhas.length > maximo) return { linhas: linhas.slice(0, maximo), cortada: true };
    } else if (c !== "\r") celula += c;
  }
  if (celula || linha.length) fecharLinha();
  return { linhas: linhas.slice(0, maximo), cortada: linhas.length > maximo };
}

export const ehNumero = (celula: string) => /^\s*(R\$\s*)?-?[\d.]+(,\d+)?\s*%?\s*$/.test(celula);

const hora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dia = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" });
const diaEAno = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", year: "numeric" });

/** "hoje, 14:32", "ontem, 09:10", "12 de nov.", "3 de mar. de 2025" */
export function quando(iso: string, agora = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const meiaNoite = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dias = Math.round((meiaNoite(agora) - meiaNoite(d)) / 86_400_000);
  if (dias === 0) return `hoje, ${hora.format(d)}`;
  if (dias === 1) return `ontem, ${hora.format(d)}`;
  return (d.getFullYear() === agora.getFullYear() ? dia : diaEAno).format(d);
}
