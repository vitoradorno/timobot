/**
 * Cores calmas para código, sem biblioteca: separa comentário, texto entre aspas, número e palavra reservada.
 * Não é um analisador de linguagem; erra para menos, deixando na cor do texto o que não reconhece.
 */
export type TipoDeTrecho = "normal" | "comentario" | "texto" | "numero" | "reservada";
export interface Trecho {
  tipo: TipoDeTrecho;
  valor: string;
}

const NOMES: Record<string, string> = {
  js: "JavaScript", javascript: "JavaScript", jsx: "JavaScript", ts: "TypeScript", typescript: "TypeScript", tsx: "TypeScript",
  py: "Python", python: "Python", sh: "Terminal", bash: "Terminal", shell: "Terminal", zsh: "Terminal", console: "Terminal",
  json: "JSON", html: "HTML", xml: "XML", css: "CSS", sql: "SQL", yaml: "YAML", yml: "YAML", md: "Markdown", markdown: "Markdown",
  go: "Go", rust: "Rust", rs: "Rust", java: "Java", php: "PHP", ruby: "Ruby", rb: "Ruby", c: "C", cpp: "C++", csharp: "C#", cs: "C#",
  swift: "Swift", kotlin: "Kotlin", diff: "Diferenças", csv: "CSV", toml: "TOML", ini: "Configuração", dockerfile: "Dockerfile",
  txt: "Texto", text: "Texto",
};

export const nomeDaLinguagem = (id: string): string => NOMES[id.toLowerCase()] ?? (id || "Código");

const COMUNS =
  "async await break case catch class const continue def default do elif else enum export extends false finally for from func function if implements import in interface let new None null of package private public raise return self static struct super switch this throw True False true try type typeof undefined var void while with yield lambda pass not and or is".split(" ");
const DE_SQL =
  "select from where group by order having limit offset join left right inner outer on as insert into values update set delete create table alter drop and or not null is in like between distinct count sum avg min max desc asc union with".split(" ");
const DE_SHELL = "if then else elif fi for do done while case esac function export local echo cd sudo".split(" ");

export function realcar(codigo: string, linguagem: string): Trecho[] {
  const l = linguagem.toLowerCase();
  if (["", "txt", "text", "md", "markdown", "diff", "csv"].includes(l)) return [{ tipo: "normal", valor: codigo }];
  const hash = ["py", "python", "sh", "bash", "shell", "zsh", "console", "yaml", "yml", "toml", "ruby", "rb", "dockerfile", "ini"].includes(l);
  const sql = l === "sql";
  const reservadas = new Set(sql ? DE_SQL : ["sh", "bash", "shell", "zsh", "console"].includes(l) ? DE_SHELL : COMUNS);
  const comentario = hash ? "#[^\\n]*" : sql ? "--[^\\n]*" : ["html", "xml"].includes(l) ? "<!--[\\s\\S]*?-->" : "\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/";
  const regra = new RegExp(
    `(${comentario})|("(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`)|(\\b\\d+(?:[.,_]\\d+)*\\b)|([A-Za-z_][A-Za-z0-9_]*)`,
    "g",
  );
  const trechos: Trecho[] = [];
  let ate = 0;
  const somar = (tipo: TipoDeTrecho, valor: string) => {
    const ultimo = trechos.at(-1);
    if (ultimo?.tipo === tipo) ultimo.valor += valor;
    else trechos.push({ tipo, valor });
  };
  for (const achado of codigo.matchAll(regra)) {
    const [valor, com, texto, numero, palavra] = achado;
    if (achado.index > ate) somar("normal", codigo.slice(ate, achado.index));
    ate = achado.index + valor.length;
    if (com) somar("comentario", valor);
    else if (texto) somar("texto", valor);
    else if (numero) somar("numero", valor);
    else somar(reservadas.has(sql ? palavra.toLowerCase() : palavra) ? "reservada" : "normal", valor);
  }
  if (ate < codigo.length) somar("normal", codigo.slice(ate));
  return trechos;
}
