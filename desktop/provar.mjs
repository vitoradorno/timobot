// Abre o programa em modo de prova e confere o resultado.
//   node provar.mjs [--fotos <pasta>] [--codigo-fonte]
// Usa o pacote pronto em dist/ quando existe; senão, `electron .`.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const pasta = path.resolve(args.includes("--fotos") ? args[args.indexOf("--fotos") + 1] : path.join(AQUI, "dist/prova"));

function pacotePronto() {
  const dist = path.join(AQUI, "dist");
  if (args.includes("--codigo-fonte") || !fs.existsSync(dist)) return null;
  const arm = process.arch === "arm64" ? "-arm64" : "";
  const candidato = {
    win32: path.join(dist, `win${arm}-unpacked`, "Timobot.exe"),
    darwin: path.join(dist, `mac${arm}`, "Timobot.app/Contents/MacOS/Timobot"),
    linux: path.join(dist, `linux${arm}-unpacked`, "timobot"),
  }[process.platform];
  return fs.existsSync(candidato) ? candidato : null;
}

fs.mkdirSync(pasta, { recursive: true });
// Dados e perfil descartáveis: a prova nunca encosta no Timobot de quem roda.
const temporaria = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-prova-"));
let programa = pacotePronto();
const parametros = [];
if (!programa) {
  programa = createRequire(import.meta.url)("electron");
  parametros.push(AQUI);
}
// Nas máquinas de montagem o Linux não deixa criar a caixa de areia do Chrome. Vale só para a prova.
if (process.platform === "linux") parametros.push("--no-sandbox", "--disable-gpu");
if (process.platform === "linux" && !process.env.DISPLAY) {
  parametros.unshift("-a", "-s", "-screen 0 1600x1000x24", programa);
  programa = "xvfb-run";
}
const env = { ...process.env, TIMOBOT_PROVA: temporaria, TIMOBOT_DADOS: path.join(temporaria, "dados") };
delete env.ELECTRON_RUN_AS_NODE;
console.log(`Provando ${pacotePronto() ? "o pacote pronto" : "o código-fonte"}`);
const feito = spawnSync(programa, parametros, { env, stdio: "inherit", timeout: 360_000 });
for (const nome of fs.readdirSync(temporaria).filter((n) => /\.(png|json|log)$/.test(n))) fs.copyFileSync(path.join(temporaria, nome), path.join(pasta, nome));
try { fs.rmSync(temporaria, { recursive: true, force: true, maxRetries: 5 }); } catch { /* o Windows segura arquivo por um instante */ }
let relato;
try { relato = JSON.parse(fs.readFileSync(path.join(pasta, "prova.json"), "utf8")); } catch { relato = null; }
if (feito.status !== 0 || !relato?.ok) {
  console.error(`A prova falhou: ${relato?.erro ?? feito.error?.message ?? `o programa saiu com ${feito.status ?? feito.signal}`}`);
  process.exit(1);
}
console.log(`Prova certa. Fotos em ${pasta}`);
