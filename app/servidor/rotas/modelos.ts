import type { Hono } from "hono";
import type { AmbienteDoEspaco } from "./ambiente.ts";
import { type DependenciasRotas, lerCorpoJson } from "./comum.ts";

export function registrarModelos(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  api.get("/modelos", (c) => c.json(deps.modelos.listar()));

  api.get("/modelos/:id", (c) => {
    const modelo = deps.modelos.buscar(c.req.param("id"));
    if (!modelo) return c.json({ erro: "Modelo não encontrado." }, 404);
    return c.json(modelo);
  });

  api.post("/modelos/:id/importar", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as {
      nome?: string;
      memorias?: boolean;
      habilidades?: boolean;
      rotinas?: boolean;
    } | null;
    try {
      const bot = deps.modelos.importarPorId(c.req.param("id"), body ?? undefined);
      if (!bot) return c.json({ erro: "Modelo não encontrado." }, 404);
      return c.json(bot, 201);
    } catch (erro) {
      return c.json({ erro: erro instanceof Error ? erro.message : "Erro ao importar modelo." }, 400);
    }
  });

  api.post("/importar", async (c) => {
    const texto = await c.req.text();
    if (!texto.trim()) return c.json({ erro: "Envie um JSON de modelo ou exportação do Grok Bot." }, 400);
    try {
      const bot = deps.modelos.importarModelo(texto);
      return c.json(bot, 201);
    } catch (erro) {
      return c.json({ erro: erro instanceof Error ? erro.message : "Não foi possível importar o modelo." }, 400);
    }
  });
}
