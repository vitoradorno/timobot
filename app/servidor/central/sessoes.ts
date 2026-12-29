import type { DatabaseSync } from "node:sqlite";
import type { SessaoAberta } from "../../compartilhado/contas.ts";
import { DIA_MS, daqui, hashDoCodigo, novoCodigo, novoId } from "./comum.ts";

export const VALIDADE_LEMBRADA_MS = 30 * DIA_MS;
/** "Manter conectado" desligado: o cookie morre com o navegador, e aqui a sessão morre depois de um dia parada. */
export const VALIDADE_CURTA_MS = DIA_MS;
/** De quanto em quanto tempo o uso é anotado. Gravar a cada pedido gastaria disco à toa. */
const ANOTA_USO_MS = 60_000;

interface LinhaSessao {
  id: string;
  conta_id: string;
  lembrar: number;
  aparelho: string;
  tipo: string;
  local: string;
  criada_em: string;
  vista_em: string;
  cookie_em: string;
  expira_em: string;
}

export interface SessaoValida {
  id: string;
  contaId: string;
  lembrar: boolean;
  /** o cookie no navegador está perto de ficar velho: mande de novo */
  renovarCookie: boolean;
}

export class Sessoes {
  constructor(private readonly db: DatabaseSync) {}

  /** O código volta uma vez só, para o cookie. */
  criar(dados: { contaId: string; lembrar: boolean; aparelho: string; tipo: SessaoAberta["tipo"]; local: string }): {
    id: string;
    codigo: string;
  } {
    const id = novoId("s");
    const codigo = novoCodigo();
    const agora = new Date().toISOString();
    this.db.prepare("DELETE FROM sessoes WHERE expira_em < ?").run(agora);
    this.db
      .prepare(
        `INSERT INTO sessoes (id, hash, conta_id, lembrar, aparelho, tipo, local, criada_em, vista_em, cookie_em, expira_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id, hashDoCodigo(codigo), dados.contaId, dados.lembrar ? 1 : 0, dados.aparelho, dados.tipo, dados.local,
        agora, agora, agora, daqui(validade(dados.lembrar)),
      );
    return { id, codigo };
  }

  /** Acha a sessão e empurra a validade para a frente. */
  usar(codigo: string): SessaoValida | null {
    const linha = this.db.prepare("SELECT * FROM sessoes WHERE hash = ?").get(hashDoCodigo(codigo)) as unknown as LinhaSessao | undefined;
    const agora = Date.now();
    if (!linha || Date.parse(linha.expira_em) <= agora) return null;
    const lembrar = linha.lembrar === 1;
    if (agora - Date.parse(linha.vista_em) > ANOTA_USO_MS) {
      this.db
        .prepare("UPDATE sessoes SET vista_em = ?, expira_em = ? WHERE id = ?")
        .run(new Date(agora).toISOString(), daqui(validade(lembrar)), linha.id);
    }
    return { id: linha.id, contaId: linha.conta_id, lembrar, renovarCookie: lembrar && agora - Date.parse(linha.cookie_em) > DIA_MS };
  }

  cookieRenovado(id: string): void {
    this.db.prepare("UPDATE sessoes SET cookie_em = ? WHERE id = ?").run(new Date().toISOString(), id);
  }

  listar(contaId: string, atual: string | null): SessaoAberta[] {
    const linhas = this.db
      .prepare("SELECT * FROM sessoes WHERE conta_id = ? AND expira_em > ? ORDER BY vista_em DESC")
      .all(contaId, new Date().toISOString()) as unknown as LinhaSessao[];
    return linhas
      .map((l) => ({
        id: l.id,
        aparelho: l.aparelho,
        tipo: l.tipo as SessaoAberta["tipo"],
        local: l.local,
        criadaEm: l.criada_em,
        vistaEm: l.vista_em,
        atual: l.id === atual,
      }))
      .sort((a, b) => Number(b.atual) - Number(a.atual));
  }

  quantas(contaId: string): number {
    return this.listar(contaId, null).length;
  }

  encerrar(contaId: string, id: string): boolean {
    return this.db.prepare("DELETE FROM sessoes WHERE conta_id = ? AND id = ?").run(contaId, id).changes > 0;
  }

  encerrarTodas(contaId: string, menos: string | null = null): void {
    this.db.prepare("DELETE FROM sessoes WHERE conta_id = ? AND id IS NOT ?").run(contaId, menos);
  }
}

function validade(lembrar: boolean): number {
  return lembrar ? VALIDADE_LEMBRADA_MS : VALIDADE_CURTA_MS;
}
