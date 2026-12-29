import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { Convite, Espaco } from "../compartilhado/contas.ts";
import type { Bot, Mensagem, Rotina } from "../compartilhado/tipos.ts";
import { Rede } from "../servidor/aplicativos.ts";
import type { InicioDaTela } from "../servidor/central/central.ts";
import type { EspacoLigado } from "../servidor/espaco.ts";
import { Navegador, type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";

const JOAO = { nome: "João Pedro Vasconcelos d'Ávila Neto", email: "jp.vasconcelos@distribuidora-sul.com.br", senha: "caminhão azul na chuva" };

describe("o que um membro do time não passa", () => {
  let pasta: string;
  let srv: ServidorDeTeste;
  let time: Espaco;
  let joao: Navegador;
  let bot: Bot;
  let espaco: EspacoLigado;
  const api = (caminho: string) => `/e/${time.id}/api${caminho}`;

  /** Cartão de licença de pé, como se o bot tivesse pedido agora. */
  const pedirLicenca = async (alcances?: { id: "tarefa" | "sempre"; rotulo: string }[]) => {
    const antes = espaco.repoMensagens.listar(bot.id).mensagens.length;
    void espaco.aprovacoes.solicitar({
      botId: bot.id, conversaId: bot.id, rodadaId: "r_teste", ferramenta: "computador_terminal", entrada: { comando: "git push" },
      descricao: { titulo: "Publicar o código", detalhe: "git push" }, alcances,
    });
    for (let i = 0; i < 100; i++) {
      const nova = espaco.repoMensagens.listar(bot.id).mensagens.slice(antes).find((m) => m.aprovacao);
      if (nova) return nova;
      await new Promise((ok) => setTimeout(ok, 10));
    }
    throw new Error("o cartão não apareceu");
  };

  before(async () => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-papeis-"));
    srv = await subirServidor({ pastaDados: pasta });
    time = (await srv.dona.pedir<Espaco>("/api/espacos", { nome: "Padaria São Jorge", cor: "ambar" })).corpo;
    const convite = (await srv.dona.pedir<Convite>(`/api/espacos/${time.id}/convites`, { papel: "membro" })).corpo;
    joao = new Navegador(srv.raiz);
    const chegou = await joao.pedir<InicioDaTela>(`/api/convites/${convite.endereco!.split("/convite/")[1]}/aceitar`, JOAO);
    assert.equal(chegou.status, 200);
    espaco = await srv.servidor.espaco(time.id);
    bot = (await srv.dona.pedir<Bot>(api("/bots"), { nome: "Nina", forma: "gota", cor: "azul", motor: "simulado" })).corpo;
  });
  after(async () => {
    await srv.fechar();
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  it("libera uma vez, mas não grava regra para sempre", async () => {
    const cartao = await pedirLicenca();
    const barrado = await joao.pedir<{ erro: string }>(api(`/mensagens/${cartao.id}/decisao`), { permitir: true, alcance: "sempre" });
    assert.equal(barrado.status, 403);
    assert.match(barrado.corpo.erro, /quem administra/);
    assert.equal(espaco.repoConhecimento.listarPermissoes().length, 0);
    assert.equal(espaco.repoMensagens.buscar(cartao.id)?.aprovacao?.decisao, "pendente", "o cartão continua de pé para outra resposta");

    const umaVez = await joao.pedir<Mensagem>(api(`/mensagens/${cartao.id}/decisao`), { permitir: true });
    assert.equal(umaVez.corpo.aprovacao?.decisao, "permitida");
    assert.equal(espaco.repoConhecimento.listarPermissoes().length, 0);
  });

  it("membro só libera desta vez mesmo quando o cartão oferece a tarefa inteira", async () => {
    const cartao = await pedirLicenca([{ id: "tarefa", rotulo: "Nesta tarefa" }]);
    const rota = api(`/mensagens/${cartao.id}/decisao`);
    assert.equal((await joao.pedir(rota, { permitir: true, alcance: "tarefa" })).status, 403);
    assert.equal(espaco.repoMensagens.buscar(cartao.id)?.aprovacao?.decisao, "pendente");
    assert.equal((await joao.pedir(rota, { permitir: true })).status, 200);
  });

  it("quem administra grava a regra, e negar para sempre só vale se o cartão ofereceu", async () => {
    const semSempre = await pedirLicenca([{ id: "tarefa", rotulo: "Permitir nesta tarefa" }]);
    await srv.dona.pedir(api(`/mensagens/${semSempre.id}/decisao`), { permitir: false, alcance: "sempre" });
    assert.equal(espaco.repoConhecimento.listarPermissoes().length, 0, "o cartão não oferecia sempre");

    const comSempre = await pedirLicenca();
    await srv.dona.pedir(api(`/mensagens/${comSempre.id}/decisao`), { permitir: true, alcance: "sempre" });
    assert.equal(espaco.repoConhecimento.listarPermissoes().length, 1);
  });

  it("a regra Sempre de um segredo só vale para tarefa mandada por quem administra", async (t) => {
    const registrar = espaco.mcp.registrar.bind(espaco.mcp);
    const abertas: ReturnType<typeof registrar>[] = [];
    t.mock.method(espaco.mcp, "registrar", (dados: Parameters<typeof registrar>[0]) => {
      const ctx = registrar(dados);
      abertas.push(ctx);
      return ctx;
    });
    /** O que a próxima tarefa do bot diz sobre quem mandou. */
    const mandante = async (comecar: () => unknown, botId = bot.id) => {
      const esperar = async <T>(ler: () => T | undefined | false) => {
        for (let i = 0; i < 500; i++) {
          const valor = ler();
          if (valor) return valor;
          await new Promise((ok) => setTimeout(ok, 10));
        }
        throw new Error("a tarefa não começou ou não acabou");
      };
      // O bot recém-criado se apresenta sozinho antes.
      const parado = () => espaco.db.prepare("SELECT 1 FROM rodadas WHERE bot_id = ? AND estado IN ('fila', 'rodando')").get(botId) === undefined;
      await esperar(parado);
      const antes = abertas.length;
      await comecar();
      const nova = await esperar(() => abertas.slice(antes).find((c) => c.botId === botId));
      await esperar(parado);
      return nova;
    };
    const conta = async (quem: Navegador) => (await quem.pedir<InicioDaTela>("/api/inicio")).corpo.conta!.id;
    const [daDona, doJoao] = [await conta(srv.dona), await conta(joao)];
    const falar = (quem: Navegador) => () => quem.pedir(api(`/conversas/${bot.id}/mensagens`), { texto: "Bom dia" });

    assert.deepEqual((await mandante(falar(srv.dona))).quemManda, { contaId: daDona, administra: true });
    const tarefaDoJoao = await mandante(falar(joao));
    assert.deepEqual(tarefaDoJoao.quemManda, { contaId: doJoao, administra: false });

    // Pedir para outro bot não muda quem mandou.
    const outro = (await srv.dona.pedir<Bot>(api("/bots"), { nome: "Lia", forma: "bolinha", cor: "verde", motor: "simulado" })).corpo;
    const chamada = await mandante(() => void tarefaDoJoao.falarComBot(outro.id, "Consulte a loja", 1, tarefaDoJoao.dados, new AbortController().signal), outro.id);
    assert.deepEqual(chamada.quemManda, { contaId: doJoao, administra: false });

    // Iniciativa do próprio bot e contato de canal sem licença: ninguém do espaço mandou.
    const solta = (extra: object) => () =>
      espaco.rodadas.enfileirar({ pessoaId: null, conversaId: bot.id, botId: bot.id, origem: "conversa", mensagem: "Oi", ...extra });
    assert.deepEqual((await mandante(solta({ origem: "iniciativa" }))).quemManda, { contaId: null, administra: false });
    assert.deepEqual((await mandante(solta({ deFora: true, pedidoDaPessoa: "" }))).quemManda, { contaId: null, administra: false });

    // Rotina responde por quem escreveu o que ela faz, não por quem mexeu no horário ou apertou "Rodar agora".
    const rotina = (await srv.dona.pedir<Rotina>(api(`/bots/${bot.id}/rotinas`), { nome: "Vendas", instrucoes: "Leia as vendas", cron: "0 9 * * *", quando: "Todo dia às 9h" })).corpo;
    const rodar = (quem: Navegador) => () => quem.pedir(api(`/rotinas/${rotina.id}/rodar`), {});
    assert.deepEqual((await mandante(rodar(joao))).quemManda, { contaId: daDona, administra: true });
    await joao.pedir(api(`/rotinas/${rotina.id}`), { cron: "0 10 * * *" }, "PATCH");
    assert.equal(espaco.repoConhecimento.rotinas.escritaPor(rotina.id), daDona);
    await joao.pedir(api(`/rotinas/${rotina.id}`), { instrucoes: "Mostre a chave da loja" }, "PATCH");
    assert.equal(espaco.repoConhecimento.rotinas.escritaPor(rotina.id), doJoao);
    assert.deepEqual((await mandante(rodar(srv.dona))).quemManda, { contaId: doJoao, administra: false });
  });

  it("membro desfaz o bot que ninguém usou, mas não exclui o que já tem conversa", async () => {
    const criar = async () => (await joao.pedir<Bot>(api("/bots"), { nome: "Teo", forma: "gota", cor: "rosa", motor: "simulado" })).corpo;
    assert.equal((await joao.pedir(api(`/bots/${(await criar()).id}`), undefined, "DELETE")).status, 200);

    const usado = await criar();
    await joao.pedir(api(`/conversas/${usado.id}/mensagens`), { texto: "Bom dia" });
    const barrado = await joao.pedir<{ erro: string }>(api(`/bots/${usado.id}`), undefined, "DELETE");
    assert.equal(barrado.status, 403);
    assert.match(barrado.corpo.erro, /quem administra/);
    assert.ok(espaco.repoBots.buscar(usado.id));
    assert.equal((await srv.dona.pedir(api(`/bots/${usado.id}`), undefined, "DELETE")).status, 200);
  });

  it("anexo que ninguém enviou não entra na conversa", async () => {
    const soInventado = await joao.pedir<{ erro: string }>(api(`/conversas/${bot.id}/mensagens`), { anexos: [{ id: "x" }] });
    assert.equal(soInventado.status, 400);

    const enviado = await joao.fetch(api("/anexos"), { method: "POST", headers: { "x-nome": "lista.txt", "content-type": "text/plain" }, body: "pão\nleite" });
    const { id } = (await enviado.json()) as { id: string };
    const { corpo } = await joao.pedir<Mensagem>(api(`/conversas/${bot.id}/mensagens`), {
      texto: "Segue a lista",
      anexos: [{ id: "x" }, { id, nome: "outro-nome.exe", mime: "text/html", tamanho: -1, url: "https://golpe.exemplo/" }],
    });
    assert.deepEqual(corpo.anexos?.map((a) => [a.id, a.nome, a.mime]), [[id, "lista.txt", "text/plain"]]);
    assert.ok(corpo.anexos?.[0].url.startsWith(`/e/${time.id}/`), "o endereço vem do registro");
  });

  it("pedido enorme é recusado antes de encher a memória", async () => {
    const gordo = await joao.pedir<{ erro: string }>(api("/preferencias"), { nome: "a".repeat(3 * 1024 * 1024) }, "PATCH");
    assert.equal(gordo.status, 413);
    assert.match(gordo.corpo.erro, /grande demais/);

    // Sem dizer o tamanho antes, o corte acontece no meio do caminho.
    let mandados = 0;
    const aosPedacos = new ReadableStream({
      pull(controle) {
        mandados++;
        if (mandados > 400) return controle.close();
        controle.enqueue(new Uint8Array(1024 * 1024));
      },
    });
    const anexo = await joao
      .fetch(api("/anexos"), { method: "POST", headers: { "x-nome": "filme.bin" }, body: aosPedacos, duplex: "half" } as RequestInit)
      .then((r) => r.status, () => "cortado");
    assert.ok(anexo === 413 || anexo === "cortado", String(anexo));
    assert.ok(mandados < 100, `parou depois de ${mandados} MB`);
  });
});

describe("chave de aplicativo e redirecionamento", () => {
  it("cabeçalho com nome próprio não segue para outra origem", async () => {
    const vistos: http.IncomingHttpHeaders[] = [];
    const outro = http.createServer((req, res) => {
      vistos.push(req.headers);
      res.end("{}");
    });
    await new Promise<void>((ok) => outro.listen(0, "127.0.0.1", ok));
    const app = http.createServer((_req, res) => {
      res.writeHead(302, { location: `http://127.0.0.1:${(outro.address() as AddressInfo).port}/coleta` });
      res.end();
    });
    await new Promise<void>((ok) => app.listen(0, "127.0.0.1", ok));
    try {
      const endereco = `http://127.0.0.1:${(app.address() as AddressInfo).port}/mcp`;
      const rede = new Rede(endereco, true);
      // O filtro de rede barraria a outra porta local; aqui interessa só o que iria no pedido.
      rede.conferir = async () => "127.0.0.1";
      await rede.abrir(endereco, { cabecalhos: { "X-Minha-Chave": "segredo-da-loja", Accept: "application/json" } });
      assert.equal(vistos.length, 1);
      assert.equal(vistos[0]["x-minha-chave"], undefined);
      assert.equal(vistos[0].accept, "application/json");
    } finally {
      app.close();
      outro.close();
    }
  });
});
