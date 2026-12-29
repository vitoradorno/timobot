import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { Convite, Espaco } from "../compartilhado/contas.ts";
import type { InicioDaTela } from "../servidor/central/central.ts";
import { Passes, VALIDADE_DO_PASSE_MS } from "../servidor/central/passe.ts";
import { enderecoDoItem, lerEndereco } from "../servidor/config.ts";
import type { EspacoLigado } from "../servidor/espaco.ts";
import { type InstanciaServidor, iniciarServidor } from "../servidor/index.ts";
import { DONA, Navegador, ouvir, pedidoCru, SEM_ENFEITE, type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";

describe("cada espaço no seu canto", () => {
  let pasta: string;
  let srv: ServidorDeTeste;
  let dona: Navegador;
  let visita: Navegador;
  let time: Espaco;
  let doTime: EspacoLigado;

  before(async () => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-portas-"));
    srv = await subirServidor({ pastaDados: pasta });
    dona = srv.dona;
    time = (await dona.pedir<Espaco>("/api/espacos", { nome: "Reforma da loja" })).corpo;
    doTime = await srv.servidor.espaco(time.id);
    // A visita tem conta nesta instalação, mas não participa de nenhum dos dois espaços da dona.
    const { corpo: outro } = await dona.pedir<Espaco>("/api/espacos", { nome: "Sala de espera" });
    const { corpo: convite } = await dona.pedir<Convite>(`/api/espacos/${outro.id}/convites`, {});
    visita = new Navegador(srv.raiz);
    const chegou = await visita.pedir(`/api/convites/${convite.endereco!.split("/convite/")[1]}/aceitar`, {
      nome: "Visita Curiosa", email: "visita@exemplo.com.br", senha: "olhando pela janela",
    });
    assert.equal(chegou.status, 200);
  });
  after(async () => {
    await srv.fechar();
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  it("quem é de fora não lê nada: API, anexo, arquivo, tempo real nem a central", async () => {
    const base = `/e/${time.id}`;
    const bot = doTime.repoBots.buscarPrincipal()!;
    const anexo = (await (await dona.fetch(`${base}/api/anexos`, { method: "POST", headers: { "X-Nome": "orcamento.txt", "Content-Type": "text/plain" }, body: "R$ 12.480" })).json()) as { url: string };
    assert.ok(anexo.url.startsWith(`${base}/anexos/`));
    assert.equal(await (await dona.fetch(anexo.url)).text(), "R$ 12.480");
    const pagina = doTime.biblioteca.criarPagina({ botId: bot.id, nome: "Obra", html: "<h1>Planta</h1>" });

    for (const quem of [visita, new Navegador(srv.raiz)]) {
      const esperado = quem === visita ? 404 : 401;
      for (const caminho of [`${base}/api/estado`, `${base}/api/conversas/${bot.id}/mensagens`, `${base}/api/biblioteca`, anexo.url, `${base}/arquivos/${pagina.id}/`]) {
        assert.equal((await quem.fetch(caminho)).status, esperado, caminho);
      }
      assert.equal((await quem.pedir(`${base}/api/conversas/${bot.id}/mensagens`, { texto: "oi" })).status, esperado);
      assert.equal((await quem.pedir(`/api/espacos/${time.id}/pessoas`)).status, esperado);
      assert.equal(await ouvir(quem.aoVivo(`${base}/ws`)).fim, esperado);
    }
    // O id certo de um espaço, pedido pelo endereço de outro em que a pessoa está.
    assert.equal((await dona.fetch(`${srv.config.base}/arquivos/${pagina.id}/`)).status, 404);
    assert.equal((await dona.fetch(`/e/e_000000000000/api/estado`)).status, 404);
  });

  it("o passe abre a página sem cookie, só aquele item, daquele espaço, e vence", async () => {
    const { passes } = srv.servidor.central;
    const bot = doTime.repoBots.buscarPrincipal()!;
    const [obra, folha] = ["Obra", "Folha de pagamento"].map((nome) => doTime.biblioteca.criarPagina({ botId: bot.id, nome, html: `<h1>${nome}</h1>` }));
    const abrir = async (passe: string, item: string, espaco = time.id) => (await fetch(`${srv.raiz}/e/${espaco}/arquivos/${passe}/${item}/`)).status;

    const endereco = enderecoDoItem(doTime.config, obra.id);
    const aberta = await fetch(`${srv.raiz}${endereco}`, { headers: { "Sec-Fetch-Dest": "iframe" } });
    assert.equal(aberta.status, 200);
    assert.match(await aberta.text(), /<h1>Obra/);
    assert.equal(endereco, enderecoDoItem(doTime.config, obra.id), "o endereço não muda a cada leitura");

    const passe = passes.criar(time.id, obra.id);
    assert.equal(await abrir(passe, obra.id), 200);
    assert.equal(await abrir(passe, folha.id), 401);
    assert.equal(await abrir(passe, obra.id, srv.id), 401);
    assert.equal(await abrir(`${passe.slice(0, -1)}${passe.endsWith("A") ? "E" : "A"}`, obra.id), 401, "assinatura mexida não abre");
    assert.equal(await abrir(passes.criar(time.id, obra.id, Date.now() - 13 * 60 * 60 * 1000), obra.id), 401);
    const [prazo, assinatura] = passe.split(".");
    assert.equal(await abrir(`${(Number.parseInt(prazo, 36) + 1).toString(36)}.${assinatura}`, obra.id), 401, "esticar o prazo estraga a assinatura");
    assert.equal((await fetch(`${srv.raiz}/e/${time.id}/arquivos/${passe}/${obra.id}/`, { method: "DELETE" })).status, 401);
    assert.equal((await fetch(`${srv.raiz}/e/${time.id}/arquivos/${passe}/../../api/estado`)).status, 401);
    assert.equal((await dona.fetch(`/e/${time.id}/arquivos/${obra.id}/`)).status, 200, "com cookie, a forma antiga ainda abre");
  });

  it("o passe vale no máximo doze horas", () => {
    const passes = new Passes(crypto.randomBytes(32));
    const agora = Date.parse("2026-12-27T15:59:59.000Z");
    const passe = passes.criar("e_a", "it_1", agora);
    assert.equal(passes.confere(passe, "e_a", "it_1", agora + VALIDADE_DO_PASSE_MS - 60 * 60 * 1000), true);
    assert.equal(passes.confere(passe, "e_a", "it_1", agora + VALIDADE_DO_PASSE_MS), false);
    assert.equal(new Passes(crypto.randomBytes(32)).confere(passe, "e_a", "it_1", agora), false);
  });

  it("outro site não manda nem lê, na central e no espaço", async () => {
    const cabecalhos = { Cookie: dona.cookie!, "Content-Type": "application/json" };
    const estranho = { ...cabecalhos, Origin: "https://promo-imperdivel.example" };
    const estado = (caminho: string, opcoes: Parameters<typeof pedidoCru>[2]) => pedidoCru(srv.porta, caminho, opcoes).then((r) => r.status);
    assert.equal(await estado("/api/espacos", { metodo: "POST", cabecalhos: estranho, corpo: { nome: "Invasão" } }), 403);
    assert.equal(await estado("/api/sair", { metodo: "POST", cabecalhos: estranho }), 403);
    assert.equal(await estado(`/api/espacos/${time.id}`, { metodo: "DELETE", cabecalhos: { ...cabecalhos, Origin: "null" }, corpo: { nome: time.nome } }), 403);
    for (const caminho of ["/api/inicio", `/e/${time.id}/api/estado`]) {
      assert.equal(await estado(caminho, { cabecalhos: { ...cabecalhos, "Sec-Fetch-Site": "same-site" } }), 403, "outra porta do localhost também é outro site");
      assert.equal(await estado(caminho, { cabecalhos: { ...cabecalhos, "Sec-Fetch-Site": "same-origin" } }), 200);
      assert.equal(await estado(caminho, { cabecalhos: { ...cabecalhos, Host: "timobot.example" } }), 403);
    }
    const volta = (destino: string) =>
      pedidoCru(srv.porta, `/e/${time.id}/api/conectores/retorno?state=inventado&code=x`, {
        cabecalhos: { Cookie: dona.cookie!, "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": destino },
      });
    assert.match(String((await volta("document")).cabecalhos["content-type"]), /text\/html/, "o login de um aplicativo volta de outro site");
    assert.equal((await volta("iframe")).status, 403);
    assert.equal(await ouvir(dona.aoVivo(`/e/${time.id}/ws`, { Origin: "https://promo-imperdivel.example" })).fim, 403);
  });

  it("as ferramentas dos bots respondem só no endereço do espaço, com o código certo", async () => {
    const bot = doTime.repoBots.buscarPrincipal()!;
    const ctx = doTime.mcp.registrar({
      rodadaId: "r_x", botId: bot.id, conversaId: bot.id, principal: true, profundidade: 0,
      pastaBot: path.join(doTime.config.pastaBots, bot.id), sinal: new AbortController().signal, falarComBot: async () => "",
    });
    const chamar = (caminho: string, cabecalhos: Record<string, string> = {}) =>
      pedidoCru(srv.porta, caminho, { metodo: "POST", cabecalhos: { "Content-Type": "application/json", ...cabecalhos }, corpo: { jsonrpc: "2.0", id: 1, method: "ping" } }).then((r) => r.status);
    assert.equal(await chamar(`/e/${time.id}/mcp/${ctx.codigo}`), 200);
    assert.equal(await chamar(`${srv.config.base}/mcp/${ctx.codigo}`), 404, "código de um espaço não abre outro");
    assert.equal(await chamar(`/e/${time.id}/mcp/inventado`), 404);
    assert.equal(await chamar(`/e/${time.id}/mcp/${ctx.codigo}`, { "X-Forwarded-For": "203.0.113.9" }), 403, "nada disso atravessa o proxy");
  });

  it("liga sozinho na partida só o espaço que tem rotina", async () => {
    const bot = doTime.repoBots.buscarPrincipal()!;
    doTime.repoConhecimento.criarRotina({ botId: bot.id, nome: "Medir a obra", instrucoes: "Medir", cron: "0 9 * * 1", fuso: "America/Sao_Paulo", quando: "Toda segunda às 9:00" });
    await srv.fechar();
    srv = await subirServidor({ pastaDados: pasta });
    dona = srv.dona;
    const ligados = srv.servidor.central.espacos.listar().filter((e) => srv.servidor.central.ligados.agora(e.id)).map((e) => e.nome);
    assert.deepEqual(ligados.sort(), ["Pessoal", "Reforma da loja"], "o pessoal ligou porque a dona entrou");
    doTime = await srv.servidor.espaco(time.id);
  });
});

describe("aberto para fora", () => {
  let pasta: string;
  let srv: InstanciaServidor;
  const publico = { Host: "bots.exemplo.com.br", Origin: "https://bots.exemplo.com.br", "Content-Type": "application/json" };
  const mandar = (caminho: string, corpo: unknown, cabecalhos: Record<string, string> = {}) =>
    pedidoCru(srv.porta, caminho, { metodo: "POST", cabecalhos: { ...publico, ...cabecalhos }, corpo });

  before(async () => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-fora-"));
    srv = await iniciarServidor({ ...SEM_ENFEITE, pastaDados: pasta, endereco: "https://bots.exemplo.com.br" });
  });
  after(async () => {
    await srv.fechar();
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  it("a primeira conta pede o código do terminal, com limite de tentativas", async () => {
    const inicio = JSON.parse((await pedidoCru(srv.porta, "/api/inicio", { cabecalhos: publico })).texto) as InicioDaTela;
    assert.deepEqual([inicio.configurado, inicio.precisaCodigo], [false, true]);
    const { codigoInicial } = srv.central;
    assert.match(codigoInicial ?? "", /^[2-9A-Z]{5}-[2-9A-Z]{5}$/);

    const doChute = { "X-Forwarded-For": "198.51.100.7" };
    for (let i = 0; i < 5; i++) assert.equal((await mandar("/api/configurar", { ...DONA, codigo: "AAAAA-AAAAA" }, doChute)).status, 403);
    assert.equal((await mandar("/api/configurar", { ...DONA, codigo: codigoInicial }, doChute)).status, 429);

    const certo = await mandar("/api/configurar", { ...DONA, codigo: codigoInicial?.toLowerCase().replace("-", " ") }, { "X-Forwarded-For": "203.0.113.4" });
    assert.equal(certo.status, 200);
    assert.match(certo.cabecalhos["set-cookie"]?.[0] ?? "", /; Secure/);
    assert.equal(certo.texto.includes(codigoInicial!), false);
  });

  it("convite sai com o endereço de fora, e o endereço local continua servindo sem Secure", async () => {
    const local = new Navegador(srv.url);
    const { corpo } = await local.pedir<InicioDaTela>("/api/entrar", { email: DONA.email, senha: DONA.senha });
    assert.equal(corpo.conta?.email, DONA.email);
    const { corpo: time } = await local.pedir<Espaco>("/api/espacos", { nome: "Filial" });
    const { corpo: convite } = await local.pedir<Convite>(`/api/espacos/${time.id}/convites`, {});
    assert.ok(convite.endereco?.startsWith("https://bots.exemplo.com.br/convite/"));
    assert.equal((await pedidoCru(srv.porta, "/api/inicio", { cabecalhos: { Host: "outro.exemplo.com.br" } })).status, 403);
    assert.equal((await pedidoCru(srv.porta, `/e/${time.id}/mcp/abc`, { metodo: "POST", cabecalhos: publico })).status, 403, "ferramenta de bot nunca pelo endereço público");
  });

  it("do proxy, só vale o último endereço da lista; o que a pessoa escreve antes não engana o limite", async () => {
    const errar = (de: string, n: number) => mandar("/api/entrar", { email: `chute${n}@exemplo.com.br`, senha: "qualquer coisa" }, { "X-Forwarded-For": de });
    const estados: number[] = [];
    for (let n = 0; n < 21; n++) estados.push((await errar(`10.9.8.${n}, 198.51.100.77`, n)).status);
    assert.deepEqual([estados[19], estados[20]], [401, 429]);
    assert.equal((await errar("198.51.100.77, 192.0.2.10", 99)).status, 401, "outra pessoa não paga por isso");
  });

  it("a dona entra do aparelho dela enquanto outro endereço erra a senha", async () => {
    const entrar = (senha: string, de: string) => mandar("/api/entrar", { email: DONA.email, senha }, { "X-Forwarded-For": de });
    for (let i = 0; i < 5; i++) assert.equal((await entrar("chute errado", `2001:db8:5:6::${i}`)).status, 401);
    assert.equal((await entrar(DONA.senha, "2001:db8:5:6:a:b:c:d")).status, 429, "a mesma casa, com outro final");
    assert.equal((await entrar(DONA.senha, "203.0.113.90")).status, 200);
  });

  it("só aceita endereço que funciona como começo de link", () => {
    assert.equal(lerEndereco("https://bots.acme.com.br/"), "https://bots.acme.com.br");
    assert.equal(lerEndereco("  "), null);
    for (const ruim of ["bots.acme.com.br", "https://acme.com.br/bots", "ftp://acme.com.br"]) assert.throws(() => lerEndereco(ruim), /TIMOBOT_ENDERECO/);
  });
});

describe("fechado, quem mente sobre o endereço não ganha nada", () => {
  it("X-Forwarded-For é ignorado sem TIMOBOT_ENDERECO", async () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-xff-"));
    const srv = await subirServidor({ pastaDados: pasta });
    try {
      const estados: number[] = [];
      for (let n = 0; n < 21; n++) {
        const { status } = await pedidoCru(srv.porta, "/api/entrar", {
          metodo: "POST",
          cabecalhos: { "Content-Type": "application/json", "X-Forwarded-For": `203.0.113.${n}` },
          corpo: { email: `chute${n}@exemplo.com.br`, senha: "qualquer coisa" },
        });
        estados.push(status);
      }
      assert.deepEqual([estados[19], estados[20]], [401, 429]);
    } finally {
      await srv.fechar();
      fs.rmSync(pasta, { recursive: true, force: true });
    }
  });
});
