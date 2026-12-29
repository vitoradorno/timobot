// Quem monta o pedido é o modelo: cada campo pode faltar ou vir com outro nome.
// A recusa diz o campo certo, para ele acertar na tentativa seguinte.

type Objeto = Record<string, unknown>;

const ehObjeto = (v: unknown): v is Objeto => typeof v === "object" && v !== null && !Array.isArray(v);
const ehTexto = (v: unknown): boolean => typeof v === "string" && v.trim() !== "";
const ehLista = (v: unknown): v is unknown[] => Array.isArray(v) && v.length > 0;

const FALTAS_POR_SLIDE: Record<string, (s: Objeto) => string | null> = {
  capa: (s) => (ehTexto(s.titulo) ? null : "`titulo`"),
  secao: (s) => (ehTexto(s.titulo) ? null : "`titulo`"),
  topicos: (s) => (ehTexto(s.titulo) && ehLista(s.itens) ? null : "`titulo` e `itens` (lista de frases)"),
  duas_colunas: (s) =>
    ehTexto(s.titulo) && ehObjeto(s.esquerda) && Array.isArray(s.esquerda.itens) && ehObjeto(s.direita) && Array.isArray(s.direita.itens)
      ? null
      : "`titulo`, `esquerda.itens` e `direita.itens`",
  numeros: (s) =>
    ehTexto(s.titulo) && ehLista(s.itens) && s.itens.every((i) => ehObjeto(i) && i.valor !== undefined && i.rotulo !== undefined)
      ? null
      : "`titulo` e `itens` (lista de { valor, rotulo })",
  tabela: (s) => (ehTexto(s.titulo) && ehLista(s.colunas) && Array.isArray(s.linhas) && s.linhas.every(Array.isArray) ? null : "`titulo`, `colunas` e `linhas`"),
  imagem: (s) => (ehTexto(s.titulo) && ehTexto(s.imagem) ? null : "`titulo` e `imagem`"),
  citacao: (s) => (ehTexto(s.texto) ? null : "`texto`"),
};

/** Devolve o que está errado nos slides, ou `null` quando dá para montar a apresentação. */
export function faltaNosSlides(slides: unknown[]): string | null {
  for (const [i, s] of slides.entries()) {
    const conferir = ehObjeto(s) ? FALTAS_POR_SLIDE[String(s.tipo)] : undefined;
    if (!conferir) return `Slide ${i + 1}: \`tipo\` deve ser ${Object.keys(FALTAS_POR_SLIDE).join(", ")}.`;
    const falta = conferir(s as Objeto);
    if (falta) return `Slide ${i + 1} (${String((s as Objeto).tipo)}): informe ${falta}.`;
  }
  return null;
}

/** Devolve o que está errado nas abas, ou `null` quando dá para montar a planilha. */
export function faltaNasAbas(abas: unknown[]): string | null {
  for (const [i, aba] of abas.entries()) {
    if (!ehObjeto(aba) || !ehTexto(aba.nome)) return `Aba ${i + 1}: informe \`nome\`.`;
    if (!ehLista(aba.colunas) || !aba.colunas.every((c) => ehObjeto(c) && ehTexto(c.titulo))) {
      return `Aba ${i + 1}: informe \`colunas\` como lista de { titulo, tipo }.`;
    }
    if (!Array.isArray(aba.linhas) || !aba.linhas.every(Array.isArray)) {
      return `Aba ${i + 1}: informe \`linhas\` como lista de listas, uma por linha, na ordem das colunas.`;
    }
  }
  return null;
}
