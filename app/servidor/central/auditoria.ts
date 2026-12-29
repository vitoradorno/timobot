import type { DatabaseSync } from "node:sqlite";
import type { LinhaAuditoria, PessoaResumo } from "../../compartilhado/contas.ts";

const POR_PAGINA = 50;

/** O que as pessoas fizeram na instalação. O texto é a frase pronta, sem senha, código nem endereço de e-mail. */
export class Auditoria {
  constructor(
    private readonly db: DatabaseSync,
    private readonly pessoa: (contaId: string) => PessoaResumo | null,
  ) {}

  registrar(texto: string, quem: { contaId?: string | null; espacoId?: string | null } = {}): void {
    this.db
      .prepare("INSERT INTO auditoria (quando, conta_id, espaco_id, texto) VALUES (?, ?, ?, ?)")
      .run(new Date().toISOString(), quem.contaId ?? null, quem.espacoId ?? null, texto);
  }

  listar(antes?: string): LinhaAuditoria[] {
    const limite = Number.parseInt(antes ?? "", 10);
    const linhas = this.db
      .prepare(
        `SELECT a.id, a.quando, a.conta_id, a.espaco_id, a.texto, e.nome AS espaco_nome
           FROM auditoria a LEFT JOIN espacos e ON e.id = a.espaco_id
          WHERE a.id < ? ORDER BY a.id DESC LIMIT ?`,
      )
      .all(Number.isFinite(limite) ? limite : Number.MAX_SAFE_INTEGER, POR_PAGINA) as unknown as Array<{
      id: number;
      quando: string;
      conta_id: string | null;
      espaco_id: string | null;
      texto: string;
      espaco_nome: string | null;
    }>;
    return linhas.map((l) => ({
      id: String(l.id),
      quando: l.quando,
      conta: l.conta_id ? this.pessoa(l.conta_id) : null,
      espaco: l.espaco_id && l.espaco_nome !== null ? { id: l.espaco_id, nome: l.espaco_nome } : null,
      texto: l.texto,
    }));
  }
}
