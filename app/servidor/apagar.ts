import fs from "node:fs";

const espera = new Int32Array(new SharedArrayBuffer(4));

/**
 * Apaga a pasta inteira, exista ela ou não. No Windows, a pasta de um programa que acabou de fechar ainda fica presa
 * por um instante: por isso tenta de novo antes de desistir. O `maxRetries` do Node não cobre a pasta que ficou vazia
 * e ainda é a de trabalho de um programa (EBUSY), e o laço de fora cobre.
 */
export function apagarPasta(pasta: string): void {
  for (let vez = 1; ; vez++) {
    try {
      return fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch (erro) {
      if (process.platform !== "win32" || vez === 8) throw erro;
      Atomics.wait(espera, 0, 0, vez * 50);
    }
  }
}
