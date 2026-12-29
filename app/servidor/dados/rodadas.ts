import type { AgrupamentoUso, ResumoUsoIa, UsoPorFonte, UsoSeparado } from "../../compartilhado/ia.ts";
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  EstadoRodada,
  MotorId,
  OrigemRodada,
  Passo,
  Rodada,
  UsoRodada,
} from "../../compartilhado/tipos.ts";
import { RepoSessoes } from "./sessoes.ts";
import { agoraIso, lerJson } from "./banco.ts";

interface LinhaRodada {
  id: string;
  conversa_id: string;
  bot_id: string;
  origem: string;
  rotina_id: string | null;
  estado: string;
  motor: string;
  modelo: string | null;
  fonte: string;
  pessoa_id: string | null;
  passos: string;
  uso: string | null;
  erro: string | null;
  iniciada_em: string;
  terminada_em: string | null;
}

export class RepoRodadas {
  readonly sessoes: RepoSessoes;
  constructor(private readonly db: DatabaseSync, private readonly nomeDaPessoa?: (id: string) => string | undefined) {
    this.sessoes = new RepoSessoes(db);
  }

  criar(dados: {
    id?: string;
    conversaId: string;
    botId: string;
    origem: OrigemRodada;
    rotinaId?: string | null;
    estado?: EstadoRodada;
    motor: MotorId;
    modelo?: string | null;
    fonte?: Rodada["fonte"];
    pessoaId?: string | null;
  }): Rodada {
    const id = dados.id ?? `r_${crypto.randomBytes(6).toString("hex")}`;
    const iniciadaEm = agoraIso();
    this.db
      .prepare(
        `INSERT INTO rodadas (
          id, conversa_id, bot_id, origem, rotina_id, estado, motor, modelo, fonte, pessoa_id,
          passos, uso, erro, iniciada_em, terminada_em
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', NULL, NULL, ?, NULL)`,
      )
      .run(
        id,
        dados.conversaId,
        dados.botId,
        dados.origem,
        dados.rotinaId ?? null,
        dados.estado ?? "fila",
        dados.motor,
        dados.modelo ?? null,
        dados.fonte ?? "conta",
        dados.pessoaId ?? null,
        iniciadaEm,
      );
    return this.buscar(id)!;
  }

  buscar(id: string): Rodada | null {
    const l = this.db.prepare("SELECT * FROM rodadas WHERE id = ?").get(id) as unknown as
      | LinhaRodada
      | undefined;
    return l ? this.mapear(l) : null;
  }

  listarPorBot(botId: string, limite = 40): Rodada[] {
    const linhas = this.db
      // A conferência da segunda IA conta no uso, mas não é tarefa do bot.
      .prepare("SELECT * FROM rodadas WHERE bot_id = ? AND origem <> 'segunda_ia' ORDER BY iniciada_em DESC LIMIT ?")
      .all(botId, limite) as unknown as LinhaRodada[];
    return linhas.map((l) => this.mapear(l));
  }

  atualizar(
    id: string,
    parcial: Partial<{
      estado: EstadoRodada;
      motor: MotorId;
      fonte: Rodada["fonte"];
      modelo: string | null;
      passos: Passo[];
      uso: UsoRodada | null;
      erro: string | null;
      terminadaEm: string | null;
    }>,
  ): Rodada | null {
    const campos: string[] = [];
    const vals: Array<string | null> = [];
    if (parcial.estado !== undefined) {
      campos.push("estado = ?");
      vals.push(parcial.estado);
    }
    if (parcial.motor !== undefined) {
      campos.push("motor = ?");
      vals.push(parcial.motor);
    }
    if (parcial.fonte !== undefined) {
      campos.push("fonte = ?");
      vals.push(parcial.fonte);
    }
    if (parcial.modelo !== undefined) {
      campos.push("modelo = ?");
      vals.push(parcial.modelo);
    }
    if (parcial.passos !== undefined) {
      campos.push("passos = ?");
      vals.push(JSON.stringify(parcial.passos));
    }
    if (parcial.uso !== undefined) {
      campos.push("uso = ?");
      vals.push(parcial.uso ? JSON.stringify(parcial.uso) : null);
    }
    if (parcial.erro !== undefined) {
      campos.push("erro = ?");
      vals.push(parcial.erro);
    }
    if (parcial.terminadaEm !== undefined) {
      campos.push("terminada_em = ?");
      vals.push(parcial.terminadaEm);
    }
    if (campos.length > 0) {
      vals.push(id);
      this.db.prepare(`UPDATE rodadas SET ${campos.join(", ")} WHERE id = ?`).run(...vals);
    }
    return this.buscar(id);
  }

  /** Ao reiniciar o processo, marca rodadas que ficaram abertas como interrompidas. */
  encerrarOrfas(): void {
    const agora = agoraIso();
    this.db
      .prepare(
        "UPDATE rodadas SET estado = 'interrompida', terminada_em = ? WHERE estado IN ('fila', 'rodando')",
      )
      .run(agora);
    this.db
      .prepare("UPDATE mensagens SET parcial = 0 WHERE parcial = 1")
      .run();
  }

