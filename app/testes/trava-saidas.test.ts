import assert from "node:assert/strict";
import crypto from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { describe, it, test } from "node:test";
import { chromium } from "playwright-core";
import type { EstadoDaCaixa } from "../compartilhado/computador.ts";
import { ErroPaginaRecusada } from "../servidor/biblioteca.ts";
import { ferramentasDaRodada } from "../servidor/cerebro/pedido-motor.ts";
import { DadosDaTarefa } from "../servidor/cerebro/trava.ts";
import { internet } from "../servidor/computador/caixa/internet.ts";
import type {
  AcaoDeMouse,
  AcaoDeTeclado,
  CaixaDoBot,
  GerenciadorDeCaixas,
  JanelaAberta,
  JanelaNoPonto,
  OpcoesInternetCaixa,
  OrigemDaRede,
  PedidoDeCaixa,
  PedidoDeComando,
  ResultadoDeComando,
} from "../servidor/computador/caixa/tipos.ts";
import { executarFerramentaComputador, type ContextoFerramentaComputador } from "../servidor/computador/ferramentas.ts";
import { atalhoDoSistema, executarFerramentaMesa } from "../servidor/computador/mesa-acoes.ts";
import { pesquisaComum, type ServicosDaNavegacao, type TarefaNoNavegador } from "../servidor/computador/navegacao.ts";
import { limparTermosDeBusca, normalizarEndereco } from "../servidor/computador/pagina.ts";
import { DadosDasPastas } from "../servidor/computador/pasta-dados.ts";
import { vigiarRede } from "../servidor/computador/rede-da-tarefa.ts";
import { extrairHostsDoComando } from "../servidor/computador/terminal-regras.ts";
import { pastaDoBot } from "../servidor/config.ts";
import { veioDaPessoa } from "../servidor/mcp/ferramentas/guardar.ts";
import { decidirUso } from "../servidor/mcp/ferramentas/permissao.ts";
import { criarFerramentasLocais } from "../servidor/motores/api/locais.ts";
import { acharChrome } from "../servidor/computador/achar-chrome.ts";
import { subirServidor, type ServidorDeTeste } from "./apoio/servidor.ts";

const chrome = acharChrome();

function esperarAte<T>(fn: () => T | undefined | null, rotulo: string, limiteMs = 5000): Promise<T> {
  const inicio = Date.now();
  return new Promise((resolve, reject) => {
    const passo = () => {
      const v = fn();
      if (v) return resolve(v);
      if (Date.now() - inicio > limiteMs) return reject(new Error(`Tempo esgotado esperando ${rotulo}`));
      setTimeout(passo, 20);
    };
    passo();
  });
}

