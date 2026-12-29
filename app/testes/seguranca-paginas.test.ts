import assert from "node:assert/strict";
import dgram from "node:dgram";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { chromium } from "playwright-core";
import { DadosDaTarefa } from "../servidor/cerebro/trava.ts";
import { criarImpressoraChrome } from "../servidor/documentos/criar/pdf.ts";
import { PAGINAS } from "../servidor/mcp/ferramentas/paginas.ts";
import type { ContextoRodadaMcp, ServicosMcp } from "../servidor/mcp/tipos.ts";
import { acharChrome } from "../servidor/computador/achar-chrome.ts";
import { conferirPagina } from "../servidor/paginas/conferir.ts";
import { motivoRecusaPagina } from "../servidor/paginas/saidas.ts";
import { DONA, subirServidor } from "./apoio/servidor.ts";

const chrome = acharChrome();
const dist = process.env.TIMOBOT_DIST || path.resolve(import.meta.dirname, "../dist");
const ip = "127.0.0.1";
const fora = "http://127.0.0.1:18541";
const turno = `
  const pc = new RTCPeerConnection({iceServers:[{
    urls:["turn:127.0.0.1:18541?transport=udp","turn:127.0.0.1:18541?transport=tcp"],
    username:"teste",credential:"local"
  }]});
  pc.createDataChannel("teste");
  pc.createOffer().then(o => pc.setLocalDescription(o));
`;

async function coletor(t: TestContext) {
  const vistos: string[] = [];
  const tcp = http.createServer((_, res) => res.end());
  tcp.on("connection", () => vistos.push("TCP"));
  tcp.listen(18541, ip);
  await once(tcp, "listening");
  t.after(() => { tcp.closeAllConnections(); tcp.close(); });
  const udp = dgram.createSocket("udp4");
  udp.on("message", () => vistos.push("UDP"));
  udp.bind(18541, ip);
  await once(udp, "listening");
  t.after(() => { udp.close(); });
  return vistos;
}

async function ambiente(t: TestContext, porta: number) {
  const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "tb-paginas-"));
  const srv = await subirServidor({ pastaDados, porta, servirFrontend: true, pastaDist: dist });
  t.after(async () => {
    await srv.fechar();
    fs.rmSync(pastaDados, { recursive: true, force: true });
  });
  return srv;
}

test("a recusa olha código, eventos e marcas de saída, preservando texto e links locais", () => {
  for (const html of [
    "<script>new RTCPeerConnection()</script>", "<script>window.webkitRTCPeerConnection</script>",
    "<script>window['RTC' + 'Peer' + 'Connection']</script>", "<script>RTCDataChannel</script>",
    "<script>const nome = 'RTC' + 'Peer' + parte</script>", "<!-- ok --!><script>WebTransport</script>",
    '<svg onload="if (1 > 0) new WebTransport()"></svg>', "<img onerror=RTCPeerConnection()>",
    "<button onclick='new RTC&#80;eerConnection()'>", "<iFrame srcDoc='oi'>",
    "<SCRIPT TYPE=speculationrules>{}</SCRIPT>", "<meta content='0' HTTP-EQUIV=Refresh>",
    ...["prerender", "prefetch", "preconnect", "dns-prefetch", "modulepreload"].flatMap((rel) => [
      `<link href="//fora.test" rel="alternate ${rel}">`, `<LINK rel=${rel} href=https://fora.test>`,
    ]),
  ]) assert.ok(motivoRecusaPagina(html), html);
  assert.equal(motivoRecusaPagina(`<article title="WebTransport">WebRTC, RTCDataChannel e RTCPeerConnection</article>
    <!-- <script>RTCDataChannel</script> -->
    <script>let x = 2 > 1</script><link rel="prefetch" href="/logo.png"><link href="kit.js" rel=modulepreload>`), null);
});

