import type { DatabaseSync } from "node:sqlite";
import { envolverDadoExterno } from "./contratos.ts";

export const LIMITE_RAJADA_EMAILS = 10;
export const JANELA_RAJADA_MS = 60_000;
export const LIMITE_TEXTO_RAJADA = 32_000;
export const LIMITE_ITENS_LISTA_RAJADA = 50;
export const TTL_VISTOS_DIAS = 14;
/** Quanto do texto de cada e-mail fica guardado para o caso de vários virarem uma tarefa só. */
export const LIMITE_PREVIA_NA_FILA = 3_000;
/** Depois de uma falha antes da conversa, a entrega continua na fila e é tentada de novo sozinha. */
export const ESPERAS_DE_NOVA_TENTATIVA_MS = [1, 5, 15, 30].map((minutos) => minutos * 60_000);

export type OrigemEntrega = "email" | "chamada" | "canal" | "arquivo" | "rotina";

export interface MetaEntregaEmail {
  de?: string;
  assunto?: string;
  data?: string;
  previa?: string;
  /** caminhos na pasta do bot */
  anexos?: string[];
}

export interface EntregaFila {
  id: number;
  rotinaId: string;
  origem: OrigemEntrega;
  contexto: string;
  meta: MetaEntregaEmail | null;
  rodadaId: string | null;
  criadaEm: string;
}

interface LinhaFila {
  id: number;
  rotina_id: string;
  origem: string;
  contexto: string;
  meta: string | null;
  rodada_id: string | null;
  criada_em: string;
}

export interface PedidoEnfileirar {
  rotinaId: string;
  origem: OrigemEntrega;
  /** Identificador único da entrega (e-mail ou chave de idempotência da chamada). */
  marca?: string | null;
  contexto: string;
  meta?: MetaEntregaEmail | null;
  agoraIso: string;
  ttlDias?: number;
}

export interface ResultadoEnfileirar {
  duplicada: boolean;
  id: number | null;
}

/**
 * Fila persistente de entregas de gatilhos (e-mail e chamada de fora).
 * Grava a marca em `gatilhos_vistos` e o conteúdo em `gatilhos_fila` na mesma transação:
 * nada se perde com rotina ocupada, falta de cota ou reinício do servidor, e nada se repete.
 */
export class FilaDeEntregas {
  constructor(private readonly db: DatabaseSync) {}

  enfileirar(pedido: PedidoEnfileirar): ResultadoEnfileirar {
    const ttlDias = pedido.ttlDias ?? TTL_VISTOS_DIAS;
    const agoraMs = Date.parse(pedido.agoraIso);
    const corteIso = Number.isFinite(agoraMs)
      ? new Date(agoraMs - ttlDias * 86_400_000).toISOString()
      : null;

    this.db.exec("BEGIN IMMEDIATE");
    try {
      if (pedido.marca) {
        if (corteIso) {
          this.db
            .prepare("DELETE FROM gatilhos_vistos WHERE rotina_id = ? AND em < ?")
            .run(pedido.rotinaId, corteIso);
        }
        const inseriuVisto = this.db
          .prepare("INSERT OR IGNORE INTO gatilhos_vistos (rotina_id, marca, em) VALUES (?, ?, ?)")
          .run(pedido.rotinaId, pedido.marca, pedido.agoraIso);
        if (inseriuVisto.changes === 0) {
          this.db.exec("COMMIT");
          return { duplicada: true, id: null };
        }
      }

      const metaJson = pedido.meta ? JSON.stringify(pedido.meta) : null;
      const res = this.db
        .prepare(
          `INSERT INTO gatilhos_fila (rotina_id, origem, contexto, meta, rodada_id, criada_em)
           VALUES (?, ?, ?, ?, NULL, ?)`,
        )
        .run(pedido.rotinaId, pedido.origem, pedido.contexto, metaJson, pedido.agoraIso);

      this.db.exec("COMMIT");
      return { duplicada: false, id: Number(res.lastInsertRowid) };
    } catch (erro) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // Ignora erro de rollback se a transação já caiu.
      }
      throw erro;
    }
  }

  jaVisto(rotinaId: string, marca: string, agoraIso?: string, ttlDias = TTL_VISTOS_DIAS): boolean {
    const linha = this.db
      .prepare("SELECT em FROM gatilhos_vistos WHERE rotina_id = ? AND marca = ?")
      .get(rotinaId, marca) as { em: string } | undefined;
    if (!linha) return false;
    if (!agoraIso) return true;
    const vistoMs = Date.parse(linha.em);
    const agoraMs = Date.parse(agoraIso);
    if (!Number.isFinite(vistoMs) || !Number.isFinite(agoraMs)) return true;
    return agoraMs - vistoMs < ttlDias * 86_400_000;
  }

  listarPendentes(rotinaId: string): EntregaFila[] {
    const linhas = this.db
      .prepare(
        `SELECT id, rotina_id, origem, contexto, meta, rodada_id, criada_em
         FROM gatilhos_fila
         WHERE rotina_id = ?
         ORDER BY id ASC`,
      )
      .all(rotinaId) as unknown as LinhaFila[];
    return linhas.map(mapearLinha);
  }

  rotinasComPendencia(): string[] {
    const linhas = this.db
      .prepare("SELECT DISTINCT rotina_id FROM gatilhos_fila ORDER BY id ASC")
      .all() as Array<{ rotina_id: string }>;
    return linhas.map((l) => l.rotina_id);
  }

  contarPendentes(rotinaId: string): number {
    const r = this.db
      .prepare("SELECT COUNT(*) AS n FROM gatilhos_fila WHERE rotina_id = ?")
      .get(rotinaId) as { n: number };
    return r?.n ?? 0;
  }

  /** Anota que a tarefa destas entregas começou. Se o servidor cair, a próxima vez sabe que não é a primeira. */
  marcarRodada(ids: number[], rodadaId: string | null): void {
    if (ids.length === 0) return;
    const lugares = ids.map(() => "?").join(", ");
    this.db.prepare(`UPDATE gatilhos_fila SET rodada_id = ? WHERE id IN (${lugares})`).run(rodadaId, ...ids);
  }

  remover(ids: number[]): void {
    if (ids.length === 0) return;
    const lugares = ids.map(() => "?").join(", ");
    this.db.prepare(`DELETE FROM gatilhos_fila WHERE id IN (${lugares})`).run(...ids);
  }

  contem(id: number): boolean {
    return this.db.prepare("SELECT 1 FROM gatilhos_fila WHERE id = ?").get(id) !== undefined;
  }

  limparRotina(rotinaId: string): void {
    this.db.prepare("DELETE FROM gatilhos_fila WHERE rotina_id = ?").run(rotinaId);
  }
}