  resumoUso(dias: number, por: AgrupamentoUso, fuso = "UTC"): ResumoUsoIa {
    const d = Math.max(1, Math.min(365, Math.floor(dias || 30)));
    const desde = new Date(Date.now() - d * 86_400_000).toISOString();

    const linhasRodadas = this.db
      .prepare("SELECT bot_id, pessoa_id, rotina_id, motor, fonte, origem, iniciada_em, uso FROM rodadas WHERE iniciada_em >= ? ORDER BY iniciada_em ASC")
      .all(desde) as unknown as LinhaRodada[];

    const nomesBots = new Map<string, string>();
    for (const r of this.db.prepare("SELECT id, nome FROM bots").all() as Array<{ id: string; nome: string }>) {
      nomesBots.set(r.id, r.nome);
    }
    const nomesRotinas = new Map<string, string>();
    for (const r of this.db.prepare("SELECT id, nome FROM rotinas").all() as Array<{ id: string; nome: string }>) {
      nomesRotinas.set(r.id, r.nome);
    }

    const rotulosOrigem: Record<string, string> = {
      conversa: "Conversas",
      rotina: "Rotinas",
      iniciativa: "Iniciativa",
      grupo: "Grupos",
      bot: "Entre bots",
      segunda_ia: "Segunda IA",
    };

    const motores: Record<string, string> = { claude: "Claude", codex: "Codex", api: "Chave de API", antigravity: "Antigravity", simulado: "Simulado" };
    const data = new Intl.DateTimeFormat("sv-SE", { timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit" });
    const total = { chave: "total", nome: "Total", ...emBranco() };
    const grupos = new Map<string, ResumoUsoIa["linhas"][number]>();
    const diasMapa = new Map<string, ResumoUsoIa["porDia"][number]>();
    for (const row of linhasRodadas) {
      const uso = lerJson<UsoRodada | null>(row.uso, null);
      const dia = data.format(new Date(row.iniciada_em));
      const somar = (grupo: UsoSeparado) => {
        for (const alvo of [grupo, row.fonte === "chave" ? grupo.chaveApi : grupo.conta]) {
          alvo.rodadas++;
          alvo.entrada += uso?.entrada ?? 0;
          alvo.saida += uso?.saida ?? 0;
          alvo.cache += uso?.cache ?? 0;
          alvo.custoUsd += uso?.custoUsd ?? 0;
        }
      };
      somar(total);
      let chave: string;
      let nome: string;
      if (por === "bot") {
        chave = row.bot_id;
        nome = nomesBots.get(row.bot_id) ?? row.bot_id;
      } else if (por === "pessoa") {
        chave = row.pessoa_id ?? "automatico";
        nome = row.pessoa_id ? grupos.get(chave)?.nome ?? this.nomeDaPessoa?.(chave) ?? "Pessoa que saiu" : "Automático";
      } else if (por === "motor") {
        chave = row.motor;
        nome = motores[chave] ?? chave;
      } else if (por === "dia") {
        chave = nome = dia;
      } else if (por === "rotina") {
        chave = row.rotina_id ?? "sem_rotina";
        nome = row.rotina_id ? (nomesRotinas.get(row.rotina_id) ?? row.rotina_id) : "Sem rotina";
      } else {
        chave = row.origem;
        nome = rotulosOrigem[row.origem] ?? row.origem;
      }

      const atual = grupos.get(chave) ?? { chave, nome, ...emBranco() };
      somar(atual);
      grupos.set(chave, atual);
      const regDia = diasMapa.get(dia) ?? { dia, ...emBranco() };
      somar(regDia);
      diasMapa.set(dia, regDia);
    }

    return {
      desde,
      total,
      linhas: [...grupos.values()].sort((a, b) => por === "dia" ? a.chave.localeCompare(b.chave) : b.custoUsd - a.custoUsd || b.rodadas - a.rodadas),
      porDia: [...diasMapa.values()].sort((a, b) => a.dia.localeCompare(b.dia)),
    };
  }

  private mapear(l: LinhaRodada): Rodada {
    return {
      id: l.id,
      conversaId: l.conversa_id,
      botId: l.bot_id,
      origem: l.origem as OrigemRodada,
      rotinaId: l.rotina_id,
      estado: l.estado as EstadoRodada,
      motor: l.motor as MotorId,
      modelo: l.modelo,
      fonte: l.fonte as Rodada["fonte"],
      pessoaId: l.pessoa_id,
      passos: lerJson<Passo[]>(l.passos, []),
      uso: lerJson<UsoRodada | null>(l.uso, null),
      erro: l.erro,
      iniciadaEm: l.iniciada_em,
      terminadaEm: l.terminada_em,
    };
  }
}

function emBranco(): UsoSeparado {
  const vazio = (): UsoPorFonte => ({ rodadas: 0, entrada: 0, saida: 0, cache: 0, custoUsd: 0 });
  return { ...vazio(), conta: vazio(), chaveApi: vazio() };
}
