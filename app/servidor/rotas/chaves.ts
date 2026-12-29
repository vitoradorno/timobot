import type { Context, Hono } from "hono";
import { ErroChave } from "../ia/chaves.ts";
import { type AmbienteDoEspaco, exigirPapel, pessoaDe } from "./ambiente.ts";
import { type DependenciasRotas, lerCorpoJson } from "./comum.ts";

export function registrarChaves(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  const admin = exigirPapel("admin");
  const alterou = async () => {
    deps.barramento.emitir({ tipo: "chaves" });
    await deps.motores.detectarTodos();
  };

  api.get("/chaves", (c) => c.json(deps.motores.chaves.listar(pessoaDe(c)?.papel !== "membro")));

  async function guardar(c: Context<AmbienteDoEspaco>, id?: string, testar = false) {
    const dados = testar ? {} : await lerCorpoJson(c.req.raw);
    if (!dados || typeof dados !== "object" || Array.isArray(dados)) return c.json({ erro: "Confira os dados da chave." }, 400);
    const administra = pessoaDe(c)?.conta.administraInstalacao ?? deps.config.contaDaMaquina;
    try {
      const chave = await deps.motores.chaves.guardar(dados as Record<string, unknown>, administra, id, testar);
      if (id && "valor" in dados) deps.rodadas.pausas.limparChave(id);
      await alterou();
      return c.json(chave, id ? 200 : 201);
    } catch (e) {
      if (e instanceof ErroChave) return c.json({ erro: e.message }, e.status);
      return c.json({ erro: "Não consegui guardar a chave. Confira o cofre e tente de novo." }, 500);
    }
  }

  api.post("/chaves", admin, (c) => guardar(c));
  api.patch("/chaves/:id", admin, (c) => guardar(c, c.req.param("id")));
  api.post("/chaves/:id/testar", admin, (c) => guardar(c, c.req.param("id"), true));
  api.delete("/chaves/:id", admin, async (c) => {
    if (!deps.motores.chaves.repo.remover(c.req.param("id"))) return c.json({ erro: "Esta chave já foi removida." }, 404);
    deps.rodadas.pausas.limparChave(c.req.param("id"));
    await alterou();
    return c.json({ ok: true });
  });
}
