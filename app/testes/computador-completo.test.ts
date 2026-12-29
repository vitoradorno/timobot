import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { Duplex, PassThrough } from "node:stream";
import type { Espaco } from "../compartilhado/contas.ts";
import type { EstadoDaCaixa } from "../compartilhado/computador.ts";
import type { Mensagem } from "../compartilhado/tipos.ts";
import type {
  AcaoDeMouse,
  AcaoDeTeclado,
  AlvoDaMesa,
  CaixaDoBot,
  GerenciadorDeCaixas,
  JanelaAberta,
  PedidoDeCaixa,
} from "../servidor/computador/caixa/tipos.ts";
import { agruparArquivoNoCartao } from "../servidor/computador/arquivos-cartao.ts";
import { DadosDasPastas } from "../servidor/computador/pasta-dados.ts";
import { pastaDoBot } from "../servidor/config.ts";
import { noWindows } from "./apoio/programa.ts";
import { Navegador, ouvir, type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";

const JPEG_MINIMO = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);

class CaixaCompletaFalsa implements CaixaDoBot {
  readonly espacoId: string;
  readonly botId: string;
  janelasAtuais: JanelaAberta[] = [{ id: "win_calc", titulo: "Planilha.xlsx - LibreOffice Calc", programa: "soffice.bin", ativa: true }];
  escalaFoto = 2;
  clipboard = "inicial";
  readonly cliques: AcaoDeMouse[] = [];
  readonly teclas: AcaoDeTeclado[] = [];
  readonly abertosNaMesa: unknown[] = [];
  readonly controlesTela: boolean[] = [];
  readonly tamanhosTerminal: Array<{ colunas: number; linhas: number }> = [];
  ultimoFluxoTela: PassThrough | null = null;
  ultimoFluxoTerminal: Duplex | null = null;
  private readonly quedas = new Set<(motivo: string) => void>();

  constructor(pedido: PedidoDeCaixa) {
    this.espacoId = pedido.espacoId;
    this.botId = pedido.botId;
  }

  simularQueda(motivo = "O contêiner parou."): void {
    for (const fn of [...this.quedas]) fn(motivo);
  }
  async enderecoCdp(): Promise<string> { throw new Error("Sem Chrome real nesta caixa falsa."); }
  async garantirNavegador(): Promise<void> {}
  async executar() { return { saida: "", codigo: 0, duracaoMs: 1, cortada: false, motivo: "terminou" as const }; }
  async foto() { return { jpeg: JPEG_MINIMO, largura: 640, altura: 400, escala: this.escalaFoto }; }
  async mouse(acao: AcaoDeMouse) { this.cliques.push(acao); }
  async teclado(acao: AcaoDeTeclado) { this.teclas.push(acao); }
  async janelas() { return this.janelasAtuais; }
  async janelaNoPonto() {
    const ativa = this.janelasAtuais.find((j) => j.ativa);
    return { id: ativa?.id ?? null, programa: ativa?.programa ?? "" };
  }
  conexoes() { return 0; }
  async focar(id: string) { this.janelasAtuais = this.janelasAtuais.map((j) => ({ ...j, ativa: j.id === id })); }
  async abrirNaMesa(alvo: AlvoDaMesa) { this.abertosNaMesa.push(alvo); }
  async lerTransferencia() { return this.clipboard; }
  async escreverTransferencia(texto: string) { this.clipboard = texto; }
  async redimensionar() {}
  async mudarAparencia() {}
  async abrirTela({ controle }: { controle: boolean }) {
    const fluxo = new PassThrough();
    this.ultimoFluxoTela = fluxo;
    this.controlesTela.push(controle);
    setImmediate(() => fluxo.write(Buffer.from("RFB 003.008\n")));
    return {
      fluxo,
      definirControle: (c: boolean) => {
        this.controlesTela.push(c);
      },
      fechar: () => {
        fluxo.destroy();
      },
    };
  }
  async abrirTerminal(opcoes: { colunas: number; linhas: number }) {
    // Entrada e saída separadas: num PassThrough o eco voltaria a ser lido e responderia para sempre.
    const fluxo = new Duplex({
      read() {},
      write(buf: Buffer, _codificacao, feito) {
        const txt = buf.toString("utf8");
        if (txt.includes("eco:")) this.push(Buffer.from(`RESP:${txt}`));
        feito();
      },
      final(feito) {
        this.push(null);
        feito();
      },
    });
    this.ultimoFluxoTerminal = fluxo;
    this.tamanhosTerminal.push({ colunas: opcoes.colunas, linhas: opcoes.linhas });
    return {
      fluxo,
      redimensionar: (colunas: number, linhas: number) => {
        this.tamanhosTerminal.push({ colunas, linhas });
      },
      fechar: () => {
        fluxo.destroy();
      },
    };
  }
  definirInternet() {}
  ultimaRecusa() { return null; }
  aoCair(fn: (motivo: string) => void) {
    this.quedas.add(fn);
    return () => this.quedas.delete(fn);
  }
  async desligar() {}
}

