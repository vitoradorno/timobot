// Junta o que vai dentro do programa: ícones, primeira tela, servidor e o Node oficial.
//   node preparar.mjs [--plataforma win32|darwin|linux] [--arquitetura x64|arm64] [--sem-servidor]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gerarIcones } from "./icones.mjs";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(AQUI, "../app");
const RECURSOS = path.join(AQUI, "recursos");
const NODE = "22.24.0";
const args = process.argv.slice(2);
const valor = (nome, padrao) => (args.includes(nome) ? args[args.indexOf(nome) + 1] : padrao);
const plataforma = valor("--plataforma", process.platform);
const arquitetura = valor("--arquitetura", process.arch);

async function tela() {
  const modulo = (p) => import(pathToFileURL(path.join(APP, "node_modules", p)).href);
  const { build } = await modulo("vite/dist/node/index.js");
  const react = (await modulo("@vitejs/plugin-react/dist/index.js")).default;
  const daqui = (p) => path.join(APP, "node_modules", p);
  await build({
    configFile: false, logLevel: "warn", base: "./", root: path.join(AQUI, "tela"), publicDir: false, plugins: [react()],
    resolve: { alias: { "@": path.join(APP, "web/src"), "@comum": path.join(APP, "compartilhado"), react: daqui("react"), "react-dom": daqui("react-dom"), "@fontsource-variable/geist": daqui("@fontsource-variable/geist") } },
    build: { outDir: path.join(RECURSOS, "tela"), emptyOutDir: true, modulePreload: { polyfill: false } },
  });
}

async function nodeOficial() {
  const sistema = plataforma === "win32" ? "win" : plataforma;
  const base = `node-v${NODE}-${sistema}-${arquitetura}`;
  const nome = `${base}.${sistema === "win" ? "zip" : "tar.gz"}`;
  const esperado = fs.readFileSync(path.join(AQUI, "node.sha256"), "utf8").split(/\r?\n/).find((l) => l.endsWith(` ${nome}`))?.split(" ")[0];
  if (!esperado) throw new Error(`Não há conferência gravada para ${nome} em node.sha256.`);
  const entrada = path.join(AQUI, "entrada");
  const arquivo = path.join(entrada, nome);
  const soma = () => createHash("sha256").update(fs.readFileSync(arquivo)).digest("hex");
  fs.mkdirSync(entrada, { recursive: true });
  if (!fs.existsSync(arquivo) || soma() !== esperado) {
    console.log(`Baixando ${nome}`);
    const resposta = await fetch(`https://nodejs.org/dist/v${NODE}/${nome}`);
    if (!resposta.ok) throw new Error(`O download do Node falhou (${resposta.status}).`);
    fs.writeFileSync(arquivo, Buffer.from(await resposta.arrayBuffer()));
    if (soma() !== esperado) throw new Error(`O ${nome} baixado não bate com a conferência. Nada foi usado.`);
  }
  const aberto = path.join(entrada, base);
  fs.rmSync(aberto, { recursive: true, force: true });
  // No Windows o tar do sistema (bsdtar) abre zip; o do Git no PATH não abre.
  const tar = process.platform === "win32" ? path.join(process.env.SystemRoot, "System32/tar.exe") : "tar";
  if (sistema === "win" && process.platform !== "win32") execFileSync("unzip", ["-q", arquivo, "-d", entrada]);
  else execFileSync(tar, ["-xf", arquivo, "-C", entrada]);
  const binario = sistema === "win" ? "node.exe" : "bin/node";
  const destino = path.join(RECURSOS, "node");
  fs.rmSync(destino, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(path.join(destino, binario)), { recursive: true });
  fs.copyFileSync(path.join(aberto, binario), path.join(destino, binario));
  fs.chmodSync(path.join(destino, binario), 0o755);
  fs.copyFileSync(path.join(aberto, "LICENSE"), path.join(destino, "LICENSE"));
  fs.rmSync(aberto, { recursive: true, force: true });
}

gerarIcones(path.join(RECURSOS, "icones"));
await tela();
if (!args.includes("--sem-servidor")) {
  execFileSync(process.execPath, [path.join(APP, "ferramentas/pacote.mjs"), "--saida", path.join(RECURSOS, "servidor")], { stdio: "inherit" });
}
await nodeOficial();
console.log(`Pronto para montar: ${plataforma} ${arquitetura}`);