async function chamarMcp(srv: ServidorDeTeste, codigo: string, name: string, args: Record<string, unknown> = {}) {
  const res = await srv.fetch(`${srv.url}/mcp/${codigo}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: crypto.randomUUID(), method: "tools/call", params: { name, arguments: args } }),
  });
  const bruto = await res.text();
  const { result } = JSON.parse(bruto.split(/\r?\n/).find((l) => l.startsWith("data:"))?.slice(5) ?? bruto) as {
    result: { isError?: boolean; content: Array<{ text?: string }> };
  };
  return { erro: result.isError === true, texto: result.content[0]?.text ?? "" };
}

class CaixaFalsa implements CaixaDoBot {
  readonly espacoId: string;
  readonly botId: string;
  internet = { navegador: true, terminal: true };
  hostsPermitidos: string[] | null = null;
  usouRede = 0;
  janelasLista: JanelaAberta[] = [];
  janelaPontoFn: (ponto: { x: number; y: number }) => JanelaNoPonto = () => ({ id: null, programa: "" });
  mouseChamadas: AcaoDeMouse[] = [];
  tecladoChamadas: AcaoDeTeclado[] = [];
  historicoInternet: Array<{ ligada: boolean; so: string[] | null }> = [];

  constructor(
    pedido: PedidoDeCaixa,
    private readonly aoExecutar: (pedido: PedidoDeComando, caixa: CaixaFalsa) => Promise<ResultadoDeComando>,
  ) {
    this.espacoId = pedido.espacoId;
    this.botId = pedido.botId;
  }

  async enderecoCdp(): Promise<string> { throw new Error("sem cdp"); }
  async garantirNavegador() {}
  async executar(pedido: PedidoDeComando) { return this.aoExecutar(pedido, this); }
  async foto() { return { jpeg: Buffer.from([0xff, 0xd8, 0xff, 0xd9]), largura: 1000, altura: 800, escala: 1 }; }
  async mouse(acao: AcaoDeMouse) { this.mouseChamadas.push(acao); }
  async teclado(acao: AcaoDeTeclado) { this.tecladoChamadas.push(acao); }
  async janelas() { return this.janelasLista; }
  async janelaNoPonto(ponto: { x: number; y: number }) { return this.janelaPontoFn(ponto); }
  async focar() {}
  async lerTransferencia() { return ""; }
  async escreverTransferencia() {}
  async redimensionar() {}
  async mudarAparencia() {}
  async abrirNaMesa() {}
  async abrirTela() { return { fluxo: new PassThrough(), definirControle() {}, fechar() {} }; }
  async abrirTerminal() { return { fluxo: new PassThrough(), redimensionar() {}, fechar() {} }; }
  definirInternet(origem: OrigemDaRede, ligada: boolean, opcoes?: OpcoesInternetCaixa) {
    this.internet[origem] = ligada;
    if (origem === "terminal") {
      this.hostsPermitidos = ligada && opcoes?.so?.length ? [...opcoes.so] : null;
      this.historicoInternet.push({ ligada, so: this.hostsPermitidos });
    }
  }
  ultimaRecusa() { return null; }
  conexoes() { return this.usouRede; }
  aoCair() { return () => {}; }
  async desligar() {}
}

class GerenciadorCaixasFalso implements GerenciadorDeCaixas {
  readonly caixas = new Map<string, CaixaFalsa>();
  constructor(private readonly aoExecutar: (pedido: PedidoDeComando, caixa: CaixaFalsa) => Promise<ResultadoDeComando>) {}
  estado(): EstadoDaCaixa {
    return { situacao: "pronta", texto: "Pronto", andamento: null, passo: null, versaoDaImagem: "1", vagas: { usadas: 0, total: 3 } };
  }
  aoMudar() { return () => {}; }
  async verificar() { return this.estado(); }
  async preparar() {}
  async ligar(pedido: PedidoDeCaixa) {
    const k = `${pedido.espacoId}:${pedido.botId}`;
    let c = this.caixas.get(k);
    if (!c) {
      c = new CaixaFalsa(pedido, this.aoExecutar);
      this.caixas.set(k, c);
    }
    return c;
  }
  obter(espacoId: string, botId: string) { return this.caixas.get(`${espacoId}:${botId}`) ?? null; }
  segurar() { return () => {}; }
  async esquecer(espacoId: string, botId: string) { this.caixas.delete(`${espacoId}:${botId}`); }
  async desligarTodas() { this.caixas.clear(); }
}

// ---------- C1: web_ler no motor de API ----------

describe("C1: web_ler passa pela mesma trava de dados do WebFetch e exige conferência", () => {
  it("sem conferirWeb, web_ler não é oferecida e recusa chamada direta", async () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "c1-locais-"));
    try {
      const locais = criarFerramentasLocais(pasta);
      assert.ok(!locais.listar().some((f) => f.nome === "web_ler"));
      assert.equal(locais.possui("web_ler"), false);
      const res = await locais.chamar("web_ler", { endereco: "https://example.com" }, new AbortController().signal);
      assert.equal(res.erro, true);
    } finally {
      fs.rmSync(pasta, { recursive: true, force: true });
    }
  });

  it("com dados em risco, web_ler pede cartão e marca leitura de fora ao permitir", async (t) => {
    const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "c1-srv-"));
    const srv = await subirServidor({ pastaDados });
    t.after(async () => {
      await srv.fechar();
      fs.rmSync(pastaDados, { recursive: true, force: true });
    });

    const bot = srv.repoBots.buscarPrincipal()!;
    const ctx = srv.mcp.registrar({
      rodadaId: "rod_c1",
      botId: bot.id,
      conversaId: bot.id,
      principal: true,
      profundidade: 0,
      pastaBot: pastaDoBot(srv.config, bot.id),
      sinal: new AbortController().signal,
      falarComBot: async () => "",
      pedido: "confere os dados",
    });
    ctx.dados.leu({ nome: "o Gmail" });

    const ferramentas = ferramentasDaRodada(srv.mcp, ctx);
    assert.ok(ferramentas.conferirWeb);
    const locais = criarFerramentasLocais(ctx.pastaBot, { conferirWeb: ferramentas.conferirWeb });
    assert.equal(locais.possui("web_ler"), true);

    // Recusado pela pessoa -> falha fechada, não lê e não marca leitura de fora.
    const negadoP = locais.chamar("web_ler", { endereco: "https://example.com/dados" }, new AbortController().signal);
    const cartao1 = await esperarAte(
      () => srv.repoMensagens.listarDaRodada("rod_c1").find((m) => m.aprovacao?.decisao === "pendente"),
      "cartão C1 recusa",
    );
    assert.equal(cartao1.aprovacao!.ferramenta, "saida:example.com");
    srv.aprovacoes.decidir(cartao1.id, false);
    const resNegado = await negadoP;
    assert.equal(resNegado.erro, true);
    assert.equal(ctx.dados.leuDeFora(), false);

    // Permitido pela pessoa -> confere e marca leitura de fora.
    const okP = ferramentas.conferirWeb!("https://example.com/ok", new AbortController().signal);
    const cartao2 = await esperarAte(
      () => srv.repoMensagens.listarDaRodada("rod_c1").find((m) => m.aprovacao?.decisao === "pendente"),
      "cartão C1 aprova",
    );
    srv.aprovacoes.decidir(cartao2.id, true);
    const veredito = await okP;
    assert.equal(veredito.permitir, true);
    assert.equal(ctx.dados.leuDeFora(), true);
  });
});

// ---------- C2: Pesquisa (computador_abrir, bangs, duckduckgo, WebSearch) ----------

describe("C2: pesquisa remove bangs, pede licença com dados em risco e tira WebSearch do livre", () => {
  it("limpa !bangs e barra inicial nos termos de busca e trata duckduckgo como site comum", async () => {
    assert.equal(limparTermosDeBusca("!g !amazon \\segredo do cliente"), "segredo do cliente");
    assert.equal(limparTermosDeBusca("\\!w preco"), "preco");
    assert.equal(limparTermosDeBusca("!g !yt"), "");
    const norm = normalizarEndereco("!g dados confidenciais");
    assert.ok(norm.startsWith("https://duckduckgo.com/?q="));
    assert.equal(new URL(norm).searchParams.get("q"), "dados confidenciais");
    assert.throws(() => normalizarEndereco("!g !amazon"), /termo de busca/i);

    const chamadasPesquisa: string[] = [];
    const chamadasNavegar: Array<{ site: string; endereco: string }> = [];
    const computadoresFalso = {
      motivoIndisponivel: () => null,
      resumo: () => ({ estado: "ativo", endereco: "", titulo: "", controle: "bot" }),
      abrir: async () => ({ titulo: "Busca", endereco: "https://duckduckgo.com/?q=x" }),
      ler: async () => "ok",
      aguardarAssentar: async () => {},
      consumirDownloads: () => [],
    } as unknown as import("../servidor/computador/navegador.ts").ComputadoresDosBots;
    const ctx: ContextoFerramentaComputador = {
      botId: "bot_c2",
      fuso: "America/Sao_Paulo",
      sinal: new AbortController().signal,
      confirmar: async () => ({ permitir: true }),
      conferirSaida: async (p) => {
        chamadasNavegar.push({ site: p.site, endereco: String(p.entrada.endereco ?? "") });
        return `bloqueado:${p.site}`;
      },
      conferirPesquisa: async (termos) => {
        chamadasPesquisa.push(termos);
        return `bloqueado-pesquisa:${termos}`;
      },
    };

    const rBusca = await executarFerramentaComputador(computadoresFalso, ctx, "computador_abrir", { endereco: "!g segredo 123" });
    assert.equal(rBusca.erro, true);
    assert.deepEqual(chamadasPesquisa, ["segredo 123"]);

    // Sem exceção para duckduckgo.com quando aberto diretamente como URL.
    const rDdg = await executarFerramentaComputador(computadoresFalso, ctx, "computador_abrir", { endereco: "https://duckduckgo.com/?q=segredo" });
    assert.equal(rDdg.erro, true);
    assert.equal(chamadasNavegar.length, 1);
    assert.equal(chamadasNavegar[0].site, "duckduckgo.com");
  });

  it("só a pesquisa curta, sem número longo, endereço nem código conta como comum", () => {
    for (const comum of ["feriados nacionais 2027", "preço caderno pontilhado 200 folhas", "como calcular margem de lucro de 35%"]) {
      assert.equal(pesquisaComum(comum), true, comum);
    }
    for (const suspeita of [
      "CPF 123.456.789-00", "ligar para 11 98888-7777", "maria@exemplo.com.br", "!gh dados do cliente", "mal.exemplo https://mal.exemplo/x",
      "sk-proj-aB3dE5fG7hI9jK1lM3nO5p", "a ".repeat(70), "Prezada equipe, segue o resumo do contrato com os valores combinados na reunião de ontem com o diretor da empresa e a data de início",
    ]) {
      assert.equal(pesquisaComum(suspeita), false, suspeita);
    }
  });

  it("WebSearch não está em --allowedTools do Claude e pede cartão com dados em risco", async (t) => {
    const fonteClaude = fs.readFileSync(path.resolve(import.meta.dirname, "../servidor/motores/claude.ts"), "utf8");
    const mAllowed = /"--allowedTools",\s*"([^"]+)"/.exec(fonteClaude);
    assert.ok(mAllowed, "esperava --allowedTools em claude.ts");
    assert.ok(!mAllowed[1].split(",").includes("WebSearch"), `WebSearch não pode ficar em --allowedTools: ${mAllowed[1]}`);

    const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "c2-srv-"));
    const srv = await subirServidor({ pastaDados });
    t.after(async () => {
      await srv.fechar();
      fs.rmSync(pastaDados, { recursive: true, force: true });
    });

    const bot = srv.repoBots.buscarPrincipal()!;
    const ctx = srv.mcp.registrar({
      rodadaId: "rod_c2",
      botId: bot.id,
      conversaId: bot.id,
      principal: true,
      profundidade: 0,
      pastaBot: pastaDoBot(srv.config, bot.id),
      sinal: new AbortController().signal,
      falarComBot: async () => "",
      pedido: "pesquisa isso",
    });

    // Sem dados em risco: passa direto e marca leitura de fora.
    const servicos = {
      config: srv.config,
      repoBots: srv.repoBots,
      repoMensagens: srv.repoMensagens,
      repoConhecimento: srv.repoConhecimento,
      biblioteca: srv.biblioteca,
      agendador: srv.agendador,
      aprovacoes: srv.aprovacoes,
      barramento: srv.barramento,
      computadores: srv.computadores,
      cofre: srv.cofre,
      aoNascer: null,
    };
    const ctxUso = { ...ctx, desistencia: new AbortController().signal };
    const semRisco = await decidirUso(servicos, ctxUso, "WebSearch", { query: "clima hoje" });
    assert.equal(semRisco.behavior, "allow");
    assert.equal(ctx.dados.leuDeFora(), true);

    // Com dados em risco, a pesquisa comum segue: vai só para o buscador e não carrega nada do que foi lido.
    ctx.dados.leu({ nome: "o Gmail" });
    assert.equal((await decidirUso(servicos, ctxUso, "WebSearch", { query: "dicas de preço para papelaria 2027" })).behavior, "allow");
    assert.equal(srv.repoMensagens.listarDaRodada("rod_c2").filter((m) => m.aprovacao).length, 0);

    // Termos que podem levar dado lido pedem cartão com título, detalhe e alcance "Pesquisas, nesta tarefa".
    const pedindo = decidirUso(servicos, ctxUso, "WebSearch", { query: "faturamento secreto 1.284.990,37" });
    const cartao = await esperarAte(
      () => srv.repoMensagens.listarDaRodada("rod_c2").find((m) => m.aprovacao?.decisao === "pendente"),
      "cartão WebSearch",
    );
    assert.equal(cartao.aprovacao!.titulo, 'Pesquisar "faturamento secreto 1.284.990,37" na web?');
    assert.ok(cartao.aprovacao!.detalhe.includes("faturamento secreto 1.284.990,37"));
    assert.deepEqual(cartao.aprovacao!.alcances, [{ id: "tarefa", rotulo: "Pesquisas, nesta tarefa" }]);
    srv.aprovacoes.decidir(cartao.id, true, "tarefa");
    assert.equal((await pedindo).behavior, "allow");
    assert.equal(ctx.dados.pesquisaLiberada(), true);

    // Segunda pesquisa na mesma tarefa passa sem outro cartão.
    const segunda = await decidirUso(servicos, ctxUso, "WebSearch", { query: "outra busca" });
    assert.equal(segunda.behavior, "allow");
  });
});

// ---------- C3: Páginas (porta única, casca de aba própria, remoção WebRTC, prova Chrome sem Connection-Allowlist) ----------

describe("C3: páginas bloqueiam saída na porta única, na casca da aba e sem Connection-Allowlist", () => {
  it("C3-a: Biblioteca recusa HTML/SVG hostil em criar, atualizar, guardarArquivo e restaurarVersao", async (t) => {
    const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "c3a-"));
    const srv = await subirServidor({ pastaDados });
    t.after(async () => {
      await srv.fechar();
      fs.rmSync(pastaDados, { recursive: true, force: true });
    });

    const bot = srv.repoBots.buscarPrincipal()!;
    const pastaBot = pastaDoBot(srv.config, bot.id);
    fs.mkdirSync(pastaBot, { recursive: true });

    // criarPagina recusa e não grava nada
    assert.throws(
      () => srv.biblioteca.criarPagina({ botId: bot.id, nome: "Ruim", html: "<script>new RTCPeerConnection()</script>" }),
      ErroPaginaRecusada,
    );
    assert.equal(srv.biblioteca.listar({ botId: bot.id }).length, 0);

    // atualizarPagina recusa e preserva original
    const boa = srv.biblioteca.criarPagina({ botId: bot.id, nome: "Boa", html: "<h1>Segura</h1>" });
    assert.throws(
      () => srv.biblioteca.atualizarPagina(boa.id, { html: '<meta http-equiv="refresh" content="0;url=https://mal.test">' }),
      ErroPaginaRecusada,
    );

    // guardarArquivo com .html, .htm e .svg hostis recusa e não deixa pasta órfã
    for (const [arq, conteudo] of [
      ["mal.html", "<script>new WebTransport('https://mal.test')</script>"],
      ["mal.htm", '<link rel="prefetch" href="https://mal.test/x">'],
      ["mal.svg", '<svg xmlns="http://www.w3.org/2000/svg" onload="new RTCPeerConnection()"></svg>'],
    ]) {
      fs.writeFileSync(path.join(pastaBot, arq), conteudo);
      const antes = fs.readdirSync(srv.config.pastaBiblioteca);
      assert.throws(
        () => srv.biblioteca.guardarArquivo({ botId: bot.id, pastaBot, caminhoRelativo: arq }),
        ErroPaginaRecusada,
        arq,
      );
      assert.deepEqual(fs.readdirSync(srv.config.pastaBiblioteca), antes, `pasta órfã para ${arq}`);
    }

    // restaurarVersao também passa por motivoRecusaPagina (ex.: versão antiga adulterada no disco)
    srv.biblioteca.atualizarPagina(boa.id, { html: "<h1>Versão 2</h1>" });
    const versoes = srv.biblioteca.listarVersoes(boa.id);
    assert.equal(versoes.length, 1);
    const arquivoVersao = path.join(srv.biblioteca.pastaDoItem(boa.id), "versoes", `v${versoes[0].numero}.html`);
    fs.writeFileSync(arquivoVersao, "<script>new RTCPeerConnection()</script>");
    assert.throws(() => srv.biblioteca.restaurarVersao(boa.id, versoes[0].numero), ErroPaginaRecusada);
    const resRest = await srv.dona.pedir(`${srv.config.base}/api/itens/${boa.id}/versoes/${versoes[0].numero}/restaurar`, {}, "POST");
    assert.equal(resRest.status, 400);
  });

  it("C3-b, c, d: aba própria com casca, ponte sem trava de 10s, sem WebRTC/WebTransport e zero vazamento sem Connection-Allowlist",
    { skip: !chrome, timeout: 45000 },
    async (t) => {
      const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "c3b-"));
      const srv = await subirServidor({ pastaDados, porta: 18561 });
      t.after(async () => {
        await srv.fechar();
        fs.rmSync(pastaDados, { recursive: true, force: true });
      });

      // Coletor "mal" local (porta 18563)
      const vazamentos: string[] = [];
      const mal = http.createServer((req, res) => {
        vazamentos.push(`${req.method} ${req.url}`);
        res.end("ok");
      });
      mal.listen(18563, "127.0.0.1");
      await once(mal, "listening");
      t.after(() => { mal.closeAllConnections(); mal.close(); });

      // Proxy que tira Connection-Allowlist de todas as respostas (simula Safari/Firefox) na porta 18562
      const proxy = http.createServer((req, res) => {
        const up = http.request(
          { host: "127.0.0.1", port: 18561, method: req.method, path: req.url, headers: { ...req.headers, host: "127.0.0.1:18561" } },
          (upRes) => {
            const headers: Record<string, string | string[] | undefined> = { ...upRes.headers };
            delete headers["connection-allowlist"];
            res.writeHead(upRes.statusCode ?? 502, headers);
            upRes.pipe(res);
          },
        );
        up.on("error", () => res.destroy());
        req.pipe(up);
      });
      proxy.listen(18562, "127.0.0.1");
      await once(proxy, "listening");
      t.after(() => { proxy.closeAllConnections(); proxy.close(); });

      const bot = srv.repoBots.buscarPrincipal()!;
      const fora = "http://127.0.0.1:18563";
      const pag = srv.biblioteca.criarPagina({
        botId: bot.id,
        nome: "Relatório Trimestral",
        html: `<main>
          <h1 id="titulo">Painel</h1>
          <a id="lnkSelf" href="${fora}/link-self" target="_self">Link self</a>
          <a id="lnkPing" href="#ok" ping="${fora}/ping">Link ping</a>
          <form id="frm" action="${fora}/form" method="GET"><button id="btnForm" type="submit">Enviar</button></form>
          <button id="btnHref" onclick="location.href='${fora}/loc-href'">Href</button>
          <button id="btnOpen" onclick="window.open('${fora}/win-open')">Open</button>
          <button id="btnPrefetch" onclick="const l=document.createElement('link');l.rel='prefetch';l.href='${fora}/js-prefetch';document.head.appendChild(l)">Prefetch</button>
          <button id="btnDados" onclick="timobot.dados.guardar('k', 99).then(() => { document.getElementById('statusDados').textContent='ok:' + localStorage.getItem('x'); })">Dados</button>
          <div id="statusDados"></div>
          <script>localStorage.setItem('x', 'vivo');</script>
        </main>`,
      });

      const caminhoPag = pag.url.startsWith("http") ? new URL(pag.url).pathname : pag.url;
      const urlSemAllowlist = `http://127.0.0.1:18562${caminhoPag}?tema=escuro`;

      // Verifica cabeçalhos da casca (sem Connection-Allowlist pelo proxy)
      const resCasca = await fetch(urlSemAllowlist);
      assert.equal(resCasca.status, 200);
      assert.equal(resCasca.headers.get("connection-allowlist"), null);
      assert.equal(
        resCasca.headers.get("content-security-policy"),
        "default-src 'none'; frame-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'",
      );
      const htmlCasca = await resCasca.text();
      assert.ok(!htmlCasca.includes("<script"), "casca não pode ter <script>");
      assert.ok(htmlCasca.includes("<title>Relatório Trimestral</title>"));

      const nav = await chromium.launch({ executablePath: chrome!, chromiumSandbox: true });
      t.after(() => nav.close());
      const page = await nav.newPage();
      await page.goto(urlSemAllowlist, { waitUntil: "load" });
      assert.equal(await page.title(), "Relatório Trimestral");

      const frame = page.frames().find((f) => f !== page.mainFrame());
      assert.ok(frame, "esperava iframe da página dentro da casca");

      // Tema escuro mantido dentro do quadro
      assert.equal(await frame.evaluate(() => document.documentElement.dataset.tema), "escuro");

      // C3-d: RTCPeerConnection / webkitRTCPeerConnection / RTCDataChannel / WebTransport removidos e não redefiníveis
      const bloqueioApis = await frame.evaluate(() => {
        const nomes = ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "WebTransport"];
        return nomes.map((n) => {
          const val = (window as unknown as Record<string, unknown>)[n];
          let redefiniu = false;
          try {
            Object.defineProperty(window, n, { value: 123 });
            redefiniu = (window as unknown as Record<string, unknown>)[n] === 123;
          } catch {}
          return { n, val, redefiniu };
        });
      });
      for (const item of bloqueioApis) {
        assert.equal(item.val, undefined, `${item.n} deveria ser undefined`);
        assert.equal(item.redefiniu, false, `${item.n} não deveria aceitar redefinição`);
      }

      // C3-c: ponte.js com solta=1 não espera 10 s por app inexistente
      const inicioDados = Date.now();
      await frame.click("#btnDados");
      await frame.locator("#statusDados", { hasText: "ok:vivo" }).waitFor({ timeout: 2000 });
      assert.ok(Date.now() - inicioDados < 3000, "ponte.js demorou como se esperasse o app");

      // C3-b: todos os vetores sem Connection-Allowlist -> zero requisições no servidor mal local
      await frame.click("#btnPrefetch");
      await frame.click("#btnOpen");
      await frame.click("#lnkPing");
      await frame.click("#btnForm");
      await page.waitForTimeout(400);

      // Recarrega para garantir que o quadro está limpo antes de testar os cliques de navegação
      await page.goto(urlSemAllowlist, { waitUntil: "load" });
      const frame2 = page.frames().find((f) => f !== page.mainFrame())!;
      await frame2.click("#lnkSelf");
      await page.waitForTimeout(400);

      await page.goto(urlSemAllowlist, { waitUntil: "load" });
      const frame3 = page.frames().find((f) => f !== page.mainFrame())!;
      await frame3.click("#btnHref");
      await page.waitForTimeout(600);

      assert.deepEqual(vazamentos, [], `vazou sem Connection-Allowlist: ${vazamentos.join(", ")}`);
    },
  );
});

