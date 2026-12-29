import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Conector } from "../../compartilhado/tipos.ts";
import { carregarOuCriarChave } from "../cofre.ts";
import { abrirBanco, agoraIso, lerJson } from "../dados/banco.ts";
import type { FerramentaExterna, RegistroAcesso, RegistroConectorMcp, SegredoAcesso } from "./tipos.ts";

interface LinhaConector {
  id: string;
  nome: string;
  descricao: string;
  categoria: Conector["categoria"];
  endereco: string;
  criado_em: string;
  ferramentas: string;
  estado: Conector["estado"];
  aviso: string | null;
  marca: string | null;
}

interface LinhaAcesso {
  conector_id: string;
  conta: string;
  iv: string;
  tag: string;
  cifrado: string;
  expira_em: string | null;
  atualizado_em: string;
}

export class ArmazemAplicativos {
  private readonly db: DatabaseSync;
  private readonly donoDoBanco: boolean;
  private readonly chave: Buffer;

  constructor(opcoes: { db?: DatabaseSync; caminhoBanco: string; caminhoChaveCofre: string }) {
    if (opcoes.db) {
      this.db = opcoes.db;
      this.donoDoBanco = false;
    } else {
      this.db = abrirBanco(opcoes.caminhoBanco);
      this.donoDoBanco = true;
    }
    this.chave = carregarOuCriarChave(opcoes.caminhoChaveCofre, this.db);
  }

  listar(): RegistroConectorMcp[] {
    const linhas = this.db
      .prepare(
        "SELECT id, nome, descricao, categoria, endereco, criado_em, ferramentas, estado, aviso, marca FROM conectores_mcp ORDER BY criado_em ASC",
      )
      .all() as unknown as LinhaConector[];
    return linhas.map((l) => mapearConector(l));
  }

  buscar(id: string): RegistroConectorMcp | null {
    const l = this.db
      .prepare(
        "SELECT id, nome, descricao, categoria, endereco, criado_em, ferramentas, estado, aviso, marca FROM conectores_mcp WHERE id = ?",
      )
      .get(id) as unknown as LinhaConector | undefined;
    return l ? mapearConector(l) : null;
  }

