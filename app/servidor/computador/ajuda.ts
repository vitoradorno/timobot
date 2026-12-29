import type { CartaoAjuda } from "../../compartilhado/computador.ts";
import type { Mensagem } from "../../compartilhado/tipos.ts";
import type { Barramento } from "../barramento.ts";
import type { RepoBots } from "../dados/bots.ts";
import type { RepoMensagens } from "../dados/mensagens.ts";

const TIMEOUT_AJUDA_MS = 30 * 60 * 1000;

export interface RespostaDeAjuda {
  estado: "feito" | "recusado" | "vencido";
  recado: string | null;
}

interface EsperaAjuda {
  botId: string;
  rodadaId: string;
  resolver: (res: RespostaDeAjuda) => void;
}

/**
 * Gerencia pedidos "Preciso de você" (`computador_ajuda`) do espaço.
 * Um por espaço (guardado por `repoMensagens`), ligando a ferramenta MCP à rota `POST /mensagens/:id/ajuda`.
 */
export class GerenciadorAjuda {
  private readonly pendentes = new Map<string, EsperaAjuda>();

  constructor(
    private readonly repoBots: RepoBots,
    private readonly repoMensagens: RepoMensagens,
    private readonly barramento: Barramento,
  ) {}

  async pedir(dados: {
    botId: string;
    conversaId: string;
    rodadaId: string;
    pedido: string;
    antesDeMostrar?: () => void;
    sinal: AbortSignal;
    desistencia?: AbortSignal;
    limiteMs?: number;
  }): Promise<RespostaDeAjuda> {
    const acabou = dados.desistencia ? AbortSignal.any([dados.sinal, dados.desistencia]) : dados.sinal;
    if (acabou.aborted) return { estado: "vencido", recado: null };

    dados.antesDeMostrar?.();
    const cartao: CartaoAjuda = {
      tipo: "ajuda",
      pedido: dados.pedido,
      estado: "esperando",
      recado: null,
    };
    const msg = this.repoMensagens.criar({
      conversaId: dados.conversaId,
      autor: "bot",
      botId: dados.botId,
      tipo: "cartao",
      texto: "",
      cartao,
      rodadaId: dados.rodadaId,
    });
    this.barramento.emitir({ tipo: "mensagem", mensagem: msg });

    const botEsperando = this.repoBots.definirEstadoVivo(dados.botId, "esperando", "Preciso de você", dados.conversaId);
    if (botEsperando) {
      this.barramento.emitir({ tipo: "bot", bot: botEsperando });
      this.barramento.emitir({
        tipo: "notificacao",
        titulo: `${botEsperando.nome} precisa de você`,
        texto: dados.pedido,
        conversaId: dados.conversaId,
      });
    }

    const resultado = await new Promise<RespostaDeAjuda>((resolve) => {
      const finalizar = (res: RespostaDeAjuda) => {
        if (!this.pendentes.delete(msg.id)) return;
        clearTimeout(timer);
        acabou.removeEventListener("abort", aoAbortar);
        const atual = this.repoMensagens.buscar(msg.id);
        if (atual?.cartao?.tipo === "ajuda" && atual.cartao.estado === "esperando") {
          const vencida = this.repoMensagens.atualizarCartao(msg.id, {
            ...atual.cartao,
            estado: "vencido",
          });
          if (vencida) this.barramento.emitir({ tipo: "mensagem", mensagem: vencida });
        }
        resolve(res);
      };
      const aoAbortar = () => finalizar({ estado: "vencido", recado: null });
      const timer = setTimeout(() => finalizar({ estado: "vencido", recado: null }), dados.limiteMs ?? TIMEOUT_AJUDA_MS);
      timer.unref();
      this.pendentes.set(msg.id, { botId: dados.botId, rodadaId: dados.rodadaId, resolver: finalizar });
      acabou.addEventListener("abort", aoAbortar, { once: true });
    });

    if (!dados.sinal.aborted) {
      const botVoltou = this.repoBots.definirEstadoVivo(
        dados.botId,
        "trabalhando",
        resultado.estado === "feito" ? "Continuando" : "Procurando outro caminho",
        dados.conversaId,
      );
      if (botVoltou) this.barramento.emitir({ tipo: "bot", bot: botVoltou });
    }
    return resultado;
  }

  responder(
    mensagemId: string,
    dados: { feito: boolean; recado?: string },
  ): { ok: true; mensagem: Mensagem } | { ok: false; status: 404 | 409; erro: string } {
    const msg = this.repoMensagens.buscar(mensagemId);
    if (!msg || msg.cartao?.tipo !== "ajuda") {
      return { ok: false, status: 404, erro: "Cartão de ajuda não encontrado." };
    }
    if (msg.cartao.estado !== "esperando") {
      return { ok: false, status: 409, erro: "Este pedido já foi respondido ou venceu." };
    }

    const estado: "feito" | "recusado" = dados.feito ? "feito" : "recusado";
    const recado = typeof dados.recado === "string" && dados.recado.trim() ? dados.recado.trim().slice(0, 500) : null;
    const atualizada = this.repoMensagens.atualizarCartao(mensagemId, {
      ...msg.cartao,
      estado,
      recado,
    })!;
    this.barramento.emitir({ tipo: "mensagem", mensagem: atualizada });

    const espera = this.pendentes.get(mensagemId);
    espera?.resolver({ estado, recado });
    return { ok: true, mensagem: atualizada };
  }

  cancelarTodas(): void {
    for (const espera of [...this.pendentes.values()]) {
      espera.resolver({ estado: "vencido", recado: null });
    }
  }
}

const porRepo = new WeakMap<RepoMensagens, GerenciadorAjuda>();

export function obterGerenciadorAjuda(deps: {
  repoBots: RepoBots;
  repoMensagens: RepoMensagens;
  barramento: Barramento;
}): GerenciadorAjuda {
  let instancia = porRepo.get(deps.repoMensagens);
  if (!instancia) {
    instancia = new GerenciadorAjuda(deps.repoBots, deps.repoMensagens, deps.barramento);
    porRepo.set(deps.repoMensagens, instancia);
  }
  return instancia;
}
