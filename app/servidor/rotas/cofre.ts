import type { Context, Hono } from "hono";
import type { AmbienteDoEspaco } from "./ambiente.ts";
import { type DependenciasRotas, lerCorpoJson } from "./comum.ts";

export function registrarCofre(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  api.get("/cofre", (c) => c.json(deps.cofre.listar()));

  api.post("/cofre", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as {
      nome?: string;
      valor?: string;
      descricao?: string;
      site?: string;
      usuario?: string;
    } | null;
    try {
      const segredo = deps.cofre.criar({
        nome: body?.nome,
        valor: body?.valor ?? "",
        descricao: body?.descricao,
        site: body?.site,
        usuario: body?.usuario,
      });
      return c.json(segredo, 201);
    } catch (erro) {
      return recusaDoCofre(c, erro);
    }
  });

  api.put("/cofre/:id", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as {
      nome?: string;
      valor?: string;
      descricao?: string;
      site?: string;
      usuario?: string;
    } | null;
    if (!body) return c.json({ erro: "Corpo JSON inválido." }, 400);
    try {
      const segredo = deps.cofre.atualizar(c.req.param("id"), body);
      if (!segredo) return c.json({ erro: "Esta conta não está mais no cofre." }, 404);
      return c.json(segredo);
    } catch (erro) {
      return recusaDoCofre(c, erro);
    }
  });

  api.delete("/cofre/:id", (c) => {
    const id = c.req.param("id");
    if (!deps.cofre.remover(id)) return c.json({ erro: "Esta conta não está mais no cofre." }, 404);
    // O "sempre entrar" desta conta não tem mais o que liberar.
    for (const regra of deps.repoConhecimento.listarPermissoes()) {
      if (regra.padrao.startsWith(`cofre:${id}@`)) deps.repoConhecimento.removerPermissao(regra.id);
    }
    return c.json({ ok: true });
  });
}

function recusaDoCofre(c: Context, erro: unknown): Response {
  const msg = erro instanceof Error ? erro.message : "Não consegui guardar no cofre. Tente de novo.";
  return /unique/i.test(msg)
    ? c.json({ erro: "Já existe uma conta com esse nome no cofre. Escolha outro." }, 409)
    : c.json({ erro: msg }, 400);
}
