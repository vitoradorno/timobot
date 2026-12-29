import { Cron } from "croner";
import {
  calcularProximaExecucao,
  cronParaFrase,
  fraseParaCron,
  fusoValido,
  proximasExecucoes,
  validarCron,
} from "../../compartilhado/rotina.ts";
import type { Rotina } from "../../compartilhado/tipos.ts";

export { calcularProximaExecucao, cronParaFrase, fraseParaCron, fusoValido, proximasExecucoes, validarCron };

/** Mantido em 2 h para compatibilidade com a função utilitária legada `rotinaPerdida`. */
export const JANELA_ROTINA_PERDIDA_MS = 2 * 60 * 60 * 1000;

/** Janela usada na partida do Timobot: recupera o que ficou para trás nas últimas 12 horas. */
export const JANELA_ATRASO_PARTIDA_MS = 12 * 60 * 60 * 1000;

export interface AtrasoDetectado {
  marcadaPara: Date;
  atrasoMs: number;
  aviso: string;
}

function formatarDuracaoCurta(ms: number): string {
  const minutosTotais = Math.max(1, Math.round(ms / 60_000));
  if (minutosTotais < 60) return `${minutosTotais} min`;
  const horas = Math.floor(minutosTotais / 60);
  const mins = minutosTotais % 60;
  return mins === 0 ? `${horas} h` : `${horas} h ${mins} min`;
}

function formatarHoraNoFuso(data: Date, fuso: string): string {
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone: fuso,
      hour: "2-digit",
      minute: "2-digit",
    }).format(data);
  } catch {
    return data.toISOString();
  }
}

/**
 * Descobre se a rotina de horário perdeu uma ou mais execuções dentro da janela (padrão: 12 h)
 * enquanto o app esteve desligado. Sempre consolida em uma única execução atrasada.
 */
export function detectarAtrasoNaPartida(
  rotina: Pick<Rotina, "ativa" | "cron" | "fuso" | "ultimaEm" | "criadaEm"> & { gatilho?: Rotina["gatilho"] },
  agora: Date = new Date(),
  janelaMs: number = JANELA_ATRASO_PARTIDA_MS,
): AtrasoDetectado | null {
  if (!rotina.ativa) return null;
  if (rotina.gatilho && rotina.gatilho.tipo !== "horario") return null;

  const referencia = new Date(rotina.ultimaEm ?? rotina.criadaEm);
  if (Number.isNaN(referencia.getTime())) return null;

  const limiteInferior = new Date(agora.getTime() - janelaMs);
  const inicio = referencia.getTime() > limiteInferior.getTime() ? referencia : limiteInferior;
  if (inicio.getTime() >= agora.getTime()) return null;

  let ultimaMarcada: Date | null = null;
  let job: Cron | null = null;
  try {
    job = new Cron(rotina.cron.trim(), { timezone: rotina.fuso, mode: "5-part", paused: true });
    let cursor = inicio;
    // Percorre ocorrências dentro da janela para pegar a mais recente que ficou para trás.
    for (let i = 0; i < 1000; i++) {
      const proxima = job.nextRun(cursor);
      if (!proxima) break;
      const ms = proxima.getTime();
      if (ms > agora.getTime()) break;
      if (ms <= cursor.getTime()) {
        cursor = new Date(cursor.getTime() + 60_000);
        continue;
      }
      ultimaMarcada = proxima;
      cursor = proxima;
    }
  } catch {
    return null;
  } finally {
    job?.stop();
  }

  if (!ultimaMarcada) return null;
  const atrasoMs = agora.getTime() - ultimaMarcada.getTime();
  if (atrasoMs < 0 || atrasoMs >= janelaMs) return null;

  const hora = formatarHoraNoFuso(ultimaMarcada, rotina.fuso);
  const atrasoTexto = formatarDuracaoCurta(atrasoMs);
  return {
    marcadaPara: ultimaMarcada,
    atrasoMs,
    aviso: `Aviso: esta rotina estava marcada para ${hora} e atrasou ${atrasoTexto} porque a máquina estava desligada.`,
  };
}

/**
 * Compatibilidade com a assinatura antiga (janela de 2 h por padrão, aceita janela customizada).
 */
export function rotinaPerdida(
  rotina: Pick<Rotina, "ativa" | "cron" | "fuso" | "ultimaEm" | "criadaEm">,
  agora: Date = new Date(),
  janelaMs: number = JANELA_ROTINA_PERDIDA_MS,
): boolean {
  return detectarAtrasoNaPartida(rotina, agora, janelaMs) !== null;
}