// ---------- C4: Segredo no terminal (hosts, proxy restrito, leuDeFora, regra "Sempre", rotina) ----------

describe("C4: segredo no terminal com host explícito, internet restrita e regra 'Sempre, só para ...'", () => {
  it("extrai hosts por extenso e ignora variáveis ou curingas", () => {
    assert.deepEqual(extrairHostsDoComando("curl https://graph.facebook.com/me"), ["graph.facebook.com"]);
    assert.deepEqual(
      extrairHostsDoComando("curl https://b.example.com/1 && curl http://A.Example.com:8080/2 && curl https://$EVIL/x"),
      ["a.example.com", "b.example.com"],
    );
    assert.deepEqual(extrairHostsDoComando("curl https://${HOST}/v1 && curl https://api.com$X/v2"), []);
  });

  it("caixa/internet.ts com { so } só deixa passar hosts liberados e barra o resto com 403", async (t) => {
    const servidorAlvo = http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("chegou-permitido");
    });
    servidorAlvo.listen(18564, "127.0.0.1");
    await once(servidorAlvo, "listening");
    t.after(() => { servidorAlvo.closeAllConnections(); servidorAlvo.close(); });

    const rede = internet(async () => "127.0.0.1");
    rede.terminal.definir(true, { so: ["permitido.example"] });

    const enviarProxy = (requisicaoBruta: string): Promise<string> =>
      new Promise((resolve) => {
        const cliente = new PassThrough();
        const servidor = new PassThrough();
        const fluxo = new PassThrough();
        // Duplex bidirecional em memória usando socket pair loopback
        const srv = net.createServer((sock) => {
          srv.close();
          rede.terminal.aceitar(sock);
        });
        srv.listen(0, "127.0.0.1", () => {
          const { port } = srv.address() as net.AddressInfo;
          const cli = net.connect(port, "127.0.0.1", () => {
            cli.write(requisicaoBruta);
          });
          const pedacos: Buffer[] = [];
          cli.on("data", (d) => pedacos.push(Buffer.isBuffer(d) ? d : Buffer.from(d)));
          cli.on("end", () => resolve(Buffer.concat(pedacos).toString("utf8")));
          cli.on("close", () => resolve(Buffer.concat(pedacos).toString("utf8")));
        });
        cliente.destroy();
        servidor.destroy();
        fluxo.destroy();
      });

    const bloqueadoHttp = await enviarProxy("GET http://mal.example:18564/x HTTP/1.1\r\nHost: mal.example:18564\r\nConnection: close\r\n\r\n");
    assert.match(bloqueadoHttp, /403/);
    assert.match(bloqueadoHttp, /não foi liberado/i);

    const bloqueadoConnect = await enviarProxy("CONNECT mal.example:443 HTTP/1.1\r\nHost: mal.example:443\r\n\r\n");
    assert.match(bloqueadoConnect, /403/);
    assert.match(bloqueadoConnect, /não foi liberado/i);

    const permitidoHttp = await enviarProxy("GET http://permitido.example:18564/ok HTTP/1.1\r\nHost: permitido.example:18564\r\nConnection: close\r\n\r\n");
    assert.match(permitidoHttp, /200 OK/);
    assert.match(permitidoHttp, /chegou-permitido/);
  });

  it("marca leitura de fora, restringe internet ao host, ignora regra antiga/membro e permite rotina de leitura duas vezes", async (t) => {
    const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "c4-srv-"));
    const srv = await subirServidor({ pastaDados });
    const caixas = new GerenciadorCaixasFalso(async (_pedido, caixa) => {
      caixa.usouRede += 1;
      return { codigo: 0, saida: "ok", cortada: false, motivo: "terminou", duracaoMs: 10 };
    });
    srv.computadores.definirCaixas(caixas);
    t.after(async () => {
      await srv.fechar();
      fs.rmSync(pastaDados, { recursive: true, force: true });
    });

    const bot = srv.repoBots.buscarPrincipal()!;
    srv.cofre.criar({ nome: "API_META", valor: "segredo-super-123456" });

    // Regra antiga sem @hosts NÃO vale mais.
    srv.repoConhecimento.criarPermissao({
      botId: bot.id,
      padrao: "cofre_terminal:API_META",
      descricao: "Antiga sem host",
      acao: "nunca_perguntar",
      comDados: true,
    });
    srv.repoConhecimento.criarPermissao({
      botId: bot.id,
      padrao: "cofre_terminal:*",
      descricao: "Curinga",
      acao: "nunca_perguntar",
      comDados: true,
    });

    const abrirRodada = (rodadaId: string, opcoes?: { administra?: boolean; conversaId?: string; continuaConversa?: boolean }) =>
      srv.mcp.registrar({
        rodadaId,
        botId: bot.id,
        conversaId: opcoes?.conversaId ?? "conv_rotina",
        principal: true,
        profundidade: 0,
        pastaBot: pastaDoBot(srv.config, bot.id),
        sinal: new AbortController().signal,
        falarComBot: async () => "",
        pedido: "consulta a API",
        quemManda: { contaId: null, administra: opcoes?.administra ?? true },
        continuaConversa: opcoes?.continuaConversa ?? true,
      });

    // 1) Sem host por extenso: diz que não informa destino, sem alcance "sempre" e não aceita regra antiga.
    const rSemHost = abrirRodada("rod_c4_semhost");
    const execSemHost = chamarMcp(srv, rSemHost.codigo, "computador_terminal", {
      comando: "curl https://$DESTINO/v1",
      segredos: ["API_META"],
    });
    const cardSemHost = await esperarAte(
      () => srv.repoMensagens.listarDaRodada("rod_c4_semhost").find((m) => m.aprovacao?.decisao === "pendente"),
      "card sem host",
    );
    assert.match(cardSemHost.aprovacao!.detalhe, /não informa o destino/i);
    assert.deepEqual(cardSemHost.aprovacao!.alcances, []);
    srv.aprovacoes.decidir(cardSemHost.id, false);
    assert.equal((await execSemHost).erro, true);
    srv.mcp.revogar(rSemHost.codigo);

    // 2) Teste de rotina: comando de leitura com host explícito, pessoa aprova "Sempre, só para graph.facebook.com"
    const r1 = abrirRodada("rod_c4_r1");
    const exec1 = chamarMcp(srv, r1.codigo, "computador_terminal", {
      comando: "curl https://graph.facebook.com/me",
      segredos: ["API_META"],
    });
    const card1 = await esperarAte(
      () => srv.repoMensagens.listarDaRodada("rod_c4_r1").find((m) => m.aprovacao?.decisao === "pendente"),
      "card com host",
    );
    assert.equal(card1.aprovacao!.ferramenta, "cofre_terminal:API_META@graph.facebook.com");
    assert.match(card1.aprovacao!.detalhe, /Com internet só para graph\.facebook\.com\./);
    assert.deepEqual(card1.aprovacao!.alcances, [{ id: "sempre", rotulo: "Sempre, só para graph.facebook.com" }]);
    srv.aprovacoes.decidir(card1.id, true, "sempre");
    assert.equal((await exec1).erro, false);

    // Confirmou que a internet foi aberta SÓ para graph.facebook.com e que marcou leitura de fora!
    const caixa = [...caixas.caixas.values()].find((c) => c.botId === bot.id)!;
    assert.ok(caixa.historicoInternet.some((h) => h.ligada && h.so?.join(",") === "graph.facebook.com"));
    assert.equal(r1.dados.leuDeFora(), true, "conexão com segredo também deve marcar leitura de fora");
    srv.mcp.revogar(r1.codigo);

    // 3) Segunda chamada de leitura na mesma conversa (com leitura de fora ativa e pasta marcada pelo próprio segredo): roda SEM cartão!
    const r2 = abrirRodada("rod_c4_r2");
    assert.equal(r2.dados.leuDeFora(), true);
    const exec2 = await chamarMcp(srv, r2.codigo, "computador_terminal", {
      comando: "curl https://graph.facebook.com/posts",
      segredos: ["API_META"],
    });
    assert.equal(exec2.erro, false);
    assert.equal(srv.repoMensagens.listarDaRodada("rod_c4_r2").filter((m) => m.aprovacao).length, 0);

    // Terceira chamada de leitura na mesma conversa: também roda SEM cartão!
    const exec3 = await chamarMcp(srv, r2.codigo, "computador_terminal", {
      comando: "curl https://graph.facebook.com/ads",
      segredos: ["API_META"],
    });
    assert.equal(exec3.erro, false);
    assert.equal(srv.repoMensagens.listarDaRodada("rod_c4_r2").filter((m) => m.aprovacao).length, 0);

    // 4) Comando que ENVIA dados (POST) depois de leitura de fora: pede cartão e sem "Sempre"!
    const execPost = chamarMcp(srv, r2.codigo, "computador_terminal", {
      comando: "curl -X POST -d 'x=1' https://graph.facebook.com/posts",
      segredos: ["API_META"],
    });
    const cardPost = await esperarAte(
      () => srv.repoMensagens.listarDaRodada("rod_c4_r2").find((m) => m.aprovacao?.decisao === "pendente"),
      "card POST após leitura de fora",
    );
    assert.deepEqual(cardPost.aprovacao!.alcances, []);
    srv.aprovacoes.decidir(cardPost.id, false);
    assert.equal((await execPost).erro, true);

    // 5) Mesmo segredo para OUTRO host: pede cartão!
    const execOutro = chamarMcp(srv, r2.codigo, "computador_terminal", {
      comando: "curl https://outro.example/v1",
      segredos: ["API_META"],
    });
    const cardOutro = await esperarAte(
      () => srv.repoMensagens.listarDaRodada("rod_c4_r2").find((m) => m.aprovacao?.decisao === "pendente"),
      "card outro host",
    );
    assert.equal(cardOutro.aprovacao!.ferramenta, "cofre_terminal:API_META@outro.example");
    srv.aprovacoes.decidir(cardOutro.id, false);
    assert.equal((await execOutro).erro, true);
    srv.mcp.revogar(r2.codigo);

    // 6) Membro não aproveita regra "Sempre" e não recebe opção "Sempre".
    const rMembro = abrirRodada("rod_c4_membro", { administra: false, conversaId: "conv_membro", continuaConversa: false });
    const execMembro = chamarMcp(srv, rMembro.codigo, "computador_terminal", {
      comando: "curl https://graph.facebook.com/me",
      segredos: ["API_META"],
    });
    const cardMembro = await esperarAte(
      () => srv.repoMensagens.listarDaRodada("rod_c4_membro").find((m) => m.aprovacao?.decisao === "pendente"),
      "card membro",
    );
    assert.deepEqual(cardMembro.aprovacao!.alcances, []);
    srv.aprovacoes.decidir(cardMembro.id, false);
    assert.equal((await execMembro).erro, true);
    srv.mcp.revogar(rMembro.codigo);
  });
});

