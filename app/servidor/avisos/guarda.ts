import { ECDH, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { AparelhoComAviso } from "../../compartilhado/paravoce.ts";
import { criarPar, type Par } from "./vapid.ts";
import { validarEndereco, type Inscricao } from "./enviar.ts";
import { padrao, type PreferenciasAviso } from "./decidir.ts";

export class GuardaDeAvisos {
  readonly par: Par;

  constructor(private readonly db: DatabaseSync) {
    const ler = () => db.prepare("SELECT valor FROM instalacao WHERE chave='vapid'").get()?.valor;
    if (!ler()) db.prepare("INSERT OR IGNORE INTO instalacao VALUES ('vapid', ?)").run(JSON.stringify(criarPar()));
    this.par = JSON.parse(String(ler()));
  }

  membros(espaco: string) {
    return this.db.prepare(`SELECT conta_id AS id, papel FROM membros JOIN contas ON contas.id=conta_id
      JOIN espacos ON espacos.id=espaco_id WHERE espaco_id=? AND suspensa=0 AND apagado_em IS NULL`)
      .all(espaco) as { id: string; papel: string }[];
  }

  preferencias(conta: string) {
    const dados = JSON.parse(String(this.db.prepare("SELECT preferencias FROM contas WHERE id=?").get(conta)?.preferencias ?? "{}"));
    const preferencias: PreferenciasAviso = { ...padrao, ...dados.avisos };
    let fuso: string = dados.fuso ?? "America/Sao_Paulo";
    try { new Intl.DateTimeFormat("pt-BR", { timeZone: fuso }); }
    catch { fuso = "America/Sao_Paulo"; }
    return { preferencias, fuso };
  }

  mudar(conta: string, dados: unknown) {
    if (!dados || typeof dados !== "object" || Array.isArray(dados)) return null;
    const { fuso = this.preferencias(conta).fuso, ...mudancas } = dados as Record<string, unknown>;
    if (typeof fuso !== "string" || !fuso || fuso.length > 100) return null;
    try { new Intl.DateTimeFormat("pt-BR", { timeZone: fuso }); }
    catch { return null; }
    for (const [k, v] of Object.entries(mudancas)) {
      if (!Object.hasOwn(padrao, k)) return null;
      if (k === "inicio" || k === "fim") {
        if (typeof v !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) return null;
      } else if (typeof v !== "boolean") return null;
    }
    const novo = { ...this.preferencias(conta).preferencias, ...mudancas };
    if (novo.silencio && novo.inicio === novo.fim) return null;
    this.db.prepare("UPDATE contas SET preferencias=json_set(preferencias,'$.avisos',json(?),'$.fuso',?) WHERE id=?")
      .run(JSON.stringify(novo), fuso, conta);
    return novo;
  }

  inscrever(conta: string, dados: PushSubscriptionJSON & { aparelho: string }, sessao?: string) {
    const endereco = validarEndereco(dados.endpoint!).href;
    const { auth, p256dh } = dados.keys!;
    const publica = Buffer.from(p256dh, "base64url");
    if (!/^[\w-]{22}$/.test(auth) || !/^[\w-]{87}$/.test(p256dh) || publica[0] !== 4 ||
        typeof dados.aparelho !== "string" || !dados.aparelho.trim()) throw new Error("Inscrição inválida.");
    ECDH.convertKey(publica, "prime256v1");
    this.limparSessoes();
    const linha = this.db.prepare(`INSERT INTO inscricoes_aviso(id, conta_id, endereco, chaves, aparelho, criada_em)
      VALUES(?,?,?,?,?,?) ON CONFLICT(endereco) DO UPDATE SET chaves=excluded.chaves, aparelho=excluded.aparelho
      WHERE conta_id=excluded.conta_id RETURNING id`)
      .get(randomUUID(), conta, endereco, JSON.stringify({ auth, p256dh, sessao }), dados.aparelho.trim().slice(0, 100), new Date().toISOString());
    if (!linha) throw new Error("Aparelho em uso.");
    return String(linha.id);
  }

  // Ao sair ou revogar a sessão num aparelho, ele deixa de receber conteúdo da conta.
  private limparSessoes() {
    this.db.prepare(`DELETE FROM inscricoes_aviso WHERE json_extract(chaves,'$.sessao') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM sessoes s WHERE s.id=json_extract(chaves,'$.sessao')
      AND s.conta_id=inscricoes_aviso.conta_id AND s.expira_em>?)`).run(new Date().toISOString());
  }

  aparelhos(conta: string, atual?: string): AparelhoComAviso[] {
    this.limparSessoes();
    return this.db.prepare("SELECT id, aparelho, criada_em AS criadoEm FROM inscricoes_aviso WHERE conta_id=? ORDER BY criada_em DESC")
      .all(conta).map(r => ({ id: String(r.id), aparelho: String(r.aparelho), criadoEm: String(r.criadoEm), atual: r.id === atual }));
  }

  inscricoes(conta: string): Inscricao[] {
    this.limparSessoes();
    return this.db.prepare("SELECT id, endereco, chaves FROM inscricoes_aviso WHERE conta_id=?").all(conta)
      .map(r => ({ id: String(r.id), endereco: String(r.endereco), chaves: JSON.parse(String(r.chaves)) }));
  }

  remover(conta: string, id: string) {
    return this.db.prepare("DELETE FROM inscricoes_aviso WHERE conta_id=? AND id=?").run(conta, id).changes > 0;
  }
}
