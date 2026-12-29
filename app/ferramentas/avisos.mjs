// Escreve AVISOS-DE-TERCEIROS.md a partir da primeira linha dos arquivos adaptados de outros projetos.
//
//   node ferramentas/avisos.mjs            grava o arquivo
//   node ferramentas/avisos.mjs --conferir só diz se o que está gravado bate com o código
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DESTINO = path.join(APP, "AVISOS-DE-TERCEIROS.md");
const PASTAS = ["servidor", "compartilhado", "web/src", "testes", "ferramentas", "bin", "public"];
const CODIGO = /\.(ts|tsx|js|mjs|jsx|css|py|sh)$/;

/** De onde pode vir código, com o dono e a licença. Projeto fora daqui não pode aparecer num cabeçalho. */
export const PROJETOS = [
  {
    nome: "OpenMausBot", licenca: "Apache-2.0", endereco: "https://github.com/milind-soni/OpenMausBot",
    dono: "Copyright 2026 Supamaus Software Private Limited and OpenMausBot contributors",
    nota: "A parte do Antigravity do OpenMausBot adapta, por sua vez, o T3 Code (MIT, Copyright 2026 T3 Tools Inc.). A camada de texto do visor de PDF vem do pdf.js (Apache-2.0, Copyright Mozilla Foundation).",
  },
  { nome: "Rakazo", licenca: "Apache-2.0", endereco: "https://github.com/elie222/rakazo", dono: "Copyright 2026 Rakazo contributors" },
  { nome: "Hermes Agent", licenca: "MIT", endereco: "https://github.com/NousResearch/hermes-agent", dono: "Copyright (c) 2025 Nous Research" },
  { nome: "OpenBot", licenca: "MIT", endereco: "https://github.com/CopilotKit/OpenBot", dono: "Copyright (c) 2026 CopilotKit" },
];
const ESTUDADOS = [
  ["agentes.chat", "AGPL-3.0", "https://github.com/agentes-chat/agentes-chat"],
  ["DougBot", "AGPL-3.0", "https://github.com/DougBotAPP/DougBot"],
  ["DuskBot", "PolyForm Noncommercial 1.0.0", "https://github.com/DuskBotAI/duskbot"],
  ["openbot (openbot-hub)", "PolyForm Noncommercial 1.0.0", "https://github.com/openbot-hub/openbot"],
];
const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

function* arquivos(pasta) {
  if (!fs.existsSync(pasta)) return;
  for (const e of fs.readdirSync(pasta, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const c = path.join(pasta, e.name);
    if (e.isDirectory()) yield* arquivos(c);
    else if (CODIGO.test(e.name)) yield c;
  }
}

/** Primeira linha de cada arquivo adaptado, por projeto de origem. */
export function adaptados(raiz = APP) {
  const achados = [];
  for (const pasta of PASTAS) {
    for (const arquivo of arquivos(path.join(raiz, pasta))) {
      const relativo = path.relative(raiz, arquivo).split(path.sep).join("/");
      if (relativo === "ferramentas/avisos.mjs") continue;
      const linha = fs.readFileSync(arquivo, "utf8").split("\n", 3).find((l) => /adaptad[ao]s?\b.*\((MIT|Apache)/i.test(l));
      if (!linha) continue;
      const limpa = linha.replace(/^\s*(\/\/|\/\*+|#)\s*/, "").replace(/\s*\*\/\s*$/, "").trim();
      const origem = PROJETOS.filter((p) => limpa.includes(p.nome));
      if (!origem.length) throw new Error(`${relativo}: o cabeçalho cita um projeto que não está em ferramentas/avisos.mjs`);
      achados.push({ arquivo: relativo, texto: limpa, projetos: origem.map((p) => p.nome) });
    }
  }
  return achados;
}

export function escrever(raiz = APP) {
  const lista = adaptados(raiz);
  const linhas = [
    "# Avisos de terceiros", "",
    "O Timobot é um programa próprio que aproveita trechos de projetos abertos e usa bibliotecas de código aberto. Aqui está o que veio de fora, de quem é e com que licença. Este arquivo é gerado por `node ferramentas/avisos.mjs` a partir da primeira linha de cada arquivo adaptado.", "",
    "## Código adaptado", "",
  ];
  for (const p of PROJETOS) {
    const dele = lista.filter((a) => a.projetos.includes(p.nome));
    if (!dele.length) continue;
    linhas.push(`### ${p.nome}`, "", `${p.dono}. Licença ${p.licenca}. ${p.endereco}`, "");
    if (p.nota) linhas.push(p.nota, "");
    linhas.push("Os arquivos abaixo foram modificados em relação ao original:", "");
    for (const a of dele) linhas.push(`- \`${a.arquivo}\`: ${a.texto}`);
    linhas.push("");
  }
  linhas.push("## Projetos estudados, sem código aproveitado", "",
    "Serviram para entender o comportamento esperado de um produto assim. Nada foi copiado deles.", "",
    ...ESTUDADOS.map(([n, l, e]) => `- ${n}, licença ${l}: ${e}`), "",
    "Grok Bot e Muse são produtos fechados: só foram observados em uso. Nomes, marcas, desenhos e textos deles não estão aqui.", "",
    "## Fontes", "",
    "Geist e Geist Mono, Copyright 2024 The Geist Project Authors, licença SIL Open Font License 1.1 (texto em `node_modules/@fontsource-variable/geist/LICENSE`).", "",
    "## Bibliotecas da interface", "",
    "A lista completa do que vai dentro da interface compilada, com o texto de cada licença, sai junto com ela em `dist/licencas.md`. Entre elas estão React, Radix, Lucide, Zustand, react-markdown, xterm.js e noVNC. O noVNC é MPL 2.0 e está sem mudança: o código-fonte é o do pacote `@novnc/novnc` do npm.", "",
    "## Textos das licenças", "", "### MIT", "", ...PROJETOS.filter((p) => p.licenca === "MIT" && lista.some((a) => a.projetos.includes(p.nome))).map((p) => `${p.dono}  `),
    "Copyright (c) 2026 T3 Tools Inc.", "", MIT, "", "### Apache-2.0", "", "```text",
    fs.readFileSync(path.join(raiz, "node_modules/playwright-core/LICENSE"), "utf8").replace(/\n\s*APPENDIX:[\s\S]*$/, "").trim(), "```", "");
  return linhas.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const texto = escrever();
  if (process.argv.includes("--conferir")) {
    const igual = fs.existsSync(DESTINO) && fs.readFileSync(DESTINO, "utf8") === texto;
    console.log(igual ? "Os avisos batem com o código." : "Os avisos estão atrasados. Rode: node ferramentas/avisos.mjs");
    process.exit(igual ? 0 : 1);
  }
  fs.writeFileSync(DESTINO, texto);
  console.log(`Gravado em ${DESTINO}`);
}