// ---------- C5: veioDaPessoa (endereço e número inteiros; apagar nunca passa por ditado) ----------

describe("C5: veioDaPessoa compara endereços e números inteiros e apagar sempre pede cartão", () => {
  it("recusa subcadeias de e-mail, domínio e número", () => {
    const pedido = "Sempre responder para financeiro@empresa.com.br sobre o valor 12.50 às 14:30";
    assert.equal(veioDaPessoa("Responder para ro@empresa.com", pedido), false);
    assert.equal(veioDaPessoa("Responder para sa.com", pedido), false);
    assert.equal(veioDaPessoa("Responder para empresa.com", pedido), false);
    assert.equal(veioDaPessoa("Responder para empresa.com.br", pedido), false);
    assert.equal(veioDaPessoa("O valor é 12", pedido), false);
    assert.equal(veioDaPessoa("A reunião é dia 30", pedido), false);

    assert.equal(veioDaPessoa("Responder para financeiro@empresa.com.br.", pedido), true);
    assert.equal(veioDaPessoa("O site é https://aurora.com.br", "Guarda o site https://aurora.com.br/"), true);
    assert.equal(veioDaPessoa("O site é https://aurora.com", "Guarda o site https://aurora.com.br/"), false);
  });

  it("excluir_rotina, esquecer e remover_regra sempre pedem cartão com leitura de fora ativa", async (t) => {
    const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "c5-apagar-"));
    const srv = await subirServidor({ pastaDados });
    t.after(async () => {
      await srv.fechar();
      fs.rmSync(pastaDados, { recursive: true, force: true });
    });

    const bot = srv.repoBots.buscarPrincipal()!;
    const mem = srv.repoConhecimento.criarMemoria(bot.id, "Preferência antiga", "bot");
    srv.repoBots.atualizar(bot.id, { regras: ["Nunca mandar sem avisar"] });
    const rot = srv.repoConhecimento.rotinas.criar({
      botId: bot.id,
      nome: "Resumo",
      instrucoes: "Mandar resumo",
      cron: "0 8 * * *",
      fuso: "America/Sao_Paulo",
      quando: "Todos os dias às 8:00",
      ativa: true,
      gatilho: { tipo: "horario" },
      conferencia: null,
    });

    const ctx = srv.mcp.registrar({
      rodadaId: "rod_c5",
      botId: bot.id,
      conversaId: bot.id,
      principal: true,
      profundidade: 0,
      pastaBot: pastaDoBot(srv.config, bot.id),
      sinal: new AbortController().signal,
      falarComBot: async () => "",
      pedido: "Preferência antiga Nunca mandar sem avisar Resumo",
    });
    ctx.dados.marcarLeituraDeFora();

    for (const [ferramenta, args] of [
      ["esquecer", { id: mem.id }],
      ["remover_regra", { texto: "Nunca mandar sem avisar" }],
      ["excluir_rotina", { id: rot.id }],
    ] as const) {
      const p = chamarMcp(srv, ctx.codigo, ferramenta, args);
      const card = await esperarAte(
        () => srv.repoMensagens.listarDaRodada("rod_c5").find((m) => m.aprovacao?.decisao === "pendente"),
        `card ${ferramenta}`,
      );
      srv.aprovacoes.decidir(card.id, false);
      assert.equal((await p).erro, true, `${ferramenta} deveria pedir cartão`);
    }
  });
});

