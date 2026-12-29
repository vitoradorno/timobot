// Monta o pacote do Timobot: o que vai para outra máquina e roda só com o Node, sem compilar nada lá.
//
//   node ferramentas/pacote.mjs [--saida <pasta>] [--destino <pasta>] [--interface <dist já compilada>]
//
// Sem `--saida`, monta numa pasta temporária e grava `timobot-<versão>.tgz` (e o `.sha256`) em `--destino`,
// que por padrão é `pacotes/`. Com `--saida`, deixa a pasta montada, pronta para `node servidor/index.js`.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { builtinModules } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAIZ = path.resolve(APP, "..");

/** O que pode sair daqui. Arquivo que não casa com nenhuma linha derruba o empacotamento. */
const SKILL_PRONTA = /^servidor\/habilidades\/prontas\/[a-z0-9-]+\/SKILL\.md$/;
export const PODE_ENTRAR = [
  SKILL_PRONTA,
  /^(servidor|compartilhado)\/[\w./-]+\.(js|py|css|json)$/,
  /^servidor\/computador\/caixa\/imagem\/(Navegador\.)?Dockerfile$/,
  /^dist\//,
  /^modelos\/[\w.-]+\.json$/,
  /^bin\/[\w./-]+\.mjs$/,
  /^node_modules\//,
  /^(package\.json|package-lock\.json|AVISOS-DE-TERCEIROS\.md|LEIAME\.md|LICENSE)$/,
];

/** Nem dentro do que pode: dado, chave, segredo e teste. */
export const NUNCA_ENTRA = [
  /(^|\/)\.(env|git|npmrc)/,
  /\.(db|db-wal|db-shm|sqlite|chave|pem|log)$/,
  /^(testes|web)\//,
  /^(servidor|compartilhado|bin|modelos)\/.*\.(test|spec)\./,
  /__pycache__|\.pyc$/,
];

/** Só de desenvolvimento: o `import` existe no código, mas nunca roda no pacote. */
const SO_EM_DESENVOLVIMENTO = new Set(["vite"]);
/** Lidos pelo caminho, e não por `import`: a fonte vai para dentro das páginas e da imagem do computador. */
const LIDOS_DO_DISCO = ["@fontsource-variable/geist", "@fontsource-variable/geist-mono"];

export function arquivosDe(pasta, base = pasta) {
  const lista = [];
  for (const entrada of fs.readdirSync(pasta, { withFileTypes: true })) {
    const caminho = path.join(pasta, entrada.name);
    if (entrada.isDirectory()) lista.push(...arquivosDe(caminho, base));
    else if (entrada.isFile()) lista.push(path.relative(base, caminho).split(path.sep).join("/"));
    else throw new Error(`O pacote não leva atalho nem arquivo especial: ${caminho}`);
  }
  return lista.sort();
}

export function conferirConteudo(arquivos) {
  const fora = arquivos.filter(
    (a) => NUNCA_ENTRA.some((r) => !a.startsWith("node_modules/") && !a.startsWith("dist/") && r.test(a)) || !PODE_ENTRAR.some((r) => r.test(a)),
  );
  if (fora.length) throw new Error(`Estes arquivos não podem ir no pacote:\n  ${fora.slice(0, 20).join("\n  ")}`);
}

function compilar(saida) {
  const config = path.join(APP, `.tsconfig.pacote-${process.pid}.json`);
  fs.writeFileSync(
    config,
    JSON.stringify({
      extends: "./tsconfig.json",
      compilerOptions: {
        noEmit: false,
        noEmitOnError: true,
        outDir: saida,
        rootDir: ".",
        allowImportingTsExtensions: false,
        rewriteRelativeImportExtensions: true,
        declaration: false,
        sourceMap: false,
      },
      include: ["servidor", "compartilhado"],
    }),
  );
  try {
    execFileSync(process.execPath, [path.join(APP, "node_modules/typescript/bin/tsc"), "-p", config], { cwd: APP, stdio: "inherit" });
  } finally {
    fs.rmSync(config, { force: true });
  }
}

