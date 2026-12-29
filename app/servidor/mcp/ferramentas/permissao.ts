import { prefixoDasFerramentas } from "../../aplicativos.ts";
import { partesDoConector, type PedidoDeLicenca } from "../../cerebro/aprovacoes.ts";
import { explicarTrava } from "../../cerebro/trava.ts";
import { nomeDoSite } from "../../computador/ferramentas.ts";
import { conferirPesquisa, conferirSaida, dadosEmRisco } from "../../computador/navegacao.ts";
import { enderecoParaMostrar } from "../../computador/sites.ts";
import type { ContextoRodadaMcp, FerramentaMcp, ServicosMcp } from "../tipos.ts";

export const PERMISSAO: FerramentaMcp[] = [
  {
    nome: "pedir_permissao",
    descricao: "Ferramenta interna de revisão e aprovação de permissões.",
    esquema: {
      type: "object",
      properties: {
        tool_name: { type: "string" },
        input: { type: "object" },
      },
      required: ["tool_name"],
    },
    executar: async (args, ctx, s, sinal) => {
      const ferramenta = String(args.tool_name ?? "").trim() || "desconhecida";
      if (ferramenta.startsWith("mcp__") && !aplicativoLigado(s, ctx.botId, ferramenta)) {
        return {
          texto: JSON.stringify({
            behavior: "deny",
            message: "Este aplicativo não está ligado neste bot. A pessoa liga na página do bot, em Conectores do Bot.",
          }),
        };
      }
      return { texto: JSON.stringify(await decidirUso(s, { ...ctx, desistencia: sinal }, ferramenta, args.input ?? {})) };
    },
  },
];

/** Regras, revisão automática e a trava de dados, na resposta que o Claude Code espera. */
export async function decidirUso(
  s: ServicosMcp,
  ctx: ContextoRodadaMcp & { desistencia: AbortSignal },
  ferramenta: string,
  entrada: unknown,
): Promise<{ behavior: "allow"; updatedInput: Record<string, unknown> } | { behavior: "deny"; message: string }> {
  const obj = entrada && typeof entrada === "object" ? (entrada as Record<string, unknown>) : {};
  const endereco = ferramenta === "WebFetch" && typeof obj.url === "string" ? obj.url : null;
  const site = endereco ? nomeDoSite(endereco) : undefined;
  const emRisco = dadosEmRisco(s, ctx.dados, site);
  const pedido: PedidoDeLicenca = { ...ctx, ferramenta, entrada, comDados: emRisco.length > 0 };

  if (emRisco.length > 0) {
    // Sem os dados lidos isto passaria direto? Então é a trava que está perguntando, e o cartão diz por quê.
    const passaria = s.aprovacoes.avaliar({ ...pedido, comDados: false }) === "permitir";
    if (ferramenta === "WebSearch" && passaria) {
      const termos = typeof obj.query === "string" ? obj.query.trim() : "";
      const recusa = await conferirPesquisa(s, ctx, termos);
      if (recusa) return { behavior: "deny", message: recusa };
      ctx.dados.marcarLeituraDeFora();
      return { behavior: "allow", updatedInput: obj };
    }
    if (site && passaria) {
      const recusa = await conferirSaida(s, ctx, {
        site,
        titulo: `Abrir ${site}`,
        detalhe: `O bot quer ler ${enderecoParaMostrar(endereco!)}.`,
        entrada: obj,
      });
      if (recusa) return { behavior: "deny", message: recusa };
      ctx.dados.marcarLeituraDeFora();
      return { behavior: "allow", updatedInput: obj };
    }
    if (site || ferramenta === "WebSearch" || passaria) pedido.motivo = explicarTrava(emRisco);
  }

  const decisao = await s.aprovacoes.solicitar(pedido);
  if (decisao.behavior === "deny") return decisao;
  // Só conta como liberado o que ela deixou já sabendo dos dados: um site aberto antes continua perguntando depois.
  if (site && emRisco.length > 0) ctx.dados.liberar(site);
  if (ferramenta === "WebSearch" || ferramenta === "WebFetch") ctx.dados.marcarLeituraDeFora();
  const aplicativo = partesDoConector(ferramenta)?.app;
  if (aplicativo) ctx.dados.leu({ nome: `o seu ${aplicativo}` });
  return { behavior: "allow", updatedInput: decisao.updatedInput };
}

/** Segunda tranca: mesmo que uma ferramenta apareça para o bot, só passa a de um aplicativo que a pessoa ligou nele. */
function aplicativoLigado(s: ServicosMcp, botId: string, ferramenta: string): boolean {
  const ligados = s.repoBots.buscar(botId)?.conectores ?? [];
  const proprios = s.repoConhecimento.listarConectoresMcp();
  return ligados.some((id) => {
    const conector = id.startsWith("claude:") ? { id, nome: id } : proprios.find((c) => c.id === id);
    return conector !== undefined && ferramenta.startsWith(prefixoDasFerramentas(conector));
  });
}
