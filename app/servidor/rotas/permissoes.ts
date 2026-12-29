import type { Hono } from "hono";
import { nomeParaRegra } from "../cerebro/aprovacoes.ts";
import type { AmbienteDoEspaco } from "./ambiente.ts";
import { type DependenciasRotas, lerCorpoJson } from "./comum.ts";

export function registrarPermissoes(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  api.get("/permissoes", (c) => c.json(deps.repoConhecimento.listarPermissoes()));

  api.post("/permissoes", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as {
      botId?: string | null;
      padrao?: string;
      descricao?: string;
      acao?: "perguntar" | "nunca_perguntar" | "negar";
    } | null;
    if (!body?.padrao?.trim()) {
      return c.json({ erro: "Informe o padrão da ferramenta." }, 400);
    }
    if (body.acao !== "perguntar" && body.acao !== "nunca_perguntar" && body.acao !== "negar") {
      return c.json({ erro: "Ação de permissão inválida." }, 400);
    }
    const regra = deps.repoConhecimento.criarPermissao({
      botId: body.botId ?? null,
      padrao: body.padrao,
      descricao: body.descricao,
      acao: body.acao,
      // Regra escrita à mão nas configurações é decisão pensada: a trava de dados respeita.
      comDados: true,
    });
    return c.json(regra, 201);
  });

  /**
   * Pessoa pediu "Perguntar da próxima vez" numa ação liberada pela segunda IA:
   * grava regra explícita `perguntar` para este bot e ferramenta e marca o cartão na conversa.
   */
  api.post("/permissoes/perguntar-de-novo", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as { mensagemId?: string } | null;
    const mensagemId = typeof body?.mensagemId === "string" ? body.mensagemId.trim() : "";
    if (!mensagemId) return c.json({ erro: "Informe o cartão que quer mudar." }, 400);

    const msg = deps.repoMensagens.buscar(mensagemId);
    if (!msg?.aprovacao?.segundaIa?.liberou || !msg.botId) {
      return c.json({ erro: "Este registro não foi liberado pela segunda IA." }, 404);
    }

    const regra = deps.repoConhecimento.criarPermissao({
      botId: msg.botId,
      padrao: msg.aprovacao.ferramenta,
      descricao: `Perguntar antes: ${nomeParaRegra(msg.aprovacao.ferramenta, msg.aprovacao.titulo)}`,
      acao: "perguntar",
      comDados: true,
    });

    const atualizada = deps.repoMensagens.atualizarAprovacao(msg.id, {
      ...msg.aprovacao,
      segundaIa: { ...msg.aprovacao.segundaIa, perguntarProximaVez: true },
    });
    if (atualizada) deps.barramento.emitir({ tipo: "mensagem", mensagem: atualizada });
    return c.json({ regra, mensagem: atualizada ?? msg }, 201);
  });

  api.delete("/permissoes/:id", (c) => {
    if (!deps.repoConhecimento.removerPermissao(c.req.param("id"))) {
      return c.json({ erro: "Regra de permissão não encontrada." }, 404);
    }
    return c.json({ ok: true });
  });
}
