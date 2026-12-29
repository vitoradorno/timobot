import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";

const APP = path.resolve(import.meta.dirname, "..");

// No Windows e no Mac, `Passos.tsx` e `passos.ts` são o mesmo caminho para quem importa "./passos".
it("nenhum arquivo se confunde com o vizinho só pela letra maiúscula", () => {
  const confusos: string[] = [];
  const olhar = (pasta: string) => {
    const vistos = new Map<string, string>();
    for (const entrada of fs.readdirSync(path.join(APP, pasta), { withFileTypes: true })) {
      const caminho = path.join(pasta, entrada.name);
      if (entrada.isDirectory()) olhar(caminho);
      const chave = entrada.name.replace(/\.(tsx?|m?js|cjs)$/, "").toLowerCase();
      const antes = vistos.get(chave);
      if (antes && antes !== entrada.name.replace(/\.(tsx?|m?js|cjs)$/, "")) confusos.push(caminho);
      vistos.set(chave, entrada.name.replace(/\.(tsx?|m?js|cjs)$/, ""));
    }
  };
  for (const pasta of ["web", "servidor", "compartilhado", "testes", "bin", "ferramentas", "modelos"]) olhar(pasta);
  assert.deepEqual(confusos, []);
});
