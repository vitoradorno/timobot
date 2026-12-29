import type { DatabaseSync } from "node:sqlite";
import type { Espaco, Membro, Papel } from "../../compartilhado/contas.ts";
import { ErroDaCentral, novoId } from "./comum.ts";
import type { Contas } from "./contas.ts";

export interface RegistroEspaco {
  id: string;
  nome: string;
  tipo: Espaco["tipo"];
  cor: string;
  /** relativa à raiz dos dados; vazia é a própria raiz */
  pasta: string;
  criadoEm: string;
}

const COLUNAS = "e.id, e.nome, e.tipo, e.cor, e.pasta, e.criado_em AS criadoEm";

/** Quais espaços existem e quem participa de cada um. Abrir e fechar é com `ligados.ts`. */
export class Espacos {
  constructor(
    private readonly db: DatabaseSync,
    private readonly contas: Contas,
  ) {}

  criar(dados: { nome: string; tipo: Espaco["tipo"]; cor: string; dono: string; naRaiz?: boolean }): RegistroEspaco {
    const id = novoId("e");
    const agora = new Date().toISOString();
    this.db
      .prepare("INSERT INTO espacos (id, nome, tipo, cor, pasta, criado_em) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, dados.nome, dados.tipo, dados.cor, dados.naRaiz ? "" : `espacos/${id}`, agora);
    this.entrar(id, dados.dono, "dono");
    return this.buscar(id)!;
  }

  buscar(id: string): RegistroEspaco | null {
    return (this.db.prepare(`SELECT ${COLUNAS} FROM espacos e WHERE e.id = ? AND e.apagado_em IS NULL`).get(id) as RegistroEspaco | undefined) ?? null;
  }

  listar(): RegistroEspaco[] {
    return this.db.prepare(`SELECT ${COLUNAS} FROM espacos e WHERE e.apagado_em IS NULL ORDER BY e.criado_em`).all() as unknown as RegistroEspaco[];
  }

  /** O pessoal vem primeiro; os outros, na ordem em que a pessoa entrou. */
  daConta(contaId: string): Array<RegistroEspaco & { papel: Papel }> {
    return this.db
      .prepare(
        `SELECT ${COLUNAS}, m.papel FROM espacos e JOIN membros m ON m.espaco_id = e.id
          WHERE m.conta_id = ? AND e.apagado_em IS NULL
          ORDER BY e.tipo = 'pessoal' DESC, m.entrou_em, e.rowid`,
      )
      .all(contaId) as unknown as Array<RegistroEspaco & { papel: Papel }>;
  }

  renomear(id: string, muda: { nome?: string; cor?: string }): void {
    this.db
      .prepare("UPDATE espacos SET nome = COALESCE(?, nome), cor = COALESCE(?, cor) WHERE id = ?")
      .run(muda.nome ?? null, muda.cor ?? null, id);
  }

  marcarApagado(id: string): void {
    this.db.prepare("UPDATE espacos SET apagado_em = ? WHERE id = ?").run(new Date().toISOString(), id);
  }

  papelDe(espacoId: string, contaId: string): Papel | null {
    const linha = this.db
      .prepare(
        `SELECT m.papel FROM membros m JOIN espacos e ON e.id = m.espaco_id
          WHERE m.espaco_id = ? AND m.conta_id = ? AND e.apagado_em IS NULL`,
      )
      .get(espacoId, contaId) as { papel: Papel } | undefined;
    return linha?.papel ?? null;
  }

  idsDosMembros(espacoId: string): string[] {
    const linhas = this.db.prepare("SELECT conta_id FROM membros WHERE espaco_id = ? ORDER BY entrou_em, rowid").all(espacoId) as Array<{ conta_id: string }>;
    return linhas.map((l) => l.conta_id);
  }

  membros(espacoId: string): Membro[] {
    const linhas = this.db
      .prepare("SELECT conta_id, papel, entrou_em FROM membros WHERE espaco_id = ? ORDER BY entrou_em, rowid")
      .all(espacoId) as Array<{ conta_id: string; papel: Papel; entrou_em: string }>;
    return linhas.flatMap((l) => {
      const conta = this.contas.buscar(l.conta_id);
      if (!conta) return [];
      const { id, nome, cor, foto, email, vistaEm } = conta;
      return [{ id, nome, cor, foto, email, papel: l.papel, entrouEm: l.entrou_em, vistaEm }];
    });
  }

  /** Quem já está no espaço fica com o papel que tinha. */
  entrar(espacoId: string, contaId: string, papel: Papel): void {
    this.db
      .prepare("INSERT INTO membros (espaco_id, conta_id, papel, entrou_em) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING")
      .run(espacoId, contaId, papel, new Date().toISOString());
  }

  mudarPapel(espacoId: string, contaId: string, papel: Papel): void {
    if (papel !== "dono") this.exigirOutroDono(espacoId, contaId, "Passe o papel de dono para outra pessoa antes de mudar o seu.");
    this.db.prepare("UPDATE membros SET papel = ? WHERE espaco_id = ? AND conta_id = ?").run(papel, espacoId, contaId);
  }

  tirar(espacoId: string, contaId: string): void {
    this.exigirOutroDono(espacoId, contaId, "O último dono não pode sair. Passe o papel para outra pessoa ou apague o espaço.");
    this.db.prepare("DELETE FROM membros WHERE espaco_id = ? AND conta_id = ?").run(espacoId, contaId);
  }

  private exigirOutroDono(espacoId: string, contaId: string, frase: string): void {
    if (this.papelDe(espacoId, contaId) !== "dono") return;
    const donos = this.membros(espacoId).filter((m) => m.papel === "dono");
    if (donos.length <= 1) throw new ErroDaCentral(409, frase);
  }
}
