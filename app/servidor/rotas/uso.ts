import type { Hono } from "hono";
import type { AmbienteDoEspaco } from "./ambiente.ts";
import type { DependenciasRotas } from "./comum.ts";

export function registrarUso(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  api.get("/uso", (c) => {
    const diasBruto = c.req.query("dias");
    const dias = diasBruto ? Number.parseInt(diasBruto, 10) : 30;
    const porQ = c.req.query("por");
    const por = porQ === "bot" || porQ === "rotina" || porQ === "dia" || porQ === "motor" || porQ === "pessoa" ? porQ : "origem";
    return c.json(deps.repoRodadas.resumoUso(Number.isFinite(dias) ? dias : 30, por, deps.repoBots.obterPreferencias().fuso));
  });
}