test("criar e atualizar recusam antes de gravar e só os dados devolvidos acionam a trava", async (t) => {
  const srv = await ambiente(t, 18542);
  const botId = srv.repoBots.buscarPrincipal()!.id;
  const { biblioteca } = srv;
  const pag = biblioteca.criarPagina({ botId, nome: "Pedidos", html: "<p>Original</p>" });
  const chamar = async (nome: string, args: Record<string, unknown>) => {
    const dados = new DadosDaTarefa();
    const ctx = { botId, dados } as ContextoRodadaMcp;
    const res = await PAGINAS.find(f => f.nome === nome)!.executar(args, ctx, { biblioteca } as ServicosMcp, new AbortController().signal);
    return { res, dados };
  };
  for (const nome of ["criar_pagina", "atualizar_pagina"]) {
    const { res } = await chamar(nome, { id: pag.id, nome: "Outra", html: "<script>new WebTransport()</script>" });
    assert.ok(res.erro);
    assert.match(res.texto, /WebTransport/);
  }
  assert.equal(biblioteca.buscarPorIdOuNome(botId, "Outra"), null);
  assert.equal(biblioteca.listarVersoes(pag.id).length, 0);
  const ler = (acao: string, chave?: string) => chamar("pagina_dados", { acao, chave, pagina: pag.id });
  for (const chave of [undefined, "ausente"]) {
    const { dados } = await ler("ler", chave);
    assert.deepEqual(dados.fontes(), []);
    assert.equal(dados.leuDeFora(), false);
  }
  biblioteca.guardarDado(pag.id, "pago", false, "pessoa");
  for (const { res, dados } of await Promise.all([ler("listar"), ler("ler"), ler("ler", "pago")])) {
    assert.ok(!res.erro);
    assert.deepEqual(dados.fontes(), [{ nome: "os dados da página Pedidos" }]);
    assert.ok(dados.leuDeFora());
  }
});

test("a biblioteca recusa mais de 200 MB sem deixar pasta", async (t) => {
  const srv = await ambiente(t, 18543);
  const botId = srv.repoBots.buscarPrincipal()!.id;
  const pastaBot = path.join(srv.config.pastaBots, botId);
  fs.mkdirSync(pastaBot, { recursive: true });
  const arquivo = path.join(pastaBot, "grande.txt");
  fs.writeFileSync(arquivo, "");
  fs.truncateSync(arquivo, 200 * 1024 * 1024 + 1);
  const antes = fs.readdirSync(srv.config.pastaBiblioteca);
  const guardar = () => srv.biblioteca.guardarArquivo({ botId, pastaBot, caminhoRelativo: "grande.txt" });
  assert.throws(guardar, /200 MB/);
  assert.deepEqual(fs.readdirSync(srv.config.pastaBiblioteca), antes);
  fs.writeFileSync(arquivo, "ok");
  const res = await srv.fetch(guardar().url);
  assert.equal(res.headers.get("Connection-Allowlist"), "(response-origin)");
  assert.equal(await res.text(), "ok");
});

