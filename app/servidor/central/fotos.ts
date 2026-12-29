import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ErroDaCentral } from "./comum.ts";

export const LIMITE_DA_FOTO = 3 * 1024 * 1024;

const TIPOS = [
  { ext: "png", mime: "image/png", confere: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: "jpg", mime: "image/jpeg", confere: (b: Buffer) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) },
  { ext: "webp", mime: "image/webp", confere: (b: Buffer) => b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP" },
];

/** Fotos das contas, em `fotos/`. O tipo sai do conteúdo, nunca do que o pedido diz: SVG poderia trazer programa. */
export class FotosDasContas {
  private readonly pasta: string;

  constructor(pastaDados: string) {
    this.pasta = path.join(pastaDados, "fotos");
  }

  guardar(contaId: string, bytes: Buffer): string {
    const tipo = TIPOS.find((t) => t.confere(bytes));
    if (!tipo) throw new ErroDaCentral(400, "Use uma foto em PNG, JPG ou WebP.");
    fs.mkdirSync(this.pasta, { recursive: true, mode: 0o700 });
    const nome = `${contaId}-${crypto.randomBytes(5).toString("hex")}.${tipo.ext}`;
    fs.writeFileSync(path.join(this.pasta, nome), bytes);
    return nome;
  }

  ler(nome: string | null): { bytes: Buffer<ArrayBuffer>; mime: string } | null {
    if (!nome) return null;
    const mime = TIPOS.find((t) => nome.endsWith(`.${t.ext}`))?.mime;
    try {
      return mime ? { bytes: fs.readFileSync(path.join(this.pasta, nome)), mime } : null;
    } catch {
      return null;
    }
  }

  apagar(nome: string | null): void {
    if (nome) fs.rmSync(path.join(this.pasta, nome), { force: true });
  }
}
