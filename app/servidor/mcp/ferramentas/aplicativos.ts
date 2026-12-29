import {
  DEFINICAO_APP_PROCURAR,
  DEFINICAO_APP_USAR,
  type DefinicaoFerramentaExposta,
  executarFerramentaExterna,
  ferramentasVisiveisParaBot,
  type GerenciadorAplicativos,
  LIMITE_FERRAMENTAS_DIRETAS,
  obterGerenciadorAplicativos,
  procurarFerramentas,
} from "../../aplicativos.ts";
import type { ContextoRodadaMcp, FerramentaMcp, ResultadoFerramenta, ServicosMcp } from "../tipos.ts";

function gerenciadorDe(s: ServicosMcp, explicito?: GerenciadorAplicativos): GerenciadorAplicativos {
  return explicito ?? obterGerenciadorAplicativos(s.config);
}

function conectoresDoBot(ctx: ContextoRodadaMcp, s: ServicosMcp): string[] {
  return s.repoBots.buscar(ctx.botId)?.conectores ?? [];
}

/**
 * Ferramentas dos aplicativos conectados para este bot:
 * - até 60 ferramentas: cada uma aparece como `app_<aplicativo>__<ferramenta>`
 * - acima de 60: aparecem só `app_procurar` e `app_usar`
 */
export function listarFerramentasAplicativos(
  ctx: ContextoRodadaMcp,
  s: ServicosMcp,
  gerenciador?: GerenciadorAplicativos,
): DefinicaoFerramentaExposta[] {
  const ids = conectoresDoBot(ctx, s);
  if (ids.length === 0) return [];
  const mapeadas = gerenciadorDe(s, gerenciador).ferramentasDoBot(ids);
  return ferramentasVisiveisParaBot(mapeadas);
}

export function ehFerramentaAplicativo(nome: string): boolean {
  return nome === "app_procurar" || nome === "app_usar" || nome.startsWith("app_");
}

/** Executa `app_procurar`, `app_usar` ou `app_<aplicativo>__<ferramenta>` com escopo do bot, permissões e trava. */
export async function chamarFerramentaAplicativo(
  nome: string,
  args: Record<string, unknown>,
  ctx: ContextoRodadaMcp,
  s: ServicosMcp,
  sinal: AbortSignal,
  gerenciador?: GerenciadorAplicativos,
): Promise<ResultadoFerramenta> {
  const ger = gerenciadorDe(s, gerenciador);
  const ids = conectoresDoBot(ctx, s);
  const mapeadas = ger.ferramentasDoBot(ids);

  if (nome === "app_procurar") {
    if (mapeadas.length === 0) {
      return { texto: "Este bot não tem aplicativos conectados no momento.", erro: true };
    }
    const pedido = typeof args.pedido === "string" ? args.pedido.trim() : "";
    return procurarFerramentas(mapeadas, pedido);
  }

  const nomeAlvo =
    nome === "app_usar" ? (typeof args.ferramenta === "string" ? args.ferramenta.trim() : "") : nome;
  const argumentosAlvo =
    nome === "app_usar"
      ? args.argumentos && typeof args.argumentos === "object" && !Array.isArray(args.argumentos)
        ? (args.argumentos as Record<string, unknown>)
        : {}
      : args;

  if (!nomeAlvo) {
    return { texto: "Informe o nome exato da ferramenta em `ferramenta`.", erro: true };
  }

  const alvo = mapeadas.find((m) => m.nomeExposto === nomeAlvo);
  if (!alvo) {
    // Verifica se pertence a um aplicativo do espaço que não está ligado neste bot, para dar resposta clara.
    const todos = ger.ferramentasDoBot(ger.armazem.listar().map((c) => c.id));
    const bloqueada = todos.find((m) => m.nomeExposto === nomeAlvo);
    if (bloqueada) {
      return {
        texto: `O aplicativo ${bloqueada.conector.nome} não está ligado neste bot. A pessoa pode ligá-lo na página do bot.`,
        erro: true,
      };
    }
    return { texto: `Ferramenta de aplicativo desconhecida: ${nomeAlvo}`, erro: true };
  }

  return executarFerramentaExterna({
    alvo,
    args: argumentosAlvo,
    ctx,
    servicos: s,
    sinal,
    chamarRemoto: (conectorId, nomeOriginal, a, sig) => ger.chamarFerramenta(conectorId, nomeOriginal, a, sig),
    aoFerramentaSumir: async (conectorId) => {
      await ger.sincronizarFerramentas(conectorId);
    },
  });
}

/** Compatibilidade com registro estático: quando há mais de 60 ferramentas, expõe busca e uso. */
export const APLICATIVOS: FerramentaMcp[] = [
  {
    ...DEFINICAO_APP_PROCURAR,
    disponivel: (ctx, s) =>
      gerenciadorDe(s).ferramentasDoBot(conectoresDoBot(ctx, s)).length > LIMITE_FERRAMENTAS_DIRETAS,
    executar: (args, ctx, s, sinal) => chamarFerramentaAplicativo("app_procurar", args, ctx, s, sinal),
  },
  {
    ...DEFINICAO_APP_USAR,
    disponivel: (ctx, s) =>
      gerenciadorDe(s).ferramentasDoBot(conectoresDoBot(ctx, s)).length > LIMITE_FERRAMENTAS_DIRETAS,
    executar: (args, ctx, s, sinal) => chamarFerramentaAplicativo("app_usar", args, ctx, s, sinal),
  },
];
