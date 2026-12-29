import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Segredo } from "../compartilhado/tipos.ts";
import { pertenceAoSite, siteDoTexto } from "./computador/sites.ts";
import type { ConfigServidor } from "./config.ts";
import { agoraIso } from "./dados/banco.ts";

interface LinhaCofre {
  id: string;
  nome: string;
  descricao: string;
  site: string;
  usuario: string;
  iv: string;
  tag: string;
  cifrado: string;
  atualizado_em: string;
}

export class Cofre {
  private readonly chave: Buffer;

  constructor(
    private readonly db: DatabaseSync,
    config: ConfigServidor,
  ) {
    this.chave = carregarOuCriarChave(config.caminhoChaveCofre, db);
  }

  listar(): Segredo[] {
    return this.db
      .prepare("SELECT id, nome, descricao, site, usuario, atualizado_em AS atualizadoEm FROM cofre ORDER BY nome ASC")
      .all() as unknown as Segredo[];
  }

  criar(dados: { nome?: string; valor: string; descricao?: string; site?: string; usuario?: string }): Segredo {
    const site = lerSite(dados.site);
    const usuario = (dados.usuario ?? "").trim();
    const nome = dados.nome?.trim() || (site && this.nomeLivre(site, usuario));
    if (!nome) throw new Error("Diga de que site é a conta.");
    if (!dados.valor) throw new Error("Digite a senha.");

    const id = `sec_${crypto.randomBytes(6).toString("hex")}`;
    const { iv, tag, cifrado } = this.cifrar(dados.valor);
    const atualizadoEm = agoraIso();
    const descricao = (dados.descricao ?? "").trim();

    this.db
      .prepare(
        "INSERT INTO cofre (id, nome, descricao, site, usuario, iv, tag, cifrado, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, nome, descricao, site, usuario, iv, tag, cifrado, atualizadoEm);

    return { id, nome, descricao, site, usuario, atualizadoEm };
  }

  atualizar(
    id: string,
    dados: { nome?: string; valor?: string; descricao?: string; site?: string; usuario?: string },
  ): Segredo | null {
    const atual = this.db.prepare("SELECT * FROM cofre WHERE id = ?").get(id) as unknown as
      | LinhaCofre
      | undefined;
    if (!atual) return null;

    const descricao = dados.descricao !== undefined ? dados.descricao.trim() : atual.descricao;
    const site = dados.site !== undefined ? lerSite(dados.site) : atual.site;
    const usuario = dados.usuario !== undefined ? dados.usuario.trim() : atual.usuario;
    const nome = dados.nome?.trim() || (dados.nome === undefined || !site ? atual.nome : this.nomeLivre(site, usuario, id));
    const atualizadoEm = agoraIso();

    let iv = atual.iv;
    let tag = atual.tag;
    let cifrado = atual.cifrado;
    if (dados.valor !== undefined && dados.valor !== "") {
      const enc = this.cifrar(dados.valor);
      iv = enc.iv;
      tag = enc.tag;
      cifrado = enc.cifrado;
    }

    this.db
      .prepare(
        "UPDATE cofre SET nome = ?, descricao = ?, site = ?, usuario = ?, iv = ?, tag = ?, cifrado = ?, atualizado_em = ? WHERE id = ?",
      )
      .run(nome, descricao, site, usuario, iv, tag, cifrado, atualizadoEm, id);

    return { id, nome, descricao, site, usuario, atualizadoEm };
  }

  /** Contas que servem na página aberta: as deste endereço e as do site principal dele. */
  contasDoSite(host: string): Segredo[] {
    return this.listar().filter((s) => s.site && pertenceAoSite(host, s.site));
  }

  /** Guarda a conta que a pessoa digitou no cartão; se já havia uma igual, troca só a senha. */
  guardarConta(conta: { site: string; usuario: string; senha: string }): Segredo {
    const igual = this.contasDoSite(conta.site).find((s) => s.usuario === conta.usuario.trim());
    if (igual) return this.atualizar(igual.id, { valor: conta.senha })!;
    return this.criar({ valor: conta.senha, site: conta.site, usuario: conta.usuario });
  }

  /** Sem nome escolhido, a conta leva o do site; a segunda do mesmo site ganha o usuário junto. */
  private nomeLivre(site: string, usuario: string, propria?: string): string {
    const outras = this.listar().filter((s) => s.id !== propria);
    const emUso = new Set(outras.map((s) => s.nome.toLowerCase()));
    return emUso.has(site) ? `${site} (${usuario || "outra conta"})` : site;
  }

  remover(id: string): boolean {
    const res = this.db.prepare("DELETE FROM cofre WHERE id = ?").run(id);
    return res.changes > 0;
  }

  /** Uso estritamente interno do servidor — nunca devolver em API, chat ou log. */
  lerValorInterno(nomeOuId: string): string | null {
    const row = this.db
      .prepare("SELECT * FROM cofre WHERE id = ? OR nome = ?")
      .get(nomeOuId, nomeOuId) as unknown as LinhaCofre | undefined;
    if (!row) return null;
    return this.decifrar(row.iv, row.tag, row.cifrado);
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

function lerSite(texto: string | undefined): string {
  if (!texto?.trim()) return "";
  const site = siteDoTexto(texto);
  if (!site) throw new Error("Não entendi o endereço do site. Use algo como instagram.com.");
  return site;
}

/** Tabelas do espaço com coisas que só a chave do cofre abre. */
const TABELAS_CIFRADAS = ["cofre", "chaves_ia", "conectores_acesso", "canais", "contas_email"];

/**
 * A chave que abre tudo o que está cifrado no banco. Um arquivo com conteúdo nunca é escrito por cima, e chave
 * nova só nasce quando não há nada esperando pela antiga.
 */
export function carregarOuCriarChave(caminho: string, db: DatabaseSync): Buffer {
  let raw: Buffer | null = null;
  try {
    raw = fs.readFileSync(caminho);
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code !== "ENOENT") throw erro;
  }
  if (raw?.length) {
    if (raw.length === 32) {
      try {
        fs.chmodSync(caminho, 0o600);
      } catch {
        // Ignora se o sistema de arquivos não suportar chmod.
      }
      return raw;
    }
    const hex = raw.toString("utf8").trim();
    if (/^[0-9a-fA-F]{64}$/.test(hex)) return Buffer.from(hex, "hex");
    throw new Error(`Não reconheci a chave do cofre em ${caminho}. O arquivo não foi alterado: restaure uma cópia íntegra dele.`);
  }
  if (TABELAS_CIFRADAS.some((t) => db.prepare(`SELECT 1 FROM ${t} WHERE cifrado <> '' LIMIT 1`).get())) {
    throw new Error(`A chave do cofre sumiu de ${caminho} e há senhas que só ela abre. Restaure o arquivo de uma cópia.`);
  }
  const nova = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(caminho), { recursive: true });
  fs.writeFileSync(caminho, nova, { mode: 0o600, flag: raw ? "w" : "wx" });
  try {
    fs.chmodSync(caminho, 0o600);
  } catch {
    // Ignora em sistemas sem permissão POSIX.
  }
  return nova;
}