function mapearLinha(l: LinhaFila): EntregaFila {
  let meta: MetaEntregaEmail | null = null;
  if (l.meta) {
    try {
      meta = JSON.parse(l.meta) as MetaEntregaEmail;
    } catch {
      meta = null;
    }
  }
  return {
    id: l.id,
    rotinaId: l.rotina_id,
    origem: l.origem as OrigemEntrega,
    contexto: l.contexto,
    meta,
    rodadaId: l.rodada_id,
    criadaEm: l.criada_em,
  };
}

/**
 * Escolhe o próximo lote da fila de uma rotina.
 * Em condições normais consome uma entrega por vez, em ordem.
 * Em rajada (mais de 10 e-mails acumulados ou forçado pela taxa recente), junta só o que couber no resumo.
 */
export function montarLoteDaFila(
  pendentes: EntregaFila[],
  forcarRajadaEmail = false,
): { ids: number[]; contextoExterno: string; ehRajada: boolean; quantidade: number } {
  const primeira = pendentes[0];
  if (primeira.origem === "email") {
    const seguidos: EntregaFila[] = [];
    for (const item of pendentes) {
      if (item.origem !== "email" || seguidos.length === LIMITE_ITENS_LISTA_RAJADA) break;
      seguidos.push(item);
    }
    if (seguidos.length > LIMITE_RAJADA_EMAILS || (forcarRajadaEmail && seguidos.length > 1)) {
      const lote = formatarRajadaEmails(seguidos);
      if (lote.quantidade > 1) {
        return { ...lote, ids: seguidos.slice(0, lote.quantidade).map((e) => e.id), ehRajada: true };
      }
    }
  }
  return {
    ids: [primeira.id],
    contextoExterno: primeira.contexto,
    ehRajada: false,
    quantidade: 1,
  };
}

function formatarRajadaEmails(entregas: EntregaFila[]) {
  const linhas: string[] = [];
  // O espaço é dividido por igual: com poucos e-mails cabe quase tudo de cada um, com muitos só o começo.
  const porEmail = Math.max(180, Math.min(LIMITE_PREVIA_NA_FILA, Math.floor(LIMITE_TEXTO_RAJADA / entregas.length) - 300));
  let tamanho = 0;

  for (const [i, { meta }] of entregas.entries()) {
    if (!meta) break;
    const bloco = [
      `${i + 1}. De: ${meta?.de || "(remetente desconhecido)"} | Assunto: ${meta?.assunto || "(sem assunto)"}${meta?.data ? ` | ${meta.data}` : ""}`,
      ...(meta?.anexos?.length ? [`   Anexos salvos na pasta do bot: ${meta.anexos.join(", ")}`] : []),
      ...(meta?.previa ? [`   Trecho: ${meta.previa.slice(0, porEmail).toWellFormed()}`] : []),
    ].join("\n");
    if (tamanho + bloco.length > LIMITE_TEXTO_RAJADA) break;
    linhas.push(bloco);
    tamanho += bloco.length + 1;
  }

  // Só saem da fila os e-mails que de fato couberam neste resumo.
  const quantidade = linhas.length;
  const resumo = `Chegaram ${quantidade} e-mails em sequência para esta rotina. Resumo agrupado em uma única tarefa:\n\n`;
  const contextoExterno = envolverDadoExterno("email", resumo + linhas.join("\n"), { rajada: "true", total: String(quantidade) });
  return { quantidade, contextoExterno };
}

