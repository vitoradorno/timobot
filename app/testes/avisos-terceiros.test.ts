import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("AVISOS-DE-TERCEIROS.md cita todo arquivo adaptado de fora", () => {
  const saida = execFileSync(process.execPath, [path.join(APP, "ferramentas/avisos.mjs"), "--conferir"], { encoding: "utf8" });
  assert.match(saida, /batem com o código/);
});
