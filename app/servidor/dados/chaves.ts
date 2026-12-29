import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import type { ChaveIa } from "../../compartilhado/ia.ts";
import { agoraIso, lerJson } from "./banco.ts";

type Registro = Omit<ChaveIa, "modelos"> & { modelos: string };
const CAMPOS = `id, provedor, nome, fim, endereco, modelos, modelo_padrao AS modeloPadrao,
  estado, aviso, criada_em AS criadaEm, usada_em AS usadaEm`;

export class RepoChaves {
  private readonly chave: Buffer;

  constructor(private readonly db: DatabaseSync, caminhoChaveCofre: string) {
    // O cofre, aberto antes dos motores, aceita também a chave antiga em hexadecimal.
    const raw = readFileSync(caminhoChaveCofre);
    this.chave = raw.length === 32 ? raw : Buffer.from(raw.toString().trim(), "hex");
    if (this.chave.length !== 32) throw new Error("Não consegui ler a chave do cofre.");
  }

  listar(): ChaveIa[] {
    const linhas = this.db.prepare(`SELECT ${CAMPOS} FROM chaves_ia
      ORDER BY usada_em DESC, criada_em DESC, rowid DESC`).all() as unknown as Registro[];
    return linhas.map((l) => ({ ...l, modelos: lerJson(l.modelos, []) }));
  }

  buscar(id: string): ChaveIa | null {
    const l = this.db.prepare(`SELECT ${CAMPOS} FROM chaves_ia WHERE id = ?`).get(id) as unknown as Registro | undefined;
    return l ? { ...l, modelos: lerJson(l.modelos, []) } : null;
  }

  valorInterno(id: string): string {
    const l = this.db.prepare("SELECT iv, tag, cifrado FROM chaves_ia WHERE id = ?").get(id);
    if (!l) throw new Error("Esta chave já foi removida.");
    const abrir = createDecipheriv("aes-256-gcm", this.chave, Buffer.from(String(l.iv), "base64"));
    abrir.setAuthTag(Buffer.from(String(l.tag), "base64"));
    return Buffer.concat([abrir.update(String(l.cifrado), "base64"), abrir.final()]).toString("utf8");
  }

  salvar(c: ChaveIa, valor: string, nova: boolean): ChaveIa {
    const iv = randomBytes(12);
    const cifrar = createCipheriv("aes-256-gcm", this.chave, iv);
    const cifrado = Buffer.concat([cifrar.update(valor), cifrar.final()]);
    const valores = [c.nome, c.fim, iv.toString("base64"), cifrar.getAuthTag().toString("base64"),
      cifrado.toString("base64"), JSON.stringify(c.modelos), c.modeloPadrao, c.estado, c.aviso, c.id];
    if (nova) {
      this.db.prepare(`INSERT INTO chaves_ia (nome, fim, iv, tag, cifrado, modelos, modelo_padrao, estado,
        aviso, id, provedor, endereco, criada_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(...valores, c.provedor, c.endereco, c.criadaEm);
    } else {
      this.db.prepare(`UPDATE chaves_ia SET nome=?, fim=?, iv=?, tag=?, cifrado=?, modelos=?,
        modelo_padrao=?, estado=?, aviso=? WHERE id=?`).run(...valores);
    }
    const salva = this.buscar(c.id);
    if (!salva) throw new Error("Esta chave já foi removida.");
    return salva;
  }

  usada(id: string): void {
    this.db.prepare("UPDATE chaves_ia SET usada_em = ? WHERE id = ?").run(agoraIso(), id);
  }

  remover(id: string): boolean {
    return this.db.prepare("DELETE FROM chaves_ia WHERE id = ?").run(id).changes > 0;
  }
}