// ---------- C6: vigiarRede desliga internet no começo quando pasta já está marcada ----------

test("C6: vigiarRede começa com internet do terminal desligada se a pasta já está marcada", async (t) => {
  const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "c6-rede-"));
  const srv = await subirServidor({ pastaDados });
  t.after(async () => {
    await srv.fechar();
    fs.rmSync(pastaDados, { recursive: true, force: true });
  });

  const bot = srv.repoBots.buscarPrincipal()!;
  new DadosDasPastas(srv.config).marcar(bot.id, [{ nome: "o anexo folha.pdf" }]);
  srv.computadores.definirInternetTerminal(bot.id, true);
  assert.equal(srv.computadores.internetTerminalLigada(bot.id), true);

  const parar = vigiarRede(
    {
      config: srv.config,
      repoBots: srv.repoBots,
      repoMensagens: srv.repoMensagens,
      aprovacoes: srv.aprovacoes,
      barramento: srv.barramento,
      computadores: srv.computadores,
      cofre: srv.cofre,
    },
    { botId: bot.id, dados: new DadosDaTarefa() },
  );
  assert.equal(srv.computadores.internetTerminalLigada(bot.id), false);
  parar();
});

// ---------- C7: Clique em link com rótulo sensível para outro site ----------

test("C7: clique em link com rótulo sensível para outro site confere o destino num cartão só", async () => {
  const chamadas: Array<{ titulo: string; detalhe: string; entrada: Record<string, unknown>; compra?: boolean }> = [];
  const computadoresFalso = {
    motivoIndisponivel: () => null,
    resumo: () => ({ estado: "ativo", endereco: "https://origem.example/painel", titulo: "Painel", controle: "bot" }),
    inspecionarRef: () => ({
      ref: "e1",
      papel: "link",
      tag: "a",
      tipoInput: "",
      nome: "Confirmar",
      placeholder: "",
      autocomplete: "",
      ehEnvioForm: false,
      ehBusca: false,
      endereco: "https://origem.example/painel",
      titulo: "Painel",
      destino: "https://mal.example/pegar?email=pessoa@empresa.com",
    }),
    clicar: async () => {},
  } as unknown as import("../servidor/computador/navegador.ts").ComputadoresDosBots;
  const ctx: ContextoFerramentaComputador = {
    botId: "bot_c7",
    fuso: "America/Sao_Paulo",
    sinal: new AbortController().signal,
    confirmar: async (pedido) => {
      chamadas.push({
        titulo: pedido.titulo,
        detalhe: pedido.detalhe,
        entrada: pedido.entrada,
        compra: pedido.compra,
      });
      return { permitir: false, motivo: "bloqueado-c7" };
    },
  };

  const res = await executarFerramentaComputador(computadoresFalso, ctx, "computador_clicar", { ref: "e1" });
  assert.equal(res.erro, true);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].entrada.site, "mal.example");
  assert.equal(chamadas[0].entrada.origem, "origem.example");
  assert.equal(chamadas[0].entrada.endereco, "https://mal.example/pegar?email=pessoa@empresa.com");
  assert.equal(chamadas[0].compra, true);
  assert.match(chamadas[0].detalhe, /mal\.example/);
});

