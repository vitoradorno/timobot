import type { WebSocket } from "ws";
import type { EventoServidor } from "../../compartilhado/tipos.ts";

export interface QuemEsta {
  contaId: string;
  sessaoId: string;
  espacoId: string;
}

interface Alvo extends Partial<QuemEsta> {
  /** poupa esta sessão: trocar a senha não derruba quem trocou */
  menosSessao?: string;
}

/** Código de fechamento do WebSocket que a tela lê como "perdeu o acesso", e não como queda de rede. */
export const FECHOU_SEM_ACESSO = 4401;

/** Tudo que está aberto agora: janelas, telas de computador e vídeos. É por aqui que o acesso cai na hora. */
export class Conexoes {
  private readonly abertas = new Map<object, { quem: QuemEsta; fechar: (motivo: string) => void }>();

  adicionar(ws: WebSocket, quem: QuemEsta, tempoReal: boolean): void {
    this.abertas.set(ws, {
      quem,
      fechar: (motivo) => {
        if (tempoReal && ws.readyState === ws.OPEN) ws.send(JSON.stringify({ tipo: "saiu", motivo } satisfies EventoServidor));
        ws.close(FECHOU_SEM_ACESSO);
        // Quem ignora o pedido de fechar não pode continuar ouvindo.
        setTimeout(() => ws.terminate(), 1_000).unref();
      },
    });
    ws.on("close", () => this.abertas.delete(ws));
  }

  /** Pedido em andamento, como o vídeo do computador, que fica aberto por horas. Devolve como tirar da lista. */
  acompanhar(quem: QuemEsta, abortar: AbortController): () => void {
    this.abertas.set(abortar, { quem, fechar: () => abortar.abort() });
    return () => {
      this.abertas.delete(abortar);
    };
  }

  derrubar({ menosSessao, ...alvo }: Alvo, motivo: string): void {
    const campos = Object.entries(alvo) as Array<[keyof QuemEsta, string]>;
    for (const [chave, { quem, fechar }] of [...this.abertas]) {
      if (quem.sessaoId === menosSessao || campos.some(([campo, valor]) => quem[campo] !== valor)) continue;
      this.abertas.delete(chave);
      fechar(motivo);
    }
  }
}
