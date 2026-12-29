import type { Hono } from "hono";
import type { EstadoContatoCanal, TipoCanal } from "../../compartilhado/canais.ts";
import type { GerenteDeCanais } from "../canais/gerente.ts";
import { type AmbienteDoEspaco, exigirPapel } from "./ambiente.ts";
import { lerCorpoJson } from "./comum.ts";

export interface DependenciasCanais {
  gerenteCanais: GerenteDeCanais;
}

export function registrarCanais(api: Hono<AmbienteDoEspaco>, deps: DependenciasCanais): void {
  const soAdmin = exigirPapel("admin");

  api.use("/canais", soAdmin);
  api.use("/canais/*", soAdmin);
  api.use("/contatos/*", soAdmin);

  api.get("/canais", (c) => c.json(deps.gerenteCanais.listar()));

  api.post("/canais", async (c) => {
    const corpo = (await lerCorpoJson(c.req.raw)) as {
      tipo?: TipoCanal;
      botId?: string;
      nome?: string;
      codigo?: string;
    } | null;

    if (!corpo || (corpo.tipo !== "telegram" && corpo.tipo !== "whatsapp")) {
      return c.json({ erro: "Escolha se o canal é Telegram ou WhatsApp." }, 400);
    }
    if (typeof corpo.botId !== "string" || !corpo.botId.trim()) {
      return c.json({ erro: "Escolha qual bot vai responder neste canal." }, 400);
    }

    try {
      const canal = await deps.gerenteCanais.criar({
        tipo: corpo.tipo,
        botId: corpo.botId.trim(),
        nome: typeof corpo.nome === "string" ? corpo.nome : undefined,
        codigo: typeof corpo.codigo === "string" ? corpo.codigo : undefined,
      });
      return c.json(canal, 201);
    } catch (erro) {
      const msg = erro instanceof Error ? erro.message : "Não consegui ligar o canal. Tente de novo.";
      return c.json({ erro: msg }, 400);
    }
  });

  api.patch("/canais/:id", async (c) => {
    const corpo = (await lerCorpoJson(c.req.raw)) as {
      nome?: string;
      botId?: string;
      ativo?: boolean;
    } | null;
    if (!corpo) return c.json({ erro: "Pedido inválido." }, 400);

    try {
      const canal = await deps.gerenteCanais.atualizar(c.req.param("id"), {
        nome: typeof corpo.nome === "string" ? corpo.nome : undefined,
        botId: typeof corpo.botId === "string" ? corpo.botId : undefined,
        ativo: typeof corpo.ativo === "boolean" ? corpo.ativo : undefined,
      });
      if (!canal) return c.json({ erro: "Este canal não existe mais." }, 404);
      return c.json(canal);
    } catch (erro) {
      const msg = erro instanceof Error ? erro.message : "Não consegui atualizar este canal.";
      return c.json({ erro: msg }, 400);
    }
  });

  api.delete("/canais/:id", async (c) => {
    const ok = await deps.gerenteCanais.remover(c.req.param("id"));
    if (!ok) return c.json({ erro: "Este canal não existe mais." }, 404);
    return c.json({ ok: true });
  });

  api.get("/canais/:id/contatos", (c) => {
    const contatos = deps.gerenteCanais.listarContatos(c.req.param("id"));
    if (!contatos) return c.json({ erro: "Este canal não existe mais." }, 404);
    return c.json(contatos);
  });

  api.patch("/contatos/:id", async (c) => {
    const corpo = (await lerCorpoJson(c.req.raw)) as { estado?: EstadoContatoCanal; podeAprovar?: boolean } | null;
    const mudaEstado = corpo?.estado !== undefined;
    const mudaLicenca = typeof corpo?.podeAprovar === "boolean";
    if (!corpo || (!mudaEstado && !mudaLicenca) || (mudaEstado && corpo.estado !== "permitido" && corpo.estado !== "bloqueado")) {
      return c.json({ erro: "Informe se o contato deve ser permitido ou bloqueado." }, 400);
    }
    const id = c.req.param("id");
    try {
      let contato = mudaEstado ? deps.gerenteCanais.atualizarContato(id, corpo.estado!) : null;
      if (mudaLicenca && (contato || !mudaEstado)) contato = deps.gerenteCanais.definirPodeAprovar(id, corpo.podeAprovar!);
      if (!contato) return c.json({ erro: "Este contato não existe mais." }, 404);
      return c.json(contato);
    } catch (erro) {
      const msg = erro instanceof Error ? erro.message : "Não consegui atualizar este contato.";
      return c.json({ erro: msg }, 400);
    }
  });
}
