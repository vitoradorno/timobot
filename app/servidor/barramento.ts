import type { WebSocket } from "ws";
import type { EventoServidor } from "../compartilhado/tipos.ts";

/** `contaId` vem preenchido quando o evento foi só para uma pessoa. */
type Ouvinte = (evento: EventoServidor, contaId: string | null) => void;

export class Barramento {
  /** cada janela aberta e a conta de quem está nela; null só em teste sem login */
  private readonly clientes = new Map<WebSocket, string | null>();
  private readonly ouvintes = new Set<Ouvinte>();

  /** Troca o que é de cada pessoa (não lidas, rascunho, aparência) antes de o evento sair para ela. */
  personalizar: ((evento: EventoServidor, contaId: string) => EventoServidor) | null = null;

  adicionarCliente(ws: WebSocket, versao: string, contaId: string | null = null): void {
    this.clientes.set(ws, contaId);
    ws.on("close", () => {
      this.clientes.delete(ws);
    });
    ws.on("error", () => {
      this.clientes.delete(ws);
    });
    this.enviar(ws, JSON.stringify({ tipo: "ola", versao } satisfies EventoServidor));
  }

  ouvir(fn: Ouvinte): () => void {
    this.ouvintes.add(fn);
    return () => {
      this.ouvintes.delete(fn);
    };
  }

  /**
   * Ligado por `avisos/servico.ts`: `notificacao` não sai mais para o espaço todo. Quem ouve aqui dentro
   * continua recebendo; para as janelas, o serviço manda só a quem deve saber, com as regras de avisos.
   */
  notificacaoSoPorPessoa = false;

  /** Para todo mundo do espaço. */
  emitir(evento: EventoServidor): void {
    if (evento.tipo === "notificacao" && this.notificacaoSoPorPessoa) return this.contar(evento, null);
    const comum = JSON.stringify(evento);
    const porConta = new Map<string, string>();
    for (const [ws, contaId] of this.clientes) {
      let carga = comum;
      if (contaId && this.personalizar) {
        carga = porConta.get(contaId) ?? this.cargaDe(evento, contaId, comum);
        porConta.set(contaId, carga);
      }
      this.enviar(ws, carga);
    }
    this.contar(evento, null);
  }

  /** Só para as janelas de uma pessoa. */
  emitirPara(contaId: string, evento: EventoServidor): void {
    const carga = this.cargaDe(evento, contaId, JSON.stringify(evento));
    for (const [ws, dono] of this.clientes) {
      if (dono === contaId) this.enviar(ws, carga);
    }
    this.contar(evento, contaId);
  }

  /** Quem está com o espaço aberto agora. */
  presentes(): Set<string> {
    return new Set([...this.clientes.values()].filter((c): c is string => c !== null));
  }

  fecharTodos(): void {
    for (const ws of this.clientes.keys()) {
      try {
        ws.close(1001, "Servidor encerrando");
      } catch {
        // Ignora erro ao encerrar socket já fechado.
      }
    }
    this.clientes.clear();
  }

  private cargaDe(evento: EventoServidor, contaId: string, comum: string): string {
    const dela = this.personalizar?.(evento, contaId) ?? evento;
    return dela === evento ? comum : JSON.stringify(dela);
  }

  private contar(evento: EventoServidor, contaId: string | null): void {
    for (const fn of this.ouvintes) {
      try {
        fn(evento, contaId);
      } catch {
        // Ouvinte interno não deve derrubar a entrega dos demais.
      }
    }
  }

  private enviar(ws: WebSocket, carga: string): void {
    if (ws.readyState !== ws.OPEN) return;
    try {
      ws.send(carga);
    } catch {
      this.clientes.delete(ws);
    }
  }
}
