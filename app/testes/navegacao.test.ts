import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { Mensagem, Segredo } from "../compartilhado/tipos.ts";
import { reservaDoComputador } from "../servidor/cerebro/quem-usa-o-computador.ts";
import type { ContextoRodadaMcp } from "../servidor/mcp.ts";
import { abrirLoja, type LojaDeTeste } from "./apoio/loja.ts";
import { type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";

async function esperarAte<T>(ver: () => T | null | undefined | false, oQue: string, prazoMs = 15_000): Promise<T> {
  const fim = Date.now() + prazoMs;
  while (Date.now() < fim) {
    const achado = ver();
    if (achado) return achado;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`Esperei ${prazoMs / 1000} s e não aconteceu: ${oQue}`);
}

/** Uma tarefa de um bot novo, chamando as ferramentas como o motor chamaria. */
interface Tarefa {
  botId: string;
  nome: string;
  ctx: ContextoRodadaMcp;
  parar: AbortController;
  /** `numero` é o que o motor dá a cada chamada, para poder desistir dela depois */
  chamar(ferramenta: string, args?: Record<string, unknown>, numero?: number): Promise<{ erro: boolean; texto: string }>;
  /** igual a `chamar`, mas falha se um cartão pedir licença no caminho */
  direto(ferramenta: string, args?: Record<string, unknown>): Promise<{ erro: boolean; texto: string }>;
  mensagens(): Mensagem[];
  /** cartão que ainda espera resposta */
  pedido(prazoMs?: number): Promise<Mensagem>;
  cartao(): Mensagem["navegador"];
}

describe("navegador na conversa, login pelo cofre e trava de dados", () => {
  let pasta: string;
  let loja: LojaDeTeste;
  let outra: LojaDeTeste;
  let srv: ServidorDeTeste;

  before(async () => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-nav-"));
    [loja, outra] = await Promise.all([abrirLoja(), abrirLoja()]);
    srv = await subirServidor({
      pastaDados: pasta,
      computadorLiberados: [loja.site, outra.site],
    });
  });

  after(async () => {
    await srv.fechar();
    await Promise.all([loja.fechar(), outra.fechar()]);
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  const api = (caminho: string, corpo?: unknown, metodo = corpo === undefined ? "GET" : "POST") =>
    srv.fetch(`${srv.url}/api${caminho}`, {
      method: metodo,
      headers: { "Content-Type": "application/json" },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
  const decidir = (m: Mensagem, permitir: boolean, alcance = "vez") =>
    api(`/mensagens/${m.id}/decisao`, { permitir, alcance });

  const mandarAoMcp = (ctx: ContextoRodadaMcp, corpo: Record<string, unknown>) =>
    srv.fetch(`${srv.url}/mcp/${ctx.codigo}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", ...corpo }),
    });

  const ultimaDoBot = new Map<string, ContextoRodadaMcp>();
  function novaTarefa(opcoes: { botId?: string; continuaConversa?: boolean; sitesCitados?: string[] } = {}): Tarefa {
    const botId = opcoes.botId ?? srv.repoBots.criar({ nome: `Bot ${crypto.randomBytes(3).toString("hex")}` }).id;
    // A tarefa seguinte do mesmo bot só começa com o navegador livre: a anterior já o largou.
    const anterior = ultimaDoBot.get(botId);
    if (anterior) reservaDoComputador(srv.computadores).liberar(anterior);
    const nome = srv.repoBots.buscar(botId)!.nome;
    const rodadaId = `rod_${crypto.randomBytes(4).toString("hex")}`;
    const parar = new AbortController();
    const ctx = srv.mcp.registrar({
      rodadaId,
      botId,
      conversaId: botId,
      principal: false,
      profundidade: 0,
      pastaBot: path.join(srv.config.pastaBots, botId),
      sinal: parar.signal,
      falarComBot: async () => "",
      continuaConversa: opcoes.continuaConversa,
      sitesCitados: opcoes.sitesCitados,
    });
    ultimaDoBot.set(botId, ctx);
    const mensagens = () => srv.repoMensagens.listarDaRodada(rodadaId);
    const tarefa: Tarefa = {
      botId,
      nome,
      ctx,
      parar,
      mensagens,
      cartao: () => mensagens().find((m) => m.tipo === "navegador")?.navegador,
      pedido: (prazoMs) =>
        esperarAte(() => mensagens().find((m) => m.aprovacao?.decisao === "pendente"), "um cartão pedindo resposta", prazoMs),
      chamar: async (ferramenta, args = {}, numero = 1) => {
        const res = await mandarAoMcp(ctx, { id: numero, method: "tools/call", params: { name: ferramenta, arguments: args } });
        const dados = (await res.text()).split("\n").find((l) => l.startsWith("data:"))!;
        const { result } = JSON.parse(dados.slice(5)) as {
          result: { isError?: boolean; content: Array<{ text?: string }> };
        };
        return { erro: result.isError === true, texto: result.content.map((c) => c.text ?? "").join("\n") };
      },
      direto: async (ferramenta, args) => {
        const feito = tarefa.chamar(ferramenta, args);
        const pediu = setInterval(() => {
          if (mensagens().some((m) => m.aprovacao?.decisao === "pendente")) parar.abort();
        }, 50);
        const resultado = await feito;
        clearInterval(pediu);
        assert.equal(parar.signal.aborted, false, `${ferramenta} pediu licença sem precisar`);
        return resultado;
      },
    };
    return tarefa;
  }

  const refDe = (leitura: string, nome: string) => {
    const linha = leitura.split("\n").find((l) => l.includes(`"${nome}"`));
    assert.ok(linha, `"${nome}" não está na leitura:\n${leitura}`);
    return linha.match(/\b(e\d+)\b/)![1];
  };
  const tudoGravado = () =>
    ["timobot.db", "timobot.db-wal"]
      .map((n) => path.join(path.dirname(srv.config.caminhoBanco), n))
      .filter((c) => fs.existsSync(c))
      .map((c) => fs.readFileSync(c, "latin1"))
      .join("");

  describe("cartão da conversa", () => {
    it("mostra o que está fazendo, junta os sites e vira uma linha no fim", async () => {
      const t = novaTarefa();
      await t.chamar("computador_abrir", { endereco: loja.url });
      assert.equal(t.cartao()?.estado, "trabalhando");
      assert.equal(t.cartao()?.atividade, `Abrindo ${loja.site}`);
      const leitura = await t.chamar("computador_ler");
      assert.equal(t.cartao()?.atividade, "Lendo a página");
      await t.chamar("computador_clicar", { ref: refDe(leitura.texto, "Contato") });
      assert.equal(t.cartao()?.atividade, 'Clicando em "Contato"');
      assert.equal(t.mensagens().filter((m) => m.tipo === "navegador").length, 1);

      srv.mcp.encerrarNavegacao(t.ctx, "concluido");
      assert.deepEqual(
        { ...t.cartao(), terminadoEm: Boolean(t.cartao()?.terminadoEm) },
        { estado: "concluido", atividade: "", sites: [loja.site], terminadoEm: true },
      );
    });

    it("conta quando nada abriu, some quando o bot fica quieto e não volta depois do fim", async () => {
      const semNada = novaTarefa();
      const bloqueado = await semNada.chamar("computador_abrir", { endereco: "http://10.0.0.1/" });
      assert.equal(bloqueado.erro, true);
      srv.mcp.encerrarNavegacao(semNada.ctx, "concluido");
      assert.equal(semNada.cartao()?.estado, "erro");
      assert.equal(semNada.cartao()?.atividade, "A página não abriu");

      const foraDoAr = novaTarefa({ botId: semNada.botId });
      const inexistente = await foraDoAr.chamar("computador_abrir", { endereco: "http://loja-que-nao-existe.invalid/" });
      assert.equal(inexistente.erro, true);
      srv.mcp.encerrarNavegacao(foraDoAr.ctx, "concluido");
      assert.equal(foraDoAr.cartao()?.estado, "erro");
      assert.equal(foraDoAr.cartao()?.atividade, "A página não abriu");

      const quieta = novaTarefa({ botId: semNada.botId });
      await quieta.chamar("computador_abrir", { endereco: loja.url });
      await quieta.chamar("ficar_quieto");
      srv.mcp.encerrarNavegacao(quieta.ctx, "concluido");
      assert.equal(quieta.cartao(), undefined);

      const parada = novaTarefa({ botId: semNada.botId });
      await parada.chamar("computador_abrir", { endereco: loja.url });
      const noAr = parada.chamar("computador_abrir", { endereco: `${loja.url}/lenta` });
      await esperarAte(() => parada.cartao()?.atividade.startsWith("Abrindo"), "a segunda página começar a abrir");
      parada.parar.abort();
      srv.mcp.encerrarNavegacao(parada.ctx, "parado");
      await noAr;
      assert.equal(parada.cartao()?.estado, "parado");
      assert.equal(parada.cartao()?.atividade, "Você parou a tarefa");
    });

    it("frase solta entre duas ações vira legenda da tela, e não mais um balão", async () => {
      const bot = srv.repoBots.criar({ nome: "Narrador", motor: "simulado" });
      const doBot = () => srv.repoMensagens.listar(bot.id).mensagens.filter((m) => m.autor === "bot");
      await api(`/conversas/${bot.id}/mensagens`, {
        texto:
          `/usar computador_abrir {"endereco":"${loja.url}"}\n/dizer Página aberta, agora o contato.\n/esperar 1600\n` +
          `/usar computador_abrir {"endereco":"${loja.url}/contato"}\n/esperar 300\n/dizer Pronto, era isso.`,
      });
      const cartao = () => doBot().find((m) => m.tipo === "navegador");
      await esperarAte(() => cartao()?.navegador?.legenda, "a legenda aparecer");
      assert.equal(cartao()?.navegador?.legenda, "Página aberta, agora o contato.");
      assert.equal(cartao()?.navegador?.estado, "trabalhando");
      const id = cartao()?.id;

      await esperarAte(() => srv.repoBots.buscar(bot.id)?.estado === "parado", "o bot terminar");
      assert.deepEqual(doBot().map((m) => [m.tipo, m.texto]), [["navegador", ""], ["texto", "Pronto, era isso."]]);
      assert.equal(cartao()?.id, id);
      assert.equal(cartao()?.navegador?.legenda, undefined);
    });

    it("fecha quando o bot fala, desce para o fim quando ele volta a navegar e conta o mesmo que o personagem", async () => {
      const bot = srv.repoBots.criar({ nome: "Falante", motor: "simulado" });
      const lista = () => srv.repoMensagens.listar(bot.id).mensagens;
      const cartoes = () => lista().filter((m) => m.tipo === "navegador");
      const depoisDaFala = (texto: string) => {
        const fala = lista().findIndex((m) => m.autor === "bot" && m.texto.includes(texto));
        return fala >= 0 ? lista().slice(fala + 1).map((m) => m.tipo) : null;
      };
      await api(`/conversas/${bot.id}/mensagens`, {
        texto:
          `/usar computador_abrir {"endereco":"${loja.url}"}\n/dizer O caderno sai por R$ 24,90. Agora o contato.\n/esperar 900\n` +
          `/usar computador_abrir {"endereco":"${loja.url}/contato"}\n/esperar 900\n/dizer Pronto, era isso.`,
      });
      await esperarAte(() => depoisDaFala("Agora o contato"), "a primeira fala");
      assert.equal(cartoes()[0].navegador?.estado, "concluido");
      const primeiro = cartoes()[0].id;

      await esperarAte(() => depoisDaFala("Agora o contato")?.includes("navegador"), "o cartão descer");
      assert.equal(cartoes().length, 1);
      assert.notEqual(cartoes()[0].id, primeiro);
      assert.equal(cartoes()[0].navegador?.estado, "trabalhando");

      await esperarAte(() => srv.repoBots.buscar(bot.id)?.estado === "parado", "o bot terminar");
      assert.deepEqual(depoisDaFala("Agora o contato"), ["navegador", "texto"]);
      assert.deepEqual(cartoes()[0].navegador?.sites, [loja.site]);
      assert.equal(cartoes()[0].navegador?.estado, "concluido");

      const t = novaTarefa();
      const { texto } = await t.chamar("computador_abrir", { endereco: `${loja.url}/contato` });
      assert.equal(srv.repoBots.buscar(t.botId)?.atividade, t.cartao()?.atividade);
      const clique = t.chamar("computador_clicar", { ref: refDe(texto, "Enviar mensagem") });
      const pedido = await t.pedido();
      assert.equal(srv.repoBots.buscar(t.botId)?.estado, "esperando");
      await decidir(pedido, true);
      await clique;
      // O sim já foi dado: o que está acontecendo agora aparece embaixo dele.
      assert.deepEqual(t.mensagens().map((m) => m.tipo), ["aprovacao", "navegador"]);
      assert.equal(t.cartao()?.atividade, 'Clicando em "Enviar mensagem"');
      assert.equal(srv.repoBots.buscar(t.botId)?.atividade, 'Clicando em "Enviar mensagem"');
    });

    it("para pela rota do bot e fecha o cartão que ficou aberto quando o app foi fechado", async () => {
      const bot = srv.repoBots.criar({ nome: "Parador", motor: "simulado" });
      const parou = async () => (await (await api(`/bots/${bot.id}/parar`, {})).json()) as { parou: boolean };
      assert.deepEqual(await parou(), { parou: false });

      await api(`/conversas/${bot.id}/mensagens`, {
        texto: `/usar computador_abrir {"endereco":"${loja.url}"}\n/esperar 20000`,
      });
      const lista = () => srv.repoMensagens.listar(bot.id).mensagens;
      const doBot = () => lista().find((m) => m.tipo === "navegador")?.navegador;
      await esperarAte(() => doBot()?.sites.length === 1, "o cartão mostrar o site");
      assert.deepEqual(await parou(), { parou: true });
      await esperarAte(() => doBot()?.estado === "parado", "o cartão parar");
      assert.equal(doBot()?.atividade, "Você parou a tarefa");

      const esquecido = srv.repoMensagens.criar({
        conversaId: bot.id,
        autor: "bot",
        botId: bot.id,
        tipo: "navegador",
        navegador: { estado: "trabalhando", atividade: "Lendo a página", sites: [loja.site], terminadoEm: null },
      });
      srv.repoMensagens.encerrarNavegacoesAbertas();
      const fechado = srv.repoMensagens.buscar(esquecido.id)?.navegador;
      assert.equal(fechado?.estado, "parado");
      assert.equal(fechado?.atividade, "O Timobot foi fechado no meio da tarefa");
    });
  });

  describe("imagem do computador", () => {
    it("manda a foto do cartão só quando a página muda", async () => {
      const t = novaTarefa();
      const foto = (marca = "") => srv.fetch(`${srv.url}/api/bots/${t.botId}/computador/foto`, { headers: marca ? { "If-None-Match": marca } : {} });
      assert.equal((await foto()).status, 204);
      await t.chamar("computador_abrir", { endereco: loja.url });
      const primeira = await foto();
      assert.equal(primeira.headers.get("content-type"), "image/jpeg");
      const marca = primeira.headers.get("etag")!;
      assert.ok((await primeira.arrayBuffer()).byteLength > 5000);
      assert.equal((await foto(marca)).status, 304);
      await t.chamar("computador_abrir", { endereco: `${loja.url}/contato` });
      const outraPagina = await foto(marca);
      assert.equal(outraPagina.status, 200);
      assert.notEqual(outraPagina.headers.get("etag"), marca);
    });

    it("mostra a página parada na hora no vídeo, sem repetir a de antes, e solta quem fechou", async () => {
      const t = novaTarefa();
      await t.chamar("computador_abrir", { endereco: loja.url });
      const assistindo = () => srv.computadores["sessoes"].get(t.botId)?.espectadores.size;
      /** Lê até o primeiro quadro estar fechado, que é quando o navegador da pessoa desenha. */
      const primeiroQuadro = async () => {
        const largar = new AbortController();
        const res = await srv.fetch(`${srv.url}/api/bots/${t.botId}/computador/video`, { signal: largar.signal });
        const abre = `--${res.headers.get("content-type")!.split("boundary=")[1]}\r\nContent-Type: image/jpeg\r\n\r\n`;
        const prazo = setTimeout(() => largar.abort(), 5000);
        let lido = "";
        for await (const pedaco of res.body!) {
          lido += Buffer.from(pedaco).toString("latin1");
          if (lido.split(abre).length > 2) break;
        }
        clearTimeout(prazo);
        largar.abort();
        assert.equal(lido.indexOf(abre), 0);
        const quadro = Buffer.from(lido.split(abre)[1], "latin1");
        assert.deepEqual([quadro[0], quadro[1]], [0xff, 0xd8]);
        return crypto.createHash("sha1").update(quadro).digest("hex");
      };
      const vitrine = await primeiroQuadro();
      await esperarAte(() => assistindo() === 0, "o servidor notar que ninguém assiste");
      await t.chamar("computador_abrir", { endereco: `${loja.url}/contato` });
      assert.notEqual(await primeiroQuadro(), vitrine);
      await esperarAte(() => assistindo() === 0, "o servidor notar que ninguém assiste");
    });
  });

  describe("pedido de licença", () => {
    it("mostra a página com o botão marcado e guarda a foto só enquanto espera", async () => {
      const t = novaTarefa();
      const { texto } = await t.chamar("computador_abrir", { endereco: `${loja.url}/contato` });
      await t.chamar("computador_digitar", { ref: refDe(texto, "Mensagem"), texto: "Vocês entregam no sábado?" });
      const { texto: preenchida } = await t.chamar("computador_ler");
      const clique = t.chamar("computador_clicar", { ref: refDe(preenchida, "Enviar mensagem") });

      const pedido = await t.pedido();
      assert.equal(pedido.aprovacao?.detalhe, `${t.nome} quer clicar em "Enviar mensagem" no site ${loja.site}.`);
      const alvo = pedido.aprovacao?.foto?.alvo;
      assert.ok(alvo && alvo.largura > 0.05 && alvo.largura < 0.3 && alvo.y > 0.2 && alvo.y < 1, JSON.stringify(alvo));
      assert.deepEqual(pedido.aprovacao?.alcances, [
        { id: "tarefa", rotulo: `Em ${loja.site}, nesta tarefa` },
        { id: "sempre", rotulo: `Sempre em ${loja.site}` },
      ]);
      const foto = await api(`/mensagens/${pedido.id}/foto`);
      assert.equal(foto.headers.get("content-type"), "image/jpeg");
      const bytes = Buffer.from(await foto.arrayBuffer());
      assert.deepEqual([bytes[0], bytes[1]], [0xff, 0xd8]);

      await decidir(pedido, true, "tarefa");
      assert.match((await clique).texto, /Recebemos a sua mensagem/);
      assert.equal(srv.repoMensagens.buscar(pedido.id)?.aprovacao?.alcance, "tarefa");
      assert.equal((await api(`/mensagens/${pedido.id}/foto`)).status, 404);

      // Liberado nesta tarefa: o próximo envio no mesmo site passa sem perguntar.
      const { texto: deNovo } = await t.chamar("computador_abrir", { endereco: `${loja.url}/contato` });
      const segundo = await t.direto("computador_clicar", { ref: refDe(deNovo, "Enviar mensagem") });
      assert.match(segundo.texto, /Recebemos a sua mensagem/);
      assert.equal(t.mensagens().filter((m) => m.tipo === "aprovacao").length, 1);
      assert.equal(srv.repoConhecimento.listarPermissoes().filter((r) => r.botId === t.botId).length, 0);
    });

    it("compra vale uma vez só, mesmo que peçam sempre", async () => {
      const t = novaTarefa();
      srv.repoConhecimento.criarPermissao({ botId: t.botId, padrao: `computador:${loja.site}`, acao: "nunca_perguntar", comDados: true });
      for (const vez of [1, 2]) {
        const { texto } = await t.chamar("computador_abrir", { endereco: `${loja.url}/carrinho` });
        const clique = t.chamar("computador_clicar", { ref: refDe(texto, "Finalizar compra") });
        const pedido = await t.pedido();
        assert.equal(pedido.aprovacao?.titulo, "Confirmar compra ou pagamento");
        assert.deepEqual(pedido.aprovacao?.alcances, []);
        await decidir(pedido, true, "sempre");
        assert.match((await clique).texto, /Pedido 48214 confirmado/);
        assert.equal(srv.repoMensagens.buscar(pedido.id)?.aprovacao?.alcance, "vez");
        assert.equal(loja.recebidos.filter((r) => r === "compra").length, vez);
      }
      assert.equal(srv.repoConhecimento.listarPermissoes().filter((r) => r.botId === t.botId).length, 1);
    });

    it("parar no meio do pedido vence o cartão e não clica", async () => {
      const t = novaTarefa();
      const { texto } = await t.chamar("computador_abrir", { endereco: `${loja.url}/carrinho` });
      const antes = loja.recebidos.length;
      const clique = t.chamar("computador_clicar", { ref: refDe(texto, "Finalizar compra") });
      const pedido = await t.pedido();
      t.parar.abort();
      assert.equal((await clique).erro, true);
      assert.equal(srv.repoMensagens.buscar(pedido.id)?.aprovacao?.decisao, "expirada");
      assert.equal(loja.recebidos.length, antes);
    });
  });

  describe("quando a pessoa demora", () => {
    it("a IA desiste da ação, o cartão vence, e o sim atrasado não executa nada", async () => {
      const t = novaTarefa();
      const { texto } = await t.chamar("computador_abrir", { endereco: `${loja.url}/contato` });
      const ref = refDe(texto, "Enviar mensagem");
      const antes = loja.recebidos.length;

      const primeiro = t.chamar("computador_clicar", { ref }, 77);
      const velho = await t.pedido();
      assert.equal((await mandarAoMcp(t.ctx, { method: "notifications/cancelled", params: { requestId: 77 } })).status, 202);
      assert.equal((await primeiro).erro, true);
      assert.equal(srv.repoMensagens.buscar(velho.id)?.aprovacao?.decisao, "expirada");
      assert.equal(srv.repoBots.buscar(t.botId)?.estado, "trabalhando", "a tarefa continua");
      await decidir(velho, true);

      const segundo = t.chamar("computador_clicar", { ref }, 78);
      await decidir(await t.pedido(), true);
      assert.equal((await segundo).erro, false);
      assert.equal(loja.recebidos.length, antes + 1, "a mensagem foi enviada uma vez só");
    });

    it("avisa o motor de que continua esperando, para ele não desistir", async (tc) => {
      const t = novaTarefa();
      const { texto } = await t.chamar("computador_abrir", { endereco: `${loja.url}/contato` });
      tc.mock.timers.enable({ apis: ["setInterval"] });
      const res = await mandarAoMcp(t.ctx, {
        id: 5,
        method: "tools/call",
        params: {
          name: "computador_clicar",
          arguments: { ref: refDe(texto, "Enviar mensagem") },
          _meta: { progressToken: "ficha-5" },
        },
      });
      const pedido = await t.pedido();
      tc.mock.timers.tick(15_000);
      tc.mock.timers.tick(15_000);
      await decidir(pedido, false);
      const avisos = (await res.text())
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => JSON.parse(l.slice(5)) as { method?: string; params?: { progressToken: string; progress: number } })
        .filter((l) => l.method === "notifications/progress");
      assert.deepEqual(avisos.map((a) => [a.params?.progressToken, a.params?.progress]), [["ficha-5", 1], ["ficha-5", 2]]);
    });

    const ROTEIRO_DO_ENVIO = () =>
      `/usar computador_abrir {"endereco":"${loja.url}/contato"}\n/usar computador_clicar {"ref":"@Enviar mensagem"}`;

    it("escrever na conversa em vez de clicar para a vez, e o bot lê o que ela disse", async () => {
      const bot = srv.repoBots.criar({ nome: "Ouvinte", motor: "simulado" });
      const dizer = (texto: string) => api(`/conversas/${bot.id}/mensagens`, { texto });
      const lista = () => srv.repoMensagens.listar(bot.id).mensagens;
      const antes = loja.recebidos.length;

      await dizer(ROTEIRO_DO_ENVIO());
      const pedido = await esperarAte(() => lista().find((m) => m.aprovacao?.decisao === "pendente"), "o pedido aparecer");
      await dizer("/usar listar_rotinas {}\n/dizer Certo, vou trocar o texto");
      await esperarAte(() => lista().some((m) => m.texto.trim() === "Certo, vou trocar o texto"), "o bot ler o que ela escreveu");
      const { decisao, porEscrito } = srv.repoMensagens.buscar(pedido.id)!.aprovacao!;
      assert.deepEqual([decisao, porEscrito], ["expirada", true]);
      assert.equal(loja.recebidos.length, antes);
      // Ninguém mandou parar: o cartão do navegador só conta por onde ele passou, e fica antes do pedido.
      const navegador = lista().find((m) => m.tipo === "navegador")!.navegador!;
      assert.deepEqual([navegador.estado, navegador.sites], ["concluido", [loja.site]]);
      assert.deepEqual(lista().map((m) => m.tipo), ["texto", "navegador", "aprovacao", "texto", "texto"]);
    });

    it("pedido de rotina continua de pé quando ela escreve, e a mensagem é lida na hora", async () => {
      const bot = srv.repoBots.criar({ nome: "Rotineiro", motor: "simulado" });
      const lista = () => srv.repoMensagens.listar(bot.id).mensagens;
      const rotina = (await (
        await api(`/bots/${bot.id}/rotinas`, { nome: "Contato", instrucoes: ROTEIRO_DO_ENVIO(), cron: "0 9 * * *", ativa: false })
      ).json()) as { id: string };
      const antes = loja.recebidos.length;

      await api(`/rotinas/${rotina.id}/rodar`, {});
      const pedido = await esperarAte(() => lista().find((m) => m.aprovacao?.decisao === "pendente"), "o pedido da rotina");
      await api(`/conversas/${bot.id}/mensagens`, { texto: "/usar listar_rotinas {}\n/dizer Agora li você" });
      await esperarAte(() => lista().some((m) => m.texto.trim() === "Agora li você"), "o bot ler a mensagem");
      assert.equal(srv.repoMensagens.buscar(pedido.id)?.aprovacao?.decisao, "pendente");
      assert.equal(srv.repoBots.buscar(bot.id)?.estado, "esperando");

      await decidir(pedido, true);
      await esperarAte(() => loja.recebidos.length === antes + 1, "o envio da rotina");
    });

    it("parar um bot para também o que ele mandou outro fazer", async () => {
      const timo = srv.repoBots.listar().find((b) => b.principal)!;
      const colega = srv.repoBots.criar({ nome: "Colega", motor: "simulado" });
      const estado = (id: string) => srv.repoBots.buscar(id)?.estado;
      await api(`/conversas/${timo.id}/mensagens`, {
        texto: `/usar falar_com_bot {"nome":"Colega","mensagem":"/usar listar_rotinas {}\\n/esperar 60000"}`,
      });
      await esperarAte(() => estado(colega.id) === "trabalhando", "o colega começar");
      await api(`/bots/${timo.id}/parar`, {});
      await esperarAte(() => estado(colega.id) === "parado" && estado(timo.id) === "parado", "os dois pararem", 5_000);
    });
  });

  describe("entrar numa conta", () => {
    it("a pessoa digita no cartão, o bot entra sem ver a senha e ela só é guardada depois de funcionar", async () => {
      const t = novaTarefa();
      await t.chamar("computador_abrir", { endereco: `${loja.url}/entrar` });

      const errada = t.chamar("computador_entrar");
      const primeiro = await t.pedido();
      assert.deepEqual(primeiro.aprovacao?.login, { site: loja.site, usuario: "", aviso: null });
      assert.equal((await decidir(primeiro, true)).status, 400);
      await api(`/mensagens/${primeiro.id}/login`, { usuario: loja.conta.usuario, senha: "senha-antiga-99", guardar: true });
      const recusa = await errada;
      assert.match(recusa.texto, /continua na tela de login/);
      assert.match(recusa.texto, /E-mail ou senha incorretos/);
      assert.equal(srv.cofre.contasDoSite(loja.site).length, 0);

      const certa = t.chamar("computador_entrar");
      const segundo = await t.pedido();
      assert.equal(segundo.aprovacao?.login?.aviso, "Não funcionou. Confira o usuário e a senha.");
      await api(`/mensagens/${segundo.id}/login`, { ...loja.conta, guardar: true });
      const entrou = await certa;
      assert.equal(entrou.erro, false);
      assert.match(entrou.texto, /Olá, Maria Fernanda/);
      assert.equal(srv.repoMensagens.buscar(segundo.id)?.aprovacao?.login?.resposta, "conta");
      assert.equal((await api(`/mensagens/${segundo.id}/login`, { ...loja.conta })).status, 409);

      const [guardada] = srv.cofre.contasDoSite(loja.site);
      assert.equal(guardada.usuario, loja.conta.usuario);
      assert.equal(srv.cofre.lerValorInterno(guardada.id), loja.conta.senha);

      // O site mostra a senha de volta: o bot recebe tapada, e nada em texto claro fica no banco.
      const eco = await t.chamar("computador_abrir", { endereco: `${loja.url}/conta?eco=1` });
      assert.match(eco.texto, /Sua senha é ••••••/);
      assert.ok(!eco.texto.includes(loja.conta.senha) && !eco.texto.includes("girassol"));
      assert.ok(!tudoGravado().includes("girassol") && !tudoGravado().includes("senha-antiga-99"));
      srv.cofre.remover(guardada.id);
    });

    it("usa a conta do cofre com licença, aceita login em duas telas e pede a senha nova quando a guardada não serve", async () => {
      const conta = srv.cofre.criar({ nome: "Loja", valor: loja.conta.senha, site: `${loja.url}/entrar?volta=conta`, usuario: loja.conta.usuario });
      assert.equal(conta.site, loja.site);
      const t = novaTarefa();
      await t.chamar("computador_abrir", { endereco: `${loja.url}/entrar-em-duas` });
      const entrando = t.chamar("computador_entrar");
      const pedido = await t.pedido();
      assert.equal(pedido.aprovacao?.login, undefined);
      assert.equal(pedido.aprovacao?.titulo, `Entrar em ${loja.site} com a conta Loja`);
      assert.deepEqual(pedido.aprovacao?.alcances, [{ id: "sempre", rotulo: `Sempre em ${loja.site}` }]);
      assert.ok(!JSON.stringify(pedido).includes(loja.conta.senha));
      await decidir(pedido, true, "sempre");
      assert.match((await entrando).texto, /Olá, Maria Fernanda/);

      // Com "sempre", a próxima vez entra direto; a senha que não vale mais vira um pedido para digitar a atual.
      srv.cofre.atualizar(conta.id, { valor: "trocada-no-site" });
      const outroDia = novaTarefa({ botId: t.botId });
      await outroDia.chamar("computador_abrir", { endereco: `${loja.url}/entrar` });
      assert.match((await outroDia.direto("computador_entrar")).texto, /continua na tela de login/);
      const digitando = outroDia.chamar("computador_entrar");
      const novo = await outroDia.pedido();
      assert.deepEqual(novo.aprovacao?.login, {
        site: loja.site,
        usuario: loja.conta.usuario,
        aviso: "A senha guardada não funcionou. Digite a atual.",
      });
      await api(`/mensagens/${novo.id}/login`, { ...loja.conta, guardar: true });
      assert.match((await digitando).texto, /Olá, Maria Fernanda/);
      assert.equal(srv.cofre.lerValorInterno(conta.id), loja.conta.senha);
      assert.equal(srv.cofre.contasDoSite(loja.site).length, 1);
      srv.cofre.remover(conta.id);
    });

    it("não preenche em tela de cadastro, em página sem login nem em outro site, e aceita um não", async () => {
      const t = novaTarefa();
      const semPagina = await t.chamar("computador_entrar");
      assert.match(semPagina.texto, /Abra primeiro a tela de login/);
      await t.chamar("computador_abrir", { endereco: `${loja.url}/cadastro` });
      assert.match((await t.chamar("computador_entrar")).texto, /criar conta ou trocar senha/);
      await t.chamar("computador_abrir", { endereco: loja.url });
      assert.match((await t.chamar("computador_entrar")).texto, /Não achei os campos/);

      await t.chamar("computador_abrir", { endereco: `${loja.url}/entrar` });
      await assert.rejects(
        srv.computadores.preencherLogin(t.botId, { site: outra.site, usuario: "a", senha: "nao-vai" }),
        /Nada foi preenchido/,
      );
      const recusado = t.chamar("computador_entrar");
      await decidir(await t.pedido(), false);
      const { erro, texto } = await recusado;
      assert.equal(erro, true);
      assert.match(texto, /Siga sem entrar na conta/);
    });

    it("a pessoa entra ela mesma, e o bot espera devolver", async () => {
      const t = novaTarefa();
      await t.chamar("computador_abrir", { endereco: `${loja.url}/entrar` });
      const esperando = t.chamar("computador_entrar");
      const pedido = await t.pedido();
      await api(`/mensagens/${pedido.id}/login`, { euMesmo: true });
      assert.equal(srv.computadores.resumo(t.botId).controle, "voce");
      await esperarAte(() => srv.repoBots.buscar(t.botId)?.atividade === "Esperando você devolver o computador", "o bot esperar");
      await srv.computadores.entrada(t.botId, { tipo: "ir", endereco: `${loja.url}/contato` });
      srv.computadores.soltarControle(t.botId);
      const { erro, texto } = await esperando;
      assert.equal(erro, false);
      assert.match(texto, /devolveu agora/);
      assert.match(texto, /Fale com a gente/);
      assert.deepEqual(t.ctx.dados.fontes(), [{ nome: `o que você deixou aberto em ${loja.site}`, site: loja.site }]);
      // Ela mexeu neste site com as próprias mãos: pode estar logado, e as tarefas seguintes contam como dado dela.
      const depois = novaTarefa({ botId: t.botId });
      await depois.chamar("computador_abrir", { endereco: `${loja.url}/contato` });
      assert.deepEqual(depois.ctx.dados.fontes().map((f) => f.site), [loja.site]);
    });
  });

  describe("trava depois de ler dados", () => {
    const FONTE = { nome: "o seu Gmail" };
    const motivo = (t: Tarefa) => `${t.nome} já leu o seu Gmail. Depois disso, nada sai daqui sem você deixar.`;

    it("abrir ou escrever num site pergunta uma vez por site, e a resposta vale conforme o alcance", async () => {
      const t = novaTarefa();
      const { texto: contato } = await t.chamar("computador_abrir", { endereco: `${loja.url}/contato` });
      const enviando = t.chamar("computador_clicar", { ref: refDe(contato, "Enviar mensagem") });
      await decidir(await t.pedido(), true);
      await enviando;
      t.ctx.dados.leu(FONTE);

      // O sim de antes de ler o Gmail foi para aquele clique, e não libera o site depois.
      const abrindo = t.chamar("computador_abrir", { endereco: `${loja.url}/contato` });
      const primeiro = await t.pedido();
      assert.equal(primeiro.aprovacao?.titulo, `Abrir ${loja.site}`);
      assert.equal(primeiro.aprovacao?.motivo, motivo(t));
      await decidir(primeiro, true);
      const { texto } = await abrindo;
      // Mesmo site, mesma tarefa: já liberado. Outro site: pergunta de novo.
      assert.equal((await t.direto("computador_digitar", { ref: refDe(texto, "Seu nome"), texto: "Maria" })).erro, false);
      const outroSite = t.chamar("computador_abrir", { endereco: outra.url });
      await decidir(await t.pedido(), false);
      assert.equal((await outroSite).erro, true);
      assert.ok(!t.cartao()?.sites.includes(outra.site));

      const deNovo = t.chamar("computador_abrir", { endereco: outra.url });
      await decidir(await t.pedido(), true, "tarefa");
      assert.equal((await deNovo).erro, false);
      assert.deepEqual(t.ctx.dados.emRisco("qualquer.com"), []);
    });

    it("um sempre dado antes de ler não vale depois, e o dado depois vale", async () => {
      const t = novaTarefa();
      srv.repoConhecimento.criarPermissao({ botId: t.botId, padrao: `saida:${loja.site}`, acao: "nunca_perguntar" });
      t.ctx.dados.leu(FONTE);
      const abrindo = t.chamar("computador_abrir", { endereco: loja.url });
      await decidir(await t.pedido(), true, "sempre");
      await abrindo;

      const depois = novaTarefa({ botId: t.botId });
      depois.ctx.dados.leu(FONTE);
      assert.equal((await depois.direto("computador_abrir", { endereco: loja.url })).erro, false);
      const regras = srv.repoConhecimento.listarPermissoes().filter((r) => r.botId === t.botId);
      assert.deepEqual(regras.map((r) => [r.padrao, r.comDados]), [[`saida:${loja.site}`, true]]);
      assert.match(regras[0].descricao, /abrir e preencher .* depois de ler dados seus/);
    });

    it("site que a pessoa citou, o próprio site lido e a trava desligada passam direto", async () => {
      const citado = novaTarefa({ sitesCitados: [loja.site] });
      citado.ctx.dados.leu(FONTE);
      assert.equal((await citado.direto("computador_abrir", { endereco: loja.url })).erro, false);

      const proprio = novaTarefa({ botId: citado.botId });
      proprio.ctx.dados.leu({ nome: `a sua conta em ${loja.site}`, site: loja.site });
      assert.equal((await proprio.direto("computador_abrir", { endereco: `${loja.url}/contato` })).erro, false);

      await api("/preferencias", { travaDeDados: false }, "PATCH");
      const solta = novaTarefa({ botId: citado.botId });
      solta.ctx.dados.leu(FONTE);
      assert.equal((await solta.direto("computador_abrir", { endereco: outra.url })).erro, false);
      await api("/preferencias", { travaDeDados: true }, "PATCH");
    });

    it("vale para a leitura de página e para aplicativo liberado antes, e ler um aplicativo liga a trava", async () => {
      const t = novaTarefa();
      srv.repoBots.atualizar(t.botId, { conectores: ["claude:claude.ai Gmail"] });
      const permissao = async (tool_name: string, input: unknown) => {
        const res = await t.chamar("pedir_permissao", { tool_name, input });
        return JSON.parse(res.texto) as { behavior: string };
      };
      const enviar = { tool: "mcp__claude_ai_Gmail__send_message", input: { para: "ana@exemplo.com", corpo: "Oi" } };
      srv.repoConhecimento.criarPermissao({ botId: t.botId, padrao: enviar.tool, acao: "nunca_perguntar" });

      assert.equal((await permissao("WebFetch", { url: "https://example.com/preco" })).behavior, "allow");
      assert.equal((await permissao("mcp__claude_ai_Gmail__search_threads", { query: "nota" })).behavior, "allow");
      assert.deepEqual(t.ctx.dados.fontes(), [FONTE]);

      const lendo = permissao("WebFetch", { url: "https://outro.exemplo.com/a" });
      const pedidoWeb = await t.pedido();
      assert.equal(pedidoWeb.aprovacao?.motivo, motivo(t));
      await decidir(pedidoWeb, false);
      assert.equal((await lendo).behavior, "deny");
      // O endereço aberto antes de ler o Gmail não ganhou passe livre.
      const voltando = permissao("WebFetch", { url: "https://example.com/preco" });
      await decidir(await t.pedido(), true);
      assert.equal((await voltando).behavior, "allow");

      const enviando = permissao(enviar.tool, enviar.input);
      const pedidoApp = await t.pedido();
      assert.equal(pedidoApp.aprovacao?.motivo, motivo(t));
      await decidir(pedidoApp, true);
      assert.equal((await enviando).behavior, "allow");
      // Consultar outro aplicativo continua livre.
      assert.equal((await permissao("mcp__claude_ai_Gmail__get_thread", { id: "1" })).behavior, "allow");
    });

    it("dura um dia na conversa principal e não passa para a rotina", () => {
      const conversa = novaTarefa({ continuaConversa: true });
      conversa.ctx.dados.leu(FONTE);
      assert.deepEqual(novaTarefa({ botId: conversa.botId, continuaConversa: true }).ctx.dados.fontes(), [FONTE]);
      assert.deepEqual(novaTarefa({ botId: conversa.botId }).ctx.dados.fontes(), []);
      const agora = Date.now;
      Date.now = () => agora() + 25 * 60 * 60 * 1000;
      try {
        assert.deepEqual(novaTarefa({ botId: conversa.botId, continuaConversa: true }).ctx.dados.fontes(), []);
      } finally {
        Date.now = agora;
      }
    });

    it("segue de um bot para o outro, na ida e na volta", async () => {
      const timo = srv.repoBots.listar().find((b) => b.principal)!;
      const ajudante = srv.repoBots.criar({ nome: "Ajudante", motor: "simulado" });
      srv.cofre.criar({ nome: "Outra loja", valor: "x1y2z3", site: outra.site, usuario: "maria" });
      await api(`/conversas/${timo.id}/mensagens`, {
        texto:
          `/usar falar_com_bot {"nome":"Ajudante","mensagem":"/usar computador_abrir {\\"endereco\\":\\"${outra.url}\\"}"}\n` +
          `/usar computador_abrir {"endereco":"${loja.url}"}`,
      });
      // Quem leu a conta foi o ajudante; quem precisa pedir licença agora é o Timo.
      const pedido = await esperarAte(
        () => srv.repoMensagens.listar(timo.id).mensagens.find((m) => m.aprovacao?.decisao === "pendente"),
        "o Timo pedir licença",
        25_000,
      );
      assert.match(pedido.aprovacao?.motivo ?? "", new RegExp(`a sua conta em ${outra.site}`));
      await decidir(pedido, false);
      await esperarAte(() => srv.repoBots.buscar(timo.id)?.estado === "parado", "o Timo terminar");
      assert.equal(srv.repoBots.buscar(ajudante.id)?.estado, "parado");
    });
  });

  it("cofre entende o endereço colado e recusa o que não é um site", async () => {
    const criar = (site: string) => api("/cofre", { nome: `c${site}`, valor: "abc", site, usuario: "maria" });
    const ok = await criar("https://www.Instagram.com/accounts/login/?next=x");
    assert.equal(ok.status, 201);
    assert.equal(((await ok.json()) as Segredo).site, "instagram.com");
    for (const ruim of ["com.br", "minha loja", "instagram"]) {
      const res = await criar(ruim);
      assert.equal(res.status, 400, ruim);
      assert.match(((await res.json()) as { erro: string }).erro, /Não entendi o endereço do site/);
    }
    const [conta] = srv.cofre.contasDoSite("m.instagram.com");
    assert.equal(conta.site, "instagram.com");
    assert.deepEqual(srv.cofre.contasDoSite("instagram.com.golpe.net"), []);
    assert.deepEqual(srv.cofre.contasDoSite("falsoinstagram.com"), []);

    // Sem nome, a conta leva o do site; se o site muda, o nome automático muda junto.
    const mudar = async (dados: Record<string, string>) => (await (await api(`/cofre/${conta.id}`, dados, "PUT")).json()) as Segredo;
    assert.equal((await mudar({ nome: "" })).nome, "instagram.com");
    assert.equal((await mudar({ nome: "", site: "threads.net" })).nome, "threads.net");
    assert.equal((await mudar({ nome: "Conta da loja" })).nome, "Conta da loja");
    assert.equal(srv.cofre.lerValorInterno(conta.id), "abc");
  });
});
