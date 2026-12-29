import type { DatabaseSync } from "node:sqlite";
import type { Convite, Papel, PessoaResumo } from "../../compartilhado/contas.ts";
import { DIA_MS, daqui, ErroDaCentral, hashDoCodigo, novoCodigo, novoId } from "./comum.ts";

interface LinhaConvite {
  id: string;
  espaco_id: string;
  papel: string;
  email: string | null;
  criado_por: string;
  criado_em: string;
  expira_em: string;
  usado_por: string | null;
  usado_em: string | null;
  cancelado_em: string | null;
}

const PESSOA_SUMIDA: PessoaResumo = { id: "", nome: "Alguém que saiu", cor: "cinza", foto: null };

export class Convites {
  constructor(
    private readonly db: DatabaseSync,
    private readonly pessoa: (contaId: string) => PessoaResumo | null,
  ) {}

  criar(dados: { espacoId: string; papel: Papel; email: string | null; dias: number; criadoPor: string }): { convite: Convite; codigo: string } {
    const id = novoId("v");
    const codigo = novoCodigo();
    this.db
      .prepare(
        "INSERT INTO convites (id, hash, espaco_id, papel, email, criado_por, criado_em, expira_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        id, hashDoCodigo(codigo), dados.espacoId, dados.papel, dados.email, dados.criadoPor,
        new Date().toISOString(), daqui(dados.dias * DIA_MS),
      );
    return { convite: this.buscar(id)!, codigo };
  }

  porCodigo(codigo: string): Convite | null {
    const linha = this.db.prepare("SELECT * FROM convites WHERE hash = ?").get(hashDoCodigo(codigo)) as unknown as LinhaConvite | undefined;
    return linha ? this.mapear(linha) : null;
  }

  listar(espacoId: string): Convite[] {
    const linhas = this.db
      .prepare("SELECT * FROM convites WHERE espaco_id = ? ORDER BY criado_em DESC, rowid DESC LIMIT 200")
      .all(espacoId) as unknown as LinhaConvite[];
    return linhas.map((l) => this.mapear(l));
  }

  /** Marca como usado. Falha se outra pessoa chegou antes: o convite vale uma vez só. */
  usar(id: string, contaId: string): void {
    const agora = new Date().toISOString();
    const { changes } = this.db
      .prepare(
        "UPDATE convites SET usado_por = ?, usado_em = ? WHERE id = ? AND usado_em IS NULL AND cancelado_em IS NULL AND expira_em > ?",
      )
      .run(contaId, agora, id, agora);
    if (changes === 0) throw new ErroDaCentral(410, "Este convite não vale mais. Peça outro a quem convidou você.");
  }

  cancelar(espacoId: string, id: string): boolean {
    const { changes } = this.db
      .prepare("UPDATE convites SET cancelado_em = ? WHERE id = ? AND espaco_id = ? AND usado_em IS NULL AND cancelado_em IS NULL")
      .run(new Date().toISOString(), id, espacoId);
    return changes > 0;
  }

  /** Quem perdeu o direito de convidar não deixa convite aberto para trás. */
  cancelarDe(contaId: string, espacoId: string | null = null): void {
    this.db
      .prepare(
        "UPDATE convites SET cancelado_em = ? WHERE criado_por = ? AND espaco_id = COALESCE(?, espaco_id) AND usado_em IS NULL AND cancelado_em IS NULL",
      )
      .run(new Date().toISOString(), contaId, espacoId);
  }

  private buscar(id: string): Convite | null {
    const linha = this.db.prepare("SELECT * FROM convites WHERE id = ?").get(id) as unknown as LinhaConvite | undefined;
    return linha ? this.mapear(linha) : null;
  }

  private mapear(l: LinhaConvite): Convite {
    return {
      id: l.id,
      espacoId: l.espaco_id,
      papel: l.papel as Papel,
      email: l.email,
      criadoPor: this.pessoa(l.criado_por) ?? PESSOA_SUMIDA,
      criadoEm: l.criado_em,
      expiraEm: l.expira_em,
      estado: l.usado_em ? "usado" : l.cancelado_em ? "cancelado" : Date.parse(l.expira_em) <= Date.now() ? "vencido" : "aberto",
      usadoPor: l.usado_por ? (this.pessoa(l.usado_por) ?? PESSOA_SUMIDA) : null,
    };
  }
}

const VALIDADE_DO_LINK_MS = DIA_MS;

/** Link de senha nova, feito por quem administra: o Timobot não manda e-mail. Um por conta, vale uma vez, por um dia. */
export class Redefinicoes {
  constructor(private readonly db: DatabaseSync) {}

  criar(contaId: string): { codigo: string; expiraEm: string } {
    const codigo = novoCodigo();
    const expiraEm = daqui(VALIDADE_DO_LINK_MS);
    this.cancelar(contaId);
    this.db
      .prepare("INSERT INTO redefinicoes (hash, conta_id, criada_em, expira_em) VALUES (?, ?, ?, ?)")
      .run(hashDoCodigo(codigo), contaId, new Date().toISOString(), expiraEm);
    return { codigo, expiraEm };
  }

  contaDo(codigo: string): string | null {
    const linha = this.db
      .prepare("SELECT conta_id FROM redefinicoes WHERE hash = ? AND expira_em > ?")
      .get(hashDoCodigo(codigo), new Date().toISOString()) as { conta_id: string } | undefined;
    return linha?.conta_id ?? null;
  }

  /** Devolve a conta e gasta o link no mesmo passo. */
  usar(codigo: string): string | null {
    const linha = this.db
      .prepare("DELETE FROM redefinicoes WHERE hash = ? AND expira_em > ? RETURNING conta_id")
      .get(hashDoCodigo(codigo), new Date().toISOString()) as { conta_id: string } | undefined;
    return linha?.conta_id ?? null;
  }

  cancelar(contaId: string): void {
    this.db.prepare("DELETE FROM redefinicoes WHERE conta_id = ?").run(contaId);
  }
}
