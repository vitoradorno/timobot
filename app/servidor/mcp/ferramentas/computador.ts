import { FERRAMENTAS_COMPUTADOR } from "../../computador/ferramentas.ts";
import { FERRAMENTAS_COMPUTADOR_COMPLETO } from "../../computador/ferramentas-completo.ts";
import { NavegacaoDaTarefa } from "../../computador/navegacao.ts";
import type { ContextoRodadaMcp, FerramentaMcp, ResultadoFerramenta, ServicosMcp } from "../tipos.ts";

const SO_NO_COMPLETO = new Set([
  "computador_terminal",
  "computador_tela",
  "computador_mouse",
  "computador_teclado",
]);

export async function usarNavegador(
  nome: string,
  args: Record<string, unknown>,
  ctx: ContextoRodadaMcp,
  s: ServicosMcp,
  sinal: AbortSignal,
): Promise<ResultadoFerramenta> {
  ctx.navegacao ??= new NavegacaoDaTarefa(s, ctx);
  const resultado = await ctx.navegacao.usar(nome, args, sinal);
  return { texto: "", erro: resultado.erro, conteudo: resultado.conteudo };
}

export const COMPUTADOR: FerramentaMcp[] = [
  ...FERRAMENTAS_COMPUTADOR,
  ...FERRAMENTAS_COMPUTADOR_COMPLETO,
].map(({ name, description, inputSchema }) => ({
  nome: name,
  descricao: description,
  esquema: inputSchema,
  disponivel: (ctx, s) => {
    const tipo = s.computadores.tipoDoBot(ctx.botId);
    if (tipo === "desligado") return false;
    if (SO_NO_COMPLETO.has(name)) return tipo === "completo";
    return true;
  },
  executar: (args, ctx, s, sinal) => usarNavegador(name, args, ctx, s, sinal),
}));
