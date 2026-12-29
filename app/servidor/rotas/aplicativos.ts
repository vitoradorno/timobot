import { comRetorno, guia } from "../aplicativos/catalogo/entrada.ts";
import { procurarRegistro } from "../aplicativos/registro.ts";
import type { Context, Hono } from "hono";
import type { Conector } from "../../compartilhado/tipos.ts";
import {
  aviso,
  Aviso,
  buscarNoCatalogo,
  obterGerenciadorAplicativos,
  paginaRetorno,
  PrecisaClienteProprio,
  SemAcesso,
} from "../aplicativos.ts";
import { type AmbienteDoEspaco, exigirPapel, pessoaDe } from "./ambiente.ts";
import { type DependenciasRotas, lerCorpoJson } from "./comum.ts";

function podeUsarLocal(c: Context<AmbienteDoEspaco>, deps: DependenciasRotas): boolean {
  const pessoa = pessoaDe(c);
  if (pessoa) return pessoa.conta.administraInstalacao === true;
  return deps.config.contaDaMaquina === true;
}

function origemDoApp(deps: DependenciasRotas): string {
  return deps.config.endereco ?? `http://localhost:${deps.obterPorta()}`;
}

function enderecoDeRetorno(deps: DependenciasRotas): string {
  return `${origemDoApp(deps)}${deps.config.base}/api/conectores/retorno`;
}

function idDoEspaco(deps: DependenciasRotas): string {
  return deps.config.base || "unico";
}

