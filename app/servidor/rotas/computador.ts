import type { Context, Hono } from "hono";
import { obterGerenciadorAjuda } from "../computador/ajuda.ts";
import { buscarGerenciadorGravacoes } from "../computador/gravacao.ts";
import { montarRotasComputador } from "../computador/rotas.ts";
import { type AmbienteDoEspaco, exigirPapel, pessoaDe } from "./ambiente.ts";
import { registrarArquivosComputador } from "./arquivos.ts";
import { type DependenciasRotas, lerCorpoJson } from "./comum.ts";
import { registrarGravacoes } from "./gravacoes.ts";

export function registrarComputador(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  const exigirMembro = exigirPapel("membro");

  montarRotasComputador(api as unknown as Hono, {
    computadores: deps.computadores,
    botExiste: (id) => deps.repoBots.buscar(id) !== null,
    fuso: () => deps.repoBots.obterPreferencias().fuso,
    contaId: (c: Context) => pessoaDe(c as Context<AmbienteDoEspaco>)?.conta.id ?? null,
  });

  const ajuda = obterGerenciadorAjuda(deps);
  api.post("/mensagens/:id/ajuda", exigirMembro, async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as { feito?: unknown; recado?: unknown } | null;
    if (!body || typeof body.feito !== "boolean") {
      return c.json({ erro: "Informe 'feito' como verdadeiro ou falso." }, 400);
    }
    const res = ajuda.responder(c.req.param("id"), {
      feito: body.feito,
      recado: typeof body.recado === "string" ? body.recado : "",
    });
    if (!res.ok) return c.json({ erro: res.erro }, res.status);
    return c.json(res.mensagem);
  });

  registrarArquivosComputador(api, deps);

  const gravacoes = buscarGerenciadorGravacoes(deps.repoBots);
  if (gravacoes) registrarGravacoes(api, gravacoes);
}
