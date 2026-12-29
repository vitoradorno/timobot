// Carregado antes dos testes (`--import`). No Windows, a pasta de um programa que acabou de fechar ainda fica presa por um
// instante, e a faxina do fim do teste precisa insistir. O servidor tem a insistência dele, em `servidor/apagar.ts`.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";

if (process.platform === "win32") {
  const apagar = fs.rmSync;
  const espera = new Int32Array(new SharedArrayBuffer(4));
  const temporaria = path.resolve(os.tmpdir()).toLowerCase() + path.sep;
  fs.rmSync = (alvo, opcoes) => {
    if (!opcoes?.recursive) return apagar(alvo, opcoes);
    for (let vez = 1; ; vez++) {
      try {
        return apagar(alvo, { maxRetries: 5, retryDelay: 50, ...opcoes });
      } catch (erro) {
        if ((erro as NodeJS.ErrnoException).code !== "EBUSY") throw erro;
        if (vez < 8) Atomics.wait(espera, 0, 0, vez * 50);
        // O teste ainda não fechou o programa ou o banco que está na pasta: ela fica para a faxina do sistema.
        else if (path.resolve(String(alvo)).toLowerCase().startsWith(temporaria)) return;
        else throw erro;
      }
    }
  };
  syncBuiltinESMExports();
}
