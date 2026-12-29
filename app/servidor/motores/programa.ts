// Adaptado de OpenMausBot (Apache-2.0): server/env-path.ts, como achar um programa no Windows e o que um atalho .cmd do npm chama.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/*
 * No Linux e no Mac o sistema acha o programa e entende o `#!` sozinho. No Windows não: o Node só abre `.exe`, e o
 * `.cmd` que o npm cria pediria um terminal no meio, que estraga o texto dos argumentos. Por isso o atalho é lido e
 * quem abre é o que ele chama.
 */

const noWindows = process.platform === "win32";
const EXTENSOES = [".exe", ".com", ".cmd", ".bat"];

function ehArquivo(caminho: string): boolean {
  try {
    return fs.statSync(caminho).isFile();
  } catch {
    return false;
  }
}

function acharNoWindows(nome: string, caminhos: string): string | null {
  // O npm deixa `claude` (para o Git Bash) e `claude.cmd` lado a lado: sem extensão não abre no Windows.
  const conferir = (base: string) =>
    (path.extname(base) ? [base, ...EXTENSOES.map((e) => base + e)] : EXTENSOES.map((e) => base + e)).find(ehArquivo) ?? null;
  if (/[\\/]/.test(nome)) return conferir(nome);
  for (const pasta of caminhos.split(path.delimiter)) {
    const achado = pasta && conferir(path.join(pasta, nome));
    if (achado) return achado;
  }
  return null;
}

/** O que um atalho `.cmd` do npm ou do pnpm abre: eles escrevem o alvo como `"%dp0%\..."` ou `"%~dp0\..."`. */
export function lerAtalhoDoWindows(texto: string, pasta: string, existe = ehArquivo): { comando: string; antes: string[] } | null {
  const alvos = [...texto.matchAll(/"%~?dp0%?\\?([^"]+)"/g)]
    .map((m) => path.join(pasta, ...m[1].split(/[\\/]/)))
    .filter((alvo) => existe(alvo) && path.basename(alvo).toLowerCase() !== "node.exe");
  const script = alvos.find((alvo) => /\.[cm]?js$/i.test(alvo));
  if (script) return { comando: process.execPath, antes: [script] };
  const exe = alvos.find((alvo) => /\.exe$/i.test(alvo));
  return exe ? { comando: exe, antes: [] } : null;
}

/** Comando e argumentos prontos para `spawn`. Só muda alguma coisa no Windows. */
export function programa(nome: string, args: readonly string[], env: NodeJS.ProcessEnv = process.env): [string, string[]] {
  if (!noWindows) return [nome, [...args]];
  const achado = /\.[cm]?js$/i.test(nome) && ehArquivo(nome) ? nome : acharNoWindows(nome, env.PATH ?? env.Path ?? process.env.PATH ?? "");
  if (!achado) return [nome, [...args]];
  if (/\.[cm]?js$/i.test(achado)) return [process.execPath, [achado, ...args]];
  if (!/\.(cmd|bat)$/i.test(achado)) return [achado, [...args]];
  const alvo = lerAtalhoDoWindows(fs.readFileSync(achado, "utf8"), path.dirname(achado));
  return alvo ? [alvo.comando, [...alvo.antes, ...args]] : [achado, [...args]];
}

/**
 * Quem abre o Timobot por um ícone recebe um `PATH` curto, sem as pastas onde os programas de IA costumam ficar.
 * Só acrescenta no fim o que existe e ainda não está lá.
 */
export function completarPath(env: NodeJS.ProcessEnv = process.env, existe: (pasta: string) => boolean = fs.existsSync): void {
  const casa = os.homedir();
  const conhecidas = noWindows
    ? [
        path.join(casa, ".local", "bin"),
        env.APPDATA && path.join(env.APPDATA, "npm"),
        env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Programs", "Antigravity", "bin"),
        env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links"),
        env.ProgramFiles && path.join(env.ProgramFiles, "nodejs"),
        env.ProgramFiles && path.join(env.ProgramFiles, "Docker", "Docker", "resources", "bin"),
      ]
    : [path.join(casa, ".local/bin"), path.join(casa, ".npm-global/bin"), "/opt/homebrew/bin", "/usr/local/bin", path.join(casa, ".docker/bin")];
  const atuais = (env.PATH ?? "").split(path.delimiter).filter(Boolean);
  const novas = conhecidas.filter((p): p is string => Boolean(p) && !atuais.includes(p as string) && existe(p as string));
  if (novas.length) env.PATH = [...atuais, ...novas].join(path.delimiter);
}
