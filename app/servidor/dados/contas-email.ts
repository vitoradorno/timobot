import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { ContaDeEmail } from "../../compartilhado/email.ts";
import type { Gatilho } from "../../compartilhado/rotina.ts";
import { carregarOuCriarChave } from "../cofre.ts";
import type { ConfigServidor } from "../config.ts";
import { agoraIso, lerJson } from "./banco.ts";

interface LinhaContaEmail {
  id: string;
  endereco: string;
  servidor: string;
  porta: number;
  usuario: string;
  iv: string;
  tag: string;
  cifrado: string;
  estado: "conectada" | "senha" | "erro";
  aviso: string | null;
  criada_por: string | null;
  criada_em: string;
  conferida_em: string | null;
}

export interface CredenciaisEmailInternas {
  id: string;
  endereco: string;
  servidor: string;
  porta: number;
  usuario: string;
  senha: string;
}

export interface CriarContaEmailDados {
  endereco: string;
  servidor: string;
  porta: number;
  usuario: string;
  senha: string;
  criadaPor?: string | null;
}

export interface AtualizarContaEmailDados {
  servidor?: string;
  porta?: number;
  usuario?: string;
  senha?: string;
}

export class RepoContasEmail {
  private readonly chave: Buffer;

  constructor(
    private readonly db: DatabaseSync,
    config: ConfigServidor,
  ) {
    this.chave = carregarOuCriarChave(config.caminhoChaveCofre, db);
  }

  listar(): ContaDeEmail[] {
    const linhas = this.db
      .prepare("SELECT * FROM contas_email ORDER BY criada_em ASC")
      .all() as unknown as LinhaContaEmail[];
    const rotinasPorConta = this.mapearRotinasPorConta();
    return linhas.map((l) => this.mapearPublica(l, rotinasPorConta.get(l.id) ?? []));
  }

  buscar(id: string): ContaDeEmail | null {
    const l = this.db.prepare("SELECT * FROM contas_email WHERE id = ?").get(id) as unknown as
      | LinhaContaEmail
      | undefined;
    if (!l) return null;
    const rotinas = this.mapearRotinasPorConta().get(l.id) ?? [];
    return this.mapearPublica(l, rotinas);
  }

  buscarPorEndereco(endereco: string): ContaDeEmail | null {
    const l = this.db
      .prepare("SELECT * FROM contas_email WHERE endereco = ? COLLATE NOCASE")
      .get(endereco.trim()) as unknown as LinhaContaEmail | undefined;
    if (!l) return null;
    const rotinas = this.mapearRotinasPorConta().get(l.id) ?? [];
    return this.mapearPublica(l, rotinas);
  }

  criar(dados: CriarContaEmailDados): ContaDeEmail {
    const id = `em_${crypto.randomBytes(6).toString("hex")}`;
    const agora = agoraIso();
    const { iv, tag, cifrado } = this.cifrar(dados.senha);

    this.db
      .prepare(
        `INSERT INTO contas_email (
          id, endereco, servidor, porta, usuario, iv, tag, cifrado,
          estado, aviso, criada_por, criada_em, conferida_em
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'conectada', NULL, ?, ?, ?)`,
      )
      .run(
        id,
        dados.endereco.trim().toLowerCase(),
        dados.servidor.trim().toLowerCase(),
        dados.porta,
        dados.usuario.trim(),
        iv,
        tag,
        cifrado,
        dados.criadaPor ?? null,
        agora,
        agora,
      );

    return this.buscar(id)!;
  }

  atualizar(id: string, dados: AtualizarContaEmailDados): ContaDeEmail | null {
    const atual = this.db.prepare("SELECT * FROM contas_email WHERE id = ?").get(id) as unknown as
      | LinhaContaEmail
      | undefined;
    if (!atual) return null;

    let { iv, tag, cifrado } = atual;
    if (dados.senha !== undefined && dados.senha !== "") {
      const enc = this.cifrar(dados.senha);
      iv = enc.iv;
      tag = enc.tag;
      cifrado = enc.cifrado;
    }

    const agora = agoraIso();
    this.db
      .prepare(
        `UPDATE contas_email
         SET servidor = ?, porta = ?, usuario = ?, iv = ?, tag = ?, cifrado = ?,
             estado = 'conectada', aviso = NULL, conferida_em = ?
         WHERE id = ?`,
      )
      .run(
        dados.servidor ? dados.servidor.trim().toLowerCase() : atual.servidor,
        dados.porta ?? atual.porta,
        dados.usuario ? dados.usuario.trim() : atual.usuario,
        iv,
        tag,
        cifrado,
        agora,
        id,
      );

    return this.buscar(id)!;
  }

  marcarEstado(id: string, estado: "conectada" | "senha" | "erro", aviso: string | null): ContaDeEmail | null {
    const res = this.db
      .prepare("UPDATE contas_email SET estado = ?, aviso = ?, conferida_em = ? WHERE id = ?")
      .run(estado, aviso, agoraIso(), id);
    if (res.changes === 0) return null;
    return this.buscar(id);
  }

  remover(id: string): boolean {
    const res = this.db.prepare("DELETE FROM contas_email WHERE id = ?").run(id);
    return res.changes > 0;
  }

  /** Uso estritamente interno do servidor (leitor IMAP) — nunca devolver em API, chat, IA ou log. */
  obterCredenciaisInternas(id: string): CredenciaisEmailInternas | null {
    const l = this.db.prepare("SELECT * FROM contas_email WHERE id = ?").get(id) as unknown as
      | LinhaContaEmail
      | undefined;
    if (!l) return null;
    return {
      id: l.id,
      endereco: l.endereco,
      servidor: l.servidor,
      porta: l.porta,
      usuario: l.usuario,
      senha: this.decifrar(l.iv, l.tag, l.cifrado),
    };
  }

  private mapearPublica(l: LinhaContaEmail, rotinas: string[]): ContaDeEmail {
    return {
      id: l.id,
      endereco: l.endereco,
      servidor: l.servidor,
      porta: l.porta,
      usuario: l.usuario,
      estado: l.estado,
      aviso: l.aviso,
      rotinas,
    };
  }

  private mapearRotinasPorConta(): Map<string, string[]> {
    const mapa = new Map<string, string[]>();
    const linhas = this.db.prepare("SELECT nome, gatilho FROM rotinas ORDER BY criada_em ASC").all() as Array<{
      nome: string;
      gatilho: string;
    }>;
    for (const l of linhas) {
      const g = lerJson<Gatilho>(l.gatilho, { tipo: "horario" });
      if (g.tipo === "email" && g.contaId) {
        const lista = mapa.get(g.contaId) ?? [];
        lista.push(l.nome);
        mapa.set(g.contaId, lista);
      }
    }
    return mapa;
  }

  private cifrar(texto: string): { iv: string; tag: string; cifrado: string } {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", this.chave, iv);
    const enc = Buffer.concat([cipher.update(texto, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      iv: iv.toString("base64"),
      tag: tag.toString("base64"),
      cifrado: enc.toString("base64"),
    };
  }

  private decifrar(ivB64: string, tagB64: string, cifradoB64: string): string {
    const iv = Buffer.from(ivB64, "base64");
    const tag = Buffer.from(tagB64, "base64");
    const cifrado = Buffer.from(cifradoB64, "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", this.chave, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(cifrado), decipher.final()]).toString("utf8");
  }
}
