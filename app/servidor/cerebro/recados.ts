// Adaptado de Rakazo (Apache-2.0): packages/db/src/threads/thread-steering.ts e OpenMausBot (Apache-2.0): server/index.ts
import type { RepoMensagens } from "../dados/mensagens.ts";
import type { Barramento } from "../barramento.ts";
import type { EntradaRodada } from "./rodadas.ts";
import { FECHANDO, OUVINDO } from "./paradas.ts";

export type Correcao = EntradaRodada & { mensagemId: string; pessoaId: string | null };

/** Cada confirmação pertence àquela tarefa. Uma promessa atrasada nunca pode parar a próxima. */
export class Recados {
  private readonly pendentes = new Map<string, Correcao>();
  private anterior = Promise.resolve();
  orientar?: (entrada: Correcao) => Promise<boolean>;

  constructor(
    private readonly rodadaId: string, private readonly abortar: AbortController,
    private readonly mensagens: RepoMensagens, private readonly barramento: Barramento,
  ) {}

  receber(entrada: Correcao): void {
    const id = entrada.mensagemId;
    this.mensagens.marcarRecado(id, "pendente");
    this.pendentes.set(id, entrada);
    this.anterior = this.anterior.then(async () => {
      if (!this.pendentes.has(id) || this.abortar.signal.aborted) return;
      let aceitou = false;
      try { aceitou = await this.orientar?.(entrada) ?? false; }
      catch { /* Motor indisponível. A próxima rodada assume a mensagem. */ }
      if (!this.pendentes.has(id) || this.abortar.signal.aborted) return;
      if (!aceitou) this.abortar.abort(OUVINDO);
      else this.avisar(id, "entregue");
    });
  }

  lido(id: string): void {
    if (!this.pendentes.delete(id)) return;
    // Alguns motores confirmam no fluxo antes de resolver a promessa de envio.
    if (this.mensagens.buscar(id)?.noMeio !== "entregue") this.avisar(id, "entregue");
    this.avisar(id, "lida");
  }

  ids(): string[] {
    return [...this.pendentes.keys()];
  }

  concluir(cancelar: boolean, fechando = false): Correcao[] {
    const pendentes = [...this.pendentes.values()];
    this.pendentes.clear();
    this.orientar = undefined;
    if (fechando || this.abortar.signal.reason === FECHANDO) return [];
    for (const entrada of pendentes) this.avisar(entrada.mensagemId, cancelar ? null : "pendente");
    return cancelar ? [] : pendentes;
  }

  private avisar(id: string, estado: "pendente" | "entregue" | "lida" | null): void {
    const mensagem = this.mensagens.marcarRecado(id, estado, this.rodadaId);
    if (mensagem) this.barramento.emitir({ tipo: "mensagem", mensagem });
  }
}