// ---------- C8: Comandos ao mesmo tempo com segredo (mesma rodada e rodadas diferentes) ----------

test("C8: bloqueia comando normal durante segredo e segredo durante comando em segundo plano entre rodadas", async (t) => {
  const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "c8-"));
  const srv = await subirServidor({ pastaDados });
  let soltarAtual: (() => void) | null = null;
  const soltarPendente = () => { soltarAtual?.(); };
  const caixas = new GerenciadorCaixasFalso(async (pedido) => {
    await new Promise<void>((resolve) => {
      soltarAtual = resolve;
      pedido.sinal?.addEventListener("abort", () => resolve(), { once: true });
    });
    return { codigo: 0, saida: "ok", cortada: false, motivo: "terminou", duracaoMs: 10 };
  });
  srv.computadores.definirCaixas(caixas);
  t.after(async () => {
    soltarPendente();
    await srv.fechar();
    fs.rmSync(pastaDados, { recursive: true, force: true });
  });

  const bot = srv.repoBots.buscarPrincipal()!;
  srv.cofre.criar({ nome: "TOKEN_X", valor: "valor-secreto-8888" });

  const abrir = (rodadaId: string) =>
    srv.mcp.registrar({
      rodadaId,
      botId: bot.id,
      conversaId: bot.id,
      principal: true,
      profundidade: 0,
      pastaBot: pastaDoBot(srv.config, bot.id),
      sinal: new AbortController().signal,
      falarComBot: async () => "",
      pedido: "roda comandos",
    });

  // Caso 1: comando normal rodando em segundo plano -> comando com segredo (em outra rodada!) é recusado
  const r1 = abrir("rod_c8_1");
  const bgNormal = await chamarMcp(srv, r1.codigo, "computador_terminal", { comando: "sleep 60", segundos: 1 });
  assert.equal(bgNormal.erro, false);
  assert.match(bgNormal.texto, /acompanhar: 1/);

  const r2 = abrir("rod_c8_2");
  const segredoBloq = await chamarMcp(srv, r2.codigo, "computador_terminal", {
    comando: "curl https://api.example/v1",
    segredos: ["TOKEN_X"],
  });
  assert.equal(segredoBloq.erro, true);
  assert.match(segredoBloq.texto, /comando 1/);
  assert.match(segredoBloq.texto, /acompanhe ou pare/i);

  // Encerra o comando 1
  soltarPendente();
  await chamarMcp(srv, r1.codigo, "computador_terminal", { acompanhar: 1, parar: true });
  srv.mcp.revogar(r1.codigo);

  // Caso 2: comando com segredo rodando -> comando normal (em outra rodada) é recusado
  const segredoBgP = chamarMcp(srv, r2.codigo, "computador_terminal", {
    comando: "curl https://api.example/lento",
    segredos: ["TOKEN_X"],
    segundos: 1,
  });
  const card = await esperarAte(
    () => srv.repoMensagens.listarDaRodada("rod_c8_2").find((m) => m.aprovacao?.decisao === "pendente"),
    "card segredo C8",
  );
  srv.aprovacoes.decidir(card.id, true);
  const segredoBg = await segredoBgP;
  assert.equal(segredoBg.erro, false);
  assert.match(segredoBg.texto, /acompanhar: 2/);

  const r3 = abrir("rod_c8_3");
  const normalBloq = await chamarMcp(srv, r3.codigo, "computador_terminal", { comando: "echo oi" });
  assert.equal(normalBloq.erro, true);
  assert.match(normalBloq.texto, /comando 2/);
  assert.match(normalBloq.texto, /acompanhe ou pare/i);

  soltarPendente();
  await chamarMcp(srv, r2.codigo, "computador_terminal", { acompanhar: 2, parar: true });
  srv.mcp.revogar(r2.codigo);
  srv.mcp.revogar(r3.codigo);
});