function criarGerenciadorCompletoFalso() {
  const caixas = new Map<string, CaixaCompletaFalsa>();
  const presas = new Map<string, number>();
  const ouvintes = new Set<(e: EstadoDaCaixa) => void>();
  let situacao: EstadoDaCaixa["situacao"] = "pronta";

  const estado = (): EstadoDaCaixa => ({
    situacao,
    texto: situacao === "pronta" ? "O computador está pronto." : "Preparando o computador.",
    andamento: situacao === "pronta" ? 1 : 0.4,
    passo: situacao === "pronta" ? null : "Planilhas e documentos",
    versaoDaImagem: "teste",
    vagas: { usadas: caixas.size, total: 3 },
  });
  const emitir = () => {
    const e = estado();
    for (const fn of ouvintes) fn(e);
  };

  const gerenciador: GerenciadorDeCaixas = {
    estado,
    aoMudar(fn) {
      ouvintes.add(fn);
      return () => ouvintes.delete(fn);
    },
    async verificar() {
      return estado();
    },
    async preparar() {},
    async ligar(pedido) {
      if (situacao !== "pronta") throw new Error(estado().texto);
      const chave = `${pedido.espacoId}:${pedido.botId}`;
      const ja = caixas.get(chave);
      if (ja) return ja;
      if (caixas.size >= 3) {
        const livre = [...caixas.keys()].find((k) => (presas.get(k) ?? 0) === 0);
        if (!livre) throw new Error("Os três computadores estão em uso. Aguarde uma vaga e tente de novo.");
        caixas.delete(livre);
      }
      const nova = new CaixaCompletaFalsa(pedido);
      caixas.set(chave, nova);
      nova.aoCair(() => {
        if (caixas.get(chave) === nova) {
          caixas.delete(chave);
          emitir();
        }
      });
      emitir();
      return nova;
    },
    obter(espacoId, botId) {
      return caixas.get(`${espacoId}:${botId}`) ?? null;
    },
    segurar(espacoId, botId) {
      const k = `${espacoId}:${botId}`;
      presas.set(k, (presas.get(k) ?? 0) + 1);
      let solto = false;
      return () => {
        if (solto) return;
        solto = true;
        presas.set(k, Math.max(0, (presas.get(k) ?? 1) - 1));
      };
    },
    async esquecer(espacoId, botId) {
      caixas.delete(`${espacoId}:${botId}`);
      emitir();
    },
    async desligarTodas() {
      caixas.clear();
      emitir();
    },
  };

  return {
    gerenciador,
    caixas,
    definirSituacao(nova: EstadoDaCaixa["situacao"]) {
      situacao = nova;
      emitir();
    },
    liberar(espacoId: string, botId: string) {
      caixas.delete(`${espacoId}:${botId}`);
      presas.delete(`${espacoId}:${botId}`);
      emitir();
    },
  };
}