export interface ExecucaoConsumidor {
  resultado: string;
}

export interface LoteDaFila {
  contextoExterno: string;
  idsFila: number[];
  /** a tarefa deste lote já tinha começado quando o servidor parou */
  retomada: boolean;
}

/**
 * Consumidor único por rotina: drena entregas de `gatilhos_fila` em ordem,
 * junta rajadas de e-mail e para em caso de cota fechada ou erro antes da conversa.
 * O que falhou continua na fila e é tentado de novo, com espera crescente.
 */
export class ConsumidorFilaRotinas {
  private readonly drenando = new Set<string>();
  private readonly rajadaEmailRecente = new Map<string, number[]>();
  private readonly tentativas = new Map<string, number>();
  private readonly novasTentativas = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly fila: FilaDeEntregas,
    private readonly agora: () => Date,
    private readonly estaParado: () => boolean,
    private readonly estaOcupada: (rotinaId: string) => boolean,
    private readonly estaAtiva: (rotinaId: string) => boolean,
    private readonly executar: (rotinaId: string, lote: LoteDaFila) => Promise<ExecucaoConsumidor | null>,
    private readonly esperasMs: number[] = ESPERAS_DE_NOVA_TENTATIVA_MS,
  ) {}

  estaDrenando(rotinaId: string): boolean {
    return this.drenando.has(rotinaId);
  }

  cancelarNovaTentativa(rotinaId: string): void {
    clearTimeout(this.novasTentativas.get(rotinaId));
    this.novasTentativas.delete(rotinaId);
  }

  pararTudo(): void {
    for (const id of [...this.novasTentativas.keys()]) this.cancelarNovaTentativa(id);
  }

  /** Nunca rejeita: quem chama não espera, e uma promessa rejeitada sem dono derruba o servidor. */
  async drenar(rotinaId: string): Promise<void> {
    if (this.estaParado() || this.drenando.has(rotinaId) || this.estaOcupada(rotinaId)) return;
    if (this.novasTentativas.has(rotinaId)) return;
    this.drenando.add(rotinaId);
    let falhou = false;
    try {
      while (!this.estaParado()) {
        if (!this.estaAtiva(rotinaId) || this.estaOcupada(rotinaId)) break;
        const pendentes = this.fila.listarPendentes(rotinaId);
        if (pendentes.length === 0) break;

        const agoraMs = this.agora().getTime();
        const recentes = (this.rajadaEmailRecente.get(rotinaId) ?? []).filter((t) => agoraMs - t < JANELA_RAJADA_MS);
        const lote = montarLoteDaFila(pendentes, recentes.length >= LIMITE_RAJADA_EMAILS);
        if (pendentes[0].origem === "email") {
          for (let i = 0; i < lote.quantidade; i++) recentes.push(agoraMs);
          this.rajadaEmailRecente.set(rotinaId, recentes);
        }

        const exec = await this.executar(rotinaId, {
          contextoExterno: lote.contextoExterno,
          idsFila: lote.ids,
          retomada: pendentes.some((p) => p.rodadaId !== null && lote.ids.includes(p.id)),
        });
        if (!exec || this.estaParado()) break;
        if (this.fila.contem(lote.ids[0])) {
          // Sem cota, quem chama de volta é o controle de cota.
          falhou = exec.resultado !== "adiada";
          break;
        }
        this.tentativas.delete(rotinaId);
      }
    } catch (erro) {
      if (!this.estaParado()) {
        falhou = true;
        console.error("A fila de uma rotina parou:", erro instanceof Error ? erro.message : erro);
      }
    } finally {
      this.drenando.delete(rotinaId);
    }
    if (falhou) this.tentarDeNovo(rotinaId);
  }

  private tentarDeNovo(rotinaId: string): void {
    const vezes = this.tentativas.get(rotinaId) ?? 0;
    this.tentativas.set(rotinaId, vezes + 1);
    // Quem falhou pode ter sido pausada agora; religar já esvazia a fila.
    if (this.estaParado() || !this.estaAtiva(rotinaId)) return;
    const espera = this.esperasMs[Math.min(vezes, this.esperasMs.length - 1)];
    const relogio = setTimeout(() => {
      this.novasTentativas.delete(rotinaId);
      void this.drenar(rotinaId);
    }, espera);
    relogio.unref?.();
    this.novasTentativas.set(rotinaId, relogio);
  }
}
