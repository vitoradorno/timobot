import type { Hono } from "hono";
import type { AmbienteDoEspaco } from "./ambiente.ts";
import { indiceDe } from "./busca.ts";
import { type DependenciasRotas, lerCorpoJson } from "./comum.ts";
import type { Grupo } from "../../compartilhado/tipos.ts";

const LIMITE_DO_NOME = 80;
const MODO_DESCONHECIDO = "Esse jeito de conversar não existe.";

const ehModo = (modo: string): modo is Grupo["modo"] => modo === "todos" || modo === "lider" || modo === "mencao";

/** Só bot que existe, uma vez cada, na ordem escolhida: é a ordem em que respondem. */
function membrosQueExistem(deps: DependenciasRotas, pedidos: unknown): string[] {
  if (!Array.isArray(pedidos)) return [];
  const ids = pedidos.filter((id): id is string => typeof id === "string" && deps.repoBots.buscar(id) !== null);
  return [...new Set(ids)];
}

/** Só o modo com líder tem líder, e ele precisa estar no grupo. */
function liderValido(modo: Grupo["modo"] | undefined, pedido: string | null, membros: string[]): string | null {
  if (modo !== "lider") return null;
  return pedido && membros.includes(pedido) ? pedido : (membros[0] ?? null);
}

export function registrarGrupos(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  api.post("/grupos", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as {
      nome?: string;
      membros?: string[];
      fixado?: boolean;
      modo?: string;
      liderId?: string | null;
    } | null;
    if (!body?.nome?.trim()) return c.json({ erro: "Dê um nome ao grupo." }, 400);
    if (body.modo !== undefined && !ehModo(body.modo)) return c.json({ erro: MODO_DESCONHECIDO }, 400);
    const membros = membrosQueExistem(deps, body.membros);
    const grupo = deps.repoBots.criarGrupo({
      nome: body.nome.slice(0, LIMITE_DO_NOME),
      membros,
      fixado: body.fixado,
      modo: body.modo,
      liderId: liderValido(body.modo, body.liderId ?? null, membros),
    });
    deps.barramento.emitir({ tipo: "grupo", grupo });
    return c.json(grupo, 201);
  });

  api.patch("/grupos/:id", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as Partial<{
      nome: string;
      membros: string[];
      fixado: boolean;
      modo: string;
      liderId: string | null;
    }> | null;
    if (!body) return c.json({ erro: "Corpo JSON inválido." }, 400);
    const atual = deps.repoBots.buscarGrupo(c.req.param("id"));
    if (!atual) return c.json({ erro: "Grupo não encontrado." }, 404);
    if (body.modo !== undefined && !ehModo(body.modo)) return c.json({ erro: MODO_DESCONHECIDO }, 400);
    const membros = body.membros === undefined ? undefined : membrosQueExistem(deps, body.membros);
    const modo = body.modo !== undefined && ehModo(body.modo) ? body.modo : atual.modo;
    const grupo = deps.repoBots.atualizarGrupo(atual.id, {
      nome: typeof body.nome === "string" ? body.nome.slice(0, LIMITE_DO_NOME) : undefined,
      membros,
      fixado: typeof body.fixado === "boolean" ? body.fixado : undefined,
      modo,
      liderId: liderValido(modo, body.liderId === undefined ? atual.liderId : body.liderId, membros ?? atual.membros),
    });
    if (!grupo) return c.json({ erro: "Grupo não encontrado." }, 404);
    deps.barramento.emitir({ tipo: "grupo", grupo });
    return c.json(grupo);
  });

  api.delete("/grupos/:id", (c) => {
    const id = c.req.param("id");
    deps.rodadas.pararConversa(id);
    if (!deps.repoBots.removerGrupo(id)) return c.json({ erro: "Grupo não encontrado." }, 404);
    indiceDe(deps)?.limparOrfas();
    deps.barramento.emitir({ tipo: "grupo.removido", id });
    return c.json({ ok: true });
  });

  api.post("/secoes", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as { nome?: string; ordem?: number } | null;
    if (!body?.nome?.trim()) return c.json({ erro: "O nome da seção é obrigatório." }, 400);
    const secao = deps.repoBots.criarSecao(body.nome, body.ordem);
    deps.barramento.emitir({ tipo: "secoes", secoes: deps.repoBots.listarSecoes() });
    return c.json(secao, 201);
  });

  api.patch("/secoes/:id", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as Partial<{ nome: string; ordem: number }> | null;
    if (!body) return c.json({ erro: "Corpo JSON inválido." }, 400);
    const secao = deps.repoBots.atualizarSecao(c.req.param("id"), body);
    if (!secao) return c.json({ erro: "Seção não encontrada." }, 404);
    deps.barramento.emitir({ tipo: "secoes", secoes: deps.repoBots.listarSecoes() });
    return c.json(secao);
  });

  api.delete("/secoes/:id", (c) => {
    if (!deps.repoBots.removerSecao(c.req.param("id"))) {
      return c.json({ erro: "Seção não encontrada." }, 404);
    }
    deps.barramento.emitir({ tipo: "secoes", secoes: deps.repoBots.listarSecoes() });
    return c.json({ ok: true });
  });
}