  criar(dados: {
    nome: string;
    descricao?: string;
    categoria?: Conector["categoria"];
    endereco: string;
    marca?: string | null;
    estado?: Conector["estado"];
    aviso?: string | null;
    ferramentas?: FerramentaExterna[];
  }): RegistroConectorMcp {
    const id = `mcp_${crypto.randomBytes(5).toString("hex")}`;
    const criadoEm = agoraIso();
    const categoria = dados.categoria ?? "outros";
    const estado = dados.estado ?? "precisa_entrar";
    const ferramentas = dados.ferramentas ?? [];
    this.db
      .prepare(
        `INSERT INTO conectores_mcp (id, nome, descricao, categoria, endereco, criado_em, ferramentas, estado, aviso, marca)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        dados.nome.trim(),
        (dados.descricao ?? "").trim(),
        categoria,
        dados.endereco.trim(),
        criadoEm,
        JSON.stringify(ferramentas),
        estado,
        dados.aviso ?? null,
        dados.marca ?? null,
      );
    return this.buscar(id)!;
  }

  atualizar(
    id: string,
    parcial: Partial<{
      nome: string;
      descricao: string;
      categoria: Conector["categoria"];
      endereco: string;
      marca: string | null;
      estado: Conector["estado"];
      aviso: string | null;
      ferramentas: FerramentaExterna[];
    }>,
  ): RegistroConectorMcp | null {
    const atual = this.buscar(id);
    if (!atual) return null;
    this.db
      .prepare(
        `UPDATE conectores_mcp
         SET nome = ?, descricao = ?, categoria = ?, endereco = ?, marca = ?, estado = ?, aviso = ?, ferramentas = ?
         WHERE id = ?`,
      )
      .run(
        parcial.nome !== undefined ? parcial.nome.trim() || atual.nome : atual.nome,
        parcial.descricao !== undefined ? parcial.descricao.trim() : atual.descricao,
        parcial.categoria ?? atual.categoria,
        parcial.endereco !== undefined ? parcial.endereco.trim() : atual.endereco,
        parcial.marca !== undefined ? parcial.marca : atual.marca,
        parcial.estado ?? atual.estado,
        parcial.aviso !== undefined ? parcial.aviso : atual.aviso,
        JSON.stringify(parcial.ferramentas ?? atual.ferramentas),
        id,
      );
    return this.buscar(id);
  }

  remover(id: string): boolean {
    const res = this.db.prepare("DELETE FROM conectores_mcp WHERE id = ?").run(id);
    return res.changes > 0;
  }

  /** Guarda credenciais cifradas (AES-256-GCM) em `conectores_acesso`. */
  guardarAcesso(conectorId: string, dados: { conta?: string; segredo: SegredoAcesso; expiraEm?: string | null }): void {
    const { iv, tag, cifrado } = this.cifrar(JSON.stringify(dados.segredo));
    const atualizadoEm = agoraIso();
    const conta = (dados.conta ?? "").trim();
    const expiraEm = dados.expiraEm ?? null;
    this.db
      .prepare(
        `INSERT INTO conectores_acesso (conector_id, conta, iv, tag, cifrado, expira_em, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(conector_id) DO UPDATE SET
           conta = excluded.conta,
           iv = excluded.iv,
           tag = excluded.tag,
           cifrado = excluded.cifrado,
           expira_em = excluded.expira_em,
           atualizado_em = excluded.atualizado_em`,
      )
      .run(conectorId, conta, iv, tag, cifrado, expiraEm, atualizadoEm);
  }

  /** Uso estritamente interno: nunca devolver tokens em API, log ou erro. */
  lerAcesso(conectorId: string): RegistroAcesso | null {
    const linha = this.db
      .prepare("SELECT conector_id, conta, iv, tag, cifrado, expira_em, atualizado_em FROM conectores_acesso WHERE conector_id = ?")
      .get(conectorId) as unknown as LinhaAcesso | undefined;
    if (!linha) return null;
    try {
      const segredo = JSON.parse(this.decifrar(linha.iv, linha.tag, linha.cifrado)) as SegredoAcesso;
      return {
        conectorId: linha.conector_id,
        conta: linha.conta,
        segredo,
        expiraEm: linha.expira_em,
        atualizadoEm: linha.atualizado_em,
      };
    } catch {
      return null;
    }
  }

  /** Metadados seguros para a tela (sem decifrar segredos). */
  resumoAcessos(): Map<string, { conta: string; expiraEm: string | null }> {
    const linhas = this.db
      .prepare("SELECT conector_id, conta, expira_em FROM conectores_acesso")
      .all() as unknown as Array<{ conector_id: string; conta: string; expira_em: string | null }>;
    const mapa = new Map<string, { conta: string; expiraEm: string | null }>();
    for (const l of linhas) {
      mapa.set(l.conector_id, { conta: l.conta, expiraEm: l.expira_em });
    }
    return mapa;
  }

  removerAcesso(conectorId: string): void {
    this.db.prepare("DELETE FROM conectores_acesso WHERE conector_id = ?").run(conectorId);
  }

  fechar(): void {
    if (this.donoDoBanco) this.db.close();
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

function mapearConector(l: LinhaConector): RegistroConectorMcp {
  return {
    id: l.id,
    nome: l.nome,
    descricao: l.descricao,
    categoria: l.categoria,
    endereco: l.endereco,
    marca: l.marca,
    estado: l.estado || "conectado",
    aviso: l.aviso ?? null,
    ferramentas: lerJson<FerramentaExterna[]>(l.ferramentas, []),
    criadoEm: l.criado_em,
  };
}
