import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { lugaresDoChrome } from "../servidor/computador/achar-chrome.ts";
import { completarPath, lerAtalhoDoWindows, programa } from "../servidor/motores/programa.ts";

test("o atalho .cmd do Windows entrega o que ele abre, sem passar pelo terminal", () => {
  const existe = (alvo: string) => !alvo.includes("sumiu");
  const npm = `@ECHO off\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n)\r\n"%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n`;
  assert.deepEqual(lerAtalhoDoWindows(npm, "/npm", existe), {
    comando: process.execPath,
    antes: [path.join("/npm", "node_modules", "@openai", "codex", "bin", "codex.js")],
  });
  const exe = `@"%~dp0\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe" %*\r\n`;
  assert.deepEqual(lerAtalhoDoWindows(exe, "/npm", existe), {
    comando: path.join("/npm", "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"),
    antes: [],
  });
  assert.equal(lerAtalhoDoWindows(`"%dp0%\\sumiu.js" %*`, "/npm", existe), null);
});

test("fora do Windows o comando sai como entrou", { skip: process.platform === "win32" }, () => {
  assert.deepEqual(programa("claude", ["-p", "a b"]), ["claude", ["-p", "a b"]]);
});

test("o PATH ganha no fim só as pastas que existem e faltavam", () => {
  const casa = os.homedir();
  const env: NodeJS.ProcessEnv = { PATH: ["/primeiro", path.join(casa, ".local", "bin")].join(path.delimiter) };
  completarPath(env, () => false);
  assert.equal(env.PATH, ["/primeiro", path.join(casa, ".local", "bin")].join(path.delimiter));
  completarPath(env, () => true);
  const pastas = env.PATH!.split(path.delimiter);
  assert.equal(pastas[0], "/primeiro");
  assert.equal(pastas.filter((p) => p === path.join(casa, ".local", "bin")).length, 1);
  assert.ok(process.platform === "win32" || pastas.includes("/opt/homebrew/bin"));
});

test("o Chrome é procurado no lugar de cada sistema, e no Windows o Edge serve", () => {
  const windows = lugaresDoChrome("win32", { ProgramFiles: "C:\\Program Files", LOCALAPPDATA: "C:\\Users\\ana\\AppData\\Local" }, "C:\\Users\\ana");
  assert.equal(windows[0], "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");
  assert.ok(windows.includes("C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"));
  assert.ok(lugaresDoChrome("darwin", {}, "/Users/ana").includes("/Users/ana/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"));
  assert.ok(lugaresDoChrome("linux", {}, "/home/ana").every((c) => c.startsWith("/")));
});

test("nenhum programa é aberto sem esconder a janela preta do Windows", () => {
  const raiz = path.resolve(import.meta.dirname, "../servidor");
  const soLinux = new Set(["computador/caixa/docker.ts:sg", "computador/caixa/docker.ts:id"]);
  for (const nome of fs.readdirSync(raiz, { recursive: true }) as string[]) {
    if (!nome.endsWith(".ts")) continue;
    const texto = fs.readFileSync(path.join(raiz, nome), "utf8");
    for (const m of texto.matchAll(/(?<![\w.])(?:spawn|spawnSync|execFile|execFileSync)\(\s*("?[\w.]+)/g)) {
      const chave = `${nome.split(path.sep).join("/")}:${m[1].replace('"', "")}`;
      if (soLinux.has(chave)) continue;
      assert.match(texto.slice(m.index, m.index + 700), /windowsHide: true/, chave);
    }
  }
});