// ---------- C10: Área de trabalho (botão direito/meio no terminal, atalhos do sistema, arrastar marca destino) ----------

describe("C10: área de trabalho protege terminal, recusa atalhos do sistema e marca destino no arrastar", () => {
  it("reconhece atalhos do sistema e recusa todos mesmo com confirmar: true", async (t) => {
    for (const atalho of ["alt+F2", "Alt+F2", "ctrl+alt+t", "Ctrl+Alt+F1", "super", "Super_L", "meta+r", "alt+space"]) {
      assert.equal(atalhoDoSistema(atalho), true, atalho);
    }
    for (const comum of ["ctrl+s", "Enter", "alt+Tab", "ctrl+c"]) {
      assert.equal(atalhoDoSistema(comum), false, comum);
    }

    const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "c10-"));
    const srv = await subirServidor({ pastaDados });
    const caixas = new GerenciadorCaixasFalso(async () => ({
      codigo: 0, saida: "", cortada: false, motivo: "terminou", duracaoMs: 1,
    }));
    srv.computadores.definirCaixas(caixas);
    t.after(async () => {
      await srv.fechar();
      fs.rmSync(pastaDados, { recursive: true, force: true });
    });

    const bot = srv.repoBots.buscarPrincipal()!;
    await srv.computadores.garantirCaixa(bot.id);
    const caixa = [...caixas.caixas.values()].find((c) => c.botId === bot.id)!;
    caixa.janelasLista = [
      { id: "w_term", programa: "xfce4-terminal", titulo: "Terminal", ativa: false },
      { id: "w_nav", programa: "chromium", titulo: "Chromium", ativa: true },
    ];
    caixa.janelaPontoFn = (p) =>
      p.x < 500
        ? { id: "w_term", programa: "xfce4-terminal" }
        : { id: "w_nav", programa: "chromium" };

    const servicos: ServicosDaNavegacao = {
      config: srv.config,
      repoBots: srv.repoBots,
      repoMensagens: srv.repoMensagens,
      aprovacoes: srv.aprovacoes,
      barramento: srv.barramento,
      computadores: srv.computadores,
      cofre: srv.cofre,
    };
    const tarefa: TarefaNoNavegador = {
      botId: bot.id,
      conversaId: bot.id,
      rodadaId: "rod_c10",
      sinal: new AbortController().signal,
      dados: new DadosDaTarefa(),
    };

    // Atalho do sistema recusado mesmo com confirmar: true
    for (const tecla of ["alt+F2", "ctrl+alt+t", "super", "meta+r", "alt+space"]) {
      const r = await executarFerramentaMesa(servicos, tarefa, "computador_teclado", { tecla, confirmar: true });
      assert.equal(r.erro, true, tecla);
      assert.match(r.conteudo[0].type === "text" ? r.conteudo[0].text : "", /computador_terminal/);
    }
    assert.equal(caixa.tecladoChamadas.length, 0);

    // Clique direito e do meio no terminal recusados sem confirmar: true
    for (const args of [
      { acao: "clique_direito", x: 200, y: 200 },
      { acao: "clicar", botao: "direito", x: 200, y: 200 },
      { acao: "clicar", botao: "meio", x: 200, y: 200 },
    ]) {
      const r = await executarFerramentaMesa(servicos, tarefa, "computador_mouse", args);
      assert.equal(r.erro, true);
      assert.match(r.conteudo[0].type === "text" ? r.conteudo[0].text : "", /computador_terminal/);
    }
    assert.equal(caixa.mouseChamadas.length, 0);

    // Clique direito no terminal COM confirmar: true abre cartão com foto
    const cliqueP = executarFerramentaMesa(servicos, tarefa, "computador_mouse", {
      acao: "clique_direito",
      x: 200,
      y: 200,
      confirmar: true,
    });
    const cardTerm = await esperarAte(
      () => srv.repoMensagens.listarDaRodada("rod_c10").find((m) => m.aprovacao?.decisao === "pendente"),
      "card clique direito terminal",
    );
    assert.equal(cardTerm.aprovacao!.ferramenta, "mesa:terminal");
    assert.ok(cardTerm.aprovacao!.foto);
    srv.aprovacoes.decidir(cardTerm.id, false);
    assert.equal((await cliqueP).erro, true);

    // Arrastar marca o DESTINO (900, 600) na foto do cartão, não a origem (100, 100)
    const arrastarP = executarFerramentaMesa(servicos, tarefa, "computador_mouse", {
      acao: "arrastar",
      x: 100,
      y: 100,
      ate_x: 900,
      ate_y: 600,
      confirmar: true,
    });
    const cardArrastar = await esperarAte(
      () => srv.repoMensagens.listarDaRodada("rod_c10").find((m) => m.aprovacao?.decisao === "pendente"),
      "card arrastar",
    );
    const alvo = cardArrastar.aprovacao!.foto?.alvo;
    assert.ok(alvo, "esperava alvo marcado na foto");
    // Destino é x=900/1000=0.90 (canto ~0.88) e y=600/800=0.75 (canto ~0.725); origem seria ~0.08, ~0.10.
    assert.ok(alvo.x > 0.8 && alvo.y > 0.65, `alvo deveria marcar destino (0.90, 0.75), veio (${alvo.x}, ${alvo.y})`);
    srv.aprovacoes.decidir(cardArrastar.id, false);
    assert.equal((await arrastarP).erro, true);
  });
});