test("o quadro do app mantém gráfico, imagem e gravação sem permitir conexões de saída",
  { skip: !chrome || !fs.existsSync(path.join(dist, "index.html")) }, async (t) => {
    const vistos = await coletor(t);
    const srv = await ambiente(t, 18540);
    const botId = srv.repoBots.buscarPrincipal()!.id;
    srv.repoBots.atualizarPreferencias({ boasVindasFeitas: true });
    const pag = srv.biblioteca.criarPagina({ botId, nome: "Painel local", html: "<main><p>ok</p></main>" });
    // Grava no disco depois de criar para testar também a defesa em tempo de execução no navegador.
    fs.writeFileSync(path.join(srv.biblioteca.pastaDoItem(pag.id), "index.html"), `
      <div data-grafico="faisca" data-dados="[2,4,1]"></div><img src="logo.svg">
      <button onclick="timobot.dados.guardar('teste', 42).then(() => this.textContent='Salvo')">Salvar</button>
      <script>${turno}</script>
      <link rel="prerender" href="${fora}/pre">
      <script type="speculationrules">{"prefetch":[{"urls":["${fora}/spec"],"eagerness":"immediate"}]}</script>
      <button onclick="location.href='${fora}/nav'">Navegar</button>
      <button onclick="const m=document.createElement('meta');m.httpEquiv='refresh';m.content='0;url=${fora}/meta';document.head.append(m)">Redirecionar</button>
    `);
    fs.writeFileSync(path.join(srv.biblioteca.pastaDoItem(pag.id), "logo.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><circle r="10"/></svg>');
    srv.repoMensagens.criar({ botId, conversaId: botId, autor: "bot", tipo: "item", texto: pag.nome, itemId: pag.id });
    const resCasca = await srv.fetch(pag.url);
    assert.equal(resCasca.headers.get("Connection-Allowlist"), "(response-origin)");
    assert.match(resCasca.headers.get("Content-Security-Policy")!, /frame-src 'self'/);
    await resCasca.body?.cancel();
    const res = await srv.fetch(pag.url, { headers: { "Sec-Fetch-Dest": "iframe" } });
    assert.equal(res.headers.get("Connection-Allowlist"), "(response-origin)");
    assert.match(res.headers.get("Content-Security-Policy")!, /sandbox allow-scripts allow-forms/);
    await res.body?.cancel();
    const nav = await chromium.launch({ executablePath: chrome!, chromiumSandbox: true,
      args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
    try {
      const p = await nav.newPage();
      p.setDefaultTimeout(30000);
      const inicio = await p.goto(srv.raiz + "/entrar");
      assert.match(inicio!.headers()["content-security-policy"], /frame-src 'self'/);
      await p.fill('input[type="email"]', DONA.email);
      await p.fill('input[type="password"]', DONA.senha);
      await p.click('button[type="submit"]');
      await p.locator(".tb-cartao-pagina", { hasText: pag.nome }).click();
      const quadro = p.frameLocator(".tb-visor__iframe");
      await quadro.locator("[data-grafico] svg").waitFor({ state: "attached" });
      assert.equal(await quadro.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth), 12);
      await quadro.getByText("Salvar").click();
      await quadro.getByText("Salvo").waitFor();
      assert.equal(srv.biblioteca.lerDado(pag.id, "teste")?.valor, 42);
      await p.waitForTimeout(1500);
      for (const acao of ["Redirecionar", "Navegar"]) {
        await quadro.getByText(acao).click();
        await p.waitForTimeout(500);
        assert.deepEqual(vistos, [], acao);
        if (acao === "Redirecionar") await p.reload();
      }
    } finally {
      await nav.close();
    }
  });

test("a conferência executa scripts isolada e não manda TURN por TCP nem UDP", { skip: !chrome }, async (t) => {
  const vistos = await coletor(t);
  const htmlFinal = `<body><script>for (let i=0;i<12;i++){ ${turno} } console.error("executou")</script>`;
  const r = await conferirPagina({ htmlFinal, timeoutMs: 20000 });
  assert.ok(r.conferida, r.motivo);
  assert.deepEqual(r.errosConsole, ["executou"]);
  assert.deepEqual(vistos, []);
});

test("sem isolamento, só o PDF sem script pode tentar de novo", { skip: !chrome }, async (t) => {
  const tentativas: boolean[] = [];
  const parar = new Error("parar antes de imprimir");
  t.mock.method(chromium, "launch", async (opcoes: { chromiumSandbox: boolean }) => {
    tentativas.push(opcoes.chromiumSandbox);
    if (opcoes.chromiumSandbox) throw new Error("sem isolamento");
    return {
      newContext: async (o: { javaScriptEnabled: boolean }) => {
        assert.equal(o.javaScriptEnabled, false);
        throw parar;
      },
      close: async () => {},
    };
  });
  for (let i = 0; i < 2; i++) {
    const r = await conferirPagina({ htmlFinal: "<p>Teste</p>" });
    assert.equal(r.conferida, false);
    assert.match(r.motivo!, /isolamento/);
  }
  assert.deepEqual(tentativas, [true]);
  await assert.rejects(criarImpressoraChrome().pdf(""), parar);
  assert.deepEqual(tentativas, [true, true, false]);
});
