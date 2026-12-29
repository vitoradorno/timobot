import type { Hono } from "hono";
import type { AmbienteDoEspaco } from "./ambiente.ts";
import type { DependenciasRotas } from "./comum.ts";

export function registrarMcp(app: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  app.get("/mcp/:codigo", (c) => c.json({ erro: "Use POST para chamadas MCP." }, 405));
  app.post("/mcp/:codigo", async (c) => {
    return deps.mcp.atenderPost(c.req.param("codigo"), c.req.raw);
  });
}
