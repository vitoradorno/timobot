import { avisarLeitura } from "../cerebro/avisos-rodada.ts";
import type { MudancasConversa } from "../dados/conversas.ts";
import { indiceDe } from "./busca.ts";
import { LICENCA_DE_SEGREDO } from "../computador/terminal.ts";
import { entregarAoGrupo, filaDoGrupo } from "../cerebro/grupos.ts";
import type { Context, Hono } from "hono";
import type { AlcancePermissao, Anexo } from "../../compartilhado/tipos.ts";
import { extrairAnexosCaminhos } from "../cerebro/rodadas.ts";
import { type AmbienteDoEspaco, pessoaDe, temPapel } from "./ambiente.ts";
import { type DependenciasRotas, lerCorpoJson } from "./comum.ts";

export function registrarConversas(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  const extras = deps.repoBots.conversas;
  const ocupada = "Pare a tarefa nesta conversa e tente de novo.";
  const ausente = "Conversa não encontrada.";
  api.get("/bots/:id/conversas", (c) => {
    const bot = deps.repoBots.buscar(c.req.param("id"));
    if (!bot) return c.json({ erro: "Bot não encontrado." }, 404);
    return c.json(extras.listar(bot.id, c.req.query("arquivadas") === "1"));
  });

  api.get("/conversas/:id", (c) => {
    const conversa = extras.buscar(c.req.param("id"));
    return conversa ? c.json(conversa) : c.json({ erro: ausente }, 404);
  });

  api.patch("/conversas/:id", async (c) => {
    const body = await lerCorpoJson(c.req.raw) as MudancasConversa | null;
    const id = c.req.param("id");
    if (!extras.buscar(id)) return c.json({ erro: ausente }, 404);
    if (!body || (body.titulo === undefined && body.fixada === undefined && body.arquivada === undefined) ||
      (body.fixada !== undefined && typeof body.fixada !== "boolean") ||
      (body.arquivada !== undefined && typeof body.arquivada !== "boolean")) {
      return c.json({ erro: "Confira o que quer mudar na conversa." }, 400);
    }
    if (body.titulo !== undefined) {
      if (typeof body.titulo !== "string" || !body.titulo.trim()) return c.json({ erro: "Dê um nome à conversa." }, 400);
      body.titulo = body.titulo.trim().replace(/\s+/g, " ").slice(0, 120);
    }
    if (body.arquivada && deps.rodadas.ocupada(id)) return c.json({ erro: ocupada }, 409);
    return c.json(extras.atualizar(id, body));
  });

  api.delete("/conversas/:id", (c) => {
    const id = c.req.param("id");
    const conversa = extras.buscar(id);
    if (!conversa) return c.json({ erro: ausente }, 404);
    if (deps.rodadas.ocupada(id)) return c.json({ erro: ocupada }, 409);
    extras.remover(id);
    indiceDe(deps)?.limparOrfas();
    avisarLeitura(deps, deps.repoBots.buscar(conversa.botId));
    return c.json({ ok: true });
  });

  api.use("/conversas/:id/*", async (c, next) => {
    const id = c.req.param("id");
    if (!(id.startsWith("g_") ? deps.repoBots.buscarGrupo(id) : deps.repoBots.botDaConversa(id))) {
      if (c.req.path.endsWith("/refazer")) return c.json({ erro: "Não há resposta para refazer." }, 409);
      return c.json({ erro: ausente }, 404);
    }
    await next();
  });

  api.get("/conversas/:id/mensagens", (c) => {
    const id = c.req.param("id");
    const antes = c.req.query("antes") || undefined;
    const depois = c.req.query("depois") || undefined;
    const em = c.req.query("em") || undefined;
    const limiteBruto = Number.parseInt(c.req.query("limite") ?? "", 10);
    const limite = Number.isFinite(limiteBruto) ? limiteBruto : 50;
    if (em) {
      const vizinhas = deps.repoMensagens.listarEm(id, em, limite);
      return vizinhas ? c.json(vizinhas) : c.json({ erro: "Essa mensagem não existe mais." }, 404);
    }
    if (depois) return c.json(deps.repoMensagens.listarDepois(id, depois, limite));
    return c.json(deps.repoMensagens.listar(id, { antes, limite }));
  });

  /** Só avisa os colegas; quem guarda o "está digitando" é a tela, que esquece em 5 segundos. */
  api.post("/conversas/:id/digitando", (c) => {
    const id = c.req.param("id");
    const conta = pessoaDe(c)?.conta;
    if (conta) {
      const pessoa = { id: conta.id, nome: conta.nome, cor: conta.cor, foto: conta.foto };
      deps.barramento.emitir({ tipo: "digitando", conversaId: id, pessoa });
    }
    return c.json({ ok: true });
  });

  /** Pede outra versão da última resposta. O pedido original vai junto, e a conversa conta quem pediu. */
  api.post("/conversas/:id/refazer", (c) => {
    const conversaId = c.req.param("id");
    const ultima = deps.repoMensagens.ultimoPedidoRespondido(conversaId);
    if (!ultima || !deps.repoBots.buscar(ultima.botId)) return c.json({ erro: "Não há resposta para refazer." }, 409);
    if (deps.rodadas.ocupada(conversaId)) {
      return c.json({ erro: "Espere o bot terminar, ou pare a resposta, e peça de novo." }, 409);
    }
    const aviso = deps.repoMensagens.criar({
      conversaId,
      autor: "sistema",
      botId: ultima.botId,
      tipo: "evento",
      texto: "",
      evento: { icone: "info", texto: "Outra resposta pedida", itens: [] },
    });
    deps.barramento.emitir({ tipo: "mensagem", mensagem: aviso });
    deps.rodadas.enfileirar({
      conversaId,
      mensagemId: aviso.id,
      botId: ultima.botId,
      origem: conversaId.startsWith("g_") ? "grupo" : "conversa",
      mensagem: `Refaça a sua última resposta, de um jeito diferente e melhor. O pedido foi:\n${ultima.pedido}`,
      ...(ultima.deFora ? { deFora: true, pedidoDaPessoa: "" } : {}),
      anexos: extrairAnexosCaminhos(ultima.anexos, (id) => deps.repoMensagens.buscarAnexo(id), deps.config.pastaAnexos),
    });
    return c.json({ ok: true }, 202);
  });

  api.post("/bots/:id/conversas", (c) => escrever(c, c.req.param("id"), true));
  api.post("/conversas/:id/mensagens", (c) => escrever(c, c.req.param("id"), false));

  async function escrever(c: Context<AmbienteDoEspaco>, id: string, nova: boolean) {
    const body = (await lerCorpoJson(c.req.raw)) as {
      texto?: string;
      citacao?: { mensagemId?: string | null; texto?: string } | null;
      anexos?: Array<string | Anexo>;
    } | null;

    const grupo = !nova && id.startsWith("g_") ? deps.repoBots.buscarGrupo(id) : null;
    const bot = nova ? deps.repoBots.buscar(id) : deps.repoBots.botDaConversa(id);
    if (!grupo && !bot) return c.json({ erro: ausente }, 404);
    const texto = typeof body?.texto === "string" ? body.texto.trim() : "";
    const anexosResolvidos: Anexo[] = [];
    if (Array.isArray(body?.anexos)) {
      for (const item of body.anexos) {
        // Só entra o que foi enviado de verdade: nome, tipo e endereço vêm do registro, nunca do pedido.
        const id = typeof item === "string" ? item : item && typeof item === "object" ? item.id : null;
        const reg = typeof id === "string" ? deps.repoMensagens.buscarAnexo(id) : null;
        if (reg) anexosResolvidos.push({ id: reg.id, nome: reg.nome, mime: reg.mime, tamanho: reg.tamanho, url: reg.url });
      }
    }

    if (!texto && anexosResolvidos.length === 0) {
      return c.json({ erro: "Envie um texto ou pelo menos um anexo." }, 400);
    }

    let citacao: { mensagemId: string | null; texto: string } | null = null;
    if (body?.citacao && typeof body.citacao === "object") {
      const msgId = typeof body.citacao.mensagemId === "string" ? body.citacao.mensagemId : null;
      let textoCitado = typeof body.citacao.texto === "string" ? body.citacao.texto : "";
      if (!textoCitado && msgId) {
        textoCitado = deps.repoMensagens.buscar(msgId)?.texto ?? "";
      }
      if (textoCitado || msgId) {
        citacao = { mensagemId: msgId, texto: textoCitado };
      }
    }

    const dados = { texto, citacao, anexos: anexosResolvidos };
    const msg = nova ? extras.criar(id, deps.repoMensagens, dados, pessoaDe(c)?.conta.id ?? null) :
      deps.repoMensagens.criar({ ...dados, conversaId: id, autor: "voce" });
    const conversaId = msg.conversaId;
    if (!nova && id.startsWith("c_") && extras.buscar(id)?.arquivadaEm) extras.atualizar(id, { arquivada: false });
    deps.barramento.emitir({ tipo: "mensagem", mensagem: msg });
    deps.repoBots.atualizarRascunho(conversaId, "");
    avisarLeitura(deps, deps.repoBots.atualizarNaoLidas(conversaId, 0));

    const caminhosAnexos = extrairAnexosCaminhos(
      anexosResolvidos,
      (id) => deps.repoMensagens.buscarAnexo(id),
      deps.config.pastaAnexos,
    );

    const entregar = (botId: string, origem: "conversa" | "grupo", mensagem: string) =>
      deps.rodadas.enfileirar({
        conversaId,
        mensagemId: msg.id,
        botId,
        origem,
        mensagem,
        citacao,
        anexos: caminhosAnexos,
        pedidosSemResposta: deps.rodadas.pararParaOuvir(botId, conversaId),
      });

    if (bot) {
      entregar(bot.id, "conversa", texto || "(enviou anexos)");
    } else if (grupo) {
      entregarAoGrupo(deps, grupo, msg, caminhosAnexos);
    }

    return c.json(nova ? { conversa: extras.buscar(conversaId), mensagem: msg } : msg, 201);
  }

  api.post("/conversas/:id/parar", (c) => {
    filaDoGrupo(deps.repoBots, c.req.param("id"))?.cancelar();
    deps.rodadas.pararConversa(c.req.param("id"));
    return c.json({ ok: true });
  });

  api.post("/conversas/:id/lida", (c) => {
    const id = c.req.param("id");
    const atualizada = deps.repoBots.atualizarNaoLidas(id, 0);
    if (!atualizada) return c.json({ erro: "Conversa não encontrada." }, 404);
    avisarLeitura(deps, atualizada);
    return c.json({ ok: true });
  });

  api.post("/conversas/:id/nao-lida", (c) => {
    const id = c.req.param("id");
    const atualizada = deps.repoBots.atualizarNaoLidas(id, 1);
    if (!atualizada) return c.json({ erro: "Conversa não encontrada." }, 404);
    avisarLeitura(deps, atualizada);
    return c.json({ ok: true });
  });

  api.put("/conversas/:id/rascunho", async (c) => {
    const id = c.req.param("id");
    const body = (await lerCorpoJson(c.req.raw)) as { texto?: string } | null;
    const texto = typeof body?.texto === "string" ? body.texto : "";
    const atualizada = deps.repoBots.atualizarRascunho(id, texto);
    if (!atualizada) return c.json({ erro: "Conversa não encontrada." }, 404);
    avisarLeitura(deps, atualizada);
    return c.json({ ok: true });
  });

  api.post("/mensagens/:id/reacao", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as { emoji?: string | null } | null;
    const emoji = typeof body?.emoji === "string" && body.emoji.trim() ? body.emoji.trim() : null;
    const msg = deps.repoMensagens.definirReacao(c.req.param("id"), emoji);
    if (!msg) return c.json({ erro: "Mensagem não encontrada." }, 404);
    deps.barramento.emitir({ tipo: "mensagem", mensagem: msg });
    return c.json(msg);
  });

  api.post("/mensagens/:id/resposta", async (c) => {
    const msg = deps.repoMensagens.buscar(c.req.param("id"));
    if (!msg || !msg.pergunta) {
      return c.json({ erro: "Cartão de pergunta não encontrado." }, 404);
    }
    const body = (await lerCorpoJson(c.req.raw)) as { opcoes?: string[] } | null;
    const opcoes = Array.isArray(body?.opcoes)
      ? body.opcoes.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : [];
    if (opcoes.length === 0) {
      return c.json({ erro: "Selecione pelo menos uma opção." }, 400);
    }

    // O corpo pode ter chegado depois da resposta de outra pessoa.
    if (deps.repoMensagens.buscar(msg.id)?.pergunta?.respostas !== null) {
      return c.json({ erro: "Esta pergunta já foi respondida. Confira a conversa." }, 409);
    }
    const atualizada = deps.repoMensagens.atualizarPergunta(msg.id, {
      ...msg.pergunta,
      respostas: opcoes,
    })!;
    deps.barramento.emitir({ tipo: "mensagem", mensagem: atualizada });

    const rotulos = opcoes.map((escolha) => {
      const encontrada = msg.pergunta!.opcoes.find((o) => o.id === escolha || o.rotulo === escolha);
      return encontrada ? encontrada.rotulo : escolha;
    });

    const alvoBotId = deps.repoBots.botDaConversa(msg.conversaId)?.id ?? msg.botId;
    if (alvoBotId && deps.repoBots.buscar(alvoBotId)) {
      deps.rodadas.enfileirar({
        conversaId: msg.conversaId,
        botId: alvoBotId,
        origem: msg.conversaId.startsWith("g_") ? "grupo" : "conversa",
        mensagem: `Resposta à pergunta "${msg.pergunta.titulo}": ${rotulos.join(", ")}`,
      });
    }

    return c.json(atualizada);
  });

  api.post("/mensagens/:id/decisao", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as {
      permitir?: boolean;
      alcance?: AlcancePermissao;
      sempre?: boolean;
    } | null;
    if (typeof body?.permitir !== "boolean") {
      return c.json({ erro: "Informe 'permitir' como verdadeiro ou falso." }, 400);
    }
    const id = c.req.param("id");
    const pedida = deps.repoMensagens.buscar(id)?.aprovacao;
    if (body.permitir && pedida?.login) {
      return c.json({ erro: "Para entrar numa conta, preencha usuário e senha no cartão." }, 400);
    }
    if (body.permitir && pedida?.ferramenta.startsWith(LICENCA_DE_SEGREDO) && !temPapel(c, "admin")) {
      return c.json({ erro: "Só quem administra o espaço pode liberar um segredo do cofre." }, 403);
    }
    const alcance = body.alcance === "tarefa" || body.alcance === "sempre" ? body.alcance : body.sempre ? "sempre" : "vez";
    if (alcance !== "vez" && !temPapel(c, "admin")) {
      return c.json({ erro: "Só quem administra o espaço pode liberar por mais tempo. Permita só desta vez." }, 403);
    }
    const atualizada = deps.aprovacoes.decidir(id, body.permitir, alcance);
    if (!atualizada) {
      return c.json({ erro: "Cartão de aprovação não encontrado." }, 404);
    }
    return c.json(atualizada);
  });

  /** Usuário e senha do cartão de conta. Vão direto para quem está esperando, sem passar por banco nem por mensagem. */
  api.post("/mensagens/:id/login", async (c) => {
    const id = c.req.param("id");
    const msg = deps.repoMensagens.buscar(id);
    if (!msg?.aprovacao?.login || !msg.botId) return c.json({ erro: "Cartão de conta não encontrado." }, 404);
    if (msg.aprovacao.decisao !== "pendente") {
      return c.json({ erro: "Este pedido já foi respondido ou venceu. Peça ao bot para tentar de novo." }, 409);
    }
    const body = (await lerCorpoJson(c.req.raw)) as {
      usuario?: string;
      senha?: string;
      guardar?: boolean;
      euMesmo?: boolean;
    } | null;
    if (body?.euMesmo === true) {
      deps.computadores.assumirControle(msg.botId);
      return c.json(deps.aprovacoes.responderLogin(id, null));
    }
    if (typeof body?.senha !== "string" || !body.senha) return c.json({ erro: "Digite a senha." }, 400);
    return c.json(
      deps.aprovacoes.responderLogin(id, {
        usuario: typeof body.usuario === "string" ? body.usuario.trim() : "",
        senha: body.senha,
        // O cofre é de quem administra: a conta guardada serve para todos os bots do espaço.
        guardar: body.guardar === true && temPapel(c, "admin"),
      }),
    );
  });

  api.get("/mensagens/:id/foto", (c) => {
    const foto = deps.aprovacoes.foto(c.req.param("id"));
    if (!foto) return c.json({ erro: "Esta foto não existe mais." }, 404);
    return new Response(new Uint8Array(foto), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
    });
  });
}
