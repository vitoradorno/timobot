import type { DatabaseSync } from "node:sqlite";
import type { MotorId } from "../../compartilhado/tipos.ts";
import { agoraIso, lerJson } from "./banco.ts";

export interface DestinoSessao {
  botId: string;
  conversaId: string;
  motor: MotorId;
  credencial: string;
}

export interface SessaoMotor {
  sessao: string | null;
  vistaAte: string | null;
}

export class RepoSessoes {
  constructor(private readonly db: DatabaseSync) {}

  buscar(d: DestinoSessao): SessaoMotor {
    const l = this.db.prepare(`SELECT sessao, vista_ate AS vistaAte FROM sessoes_motor
      WHERE bot_id=? AND conversa_id=? AND motor=? AND credencial=?`)
      .get(d.botId, d.conversaId, d.motor, d.credencial);
    return l ? { sessao: l.sessao as string | null, vistaAte: l.vistaAte as string | null } : { sessao: null, vistaAte: null };
  }

  salvar(d: DestinoSessao, sessao: string, vistaAte: string | null): void {
    this.db.prepare(`INSERT INTO sessoes_motor (bot_id, conversa_id, motor, credencial, sessao, vista_ate, atualizada_em)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM bots WHERE id=?)
      ON CONFLICT(bot_id, conversa_id, motor, credencial) DO UPDATE SET
      sessao=excluded.sessao, vista_ate=excluded.vista_ate, atualizada_em=excluded.atualizada_em`)
      .run(d.botId, d.conversaId, d.motor, d.credencial, sessao, vistaAte, agoraIso(), d.botId);
  }

  /** A migração traz só a data. Para as novas, o número de linha desempata mensagens do mesmo milissegundo.
   * As pendentes são de colegas que escreveram enquanto o bot respondia, ou ainda estão na fila. */
  ler(conversaId: string, vistaAte: string | null, ignorar: string[]) {
    const antiga = vistaAte && !vistaAte.startsWith("{") ? vistaAte : "";
    const marca = lerJson<{ linha: number; pendentes: string[] }>(vistaAte, { linha: 0, pendentes: [] });
    const ultima = () => Number(this.db.prepare("SELECT MAX(rowid) AS linha FROM mensagens WHERE conversa_id=?")
      .get(conversaId)?.linha ?? 0);
    const inicio = ultima();
    const linhas = this.db.prepare(`SELECT m.id, b.nome AS bot, r.nome AS rotina, i.nome AS item, i.tipo AS tipoItem
      FROM mensagens m LEFT JOIN bots b ON b.id=m.bot_id LEFT JOIN rodadas rd ON rd.id=m.rodada_id
      LEFT JOIN rotinas r ON r.id=rd.rotina_id LEFT JOIN biblioteca i ON i.id=m.item_id
      WHERE m.conversa_id=? AND m.criada_em>? AND (m.rowid>? OR m.id IN (SELECT value FROM json_each(?)))
      AND m.parcial=0 AND m.tipo!='erro' AND m.id NOT IN (SELECT value FROM json_each(?))
      ORDER BY m.rowid DESC LIMIT 31`).all(conversaId, antiga, marca.linha, JSON.stringify(marca.pendentes),
        JSON.stringify(ignorar)) as unknown as LinhaContexto[];
    return {
      linhas,
      concluir: (rodadaId: string, naFila: string[]) => {
        const pendentes = this.db.prepare(`SELECT id FROM mensagens WHERE conversa_id=? AND
          ((rowid>? AND rodada_id IS NOT ?) OR parcial=1 OR id IN (SELECT value FROM json_each(?)))`)
          .all(conversaId, inicio, rodadaId, JSON.stringify(naFila)).map((l) => String(l.id));
        return JSON.stringify({ linha: ultima(), pendentes });
      },
    };
  }
}

export interface LinhaContexto {
  id: string;
  bot: string | null;
  rotina: string | null;
  item: string | null;
  tipoItem: string | null;
}