export function registrarAplicativos(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  const gerenciador = () => obterGerenciadorAplicativos(deps.config);
  const soAdmin = exigirPapel("admin");

  api.get("/conectores", async (c) => {
    if (c.req.query("atualizar") === "1" && deps.config.contaDaMaquina) {
      await deps.motores.claude.atualizarConectores();
    }
    const lista = gerenciador().listar({
      semCatalogo: c.req.query("catalogo") === "0",
      claudeConectores: deps.motores.claude.listarConectoresEmCache(),
      contaDaMaquina: deps.config.contaDaMaquina,
    });
    const enderecoRetorno = enderecoDeRetorno(deps);
    return c.json(lista.map((item) => {
      const app = item.marca && buscarNoCatalogo(item.marca);
      return comRetorno(app ? { ...guia(app), ...item } : item, enderecoRetorno);
    }));
  });

  api.get("/conectores/registro", soAdmin, async (c) => {
    try {
      return c.json(await procurarRegistro(c.req.query("termo") ?? ""));
    } catch (erro) {
      return c.json({ erro: aviso(erro) }, 502);
    }
  });

  api.post("/conectores/descobrir", soAdmin, async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as { endereco?: string } | null;
    if (!body?.endereco?.trim()) {
      return c.json({ erro: "Informe o endereço do servidor MCP." }, 400);
    }
    try {
      const resultado = await gerenciador().descobrir(body.endereco.trim(), podeUsarLocal(c, deps), c.req.raw.signal);
      return c.json(resultado);
    } catch (erro) {
      return c.json({ erro: aviso(erro) }, 400);
    }
  });

  api.post("/conectores", soAdmin, async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as {
      nome?: string;
      descricao?: string;
      categoria?: Conector["categoria"];
      endereco?: string;
      marca?: string;
      clienteId?: string;
      clienteSegredo?: string;
      cabecalhoNome?: string;
      cabecalhoValor?: string;
    } | null;

    const cat = body?.marca ? buscarNoCatalogo(body.marca) : null;
    const nome = body?.nome?.trim() || cat?.nome || "";
    const endereco = body?.endereco?.trim() || cat?.endereco || "";
    if (!nome || !endereco) {
      return c.json({ erro: "Nome e endereço do servidor MCP são obrigatórios." }, 400);
    }

    try {
      const conector = await gerenciador().criar({
        nome,
        endereco,
        descricao: body?.descricao ?? cat?.descricao,
        categoria: body?.categoria ?? cat?.categoria,
        marca: body?.marca ?? cat?.marca ?? null,
        clienteId: body?.clienteId,
        clienteSegredo: body?.clienteSegredo,
        cabecalhoNome: body?.cabecalhoNome,
        cabecalhoValor: body?.cabecalhoValor,
        permiteLocal: podeUsarLocal(c, deps),
      });
      return c.json(conector, 201);
    } catch (erro) {
      const status = erro instanceof Aviso && erro.message.includes("Já existe") ? 409 : 400;
      return c.json({ erro: aviso(erro) }, status);
    }
  });

  // Retorno OAuth 2.1: valida `state` de uso único preso à pessoa e ao espaço e fecha a janela.
  api.get("/conectores/retorno", async (c) => {
    const pessoa = pessoaDe(c);
    const resultado = await gerenciador().concluirRetorno({
      code: c.req.query("code") ?? null,
      state: c.req.query("state") ?? null,
      error: c.req.query("error") ?? null,
      iss: c.req.query("iss") ?? null,
      espacoId: idDoEspaco(deps),
      pessoaId: pessoa?.conta.id ?? null,
      permiteLocal: podeUsarLocal(c, deps),
      sinal: c.req.raw.signal,
    });
    const { html, csp } = paginaRetorno(resultado);
    return new Response(html, {
      status: resultado.ok ? 200 : 400,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": csp,
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "no-store",
      },
    });
  });

  api.post("/conectores/:id/cancelar", soAdmin, (c) => {
    gerenciador().entrada.cancelar(c.req.param("id"), idDoEspaco(deps), pessoaDe(c)?.conta.id ?? null);
    return c.json({ ok: true });
  });

  api.post("/conectores/:id/entrar", soAdmin, async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as {
      clienteId?: string;
      clienteSegredo?: string;
      cabecalhoNome?: string;
      cabecalhoValor?: string;
    } | null;
    const pessoa = pessoaDe(c);
    const redirectUri = enderecoDeRetorno(deps);
    try {
      const resultado = await gerenciador().iniciarEntrada({
        conectorId: c.req.param("id"),
        redirectUri,
        espacoId: idDoEspaco(deps),
        pessoaId: pessoa?.conta.id ?? null,
        permiteLocal: podeUsarLocal(c, deps),
        clienteId: body?.clienteId,
        clienteSegredo: body?.clienteSegredo,
        cabecalhoNome: body?.cabecalhoNome,
        cabecalhoValor: body?.cabecalhoValor,
        sinal: c.req.raw.signal,
      });
      return c.json(resultado);
    } catch (erro) {
      if (erro instanceof PrecisaClienteProprio) {
        return c.json(
          { erro: erro.message, precisaCliente: true, redirecionamento: erro.redirecionamento },
          422,
        );
      }
      if (erro instanceof SemAcesso) {
        return c.json({ erro: erro.message }, 401);
      }
      const status = erro instanceof Aviso && erro.message.includes("não encontrado") ? 404 : 400;
      return c.json({ erro: aviso(erro) }, status);
    }
  });

  api.post("/conectores/:id/atualizar", soAdmin, async (c) => {
    try {
      const conector = await gerenciador().sincronizarFerramentas(
        c.req.param("id"),
        podeUsarLocal(c, deps),
        c.req.raw.signal,
      );
      return c.json(conector);
    } catch (erro) {
      if (erro instanceof SemAcesso) {
        return c.json({ erro: erro.message }, 401);
      }
      const status = erro instanceof Aviso && erro.message.includes("não encontrado") ? 404 : 400;
      return c.json({ erro: aviso(erro) }, status);
    }
  });

  api.post("/conectores/:id/desconectar", soAdmin, async (c) => {
    const conector = await gerenciador().desconectar(c.req.param("id"));
    if (!conector) {
      return c.json({ erro: "Aplicativo não encontrado." }, 404);
    }
    return c.json(conector);
  });

  api.delete("/conectores/:id", soAdmin, async (c) => {
    if (!(await gerenciador().remover(c.req.param("id")))) {
      return c.json({ erro: "Conector não encontrado ou não pode ser removido." }, 404);
    }
    return c.json({ ok: true });
  });
}
