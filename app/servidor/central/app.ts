import { type Context, Hono } from "hono";
import type { Conta } from "../../compartilhado/contas.ts";
import type { Central, Dentro, Entrada, Origem } from "./central.ts";
import { ErroDaCentral } from "./comum.ts";
import { FotosDasContas, LIMITE_DA_FOTO } from "./fotos.ts";
import { escreverCookie, lerCookie } from "./portaria.ts";
import { registrarRotasDaInstalacao } from "./rotas-instalacao.ts";
import { VALIDADE_LEMBRADA_MS } from "./sessoes.ts";

/** O roteador já conferiu `Host`, `Origin` e quem é a pessoa; aqui chega pronto. */
export type AmbienteDaCentral = { Bindings: { quem: Dentro | null; endereco: string } };
type Contexto = Context<AmbienteDaCentral>;

const LIMITE_DO_CORPO = 64 * 1024;
/** Cabeçalhos que só um proxy no meio do caminho acrescenta. */
const DE_PROXY = ["x-forwarded-for", "x-forwarded-host", "forwarded"];

export function criarAppDaCentral(central: Central): Hono<AmbienteDaCentral> {
  const app = new Hono<AmbienteDaCentral>().basePath("/api");
  const fotos = new FotosDasContas(central.config.pastaDados);

  const dentro = (c: Contexto): Dentro => {
    if (!c.env.quem) throw new ErroDaCentral(401, "Entre na sua conta para continuar.");
    return c.env.quem;
  };
  const daInstalacao = (c: Contexto): Dentro => {
    const quem = dentro(c);
    if (!quem.conta.administraInstalacao) throw new ErroDaCentral(403, "Só quem administra a instalação pode fazer isso.");
    return quem;
  };
  const origem = (c: Contexto): Origem => ({ endereco: c.env.endereco, aparelho: c.req.header("user-agent") ?? null });
  const seguro = (c: Contexto) => central.portaria.cookieSeguro(c.req.header("host"));

  /** Entrou: troca a sessão que o navegador tinha pela nova. */
  const receber = (c: Contexto, entrada: Entrada) => {
    const velha = central.sessoes.usar(lerCookie(c.req.header("cookie")) ?? "");
    if (velha) central.sessoes.encerrar(velha.contaId, velha.id);
    c.header("Set-Cookie", escreverCookie(entrada.codigo, { seguro: seguro(c), validadeMs: entrada.lembrar ? VALIDADE_LEMBRADA_MS : null }));
    return c.json(central.inicio(entrada.conta));
  };

  app.use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", c.res.headers.get("Cache-Control") ?? "no-store");
    c.header("X-Content-Type-Options", "nosniff");
  });

  app.onError((erro, c) => {
    if (erro instanceof ErroDaCentral) return c.json({ erro: erro.message, ...erro.extra }, erro.status);
    console.error("Erro na central:", erro);
    return c.json({ erro: "Algo deu errado aqui dentro. Tente de novo em instantes." }, 500);
  });
  app.notFound((c) => c.json({ erro: "Rota não encontrada." }, 404));

  // --- Entrada ---
  app.get("/saude", (c) => c.json({ ok: true, versao: central.config.versao }));
  app.get("/inicio", (c) => c.json(central.inicio(c.env.quem?.conta ?? null)));
  app.post("/configurar", async (c) => {
    // Sem endereço declarado não se pede o código. Atrás de um proxy isso entregaria a instalação a quem chegasse primeiro.
    if (!central.configurado && !central.portaria.exposto && DE_PROXY.some((nome) => c.req.header(nome) !== undefined)) {
      throw new ErroDaCentral(403, "Este pedido passou por um proxy. Defina TIMOBOT_ENDERECO com o endereço de entrada, reinicie o Timobot e tente de novo.");
    }
    return receber(c, await central.configurar(await lerCorpo(c), origem(c)));
  });
  app.post("/entrar", async (c) => receber(c, await central.entrar(await lerCorpo(c), origem(c))));
  app.post("/sair", (c) => {
    if (c.env.quem) central.sair(c.env.quem);
    c.header("Set-Cookie", escreverCookie("", { seguro: seguro(c), validadeMs: 0 }));
    return c.json({ ok: true });
  });

  app.get("/convites/:codigo", (c) => c.json(central.verConvite(c.req.param("codigo"))));
  app.post("/convites/:codigo/aceitar", async (c) => {
    const resultado = await central.aceitarConvite(c.req.param("codigo"), c.env.quem, await lerCorpo(c), origem(c));
    return "codigo" in resultado ? receber(c, resultado) : c.json(central.inicio(resultado satisfies Conta));
  });

  app.get("/redefinir/:codigo", (c) => c.json(central.verLinkDeSenha(c.req.param("codigo"))));
  app.post("/redefinir/:codigo", async (c) =>
    receber(c, await central.redefinirSenha(c.req.param("codigo"), await lerCorpo(c), origem(c))),
  );

  // --- A própria conta ---
  app.patch("/conta", async (c) => c.json(await central.mudarConta(dentro(c), await lerCorpo(c), origem(c))));
  app.post("/conta/senha", async (c) => {
    await central.trocarSenha(dentro(c), await lerCorpo(c), origem(c));
    return c.json({ ok: true });
  });
  app.patch("/conta/comeco", async (c) => c.json(central.contas.mudarComeco(dentro(c).conta.id, await lerCorpo(c))));

  app.put("/conta/foto", async (c) => {
    const { id } = dentro(c).conta;
    const arquivo = fotos.guardar(id, await lerBytes(c, LIMITE_DA_FOTO, "Use uma foto de até 3 MB."));
    fotos.apagar(central.contas.arquivoDaFoto(id));
    const conta = central.contas.atualizar(id, { foto: arquivo });
    central.avisarMudancaDePessoa(id);
    return c.json(conta);
  });
  app.delete("/conta/foto", (c) => {
    const { id } = dentro(c).conta;
    fotos.apagar(central.contas.arquivoDaFoto(id));
    const conta = central.contas.atualizar(id, { foto: null });
    central.avisarMudancaDePessoa(id);
    return c.json(conta);
  });
  app.get("/contas/:id/foto", (c) => {
    const id = c.req.param("id");
    const foto = central.podeVerFoto(dentro(c), id) ? fotos.ler(central.contas.arquivoDaFoto(id)) : null;
    if (!foto) throw new ErroDaCentral(404, "Esta pessoa não tem foto.");
    return new Response(foto.bytes, {
      headers: {
        "Content-Type": foto.mime,
        "Content-Security-Policy": "default-src 'none'; sandbox",
        // O endereço muda quando a foto muda.
        "Cache-Control": "private, max-age=86400",
      },
    });
  });

  app.get("/conta/sessoes", (c) => c.json(central.sessoes.listar(dentro(c).conta.id, dentro(c).id)));
  app.delete("/conta/sessoes", (c) => {
    central.encerrarOutrasSessoes(dentro(c));
    return c.json({ ok: true });
  });
  app.delete("/conta/sessoes/:id", (c) => {
    central.encerrarSessao(dentro(c).conta.id, c.req.param("id"));
    return c.json({ ok: true });
  });

  // --- Espaços ---
  app.get("/espacos", (c) => c.json(central.ligados.espacosDe(dentro(c).conta.id)));
  app.post("/espacos", async (c) => c.json(await central.criarEspaco(dentro(c), await lerCorpo(c)), 201));
  app.patch("/espacos/:id", async (c) => c.json(central.mudarEspaco(dentro(c), c.req.param("id"), await lerCorpo(c))));
  app.delete("/espacos/:id", async (c) => {
    await central.apagarEspaco(dentro(c), c.req.param("id"), await lerCorpo(c));
    return c.json({ ok: true });
  });

  app.get("/espacos/:id/pessoas", (c) => {
    central.exigirNoEspaco(dentro(c), c.req.param("id"), "membro");
    return c.json(central.espacos.membros(c.req.param("id")));
  });
  app.patch("/espacos/:id/pessoas/:contaId", async (c) => {
    const { id, contaId } = c.req.param();
    central.mudarPapel(dentro(c), id, contaId, (await lerCorpo(c)).papel);
    return c.json(central.espacos.membros(id));
  });
  app.delete("/espacos/:id/pessoas/:contaId", (c) => {
    const { id, contaId } = c.req.param();
    central.tirarPessoa(dentro(c), id, contaId);
    return c.json({ ok: true });
  });

  app.get("/espacos/:id/convites", (c) => {
    central.exigirNoEspaco(dentro(c), c.req.param("id"), "admin");
    return c.json(central.convites.listar(c.req.param("id")));
  });
  app.post("/espacos/:id/convites", async (c) => c.json(central.convidar(dentro(c), c.req.param("id"), await lerCorpo(c)), 201));
  app.delete("/espacos/:id/convites/:conviteId", (c) => {
    const { id, conviteId } = c.req.param();
    central.cancelarConvite(dentro(c), id, conviteId);
    return c.json({ ok: true });
  });

  // --- Instalação ---
  app.get("/instalacao", async (c) => {
    daInstalacao(c);
    return c.json(await central.saude());
  });
  app.patch("/instalacao", async (c) => c.json({ nome: central.renomear(daInstalacao(c), await lerCorpo(c)) }));
  app.get("/instalacao/contas", (c) => {
    daInstalacao(c);
    return c.json(central.listarContas());
  });
  app.patch("/instalacao/contas/:id", async (c) => {
    const quem = daInstalacao(c);
    const { suspensa } = await lerCorpo(c);
    if (typeof suspensa !== "boolean") throw new ErroDaCentral(400, "Diga se a conta fica suspensa ou não.");
    return c.json(central.suspender(quem, c.req.param("id"), suspensa));
  });
  app.post("/instalacao/contas/:id/link-de-senha", (c) => c.json(central.criarLinkDeSenha(c.req.param("id"), daInstalacao(c).conta.id), 201));
  app.get("/instalacao/auditoria", (c) => {
    daInstalacao(c);
    return c.json(central.auditoria.listar(c.req.query("antes")));
  });
  app.get("/instalacao/computador", async (c) => {
    daInstalacao(c);
    return c.json(await central.computador.estado());
  });
  app.post("/instalacao/computador/preparar", async (c) => {
    daInstalacao(c);
    return c.json(await central.computador.preparar(), 202);
  });

  registrarRotasDaInstalacao(app, central, daInstalacao, lerCorpo);

  return app;
}

async function lerBytes(c: Contexto, limite: number, frase: string): Promise<Buffer> {
  const pedacos: Uint8Array[] = [];
  let total = 0;
  for await (const pedaco of c.req.raw.body ?? []) {
    total += pedaco.byteLength;
    if (total > limite) throw new ErroDaCentral(413, frase);
    pedacos.push(pedaco);
  }
  return Buffer.concat(pedacos);
}

async function lerCorpo(c: Contexto): Promise<Record<string, unknown>> {
  const texto = (await lerBytes(c, LIMITE_DO_CORPO, "O pedido é grande demais.")).toString("utf8");
  if (!texto.trim()) return {};
  try {
    const corpo: unknown = JSON.parse(texto);
    if (corpo && typeof corpo === "object" && !Array.isArray(corpo)) return corpo as Record<string, unknown>;
  } catch {
    // Cai na mesma resposta de quem mandou outra coisa que não um objeto.
  }
  throw new ErroDaCentral(400, "O pedido veio num formato que o Timobot não entende.");
}
