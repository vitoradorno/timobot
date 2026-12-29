import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const noWindows = process.platform === "win32";

/** Deixa em `pasta` um programa que roda o roteiro `.mjs`: no Windows, com o mesmo `.cmd` que o npm cria. Devolve o caminho. */
export function programaDeMentira(pasta: string, nome: string, roteiro: string): string {
  const caminho = path.join(pasta, nome);
  if (!noWindows) {
    fs.writeFileSync(caminho, `#!/bin/sh\nexec "${process.execPath}" "${roteiro}" "$@"\n`, { mode: 0o755 });
    return caminho;
  }
  fs.writeFileSync(`${caminho}.mjs`, `import ${JSON.stringify(pathToFileURL(roteiro).href)};\n`);
  fs.writeFileSync(`${caminho}.cmd`, `@ECHO off\r\n"%_prog%"  "%dp0%\\${nome}.mjs" %*\r\n`);
  return `${caminho}.cmd`;
}

/** Permissão do arquivo. No Windows quem separa as pessoas é a pasta do usuário, então não há o que conferir. */
export function conferirPermissao(arquivo: string, esperada: number, motivo?: string): void {
  if (!noWindows) assert.equal(fs.statSync(arquivo).mode & 0o777, esperada, motivo);
}
