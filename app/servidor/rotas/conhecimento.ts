import { quemPede } from "../dados/leitura.ts";
import type { Hono } from "hono";
import type { AmbienteDoEspaco } from "./ambiente.ts";
import { type DependenciasRotas, lerCorpoJson } from "./comum.ts";

export function registrarConhecimento(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  const revisoes = deps.repoConhecimento.revisoes;
  const conflito = { erro: "Isso já mudou. Atualize a página e confira a versão atual." };
  api.get("/bots/:id/revisoes", (c) => {
    const id = c.req.param("id");
    if (!deps.repoBots.buscar(id)) return c.json({ erro: "Bot não encontrado." }, 404);
    return c.json(revisoes.listar(id, quemPede()));
  });

  api.post("/revisoes/:id/:acao", (c) => {
    const acao = c.req.param("acao");
    if (acao !== "desfazer" && acao !== "aprovar" && acao !== "recusar") return c.json({ erro: "Ação inválida." }, 400);
    const r = revisoes.decidir(c.req.param("id"), quemPede(), acao);
    if (!r) return c.json(conflito, 409);
    deps.barramento.emitir({ tipo: "conhecimento", botId: r.botId });
    if (r.mudanca?.tipo === "habilidade") deps.barramento.emitir({ tipo: "skills" });
    const aviso = deps.repoMensagens.buscar("m_" + r.id);
    if (acao === "desfazer" && aviso?.evento) {
      const mensagem = deps.repoMensagens.atualizarEvento(aviso.id, { icone: "info", texto: "Aprendizado desfeito", itens: [] });
      if (mensagem) deps.barramento.emitir({ tipo: "mensagem", mensagem });
    }
    if (acao !== "desfazer") deps.barramento.emitir({ tipo: "paravoce", item: null, resumo: revisoes.resumoAvisos() });
    return c.json(r);
  });

  api.patch("/bots/:id/perfil", async (c) => {
    const id = c.req.param("id");
    const pessoa = quemPede();
    if (!pessoa) return c.json({ erro: "Entre de novo para editar suas preferências." }, 403);
    if (!deps.repoBots.buscar(id)) return c.json({ erro: "Bot não encontrado." }, 404);
    const body = await lerCorpoJson(c.req.raw) as { texto?: string; antes?: string } | null;
    if (typeof body?.texto !== "string" || body.texto.length > 800) return c.json({ erro: "Use até 800 caracteres." }, 400);
    if (body.antes !== revisoes.perfil(pessoa)) return c.json(conflito, 409);
    revisoes.salvarPerfil(pessoa, body.texto);
    deps.barramento.emitir({ tipo: "conhecimento", botId: id });
    return c.json({ ok: true });
  });

  api.get("/bots/:id/conhecimento", (c) => {
    const id = c.req.param("id");
    if (!deps.repoBots.buscar(id)) return c.json({ erro: "Bot não encontrado." }, 404);
    return c.json({
      perfil: revisoes.perfil(quemPede()),
      revisoes: revisoes.listar(id, quemPede()),
      memorias: deps.repoConhecimento.listarMemorias(id),
      habilidades: deps.repoConhecimento.listarHabilidades(id),
      referencias: deps.repoConhecimento.listarReferencias(id),
    });
  });

  api.post("/bots/:id/memorias", async (c) => {
    const botId = c.req.param("id");
    if (!deps.repoBots.buscar(botId)) return c.json({ erro: "Bot não encontrado." }, 404);
    const body = (await lerCorpoJson(c.req.raw)) as { texto?: string } | null;
    if (!body?.texto?.trim()) return c.json({ erro: "O texto da memória é obrigatório." }, 400);
    const mem = deps.repoConhecimento.criarMemoria(botId, body.texto, "voce");
    deps.barramento.emitir({ tipo: "conhecimento", botId });
    return c.json(mem, 201);
  });

  api.patch("/memorias/:id", async (c) => {
    const body = await lerCorpoJson(c.req.raw) as { texto?: string; fixada?: boolean; antes?: string } | null;
    const atual = deps.repoConhecimento.buscarMemoria(c.req.param("id"));
    if (!atual) return c.json({ erro: "Memória não encontrada." }, 404);
    if (body?.antes !== undefined && body.antes !== atual.texto) return c.json(conflito, 409);
    if (!body || (body.texto !== undefined && (typeof body.texto !== "string" || !body.texto.trim())) ||
      (body.texto === undefined && typeof body.fixada !== "boolean")) return c.json({ erro: "Confira o texto da memória." }, 400);
    const mem = deps.repoConhecimento.atualizarMemoria(atual.id, body.texto ?? atual.texto,
      typeof body.fixada === "boolean" ? body.fixada : undefined);
    if (!mem) return c.json({ erro: "Memória não encontrada." }, 404);
    deps.barramento.emitir({ tipo: "conhecimento", botId: mem.botId });
    return c.json(mem);
  });

  api.delete("/memorias/:id", (c) => {
    const mem = deps.repoConhecimento.removerMemoria(c.req.param("id"));
    if (!mem) return c.json({ erro: "Memória não encontrada." }, 404);
    deps.barramento.emitir({ tipo: "conhecimento", botId: mem.botId });
    return c.json({ ok: true });
  });

  api.post("/bots/:id/habilidades", async (c) => {
    const botId = c.req.param("id");
    if (!deps.repoBots.buscar(botId)) return c.json({ erro: "Bot não encontrado." }, 404);
    const body = (await lerCorpoJson(c.req.raw)) as {
      nome?: string;
      descricao?: string;
      conteudo?: string;
    } | null;
    if (!body?.nome?.trim()) return c.json({ erro: "O nome da habilidade é obrigatório." }, 400);
    const hab = deps.repoConhecimento.criarHabilidade({
      botId,
      nome: body.nome,
      descricao: body.descricao ?? "",
      conteudo: body.conteudo ?? "",
      origem: "voce",
    });
    deps.barramento.emitir({ tipo: "conhecimento", botId });
    deps.barramento.emitir({ tipo: "skills" });
    return c.json(hab, 201);
  });

  api.patch("/habilidades/:id", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as Partial<{
      nome: string;
      descricao: string;
      conteudo: string;
    }> | null;
    if (!body) return c.json({ erro: "Corpo JSON inválido." }, 400);
    const antes = (body as { antes?: string }).antes;
    const atual = deps.repoConhecimento.buscarHabilidade(c.req.param("id"));
    if (antes !== undefined && antes !== JSON.stringify([atual?.nome, atual?.descricao, atual?.conteudo])) {
      return c.json(conflito, 409);
    }
    if ([body.nome, body.descricao, body.conteudo].some(v => v !== undefined && typeof v !== "string")) {
      return c.json({ erro: "Confira o nome e os passos da habilidade." }, 400);
    }
    const hab = deps.repoConhecimento.atualizarHabilidade(c.req.param("id"), body);
    if (!hab) return c.json({ erro: "Habilidade não encontrada." }, 404);
    deps.barramento.emitir({ tipo: "conhecimento", botId: hab.botId });
    deps.barramento.emitir({ tipo: "skills" });
    return c.json(hab);
  });

  api.delete("/habilidades/:id", (c) => {
    const hab = deps.repoConhecimento.removerHabilidade(c.req.param("id"));
    if (!hab) return c.json({ erro: "Habilidade não encontrada." }, 404);
    deps.barramento.emitir({ tipo: "skills" });
    return c.json({ ok: true });
  });

  api.post("/bots/:id/referencias", async (c) => {
    const botId = c.req.param("id");
    if (!deps.repoBots.buscar(botId)) return c.json({ erro: "Bot não encontrado." }, 404);
    const body = (await lerCorpoJson(c.req.raw)) as {
      nome?: string;
      tipo?: "arquivo" | "link" | "texto";
      valor?: string;
    } | null;
    if (!body?.nome?.trim() || !body?.valor?.trim()) {
      return c.json({ erro: "Nome e valor da referência são obrigatórios." }, 400);
    }
    const tipo = body.tipo === "arquivo" || body.tipo === "link" || body.tipo === "texto" ? body.tipo : "texto";
    const ref = deps.repoConhecimento.criarReferencia({
      botId,
      nome: body.nome,
      tipo,
      valor: body.valor,
    });
    deps.barramento.emitir({ tipo: "conhecimento", botId });
    return c.json(ref, 201);
  });

  api.patch("/referencias/:id", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as Partial<{
      nome: string;
      tipo: "arquivo" | "link" | "texto";
      valor: string;
    }> | null;
    if (!body) return c.json({ erro: "Corpo JSON inválido." }, 400);
    const ref = deps.repoConhecimento.atualizarReferencia(c.req.param("id"), body);
    if (!ref) return c.json({ erro: "Referência não encontrada." }, 404);
    deps.barramento.emitir({ tipo: "conhecimento", botId: ref.botId });
    return c.json(ref);
  });

  api.delete("/referencias/:id", (c) => {
    const ref = deps.repoConhecimento.removerReferencia(c.req.param("id"));
    if (!ref) return c.json({ erro: "Referência não encontrada." }, 404);
    deps.barramento.emitir({ tipo: "conhecimento", botId: ref.botId });
    return c.json({ ok: true });
  });
}
