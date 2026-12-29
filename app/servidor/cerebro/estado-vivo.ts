import { AsyncLocalStorage } from "node:async_hooks";
import type { EstadoBot } from "../../compartilhado/tipos.ts";

export interface EstadoVivoBot {
  estado: EstadoBot;
  atividade: string | null;
}

const prioridade = { parado: 0, erro: 1, preparando: 2, trabalhando: 3, esperando: 4 };
const parado: EstadoVivoBot = { estado: "parado", atividade: null };

// Uma ferramenta também pode chegar pelo HTTP do MCP, fora da pilha que iniciou a rodada.
const emCurso = new AsyncLocalStorage<{ botId: string; conversaId: string; porFora: boolean }>();

export function naConversa<T>(botId: string, conversaId: string, porFora: boolean, fazer: () => T): T {
  return emCurso.run({ botId, conversaId, porFora }, fazer);
}

export class EstadosVivos {
  private readonly bots = new Map<string, Map<string, EstadoVivoBot>>();

  chave(botId: string, conversaId?: string): string {
    const atual = emCurso.getStore();
    if (atual?.botId !== botId) return conversaId ?? botId;
    if (atual.porFora && (!conversaId || conversaId === atual.conversaId)) return "externa";
    return conversaId ?? atual.conversaId;
  }

  definir(botId: string, chave: string, valor: EstadoVivoBot): void {
    const conversas = this.bots.get(botId) ?? new Map<string, EstadoVivoBot>();
    if (valor.estado === "parado") conversas.delete(chave);
    else conversas.set(chave, valor);
    if (conversas.size) this.bots.set(botId, conversas);
    else this.bots.delete(botId);
  }

  obter(botId: string, chave?: string): EstadoVivoBot {
    const conversas = this.bots.get(botId);
    if (!conversas) return parado;
    if (chave) return conversas.get(chave) ?? parado;
    let maisImportante = parado;
    for (const vivo of conversas.values()) {
      if (prioridade[vivo.estado] > prioridade[maisImportante.estado]) maisImportante = vivo;
    }
    return maisImportante;
  }

  esquecer(botId: string): void {
    this.bots.delete(botId);
  }
}
