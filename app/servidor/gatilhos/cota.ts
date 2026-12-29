// Adaptado de Hermes Agent (MIT): cron/quota_hold.py (consolidação de execuções perdidas enquanto a cota da IA está fechada)
import type { RepoRotinas } from "../dados/rotinas.ts";

/** Folga após o instante informado pelo motor para garantir que a janela de cota já reabriu. */
export const FOLGA_RETORNO_COTA_MS = 60_000;

/**
 * Controla rotinas adiadas por falta de cota da IA (sem reserva pronta).
 * Mesmo que uma rotina perca vários horários durante o molho, ela fica marcada
 * uma única vez e dispara uma só vez quando a cota volta.
 */
export class ControleDeCotaRotinas {
  private readonly timersRetorno = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly repo: RepoRotinas,
    private readonly folgaMs: number = FOLGA_RETORNO_COTA_MS,
  ) {}

  estaAdiada(rotinaId: string): boolean {
    return Boolean(this.repo.obterEstadoInterno(rotinaId).adiadaEm);
  }

  /** Marca a rotina como adiada (sem duplicar) e agenda conferência para quando a cota voltar. */
  marcarAdiada(
    rotinaId: string,
    voltaEm: string | null,
    aoTentarRetomar: (rotinaId: string) => void,
    agoraIso: string,
  ): { jaEstavaAdiada: boolean } {
    const estado = this.repo.obterEstadoInterno(rotinaId);
    const jaEstavaAdiada = Boolean(estado.adiadaEm);
    this.repo.salvarEstadoInterno(rotinaId, {
      ...estado,
      adiadaEm: estado.adiadaEm ?? agoraIso,
      adiadaVoltaEm: voltaEm ?? estado.adiadaVoltaEm ?? null,
    });

    if (voltaEm) {
      this.agendarRetorno(rotinaId, voltaEm, aoTentarRetomar);
    }
    return { jaEstavaAdiada };
  }

  /** Limpa o estado de espera e devolve true se a rotina estava aguardando cota. */
  consumirAdiada(rotinaId: string): boolean {
    this.cancelarTimer(rotinaId);
    const estado = this.repo.obterEstadoInterno(rotinaId);
    if (!estado.adiadaEm) return false;
    this.repo.salvarEstadoInterno(rotinaId, {
      ...estado,
      adiadaEm: null,
      adiadaVoltaEm: null,
    });
    return true;
  }

  /** Lista os IDs de rotinas ativas que estão adiadas (opcionalmente filtrando por bot). */
  listarAdiadas(botId?: string): string[] {
    const lista = this.repo.listar(botId);
    const saida: string[] = [];
    for (const r of lista) {
      if (r.ativa && this.estaAdiada(r.id)) {
        saida.push(r.id);
      }
    }
    return saida;
  }

  cancelarTimer(rotinaId: string): void {
    const t = this.timersRetorno.get(rotinaId);
    if (t) {
      clearTimeout(t);
      this.timersRetorno.delete(rotinaId);
    }
  }

  pararTudo(): void {
    for (const t of this.timersRetorno.values()) clearTimeout(t);
    this.timersRetorno.clear();
  }

  private agendarRetorno(rotinaId: string, voltaEm: string, aoTentarRetomar: (rotinaId: string) => void): void {
    this.cancelarTimer(rotinaId);
    const alvo = new Date(voltaEm).getTime();
    if (!Number.isFinite(alvo)) return;
    const atraso = Math.max(50, alvo - Date.now() + this.folgaMs);
    const timer = setTimeout(() => {
      this.timersRetorno.delete(rotinaId);
      aoTentarRetomar(rotinaId);
    }, atraso);
    timer.unref?.();
    this.timersRetorno.set(rotinaId, timer);
  }
}
