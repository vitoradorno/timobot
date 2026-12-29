import type { TarefaNoNavegador } from "../computador/navegacao.ts";

type Tarefa = Pick<TarefaNoNavegador, "botId" | "rodadaId" | "sinal">;
type Espera = { rodadaId: string; concluir: (aceita: boolean) => void };

export class ReservaDoComputador {
  private readonly donos = new Map<string, string>();
  private readonly esperas = new Map<string, Set<Espera>>();

  constructor(private readonly prazo = 60_000) {}

  reservar(tarefa: Tarefa, desistencia?: AbortSignal): Promise<boolean> {
    const { botId, rodadaId } = tarefa;
    const sinal = desistencia ? AbortSignal.any([tarefa.sinal, desistencia]) : tarefa.sinal;
    if (sinal.aborted) return Promise.resolve(false);
    if (!this.donos.has(botId)) this.donos.set(botId, rodadaId);
    if (this.donos.get(botId) === rodadaId) return Promise.resolve(true);

    return new Promise((resolve) => {
      const fila = this.esperas.get(botId) ?? new Set<Espera>();
      const desistir = () => espera.concluir(false);
      const timer = setTimeout(desistir, this.prazo);
      const espera: Espera = { rodadaId, concluir: (aceita) => {
        clearTimeout(timer);
        sinal.removeEventListener("abort", desistir);
        fila.delete(espera);
        if (!fila.size) this.esperas.delete(botId);
        resolve(aceita);
      } };
      fila.add(espera);
      this.esperas.set(botId, fila);
      sinal.addEventListener("abort", desistir, { once: true });
    });
  }

  liberar({ botId, rodadaId }: Tarefa): void {
    const fila = this.esperas.get(botId);
    for (const espera of fila ?? []) if (espera.rodadaId === rodadaId) espera.concluir(false);
    if (this.donos.get(botId) !== rodadaId) return;
    this.donos.delete(botId);
    for (const espera of fila ?? []) {
      if (!this.donos.has(botId)) this.donos.set(botId, espera.rodadaId);
      if (this.donos.get(botId) === espera.rodadaId) espera.concluir(true);
    }
  }
}

const porEspaco = new WeakMap<object, ReservaDoComputador>();
export function reservaDoComputador(computadores: object): ReservaDoComputador {
  let reserva = porEspaco.get(computadores);
  if (!reserva) porEspaco.set(computadores, reserva = new ReservaDoComputador());
  return reserva;
}
