import type { Hono } from "hono";
import { paraVoceDe } from "../paravoce.ts";
import { pessoaDe, type AmbienteDoEspaco } from "./ambiente.ts";
import type { DependenciasRotas } from "./comum.ts";

export function registrarParaVoce(api: Hono<AmbienteDoEspaco>, deps: Pick<DependenciasRotas, "barramento">) {
  const servico = paraVoceDe(deps.barramento);
  if (!servico) return;
  const { repo } = servico;
  api.get("/paravoce", (c) => {
    const { estado = "aberto", antes } = c.req.query();
    if (!["aberto", "resolvido", "todos"].includes(estado) || (antes && antes.length > 128))
      return c.json({ erro: "Confira o filtro e tente de novo." }, 400);
    return c.json(repo.listar(pessoaDe(c)?.conta.id ?? "", estado, antes));
  });
  api.get("/paravoce/resumo", (c) => c.json({
    ...repo.resumo(pessoaDe(c)?.conta.id ?? ""), proxima: repo.proxima(),
  }));
  for (const caminho of ["/paravoce/:id/visto", "/paravoce/vistos"] as const) {
    api.post(caminho, (c) => {
      const pessoa = pessoaDe(c)?.conta.id;
      if (!pessoa) return c.json({ erro: "Entre de novo para marcar as novidades." }, 401);
      const id = c.req.param("id");
      if (id && !repo.buscar(id)) return c.json({ erro: "A novidade já saiu da lista. Atualize a página." }, 404);
      if (repo.visto(pessoa, id)) servico.atualizar(pessoa);
      return c.json(repo.resumo(pessoa));
    });
  }
  api.post("/paravoce/:id/util", async (c) => {
    if (!pessoaDe(c)) return c.json({ erro: "Entre de novo para avaliar o aviso." }, 401);
    const dados = await c.req.json<{ util?: unknown }>().catch(() => null);
    if (typeof dados?.util !== "boolean") return c.json({ erro: "Indique se o aviso foi útil." }, 400);
    const id = c.req.param("id");
    if (!repo.avaliar(id, dados.util)) return c.json({ erro: "Aviso indisponível. Atualize a página." }, 404);
    servico.atualizar();
    return c.json({ sugerirPausa: repo.sugerirPausa(repo.buscar(id)!) });
  });
}
