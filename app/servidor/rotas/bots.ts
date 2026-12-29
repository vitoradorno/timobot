import type { Hono } from "hono";
import type { Bot, Esforco, MotorId, Voz } from "../../compartilhado/tipos.ts";
import { pastaDoBot } from "../config.ts";
import { type AmbienteDoEspaco, temPapel } from "./ambiente.ts";
import { indiceDe } from "./busca.ts";
import { type DependenciasRotas, lerCorpoJson } from "./comum.ts";

export function registrarBots(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  api.put("/bots/ordem", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as
      | { ids?: string[]; ordem?: Array<{ id: string; ordem: number; secaoId?: string | null }> }
      | null;

    let itens: Array<{ id: string; ordem: number; secaoId?: string | null }> = [];
    if (Array.isArray(body?.ordem)) {
      itens = body.ordem;
    } else if (Array.isArray(body?.ids)) {
      itens = body.ids.map((id, i) => ({ id, ordem: i }));
    } else {
      return c.json({ erro: "Envie 'ids' ou 'ordem' para reordenar os bots." }, 400);
    }

    const atualizados = deps.repoBots.reordenar(itens);
    for (const b of atualizados) {
      deps.barramento.emitir({ tipo: "bot", bot: b });
    }
    return c.json({ ok: true, bots: atualizados });
  });

  api.post("/bots", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as Partial<Bot> & {
      saudacao?: string;
      sugestoes?: string[];
    } | null;
    if (!body || typeof body.nome !== "string" || !body.nome.trim()) {
      return c.json({ erro: "O nome do bot é obrigatório." }, 400);
    }

    const bot = deps.repoBots.criar({
      nome: body.nome,
      forma: body.forma,
      cor: body.cor,
      principal: body.principal,
      fixado: body.fixado,
      oculto: body.oculto,
      secaoId: body.secaoId,
      ordem: body.ordem,
      resumo: body.resumo,
      instrucoes: body.instrucoes,
      regras: Array.isArray(body.regras) ? body.regras : undefined,
      motor: body.motor as MotorId | undefined,
      modelo: body.modelo,
      trocaIa: body.trocaIa,
      esforco: body.esforco as Esforco | null | undefined,
      voz: body.voz as Partial<Voz> | undefined,
      iniciativa: body.iniciativa,
      aprende: typeof body.aprende === "boolean" ? body.aprende : undefined,
      conectores: Array.isArray(body.conectores) ? body.conectores : undefined,
      modeloOrigem: body.modeloOrigem,
      sugestoes: Array.isArray(body.sugestoes) ? body.sugestoes : undefined,
    });
    pastaDoBot(deps.config, bot.id);

    if (typeof body.saudacao === "string" && body.saudacao.trim()) {
      const m = deps.repoMensagens.criar({
        conversaId: bot.id,
        autor: "bot",
        botId: bot.id,
        tipo: "texto",
        texto: body.saudacao.trim(),
      });
      deps.barramento.emitir({ tipo: "mensagem", mensagem: m });
    }

    deps.barramento.emitir({ tipo: "bot", bot: deps.repoBots.buscar(bot.id)! });
    // Sem saudação pronta, o próprio bot puxa a primeira conversa.
    if (!body.saudacao?.trim()) deps.rodadas.apresentar(bot.id);
    return c.json(deps.repoBots.buscar(bot.id)!, 201);
  });

  api.patch("/bots/:id", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as Partial<Bot> & { sugestoes?: string[] } | null;
    if (!body) return c.json({ erro: "Corpo JSON inválido." }, 400);
    const bot = deps.repoBots.atualizar(c.req.param("id"), {
      nome: body.nome,
      forma: body.forma,
      cor: body.cor,
      fixado: body.fixado,
      oculto: body.oculto,
      secaoId: body.secaoId,
      ordem: body.ordem,
      resumo: body.resumo,
      instrucoes: body.instrucoes,
      regras: Array.isArray(body.regras) ? body.regras : undefined,
      motor: body.motor,
      modelo: body.modelo,
      trocaIa: body.trocaIa,
      esforco: body.esforco,
      voz: body.voz,
      iniciativa: body.iniciativa,
      aprende: typeof body.aprende === "boolean" ? body.aprende : undefined,
      conectores: Array.isArray(body.conectores) ? body.conectores : undefined,
      sugestoes: Array.isArray(body.sugestoes) ? body.sugestoes : undefined,
    });
    if (!bot) return c.json({ erro: "Bot não encontrado." }, 404);
    deps.barramento.emitir({ tipo: "bot", bot });
    return c.json(bot);
  });

  api.delete("/bots/:id", (c) => {
    const id = c.req.param("id");
    // Excluir leva a conversa e o que o bot aprendeu, e isso é do time. Bot que ninguém usou, quem criou pode desfazer.
    if (!temPapel(c, "admin") && deps.repoMensagens.alguemEscreveu(id)) {
      return c.json({ erro: "Só quem administra o espaço pode excluir um bot que já tem conversa. Você pode ocultar." }, 403);
    }
    deps.rodadas.pararBot(id);
    deps.agendador.desagendarDoBot(id);
    const res = deps.repoBots.remover(id);
    if (!res.removido) return c.json({ erro: "Bot não encontrado." }, 404);
    indiceDe(deps)?.limparOrfas();
    void deps.computadores.esquecer(id).catch(() => {});
    deps.mcp.esquecerBot(id);
    deps.barramento.emitir({ tipo: "bot.removido", id });
    if (res.novoPrincipal) {
      deps.barramento.emitir({ tipo: "bot", bot: res.novoPrincipal });
    }
    return c.json({ ok: true });
  });

  api.post("/bots/:id/parar", (c) => {
    const id = c.req.param("id");
    if (!deps.repoBots.buscar(id)) return c.json({ erro: "Bot não encontrado." }, 404);
    return c.json({ parou: deps.rodadas.pararAtual(id) });
  });

  api.post("/bots/:id/principal", (c) => {
    const res = deps.repoBots.definirPrincipal(c.req.param("id"));
    if (!res) return c.json({ erro: "Bot não encontrado." }, 404);
    if (res.anterior) deps.barramento.emitir({ tipo: "bot", bot: res.anterior });
    deps.barramento.emitir({ tipo: "bot", bot: res.novo });
    return c.json(res.novo);
  });

  api.get("/bots/:id/atividade", (c) => {
    const id = c.req.param("id");
    if (!deps.repoBots.buscar(id)) return c.json({ erro: "Bot não encontrado." }, 404);
    return c.json({
      rotinas: deps.repoConhecimento.listarRotinas(id),
      rodadas: deps.repoRodadas.listarPorBot(id),
      sugestoes: deps.repoBots.sugestoesDoBot(id),
    });
  });

  api.get("/bots/:id/exportar", (c) => {
    const modelo = deps.modelos.exportar(c.req.param("id"));
    if (!modelo) return c.json({ erro: "Bot não encontrado." }, 404);
    return c.json(modelo);
  });
}