/** O TypeScript troca `.ts` por `.js` nos `import`, mas não no endereço que abre um Worker. */
export function ajustarCaminhos(texto) {
  return texto
    .replace(/(new URL\(\s*["'])(\.\.?\/[^"']+)\.ts(["']\s*,\s*import\.meta\.url)/g, "$1$2.js$3")
    .replace(/((?:\bfrom|\bimport)\s*\(?\s*["'])(\.\.?\/[^"']+)\.ts(["'])/g, "$1$2.js$3");
}

function copiarArvore(de, para, leva) {
  for (const relativo of arquivosDe(de)) {
    if (!leva(relativo)) continue;
    const destino = path.join(para, relativo);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.copyFileSync(path.join(de, relativo), destino);
  }
}

/** Nomes de pacote que o código montado importa. */
function importados(saida) {
  const nomes = new Set(LIDOS_DO_DISCO);
  const internos = new Set([...builtinModules, ...builtinModules.map((m) => `node:${m}`), "node:sqlite", "node:test"]);
  const procura = /(?:^\s*(?:import|export)\s[^;]*?\bfrom\s*|^\s*import\s*|\bimport\(\s*|\brequire\(\s*)["']([^"'\s]+)["']/gm;
  for (const pasta of ["servidor", "compartilhado", "bin"]) {
    const raiz = path.join(saida, pasta);
    if (!fs.existsSync(raiz)) continue;
    for (const arquivo of arquivosDe(raiz).filter((a) => /\.m?js$/.test(a))) {
      // O que está dentro de `page.evaluate` e dos ativos do kit roda no navegador, não no Node.
      if (arquivo.startsWith("paginas/kit/")) continue;
      for (const [, alvo] of fs.readFileSync(path.join(raiz, arquivo), "utf8").matchAll(procura)) {
        if (alvo.startsWith(".") || alvo.startsWith("/") || internos.has(alvo) || alvo.startsWith("node:")) continue;
        const partes = alvo.split("/");
        const nome = alvo.startsWith("@") ? partes.slice(0, 2).join("/") : partes[0];
        if (/^(@[\w.-]+\/)?[\w.-]+$/.test(nome) && !SO_EM_DESENVOLVIMENTO.has(nome)) nomes.add(nome);
      }
    }
  }
  return [...nomes].sort();
}

/** A árvore de dependências exatamente como está travada aqui, só com o que os nomes pedidos precisam. */
export function fecharDependencias(trava, nomes, instalado = (chave) => fs.existsSync(path.join(APP, chave))) {
  const achar = (de, nome) => {
    let base = de;
    for (;;) {
      const chave = `${base ? `${base}/` : ""}node_modules/${nome}`;
      if (trava.packages[chave]) return chave;
      if (!base) return null;
      const corte = base.lastIndexOf("/node_modules/");
      base = corte < 0 ? "" : base.slice(0, corte);
    }
  };
  const vistos = new Set();
  const fila = nomes.map((nome) => ["", nome, false]);
  while (fila.length) {
    const [de, nome, opcional] = fila.pop();
    const chave = achar(de, nome);
    if (!chave || !instalado(chave)) {
      if (!opcional) throw new Error(`Falta instalar "${nome}" (pedido por ${de || "Timobot"}). Rode npm ci.`);
      continue;
    }
    if (vistos.has(chave)) continue;
    const dado = trava.packages[chave];
    // Peça compilada para uma máquina específica não serve na outra: o app trabalha sem as opcionais.
    if (opcional && (dado.os || dado.cpu || dado.hasInstallScript)) continue;
    vistos.add(chave);
    for (const n of Object.keys(dado.dependencies ?? {})) fila.push([chave, n, false]);
    for (const n of Object.keys(dado.optionalDependencies ?? {})) fila.push([chave, n, true]);
    for (const n of Object.keys(dado.peerDependencies ?? {})) fila.push([chave, n, Boolean(dado.peerDependenciesMeta?.[n]?.optional)]);
  }
  return [...vistos].sort();
}

/** Teste, mapa e tipo não servem para rodar. A licença de cada um fica. */
const PESO_MORTO = /(\.map|\.d\.[cm]?ts|\.tsbuildinfo)$|^(test|tests|__tests__|\.github|docs?|examples?)\//i;

function copiarModulos(saida, chaves) {
  for (const chave of chaves) {
    const origem = path.join(APP, chave);
    const andar = (relativo) => {
      for (const entrada of fs.readdirSync(path.join(origem, relativo), { withFileTypes: true })) {
        const aqui = relativo ? `${relativo}/${entrada.name}` : entrada.name;
        // Cada dependência aninhada tem a própria linha na trava.
        if (entrada.name === "node_modules" || entrada.name === ".bin") continue;
        if (entrada.isDirectory()) {
          if (!PESO_MORTO.test(`${aqui}/`)) andar(aqui);
          continue;
        }
        if (!entrada.isFile() || PESO_MORTO.test(aqui)) continue;
        if (/\.(node|so|dylib|dll|exe)$/.test(entrada.name)) throw new Error(`${chave} traz código compilado (${aqui}). O pacote só leva JavaScript.`);
        const destino = path.join(saida, chave, aqui);
        fs.mkdirSync(path.dirname(destino), { recursive: true });
        fs.copyFileSync(path.join(origem, aqui), destino);
      }
    };
    andar("");
  }
}

function avisos(chaves) {
  const linhas = [
    fs.readFileSync(path.join(APP, "AVISOS-DE-TERCEIROS.md"), "utf8").trimEnd(),
    "",
    "## Programas que vão junto",
    "",
    "Cada um com a própria licença. O texto completo está na pasta de cada um, em `node_modules/`.",
    "",
    "| Pacote | Versão | Licença |",
    "|---|---|---|",
  ];
  const vistos = new Set();
  for (const chave of chaves) {
    const dado = JSON.parse(fs.readFileSync(path.join(APP, chave, "package.json"), "utf8"));
    const linha = `| ${dado.name} | ${dado.version} | ${typeof dado.license === "string" ? dado.license : (dado.license?.type ?? "ver a pasta")} |`;
    if (!vistos.has(linha)) linhas.push(linha);
    vistos.add(linha);
  }
  return `${linhas.join("\n")}\n`;
}

export function conferenciaDe(pasta) {
  return arquivosDe(pasta)
    .filter((a) => a !== "conferencia.sha256")
    .map((a) => `${createHash("sha256").update(fs.readFileSync(path.join(pasta, a))).digest("hex")}  ${a}`)
    .join("\n")
    .concat("\n");
}

export function montar(saida, { interfacePronta } = {}) {
  fs.rmSync(saida, { recursive: true, force: true });
  fs.mkdirSync(saida, { recursive: true });
  const pacote = JSON.parse(fs.readFileSync(path.join(APP, "package.json"), "utf8"));

  console.log("Compilando o servidor");
  compilar(saida);
  for (const pasta of ["servidor", "compartilhado"]) {
    copiarArvore(path.join(APP, pasta), path.join(saida, pasta), (a) => SKILL_PRONTA.test(`${pasta}/${a}`) || (!/\.(tsx?|md|pyc)$/.test(a) && !a.includes("__pycache__")));
  }
  copiarArvore(path.join(APP, "modelos"), path.join(saida, "modelos"), (a) => a.endsWith(".json"));
  if (fs.existsSync(path.join(APP, "bin"))) copiarArvore(path.join(APP, "bin"), path.join(saida, "bin"), (a) => a.endsWith(".mjs"));
  for (const arquivo of ["servidor", "compartilhado", "bin"].filter((p) => fs.existsSync(path.join(saida, p))).flatMap((p) => arquivosDe(path.join(saida, p)).map((a) => path.join(saida, p, a)))) {
    if (!/\.m?js$/.test(arquivo)) continue;
    const antes = fs.readFileSync(arquivo, "utf8");
    const depois = ajustarCaminhos(antes);
    if (depois !== antes) fs.writeFileSync(arquivo, depois);
  }

  if (interfacePronta) {
    copiarArvore(path.resolve(interfacePronta), path.join(saida, "dist"), () => true);
  } else {
    console.log("Compilando a interface");
    execFileSync(process.execPath, [path.join(APP, "node_modules/vite/bin/vite.js"), "build", "--outDir", path.join(saida, "dist"), "--logLevel", "warn"], {
      cwd: APP,
      stdio: "inherit",
    });
  }
  if (!fs.existsSync(path.join(saida, "dist/index.html"))) throw new Error("A interface não foi compilada.");

  console.log("Juntando as dependências");
  const trava = JSON.parse(fs.readFileSync(path.join(APP, "package-lock.json"), "utf8"));
  const diretos = importados(saida);
  const chaves = fecharDependencias(trava, diretos);
  copiarModulos(saida, chaves);
  const dependencies = Object.fromEntries(diretos.map((n) => [n, trava.packages[`node_modules/${n}`].version]));
  // De onde as próximas versões vêm. Só quem publica sabe: o nome do repositório não fica escrito no código.
  const repositorio = process.env.TIMOBOT_REPOSITORIO?.trim();
  const manifesto = { name: pacote.name, version: pacote.version, license: pacote.license, private: true, type: "module", engines: pacote.engines, dependencies, ...(repositorio ? { repositorio } : {}) };
  fs.writeFileSync(path.join(saida, "package.json"), `${JSON.stringify(manifesto, null, 2)}\n`);
  const travaDoPacote = {
    name: pacote.name,
    version: pacote.version,
    lockfileVersion: trava.lockfileVersion,
    requires: true,
    packages: { "": manifesto, ...Object.fromEntries(chaves.map((c) => [c, trava.packages[c]])) },
  };
  fs.writeFileSync(path.join(saida, "package-lock.json"), `${JSON.stringify(travaDoPacote, null, 2)}\n`);
  fs.writeFileSync(path.join(saida, "AVISOS-DE-TERCEIROS.md"), avisos(chaves));
  fs.copyFileSync(path.join(RAIZ, "LICENSE"), path.join(saida, "LICENSE"));
  const leiame = path.join(RAIZ, "instalar/LEIAME.md");
  if (fs.existsSync(leiame)) fs.copyFileSync(leiame, path.join(saida, "LEIAME.md"));

  conferirConteudo(arquivosDe(saida));
  fs.writeFileSync(path.join(saida, "conferencia.sha256"), conferenciaDe(saida));
  return { versao: pacote.version };
}

export function empacotar(destino, opcoes = {}) {
  const trabalho = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-pacote-"));
  try {
    const versao = JSON.parse(fs.readFileSync(path.join(APP, "package.json"), "utf8")).version;
    const nome = `timobot-${versao}`;
    montar(path.join(trabalho, nome), opcoes);
    fs.mkdirSync(destino, { recursive: true });
    const tgz = path.join(path.resolve(destino), `${nome}.tgz`);
    execFileSync("tar", ["-czf", tgz, "-C", trabalho, nome], { stdio: "inherit", env: { ...process.env, COPYFILE_DISABLE: "1" } });
    const soma = createHash("sha256").update(fs.readFileSync(tgz)).digest("hex");
    fs.writeFileSync(`${tgz}.sha256`, `${soma}  ${nome}.tgz\n`);
    return { tgz, soma, versao };
  } finally {
    fs.rmSync(trabalho, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const valor = (nome) => (args.includes(nome) ? args[args.indexOf(nome) + 1] : undefined);
  const opcoes = { interfacePronta: valor("--interface") };
  try {
    if (valor("--saida")) {
      const saida = path.resolve(valor("--saida"));
      if (saida === APP || APP.startsWith(saida + path.sep) || saida === os.homedir()) throw new Error("Escolha outra pasta: esta seria apagada.");
      montar(saida, opcoes);
      console.log(`Pasta pronta em ${saida}`);
    } else {
      const { tgz, soma } = empacotar(valor("--destino") ?? path.join(APP, "pacotes"), opcoes);
      console.log(`Pacote pronto: ${tgz}\nSHA-256: ${soma}`);
    }
  } catch (erro) {
    console.error(erro.message);
    process.exit(1);
  }
}