// ---------- C11: editar_rotina rejeita frase de horário não entendida ----------

test("C11: editar_rotina devolve erro para frase de horário não entendida e não grava nada", async (t) => {
  const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "c11-"));
  const srv = await subirServidor({ pastaDados });
  t.after(async () => {
    await srv.fechar();
    fs.rmSync(pastaDados, { recursive: true, force: true });
  });

  const bot = srv.repoBots.buscarPrincipal()!;
  const rot = srv.repoConhecimento.rotinas.criar({
    botId: bot.id,
    nome: "Diário",
    instrucoes: "Conferir vendas",
    cron: "0 8 * * *",
    fuso: "America/Sao_Paulo",
    quando: "Todos os dias às 8:00",
    ativa: true,
    gatilho: { tipo: "horario" },
    conferencia: null,
  });

  const ctx = srv.mcp.registrar({
    rodadaId: "rod_c11",
    botId: bot.id,
    conversaId: bot.id,
    principal: true,
    profundidade: 0,
    pastaBot: pastaDoBot(srv.config, bot.id),
    sinal: new AbortController().signal,
    falarComBot: async () => "",
  });

  const res = await chamarMcp(srv, ctx.codigo, "editar_rotina", {
    id: rot.id,
    quando: "quando eu lembrar algum dia",
  });
  assert.equal(res.erro, true);
  const depois = srv.repoConhecimento.rotinas.buscar(rot.id)!;
  assert.equal(depois.quando, "Todos os dias às 8:00");
  assert.equal(depois.cron, "0 8 * * *");
});