async function esperarAte<T>(ver: () => T | null | undefined | false, oQue: string, prazoMs = 8_000): Promise<T> {
  const fim = Date.now() + prazoMs;
  while (Date.now() < fim) {
    const achado = ver();
    if (achado) return achado;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Tempo esgotado esperando: ${oQue}`);
}

describe("computador completo: mesa, guarda do Chrome, ajuda, tempo real, controle, vagas e arquivos", () => {
  let pasta: string;
  let foraPasta: string;
  let srv: ServidorDeTeste;
  let falso: ReturnType<typeof criarGerenciadorCompletoFalso>;

  before(async () => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-comp-"));
    foraPasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-externo-"));
    falso = criarGerenciadorCompletoFalso();
    srv = await subirServidor({ pastaDados: pasta, caixas: falso.gerenciador });
  });

  after(async () => {
    await srv.fechar();
    fs.rmSync(pasta, { recursive: true, force: true });
    fs.rmSync(foraPasta, { recursive: true, force: true });
  });

  function abrirMcp(botId: string) {
    const rodadaId = `rod_${crypto.randomBytes(4).toString("hex")}`;
    const parar = new AbortController();
    const ctx = srv.mcp.registrar({
      rodadaId,
      botId,
      conversaId: botId,
      principal: false,
      profundidade: 0,
      pastaBot: pastaDoBot(srv.config, botId),
      sinal: parar.signal,
      falarComBot: async () => "",
    });
    const chamar = async (name: string, args: Record<string, unknown> = {}) => {
      const res = await srv.fetch(`${srv.url}/mcp/${ctx.codigo}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      });
      const bruto = await res.text();
      const linha = bruto.split("\n").find((l) => l.startsWith("data:"));
      const corpo = JSON.parse(linha ? linha.slice(5) : bruto) as { result: { content: Array<{ type: string; text?: string; data?: string }>; isError?: boolean } };
      return {
        erro: corpo.result.isError === true,
        texto: corpo.result.content.find((c) => c.type === "text")?.text ?? "",
        temImagem: corpo.result.content.some((c) => c.type === "image"),
      };
    };
    return { rodadaId, ctx, chamar, fechar() { srv.mcp.encerrarNavegacao(ctx, "concluido"); srv.mcp.revogar(ctx.codigo); } };
  }

  it("computador_tela, mouse com escala e ponteiro, bloqueio na janela do Chrome e exceção com foto", async () => {
    const bot = srv.repoBots.criar({ nome: "Bot Mesa" });
    const mcp = abrirMcp(bot.id);
    const ws = srv.dona.aoVivo(`${srv.config.base}/ws`);
    const escuta = ouvir(ws);
    await escuta.esperar("ola");
    const cartaoVivo = () => srv.repoMensagens.listar(bot.id).mensagens.findLast((m) => m.tipo === "navegador")?.navegador;

    try {
      const rTela = await mcp.chamar("computador_tela", { abrir: "orcamento.xlsx" });
      assert.equal(rTela.erro, false);
      assert.equal(rTela.temImagem, true);
      assert.match(rTela.texto, /1280×800/);
      // Mexer na área de trabalho também mostra o cartão vivo, sem nenhum site.
      assert.deepEqual(cartaoVivo(), { estado: "trabalhando", atividade: "Abrindo orcamento.xlsx", sites: [], terminadoEm: null });

      const caixa = falso.caixas.get(`${srv.id}:${bot.id}`)!;
      assert.deepEqual(caixa.abertosNaMesa, [{ caminho: "orcamento.xlsx" }]);

      // Mouse com escala 2: (100, 150) na foto vira (200, 300) na tela e emite `ponteiro`.
      const rMouse = await mcp.chamar("computador_mouse", { acao: "clicar", x: 100, y: 150 });
      assert.equal(rMouse.erro, false);
      assert.deepEqual(caixa.cliques.at(-1), { tipo: "clicar", x: 200, y: 300, botao: "esquerdo", vezes: 1 });
      const evPonteiro = await escuta.esperar("ponteiro", (e) => e.botId === bot.id && e.acao === "clicar");
      assert.ok(Math.abs(evPonteiro.x - 200 / 1280) < 0.01);

      // Chrome na frente: clicar e digitar por coordenada são recusados; mover e rolar passam.
      caixa.janelasAtuais = [{ id: "win_chrome", titulo: "Banco Exemplo - Google Chrome", programa: "chrome", ativa: true }];

      const rCliqueBloq = await mcp.chamar("computador_mouse", { acao: "clicar", x: 120, y: 120 });
      assert.equal(rCliqueBloq.erro, true);
      assert.match(rCliqueBloq.texto, /janela do navegador/i);

      const rTecladoBloq = await mcp.chamar("computador_teclado", { texto: "12345" });
      assert.equal(rTecladoBloq.erro, true);
      assert.match(rTecladoBloq.texto, /janela do navegador/i);

      const rRolar = await mcp.chamar("computador_mouse", { acao: "rolar", x: 120, y: 120, direcao: "baixo" });
      assert.equal(rRolar.erro, false);

      // Exceção com confirmar: true gera cartão de licença com foto e ponto marcado.
      const promessa = mcp.chamar("computador_mouse", { acao: "clicar", x: 150, y: 100, confirmar: true });
      const pedido = await esperarAte(
        () => srv.repoMensagens.listar(bot.id).mensagens.find((m) => m.aprovacao?.decisao === "pendente"),
        "cartão de exceção no Chrome",
      );
      assert.ok(pedido.aprovacao?.foto, "precisa enviar foto da tela");
      assert.ok(pedido.aprovacao?.foto?.alvo, "precisa marcar o ponto do clique");
      await srv.fetch(`${srv.url}/api/mensagens/${pedido.id}/decisao`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ permitir: true, alcance: "vez" }),
      });
      const rExcecao = await promessa;
      assert.equal(rExcecao.erro, false);
    } finally {
      ws.close();
      mcp.fechar();
    }
    assert.equal(cartaoVivo()?.estado, "concluido");
    assert.equal(srv.repoMensagens.listar(bot.id).mensagens.filter((m) => m.tipo === "navegador").length, 1);
    assert.equal(srv.repoBots.buscar(bot.id)?.ultima?.texto, "Usou o computador");
  });

  it("computador_ajuda cria CartaoAjuda, aceita resposta uma única vez e rejeita repetição com 409", async () => {
    const bot = srv.repoBots.criar({ nome: "Bot Ajuda" });
    const mcp = abrirMcp(bot.id);
    try {
      const promessa = mcp.chamar("computador_ajuda", { pedido: "Resolva o captcha do banco para eu continuar." });
      const card = await esperarAte(
        () => srv.repoMensagens.listar(bot.id).mensagens.find((m) => m.cartao?.tipo === "ajuda"),
        "cartão de ajuda",
      );
      assert.equal(card.cartao?.tipo === "ajuda" && card.cartao.estado, "esperando");

      const r1 = await srv.fetch(`${srv.url}/api/mensagens/${card.id}/ajuda`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ feito: true, recado: "Pronto, já passei o captcha." }),
      });
      assert.equal(r1.status, 200);
      const msgAtual = (await r1.json()) as Mensagem;
      assert.equal(msgAtual.cartao?.tipo === "ajuda" && msgAtual.cartao.estado, "feito");

      const r2 = await srv.fetch(`${srv.url}/api/mensagens/${card.id}/ajuda`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ feito: false }),
      });
      assert.equal(r2.status, 409);

      const res = await promessa;
      assert.equal(res.erro, false);
      assert.match(res.texto, /Pronto, já passei o captcha/);
    } finally {
      mcp.fechar();
    }
  });

  it("WebSocket de tela e terminal, controle entre dois colegas, expulsão 4401, transferência e queda", async () => {
    // Cria um espaço de time com a dona e um colega (João), mais um intruso fora do espaço.
    const time = (await srv.dona.pedir<Espaco>("/api/espacos", { nome: "Equipe Computador", cor: "azul" })).corpo;
    const convite = (await srv.dona.pedir<{ endereco: string }>(`/api/espacos/${time.id}/convites`, { papel: "membro" })).corpo;
    const codigo = convite.endereco.split("/convite/")[1];

    const joao = new Navegador(srv.raiz);
    const rJoao = await joao.pedir<{ conta: { id: string } }>(`/api/convites/${codigo}/aceitar`, {
      nome: "João Carlos Ferreira",
      email: "joao.ferreira@equipe-teste.com.br",
      senha: "vento forte na serra",
    });
    assert.equal(rJoao.status, 200);
    const joaoId = rJoao.corpo.conta.id;

    const espacoTime = await srv.servidor.espaco(time.id);
    const bot = espacoTime.repoBots.criar({ nome: "Bot do Time" });
    const base = espacoTime.config.base;

    // Intruso sem login não entra no WS da tela.
    const fora = new Navegador(srv.raiz);
    const wsFora = fora.aoVivo(`${base}/ws/computador/${bot.id}/tela`);
    const codFora = await new Promise<number>((ok) => {
      wsFora.on("unexpected-response", (_r, res) => ok(res.statusCode ?? 0));
      wsFora.on("close", (c) => ok(c));
    });
    assert.equal(codFora, 401);

    // Dona e João abrem a tela ao vivo (RFB) e o WS geral do espaço.
    const wsDonaEv = srv.dona.aoVivo(`${base}/ws`);
    const escutaDona = ouvir(wsDonaEv);
    await escutaDona.esperar("ola");

    const wsTelaDona = srv.dona.aoVivo(`${base}/ws/computador/${bot.id}/tela`);
    const rfbDona = await new Promise<string>((ok) => {
      wsTelaDona.once("message", (d) => ok(Buffer.from(d as Buffer).toString("utf8")));
    });
    assert.match(rfbDona, /^RFB 003\.008/);

    const wsTelaJoao = joao.aoVivo(`${base}/ws/computador/${bot.id}/tela`);
    await new Promise<void>((ok) => wsTelaJoao.once("message", () => ok()));

    const caixa = falso.caixas.get(`${time.id}:${bot.id}`)!;

    // Dona assume controle; depois João toma dela e a Dona recebe notificação.
    const rCtrlDona = await srv.dona.pedir(`${base}/api/bots/${bot.id}/computador/controle`, { quem: "voce" });
    assert.equal(rCtrlDona.status, 200);
    assert.equal(rCtrlDona.corpo.controle, "voce");

    const rCtrlJoao = await joao.pedir(`${base}/api/bots/${bot.id}/computador/controle`, { quem: "voce" });
    assert.equal(rCtrlJoao.status, 200);
    assert.equal(rCtrlJoao.corpo.noControle, joaoId);
    const notif = await escutaDona.esperar("notificacao", (e) => e.titulo.includes("assumiu o controle"));
    assert.match(notif.titulo, /João Carlos/);

    // Dona não pode devolver o controle que está com o João (no-op).
    const rNoop = await srv.dona.pedir(`${base}/api/bots/${bot.id}/computador/controle`, { quem: "bot" });
    assert.equal(rNoop.corpo.noControle, joaoId);

    // Transferência: sem controle -> 409; acima de 256 KB -> 413; com controle -> 200.
    const rClip409 = await srv.dona.pedir(`${base}/api/bots/${bot.id}/computador/transferencia`, { texto: "oi" }, "PUT");
    assert.equal(rClip409.status, 409);
    const rClip413 = await joao.pedir(
      `${base}/api/bots/${bot.id}/computador/transferencia`,
      { texto: "a".repeat(270_000) },
      "PUT",
    );
    assert.equal(rClip413.status, 413);
    const rClipOk = await joao.pedir(`${base}/api/bots/${bot.id}/computador/transferencia`, { texto: "colado ok" }, "PUT");
    assert.equal(rClipOk.status, 200);
    const rClipLer = await srv.dona.pedir<{ texto: string }>(`${base}/api/bots/${bot.id}/computador/transferencia`);
    assert.equal(rClipLer.corpo.texto, "colado ok");

    // Expulsar o João derruba o WS dele com 4401 e devolve o controle para o bot imediatamente.
    const fimJoao = new Promise<number>((ok) => wsTelaJoao.once("close", (c) => ok(c)));
    const rTirar = await srv.dona.pedir(`/api/espacos/${time.id}/pessoas/${joaoId}`, undefined, "DELETE");
    assert.equal(rTirar.status, 200);
    assert.equal(await fimJoao, 4401);
    assert.equal(espacoTime.computadores.resumo(bot.id).controle, "bot");

    // Terminal ao vivo da Dona: eco binário + redimensionar JSON + encerramento limpo 1000.
    const wsTerm = srv.dona.aoVivo(`${base}/ws/computador/${bot.id}/terminal`);
    await new Promise<void>((ok) => wsTerm.once("open", () => ok()));
    await esperarAte(() => caixa.ultimoFluxoTerminal, "abertura do terminal");
    wsTerm.send(JSON.stringify({ tipo: "tamanho", colunas: 110, linhas: 32 }));
    await esperarAte(
      () => caixa.tamanhosTerminal.some((t) => t.colunas === 110 && t.linhas === 32),
      "redimensionamento do terminal",
    );
    const respostaEco = new Promise<string>((ok) => {
      wsTerm.once("message", (d) => ok(Buffer.from(d as Buffer).toString("utf8")));
    });
    wsTerm.send(Buffer.from("eco:ola"));
    assert.match(await respostaEco, /RESP:eco:ola/);
    const fimTerm = new Promise<number>((ok) => wsTerm.once("close", (c) => ok(c)));
    caixa.ultimoFluxoTerminal!.end();
    assert.equal(await fimTerm, 1000);

    // Desligar emite estado "repouso" ANTES de fechar o WS da tela (1001).
    const ordem: string[] = [];
    const desligarOuvinte = espacoTime.barramento.ouvir((ev) => {
      if (ev.tipo === "computador" && ev.computador.botId === bot.id && ev.computador.estado === "repouso") {
        ordem.push("repouso");
      }
    });
    const fechouTela = new Promise<number>((ok) =>
      wsTelaDona.once("close", (c) => {
        ordem.push(`ws:${c}`);
        ok(c);
      }),
    );
    await srv.dona.pedir(`${base}/api/bots/${bot.id}/computador/desligar`, {});
    await fechouTela;
    desligarOuvinte();
    assert.deepEqual(ordem, ["repouso", "ws:1001"]);

    wsDonaEv.close();
  });

  it("limite de 3 vagas devolve 409 no HTTP, bot espera vaga liberar, queda religa e preparando responde sem erro duro", async () => {
    await falso.gerenciador.desligarTodas();
    const bots = ["V1", "V2", "V3", "V4"].map((n) => srv.repoBots.criar({ nome: n }));
    const soltar = bots.slice(0, 3).map((b) => srv.computadores.segurar(b.id));

    try {
      for (const b of bots.slice(0, 3)) {
        const r = await srv.dona.pedir(`${srv.config.base}/api/bots/${b.id}/computador/ligar`, {});
        assert.equal(r.status, 200);
      }

      // 4º computador via HTTP -> 409 com a frase exata do contrato.
      const rCheio = await srv.dona.pedir<{ erro: string }>(`${srv.config.base}/api/bots/${bots[3].id}/computador/ligar`, {});
      assert.equal(rCheio.status, 409);
      assert.equal(rCheio.corpo.erro, "Três computadores já estão ligados. Desligue um para ligar este.");

      // Bot espera vaga liberar sozinho quando uma vaga desocupa.
      const mcp = abrirMcp(bots[3].id);
      setTimeout(() => {
        soltar[0]();
        falso.liberar(srv.id, bots[0].id);
      }, 200);
      const rTela = await mcp.chamar("computador_tela");
      assert.equal(rTela.erro, false, rTela.texto);

      // Queda inesperada no meio marca erro e próxima ação religa sozinha.
      const soltarQueda = srv.computadores.segurar(bots[3].id);
      const caixa4 = falso.caixas.get(`${srv.id}:${bots[3].id}`)!;
      caixa4.simularQueda("Contêiner encerrado.");
      assert.equal(srv.computadores.resumo(bots[3].id).estado, "erro");
      soltarQueda();
      const rReligou = await mcp.chamar("computador_tela");
      assert.equal(rReligou.erro, false);
      assert.equal(srv.computadores.resumo(bots[3].id).estado, "ativo");

      // Quando a imagem está sendo preparada, a ferramenta avisa o bot sem quebrar.
      await srv.computadores.desligar(bots[3].id);
      falso.definirSituacao("preparando");
      const rPrep = await mcp.chamar("computador_tela");
      assert.equal(rPrep.erro, true);
      assert.match(rPrep.texto, /sendo preparado/i);
      falso.definirSituacao("pronta");
      mcp.fechar();
    } finally {
      for (const fn of soltar) fn();
      await srv.computadores.desligarTodos();
    }
  });

  it("arquivos hostis: sem fuga por .. ou symlink, renomeia duplicado, bloqueia >25 MB, sandbox HTML e CartaoArquivos", async () => {
    const bot = srv.repoBots.criar({ nome: "Bot Arquivos" });
    const pastaBot = pastaDoBot(srv.config, bot.id);
    const arquivoFora = path.join(foraPasta, "segredo-do-servidor.txt");
    fs.writeFileSync(arquivoFora, "NAO PODE VAZAR");
    fs.symlinkSync(arquivoFora, path.join(pastaBot, "atalho-malicioso.txt"));

    // 1) Upload com acento e proteção contra sobrescrever (`nome (2).txt`).
    const rUp1 = await srv.fetch(`${srv.url}/api/bots/${bot.id}/arquivos`, {
      method: "POST",
      headers: { "X-Nome": encodeURIComponent("relatório-março.txt") },
      body: "primeiro",
    });
    assert.equal(rUp1.status, 201);
    const rUp2 = await srv.fetch(`${srv.url}/api/bots/${bot.id}/arquivos`, {
      method: "POST",
      headers: { "X-Nome": encodeURIComponent("relatório-março.txt") },
      body: "segundo",
    });
    assert.equal(rUp2.status, 201);
    const corpoUp2 = (await rUp2.json()) as { item: { nome: string } };
    assert.equal(corpoUp2.item.nome, "relatório-março (2).txt");

    // 2) Listagem não mostra atalho apontando para fora da pasta.
    const rList = await srv.dona.pedir<{ itens: Array<{ nome: string }> }>(`${srv.config.base}/api/bots/${bot.id}/arquivos`);
    assert.equal(rList.status, 200);
    assert.ok(!rList.corpo.itens.some((i) => i.nome === "atalho-malicioso.txt"));

    // 3) Tentativas de fuga por symlink, `..` e caminho absoluto são barradas.
    assert.equal((await srv.fetch(`${srv.url}/api/bots/${bot.id}/arquivos/baixar?caminho=atalho-malicioso.txt`)).status, 403);
    assert.equal((await srv.fetch(`${srv.url}/api/bots/${bot.id}/arquivos/baixar?caminho=../segredo.txt`)).status, 403);
    assert.equal((await srv.fetch(`${srv.url}/api/bots/${bot.id}/arquivos/baixar?caminho=/etc/passwd`)).status, 403);

    // 4) Baixar HTML exige attachment + nosniff + CSP sandbox.
    fs.writeFileSync(path.join(pastaBot, "pagina-maluca.html"), "<script>alert(1)</script>");
    const rHtml = await srv.fetch(`${srv.url}/api/bots/${bot.id}/arquivos/baixar?caminho=pagina-maluca.html`);
    assert.equal(rHtml.status, 200);
    assert.match(rHtml.headers.get("content-disposition") ?? "", /^attachment;/);
    assert.equal(rHtml.headers.get("x-content-type-options"), "nosniff");
    assert.match(rHtml.headers.get("content-security-policy") ?? "", /sandbox/);

    // 5) Envio acima de 25 MB devolve 413.
    const rGrande = await srv.fetch(`${srv.url}/api/bots/${bot.id}/arquivos`, {
      method: "POST",
      headers: { "X-Nome": "enorme.bin" },
      body: new Uint8Array(26 * 1024 * 1024),
      // No Windows, o servidor que recusa no meio do envio às vezes derruba a conexão antes de a resposta chegar.
    }).catch((erro: unknown) => {
      if (!noWindows) throw erro;
      return null;
    });
    if (rGrande) assert.equal(rGrande.status, 413);
    assert.ok(!fs.existsSync(path.join(pastaBot, "enorme.bin")));

    // 6) Apagar o atalho remove só o link e preserva o arquivo de fora; esvaziar limpa DadosDasPastas.
    const dadosPastas = new DadosDasPastas(srv.config);
    dadosPastas.marcar(bot.id, [{ nome: "planilha confidencial" }]);
    for (const nome of ["atalho-malicioso.txt", "relatório-março.txt", "relatório-março (2).txt", "pagina-maluca.html"]) {
      const rDel = await srv.fetch(`${srv.url}/api/bots/${bot.id}/arquivos?caminho=${encodeURIComponent(nome)}`, {
        method: "DELETE",
      });
      assert.equal(rDel.status, 200);
    }
    assert.equal(fs.readFileSync(arquivoFora, "utf8"), "NAO PODE VAZAR");
    assert.deepEqual(dadosPastas.fontes(bot.id), [], "esvaziar a pasta limpa a marcação de dados");

    // 7) `agruparArquivoNoCartao` junta duas entregas da mesma resposta num único CartaoArquivos.
    const rodadaId = "rod_cartao_arq";
    const m1 = agruparArquivoNoCartao(
      { repoMensagens: srv.repoMensagens, barramento: srv.barramento },
      { conversaId: bot.id, botId: bot.id, rodadaId },
      { id: "item_1", nome: "resumo.pdf", mime: "application/pdf", tamanho: 1024 },
    );
    const m2 = agruparArquivoNoCartao(
      { repoMensagens: srv.repoMensagens, barramento: srv.barramento },
      { conversaId: bot.id, botId: bot.id, rodadaId },
      { id: "item_2", nome: "dados.xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", tamanho: 2048 },
    );
    assert.equal(m1.id, m2.id);
    assert.equal(m2.cartao?.tipo, "arquivos");
    assert.equal(m2.cartao?.tipo === "arquivos" && m2.cartao.itens.length, 2);
  });
});
