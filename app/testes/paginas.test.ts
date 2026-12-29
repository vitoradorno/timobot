import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it, test } from "node:test";
import vm from "node:vm";
import type { ItemBiblioteca } from "../compartilhado/tipos.ts";
import { conferirPagina, formatarAvisosConferencia } from "../servidor/paginas/conferir.ts";
import { MAX_BYTES_PAGINA, MAX_BYTES_VALOR, MAX_CHAVES_PAGINA } from "../servidor/paginas/dados.ts";
import { GUIA_KIT_PAGINA } from "../servidor/paginas/guia.ts";
import { injetarKit } from "../servidor/paginas/injetar.ts";
import { arquivarVersaoAtual, lerHtmlVersaoPagina, listarVersoesPagina, MAX_VERSOES_PAGINA, type VersaoPagina } from "../servidor/paginas/versoes.ts";
import { Navegador, ouvir, type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";

function parsearSse(texto: string): { result?: { content?: Array<{ text: string }>; isError?: boolean } } {
  for (const linha of texto.split(/\r?\n/)) {
    if (linha.startsWith("data:")) {
      return JSON.parse(linha.slice(5).trim()) as { result?: { content?: Array<{ text: string }>; isError?: boolean } };
    }
  }
  throw new Error(`Resposta SSE sem data: ${texto}`);
}

describe("paginas: kit, dados, limites, versoes, passe, MCP e conferencia", () => {
  let tmpDir: string;
  let srv: ServidorDeTeste;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-paginas-"));
    srv = await subirServidor({ pastaDados: tmpDir });
  });

  after(async () => {
    await srv.fechar();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("guia do kit cabe no orçamento e documenta os 6 gráficos e 3 exemplos", () => {
    assert.ok(GUIA_KIT_PAGINA.length < 9500, `guia grande demais: ${GUIA_KIT_PAGINA.length} chars`);
    for (const tipo of ["linha", "area", "barra", "barra-deitada", "rosca", "faisca"]) {
      assert.ok(GUIA_KIT_PAGINA.includes(tipo), `faltou gráfico ${tipo} no guia`);
    }
    assert.ok(GUIA_KIT_PAGINA.includes("EXEMPLO 1"));
    assert.ok(GUIA_KIT_PAGINA.includes("EXEMPLO 2"));
    assert.ok(GUIA_KIT_PAGINA.includes("EXEMPLO 3"));
  });

  it("injeta kit com Geist, ponte, gráficos e escapa </script> nos dados iniciais", () => {
    const html = injetarKit("<main class='pagina'><h1>Oi</h1></main>", {
      tema: "escuro",
      dadosIniciais: { perigoso: "</script><script>alert(1)</script>" },
    });
    assert.ok(html.includes('data-timobot-kit="1"'));
    assert.ok(html.includes('data-timobot-ponte="1"'));
    assert.ok(html.includes("Geist Variable"));
    assert.ok(html.includes("\\u003c/script\\u003e"));
    assert.ok(!html.includes("</script><script>alert(1)"));
  });

  it("usa passe assinado no endereço e isola itens sem cookie", async () => {
    const timo = srv.repoBots.buscarPrincipal()!;
    const pagA = srv.biblioteca.criarPagina({ botId: timo.id, nome: "Página A", html: "<main class='pagina'><h1>Alpha</h1></main>" });
    const pagB = srv.biblioteca.criarPagina({ botId: timo.id, nome: "Página B", html: "<main class='pagina'><h1>Beta</h1></main>" });

    // Endereço vem com passe assinado da central: abre sem cookie.
    // Sem Sec-Fetch-Dest: iframe recebe a casca isolada; dentro do quadro recebe a página com o kit.
    const semCookie = new Navegador(srv.raiz);
    const resCasca = await semCookie.fetch(pagA.url);
    assert.equal(resCasca.status, 200);
    const corpoCasca = await resCasca.text();
    assert.ok(corpoCasca.includes("<title>Página A</title>"));
    assert.ok(corpoCasca.includes('sandbox="allow-scripts allow-forms"'));
    assert.ok(corpoCasca.includes('src="?solta=1"'));
    const cspCasca = resCasca.headers.get("content-security-policy") ?? "";
    assert.ok(cspCasca.includes("frame-src 'self'"));

    const resA = await semCookie.fetch(pagA.url, { headers: { "Sec-Fetch-Dest": "iframe" } });
    assert.equal(resA.status, 200);
    const corpoA = await resA.text();
    assert.ok(corpoA.includes("Alpha"));
    assert.ok(corpoA.includes('data-timobot-kit="1"'));
    const csp = resA.headers.get("content-security-policy") ?? "";
    assert.ok(csp.includes("connect-src 'none'"));
    assert.ok(csp.includes("sandbox allow-scripts allow-forms"));
    assert.ok(!csp.includes("allow-popups"));
    assert.ok(!csp.includes("allow-same-origin"));

    // Sem HTTPS fora do localhost o navegador não diz que é um quadro: vale o endereço, e a página aberta sozinha volta para a casca.
    const semAviso = await (await semCookie.fetch(`${pagA.url}?tema=escuro&quadro=1`)).text();
    assert.ok(semAviso.includes("Alpha"));
    assert.match(semAviso, /^<!doctype html><script>if\(window\.top===window\)location\.replace\("\?tema=escuro"\)<\/script>/);
    assert.ok(!corpoA.includes("location.replace("), "com o aviso do navegador não precisa");
    const direta = await semCookie.fetch(`${pagA.url}?quadro=1`, { headers: { "Sec-Fetch-Dest": "document" } });
    assert.ok((await direta.text()).includes('src="?solta=1"'), "numa aba vem a casca mesmo pedindo o quadro");

    // Baixar traz a página, e não a casca.
    const baixada = await semCookie.fetch(`${pagA.url}?baixar=1`, { headers: { "Sec-Fetch-Dest": "document" } });
    assert.match(baixada.headers.get("content-disposition") ?? "", /^attachment; filename="Pagina A\.html"/);
    assert.ok((await baixada.text()).includes("Alpha"));

    // Desenho em SVG aberto numa aba não roda script.
    fs.writeFileSync(path.join(srv.biblioteca.pastaDoItem(pagA.id), "logo.svg"), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    const svg = await semCookie.fetch(`${pagA.url}logo.svg`);
    assert.match(svg.headers.get("content-security-policy") ?? "", /; sandbox$/);
    await svg.body?.cancel();

    // Passe de A não abre o item B sem cookie.
    const urlAdulterada = pagA.url.replace(pagA.id, pagB.id);
    const resAdulterada = await semCookie.fetch(urlAdulterada);
    assert.equal(resAdulterada.status, 401);
  });

  it("guarda dados, respeita limites (100 chaves, 256 KB, 5 MB) e avisa em tempo real", async () => {
    const timo = srv.repoBots.buscarPrincipal()!;
    const pag = srv.biblioteca.criarPagina({ botId: timo.id, nome: "Planilha viva", html: "<main class='pagina'><h1>Dados</h1></main>" });

    const ws = srv.dona.aoVivo(`${srv.config.base}/ws`);
    const escuta = ouvir(ws);
    await escuta.esperar("ola");

    // Guardar chave comum
    const putOk = await srv.dona.pedir(`${srv.config.base}/api/itens/${pag.id}/dados/meta`, { valor: { total: 42 } }, "PUT");
    assert.equal(putOk.status, 200);
    assert.deepEqual(putOk.corpo.valor, { total: 42 });

    // Avisa pelo WebSocket que o item atualizou e marca guardaDados = true
    const ev = await escuta.esperar("item", (e) => e.item.id === pag.id && e.item.guardaDados);
    assert.equal(ev.item.guardaDados, true);

    // Leitura individual e completa
    const getUm = await srv.dona.pedir(`${srv.config.base}/api/itens/${pag.id}/dados/meta`);
    assert.equal(getUm.status, 200);
    assert.deepEqual(getUm.corpo.valor, { total: 42 });

    // Rejeita chave inválida / prototype pollution
    const putRuim = await srv.dona.pedir(`${srv.config.base}/api/itens/${pag.id}/dados/__proto__`, { valor: 1 }, "PUT");
    assert.equal(putRuim.status, 400);

    // Rejeita valor acima de 256 KB
    const grande = "x".repeat(MAX_BYTES_VALOR + 100);
    const putGrande = await srv.dona.pedir(`${srv.config.base}/api/itens/${pag.id}/dados/grande`, { valor: grande }, "PUT");
    assert.equal(putGrande.status, 413);

    // Limite de 100 chaves (já tem "meta", adiciona mais 99 -> 100 ok; 101 -> 413)
    for (let i = 1; i < MAX_CHAVES_PAGINA; i++) {
      const r = await srv.dona.pedir(`${srv.config.base}/api/itens/${pag.id}/dados/k_${i}`, { valor: i }, "PUT");
      assert.equal(r.status, 200, `falhou na chave ${i}`);
    }
    const chave101 = await srv.dona.pedir(`${srv.config.base}/api/itens/${pag.id}/dados/k_estouro`, { valor: 1 }, "PUT");
    assert.equal(chave101.status, 413);

    // Atualizar chave já existente quando está em 100 continua funcionando
    const atualizaExistente = await srv.dona.pedir(`${srv.config.base}/api/itens/${pag.id}/dados/meta`, { valor: { total: 99 } }, "PUT");
    assert.equal(atualizaExistente.status, 200);

    // Remover chave libera vaga
    const delRes = await srv.dona.pedir(`${srv.config.base}/api/itens/${pag.id}/dados/k_1`, undefined, "DELETE");
    assert.equal(delRes.status, 200);

    // Limite de 5 MB por página (em outra página limpa)
    const pagPesada = srv.biblioteca.criarPagina({ botId: timo.id, nome: "Pesada", html: "<main><h1>Pesada</h1></main>" });
    const bloco240k = "a".repeat(240 * 1024);
    const qtd = Math.floor(MAX_BYTES_PAGINA / (240 * 1024));
    for (let i = 0; i < qtd; i++) {
      const r = await srv.dona.pedir(`${srv.config.base}/api/itens/${pagPesada.id}/dados/b_${i}`, { valor: bloco240k }, "PUT");
      assert.equal(r.status, 200, `bloco ${i} falhou`);
    }
    const estouro5mb = await srv.dona.pedir(`${srv.config.base}/api/itens/${pagPesada.id}/dados/b_extra`, { valor: bloco240k }, "PUT");
    assert.equal(estouro5mb.status, 413);

    ws.close();
  });

  it("guarda até 20 versões anteriores, permite visualizar e restaurar", async () => {
    const timo = srv.repoBots.buscarPrincipal()!;
    const pag = srv.biblioteca.criarPagina({ botId: timo.id, nome: "Evolução", html: "<main><h1>Inicial</h1></main>" });

    // Faz 22 atualizações: deve reter apenas as 20 mais recentes (v3..v22)
    for (let i = 1; i <= 22; i++) {
      srv.biblioteca.atualizarPagina(pag.id, { html: `<main><h1>Edição ${i}</h1></main>` });
    }

    const resLista = await srv.dona.pedir<VersaoPagina[]>(`${srv.config.base}/api/itens/${pag.id}/versoes`);
    assert.equal(resLista.status, 200);
    assert.equal(resLista.corpo.length, MAX_VERSOES_PAGINA);
    const maisRecente = resLista.corpo[0];
    const maisAntiga = resLista.corpo[resLista.corpo.length - 1];
    assert.equal(maisRecente.numero, 22);
    assert.equal(maisAntiga.numero, 3);

    // Ver versão anterior pelo endereço com ?versao=N
    const resVerCasca = await srv.fetch(`${pag.url}?versao=20`);
    assert.equal(resVerCasca.status, 200);
    assert.ok((await resVerCasca.text()).includes('src="?versao=20&amp;solta=1"'));
    const resVer = await srv.fetch(`${pag.url}?versao=20`, { headers: { "Sec-Fetch-Dest": "iframe" } });
    assert.equal(resVer.status, 200);
    const htmlVer = await resVer.text();
    assert.ok(htmlVer.includes("Edição 19"), "versão 20 arquivou o HTML antes da edição 20 (Edição 19)");

    // Restaurar versão 20 ("voltar para esta")
    const resRest = await srv.dona.pedir<{ item: ItemBiblioteca; versoes: VersaoPagina[] }>(
      `${srv.config.base}/api/itens/${pag.id}/versoes/20/restaurar`,
      {},
      "POST",
    );
    assert.equal(resRest.status, 200);
    const resAtual = await srv.fetch(pag.url, { headers: { "Sec-Fetch-Dest": "iframe" } });
    assert.ok((await resAtual.text()).includes("Edição 19"));
  });

  it("MCP pagina_dados lê e altera dados da página do bot e bloqueia página de outro bot", async () => {
    const timo = srv.repoBots.buscarPrincipal()!;
    const outroBot = srv.repoBots.criar({
      nome: "Lia Contabilidade",
      forma: "gota",
      cor: "verde",
      motor: "simulado",
    });
    const pagTimo = srv.biblioteca.criarPagina({ botId: timo.id, nome: "Lista da Semana", html: "<main><h1>Lista</h1></main>" });
    const pagLia = srv.biblioteca.criarPagina({ botId: outroBot.id, nome: "Segredo da Lia", html: "<main><h1>Lia</h1></main>" });
    srv.biblioteca.guardarDado(pagLia.id, "cofre", "nao-ler", outroBot.id);

    const ac = new AbortController();
    const ctx = srv.mcp.registrar({
      rodadaId: "r_pag",
      botId: timo.id,
      conversaId: timo.id,
      principal: true,
      profundidade: 0,
      pastaBot: path.join(srv.config.pastaBots, timo.id),
      sinal: ac.signal,
      falarComBot: async () => "",
    });

    const chamar = async (name: string, argumentsObj: Record<string, unknown>) => {
      const res = await srv.fetch(`${srv.url}/mcp/${ctx.codigo}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: Math.random(), method: "tools/call", params: { name, arguments: argumentsObj } }),
      });
      return parsearSse(await res.text());
    };

    // Bot guarda por nome da página
    const rGuardar = await chamar("pagina_dados", {
      pagina: "Lista da Semana",
      acao: "guardar",
      chave: "item_3",
      valor: { feito: true, soma: 150 },
    });
    assert.ok(!rGuardar.result?.isError);

    // Bot lê por id
    const rLer = await chamar("pagina_dados", { pagina: pagTimo.id, acao: "ler", chave: "item_3" });
    assert.ok(rLer.result?.content?.[0].text.includes('"soma":150'));

    // Bot tenta ler página de outro bot -> recusado
    const rOutro = await chamar("pagina_dados", { pagina: pagLia.id, acao: "listar" });
    assert.equal(rOutro.result?.isError, true);

    srv.mcp.revogar(ctx.codigo);
  });

  it("conferirPagina detecta erro de console, rolagem horizontal e texto cortado em 390 e salva miniatura", async () => {
    const pastaOk = path.join(tmpDir, "conf-ok");
    const htmlBom = injetarKit(`<main class="pagina">
      <header class="topo"><div class="topo-texto"><h1>Painel limpo</h1><p class="sub">Sem erros</p></div></header>
      <section class="grade-2"><div class="numero"><span class="rotulo">Total</span><strong class="valor">R$ 12.400</strong></div></section>
    </main>`);
    const resBom = await conferirPagina({ htmlFinal: htmlBom, pastaItem: pastaOk, gerarMiniatura: true });
    assert.equal(resBom.conferida, true);
    assert.deepEqual(formatarAvisosConferencia(resBom), []);
    assert.equal(resBom.miniaturaSalva, true);
    assert.ok(fs.existsSync(path.join(pastaOk, "miniatura.png")));

    const htmlRuim = injetarKit(`<main class="pagina">
      <div style="width:650px;background:#ccc">Elemento largo demais que quebra 390</div>
      <div style="width:50px;overflow:hidden;white-space:nowrap">Texto muito longo cortado sem reticencias aqui</div>
      <script>throw new Error("falha proposital de teste");</script>
    </main>`);
    const resRuim = await conferirPagina({ htmlFinal: htmlRuim, gerarMiniatura: false });
    assert.equal(resRuim.conferida, true);
    assert.ok(resRuim.errosConsole.some((e) => e.includes("falha proposital")));
    assert.equal(resRuim.rolagemHorizontal390, true);
    assert.ok(resRuim.textosCortados.length > 0);
  });
});

test("índice de versões cortado não faz o histórico ser escrito por cima", (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-versoes-"));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  const salvar = (html: string) => {
    fs.writeFileSync(path.join(pasta, "index.html"), html);
    arquivarVersaoAtual(pasta, { nome: "Página", descricao: "", arquivo: "index.html", atualizadoEm: new Date().toISOString() });
  };
  salvar("um");
  salvar("dois");
  fs.truncateSync(path.join(pasta, "versoes", "indice.json"), 4);
  salvar("três");
  assert.deepEqual(listarVersoesPagina(pasta).map((v) => v.numero), [3, 2, 1]);
  assert.equal(lerHtmlVersaoPagina(pasta, 1)?.html, "um");
});

test("o que o app recusa não fica como salvo na página, sem desfazer uma mudança mais nova", async () => {
  const kit = fs.readFileSync(path.join(import.meta.dirname, "..", "servidor", "paginas", "kit", "ponte.js"), "utf8");
  const ouvintes: Record<string, (ev: unknown) => void> = {};
  const respostas: Array<(erro?: string) => void> = [];
  const pai = {
    postMessage(m: { idReq?: string }) {
      if (m.idReq) respostas.push((erro) => ouvintes.message({ source: pai, data: { tipo: "timobot:resposta", idReq: m.idReq, erro } }));
    },
  };
  const window = {
    __TIMOBOT_INICIAL__: { dados: { nota: "original" } },
    addEventListener: (tipo: string, fn: (ev: unknown) => void) => { ouvintes[tipo] = fn; },
    parent: pai,
  } as Record<string, unknown>;
  vm.runInNewContext(kit, { window, setTimeout, clearTimeout });
  const dados = (window.timobot as { dados: Record<"ler" | "guardar" | "remover", (...a: unknown[]) => Promise<unknown>> }).dados;

  const recusada = dados.guardar("nota", "rascunho");
  assert.equal(await dados.ler("nota"), "rascunho");
  respostas[0]("Sem espaço");
  await assert.rejects(recusada, /Sem espaço/);
  assert.equal(await dados.ler("nota"), "original");

  const antiga = dados.remover("nota");
  const nova = dados.guardar("nota", "nova");
  respostas[1]("Sem espaço");
  await assert.rejects(antiga);
  respostas[2]();
  await nova;
  assert.equal(await dados.ler("nota"), "nova");
});
