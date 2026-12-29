import type { Hono } from "hono";
import { ErroGravacao, type GerenciadorGravacoes } from "../computador/gravacao.ts";
import { type AmbienteDoEspaco, exigirPapel, pessoaDe } from "./ambiente.ts";
import { lerCorpoJson } from "./comum.ts";

export function registrarGravacoes(
  api: Hono<AmbienteDoEspaco>,
  gravacoes: GerenciadorGravacoes,
): void {
  const exigirMembro = exigirPapel("membro");

  api.post("/bots/:id/computador/gravacao", exigirMembro, (c) => {
    try {
      const contaId = pessoaDe(c)?.conta.id ?? null;
      const g = gravacoes.comecar(c.req.param("id"), contaId);
      return c.json(g, 201);
    } catch (erro) {
      if (erro instanceof ErroGravacao) return c.json({ erro: erro.message }, erro.status);
      throw erro;
    }
  });

  api.get("/gravacoes/:id", exigirMembro, (c) => {
    const g = gravacoes.buscar(c.req.param("id"));
    if (!g) return c.json({ erro: "Gravação não encontrada." }, 404);
    return c.json(g);
  });

  api.post("/gravacoes/:id/parar", exigirMembro, async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as { nome?: unknown; explicacao?: unknown } | null;
    if (!body || typeof body.nome !== "string" || !body.nome.trim()) {
      return c.json({ erro: "Informe o nome da tarefa." }, 400);
    }
    try {
      const g = gravacoes.parar(c.req.param("id"), {
        nome: body.nome,
        explicacao: typeof body.explicacao === "string" ? body.explicacao : "",
      });
      return c.json(g);
    } catch (erro) {
      if (erro instanceof ErroGravacao) return c.json({ erro: erro.message }, erro.status);
      throw erro;
    }
  });

  api.delete("/gravacoes/:id", exigirMembro, (c) => {
    const removida = gravacoes.descartar(c.req.param("id"));
    if (!removida) return c.json({ erro: "Gravação não encontrada." }, 404);
    return c.json({ ok: true });
  });

  api.get("/gravacoes/:id/fotos/:n", exigirMembro, (c) => {
    const numero = Number.parseInt(c.req.param("n"), 10);
    const foto = gravacoes.foto(c.req.param("id"), numero);
    if (!foto) return c.json({ erro: "Foto não encontrada." }, 404);
    return new Response(new Uint8Array(foto), {
      status: 200,
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
