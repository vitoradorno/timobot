import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** Bytes ocupados por uma pasta inteira. Arquivo que some no meio da conta não atrapalha. */
async function tamanhoDaPasta(pasta: string): Promise<number> {
  const entradas = await fs.readdir(pasta, { withFileTypes: true }).catch(() => []);
  let total = 0;
  for (const entrada of entradas) {
    const caminho = path.join(pasta, entrada.name);
    if (entrada.isDirectory()) total += await tamanhoDaPasta(caminho);
    else if (entrada.isFile()) total += (await fs.stat(caminho).catch(() => null))?.size ?? 0;
  }
  return total;
}

const VALE_POR_MS = 60_000;

/** Quanto a instalação ocupa e quanto sobra na máquina. A conta da pasta é cara: vale por um minuto. */
export class MedidorDaMaquina {
  private medida: { em: number; dados: Promise<number> } | null = null;

  constructor(private readonly pastaDados: string) {}

  async medir(): Promise<{ dados: number; disco: { livre: number; total: number }; memoria: { livre: number; total: number } }> {
    if (!this.medida || Date.now() - this.medida.em > VALE_POR_MS) {
      this.medida = { em: Date.now(), dados: tamanhoDaPasta(this.pastaDados) };
    }
    const disco = await fs.statfs(this.pastaDados);
    return {
      dados: await this.medida.dados,
      disco: { livre: disco.bavail * disco.bsize, total: disco.blocks * disco.bsize },
      memoria: { livre: os.freemem(), total: os.totalmem() },
    };
  }
}
