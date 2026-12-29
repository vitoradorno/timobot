// Mede quanto do código do Timobot coincide, palavra por palavra, com o de outros projetos.
//
//   node ferramentas/procedencia.mjs <pasta com os clones> [saida.json]
//
// Cada subpasta é um projeto. O código daqui vira uma lista de trechos de 30 símbolos seguidos (sem comentário nem
// espaço); depois os clones são lidos arquivo por arquivo e cada trecho igual marca as linhas daqui. Não enxerga
// tradução de uma linguagem para outra nem ideia reaproveitada: isso está contado no cabeçalho de cada arquivo.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TAMANHO = 30;
const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const NOSSAS = ["servidor", "compartilhado", "web/src", "public/sw.js", "testes", "ferramentas", "bin"];
const CODIGO = /\.(ts|tsx|js|mjs|cjs|jsx|py|css|sh|rs|go)$/;
const FORA = /^(node_modules|dist|build|out|target|vendor|\.git|\.next|coverage)$/;
const LIMITE = 1_500_000;

const [clones, saida] = process.argv.slice(2);
if (!clones) {
  console.error("Diga a pasta onde estão os clones: node ferramentas/procedencia.mjs <pasta> [saida.json]");
  process.exit(1);
}

function* arquivos(alvo) {
  let st;
  try {
    st = statSync(alvo);
  } catch {
    return;
  }
  if (st.isFile()) {
    if (CODIGO.test(alvo) && st.size < LIMITE) yield alvo;
    return;
  }
  for (const item of readdirSync(alvo, { withFileTypes: true })) {
    if (item.isSymbolicLink() || FORA.test(item.name)) continue;
    yield* arquivos(path.join(alvo, item.name));
  }
}

const SIMBOLO =
  /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`|[\p{L}_$][\p{L}\p{N}_$]*|\d[\w.]*|\n|[^\s]/gu;
const SIMBOLO_PY = /#[^\n]*|"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|[\p{L}_][\p{L}\p{N}_]*|\d[\w.]*|\n|[^\s]/gu;

function resumir(texto) {
  let a = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) a = Math.imul(a ^ texto.charCodeAt(i), 0x01000193);
  return a >>> 0;
}

/** Devolve os símbolos como números e a linha de cada um. */
function ler(arquivo) {
  const texto = readFileSync(arquivo, "utf8");
  const python = /\.(py|sh)$/.test(arquivo);
  const codigos = [], linhas = [];
  let linha = 1;
  for (const [s] of texto.matchAll(python ? SIMBOLO_PY : SIMBOLO)) {
    if (s === "\n") {
      linha++;
      continue;
    }
    const comentario = python ? s[0] === "#" || s.startsWith('"""') || s.startsWith("'''") : s.startsWith("//") || s.startsWith("/*");
    if (!comentario) {
      codigos.push(resumir(s));
      linhas.push(linha);
    }
    if (s.length > 1) for (let i = s.indexOf("\n"); i >= 0; i = s.indexOf("\n", i + 1)) linha++;
  }
  return { codigos, linhas, total: texto.split("\n").length };
}

const B1 = 0x01000193, B2 = 0x5bd1e995;
let P1 = 1, P2 = 1;
for (let i = 0; i < TAMANHO; i++) {
  P1 = Math.imul(P1, B1);
  P2 = Math.imul(P2, B2);
}

/** Chama `fn(inicio, resumo1, resumo2)` para cada trecho de TAMANHO símbolos. */
function trechos(codigos, fn) {
  let h1 = 0, h2 = 0;
  for (let i = 0; i < codigos.length; i++) {
    h1 = (Math.imul(h1, B1) + codigos[i]) | 0;
    h2 = (Math.imul(h2, B2) + (codigos[i] ^ 0x9e3779b9)) | 0;
    if (i >= TAMANHO) {
      h1 = (h1 - Math.imul(codigos[i - TAMANHO], P1)) | 0;
      h2 = (h2 - Math.imul(codigos[i - TAMANHO] ^ 0x9e3779b9, P2)) | 0;
    }
    if (i >= TAMANHO - 1) fn(i - TAMANHO + 1, h1, h2);
  }
}

const nossos = NOSSAS.flatMap((p) => [...arquivos(path.join(RAIZ, p))]).map((arquivo) => ({
  arquivo: path.relative(RAIZ, arquivo),
  ...ler(arquivo),
}));
/** resumo1 → lista de [resumo2, arquivo, início] */
const indice = new Map();
nossos.forEach((n, i) => {
  trechos(n.codigos, (inicio, h1, h2) => {
    const lista = indice.get(h1);
    if (lista) lista.push(h2, i, inicio);
    else indice.set(h1, [h2, i, inicio]);
  });
});
const totalNosso = nossos.reduce((s, n) => s + n.total, 0);
console.log(`Timobot: ${nossos.length} arquivos, ${totalNosso} linhas, ${indice.size} trechos.`);

const relatorio = [];
for (const projeto of readdirSync(clones, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
  const marcas = nossos.map((n) => new Uint8Array(n.codigos.length));
  const origem = new Map();
  let lidos = 0, linhasDeles = 0;
  for (const arquivo of arquivos(path.join(clones, projeto))) {
    let deles;
    try {
      deles = ler(arquivo);
    } catch {
      continue;
    }
    lidos++;
    linhasDeles += deles.total;
    trechos(deles.codigos, (inicio, h1, h2) => {
      const lista = indice.get(h1);
      if (!lista) return;
      for (let k = 0; k < lista.length; k += 3) {
        if (lista[k] !== h2) continue;
        const i = lista[k + 1], de = lista[k + 2];
        const chave = i + ":" + nossos[i].linhas[de];
        if (!origem.has(chave)) origem.set(chave, `${path.relative(clones, arquivo)}:${deles.linhas[inicio]}`);
        marcas[i].fill(1, de, de + TAMANHO);
      }
    });
  }
  const achados = [];
  marcas.forEach((m, i) => {
    const n = nossos[i], linhas = new Set();
    m.forEach((v, k) => v && linhas.add(n.linhas[k]));
    if (!linhas.size) return;
    const ordenadas = [...linhas].sort((a, b) => a - b), faixas = [];
    for (const l of ordenadas) {
      const f = faixas.at(-1);
      if (f && l - f[1] <= 2) f[1] = l;
      else faixas.push([l, l]);
    }
    achados.push({
      arquivo: n.arquivo, linhas: linhas.size, de: n.total,
      faixas: faixas.map(([a, b]) => ({ linhas: `${a}-${b}`, origem: origem.get(i + ":" + a) ?? null })),
    });
  });
  achados.sort((a, b) => b.linhas - a.linhas);
  const linhas = achados.reduce((s, a) => s + a.linhas, 0);
  relatorio.push({ projeto, arquivosLidos: lidos, linhasLidas: linhasDeles, linhasIguais: linhas, achados });
  console.log(`\n${projeto}: ${lidos} arquivos, ${linhasDeles} linhas lidas. Iguais às nossas: ${linhas} (${((100 * linhas) / totalNosso).toFixed(2)}%)`);
  for (const a of achados.slice(0, 25)) {
    console.log(`  ${String(a.linhas).padStart(4)} de ${a.de}  ${a.arquivo}`);
    for (const f of a.faixas.slice(0, 4)) console.log(`         ${f.linhas}  ${f.origem ?? ""}`);
  }
}
if (saida) writeFileSync(saida, JSON.stringify({ linhasDoTimobot: totalNosso, arquivos: nossos.length, relatorio }, null, 1));
