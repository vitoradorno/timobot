import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as esperar } from "node:timers/promises";
import type { ResumoUsoIa } from "../compartilhado/ia.ts";
import { rotuloDoPasso } from "../servidor/cerebro/passos.ts";
import { explicarErroDoMotor } from "../servidor/cerebro/rodadas.ts";
import { FERRAMENTAS } from "../servidor/mcp/ferramentas/indice.ts";
import { subirServidor } from "./apoio/servidor.ts";

test("passos mostram o arquivo, a tarefa, o site sem senha e o aplicativo", () => {
  const caminho = "anexos/mapa.png";
  for (const [nome, rotulo] of Object.entries({
    arquivo_ler: "Lendo mapa.png", arquivo_escrever: "Escrevendo mapa.png", arquivo_editar: "Editando mapa.png",
    arquivo_listar: "Olhando os arquivos", app_notion__procurar: "Consultando Notion",
    documento_ler: "Lendo mapa.png", computador_tela: "Olhando a tela",
  })) assert.equal(rotuloDoPasso(nome, { caminho }).rotulo, rotulo);
  assert.equal(rotuloDoPasso("mcp__timobot__computador_terminal", { titulo: "Conferindo as vendas" }).rotulo, "Conferindo as vendas");
  assert.deepEqual(rotuloDoPasso("web_ler", { endereco: "https://site.exemplo/busca?senha=abc" }),
    { rotulo: "Abrindo site.exemplo", detalhe: "site.exemplo" });
  assert.equal(explicarErroDoMotor("api", "Recado do serviço", "login", null, "UTC"), "Recado do serviço");
});

test("toda ferramenta do bot tem frase de gente na lista de passos", () => {
  const semFrase = FERRAMENTAS.map((f) => f.nome).filter((nome) => {
    const { rotulo } = rotuloDoPasso(nome, {});
    return rotulo.includes("_") || rotulo === "Usando uma ferramenta";
  });
  assert.deepEqual(semFrase, []);
  assert.equal(rotuloDoPasso("passar_a_vez", { para: "Clara", pedido: "legendas" }).rotulo, "Passando a vez para Clara");
  assert.equal(rotuloDoPasso("passar_a_vez", { para: "b_bb79fb39c384", pedido: "legendas" }).rotulo, "Passando a vez");
});

test("motor de API recebe o histórico, pede licença, aguarda a decisão e responde na mesma rodada", { timeout: 30000 }, async (t) => {
  const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "ia-permissao-"));
  const s = await subirServidor({ pastaDados });
  const pedidos: string[] = [];
  const provedor = http.createServer(async (req, res) => {
    if (req.method === "GET") {
      if (req.url === "/redirecionar/models") return res.writeHead(302, { location: "/v1/models" }).end();
      return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "oficina/modelo" }] }));
    }
    let corpo = "";
    for await (const parte of req) corpo += parte;
    pedidos.push(corpo);
    const chamada = { index: 0, id: "t1", type: "function", function: { name: "pedir_permissao",
      arguments: JSON.stringify({ tool_name: "Write", input: { file_path: "anotacoes.txt", content: "pão" } }) } };
    const primeira = pedidos.length === 1;
    const delta = primeira ? { tool_calls: [chamada] } : { content: "Tudo certo!" };
    const evento = { choices: [{ delta, finish_reason: primeira ? "tool_calls" : "stop" }],
      usage: { prompt_tokens: 15, completion_tokens: 4 } };
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end("data: " + JSON.stringify(evento) + "\n\ndata: [DONE]\n\n");
  });
  t.after(async () => {
    provedor.closeAllConnections();
    await new Promise<void>((resolve) => provedor.close(() => resolve()));
    await s.fechar();
    fs.rmSync(pastaDados, { recursive: true });
  });
  await new Promise<void>((resolve) => provedor.listen(18495, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:18495";
  const dados = { provedor: "compativel", valor: "segredo-local-2", endereco: base + "/v1" };
  const c = await s.motores.chaves.guardar(dados, true);
  assert.equal(c.estado, "ok");
  const redirecionada = await s.motores.chaves.guardar({ ...dados, endereco: base + "/redirecionar" }, true);
  assert.notEqual(redirecionada.estado, "ok");
  const bot = s.repoBots.criar({ nome: "Pão de Mel e as treze gavetas", motor: "api", modelo: c.id + "/oficina/modelo" });
  // Uma chamada por vez, na ordem: a segunda IA usaria esta mesma chave no meio.
  s.repoBots.atualizarPreferencias({ autoRevisao: false, segundaIa: "desligada" });
  s.repoMensagens.criar({ conversaId: bot.id, autor: "voce", texto: "A receita é de bolo" });
  const pessoa = s.servidor.central.contas.listar()[0];
  const rodada = s.rodadas.enfileirar({ botId: bot.id, conversaId: bot.id, origem: "conversa", pessoaId: pessoa.id, mensagem: "Anote" });
  const cartao = () => s.repoMensagens.listar(bot.id).mensagens.find((m) => m.aprovacao);
  const inicio = Date.now();
  while (!cartao() && Date.now() - inicio < 10000 && !s.repoRodadas.buscar(rodada.id)?.terminadaEm) await esperar(20);
  assert.ok(cartao(), JSON.stringify(s.repoRodadas.buscar(rodada.id)));
  assert.equal(cartao()?.aprovacao?.decisao, "pendente");
  assert.equal(s.repoRodadas.buscar(rodada.id)?.estado, "rodando");
  assert.equal(pedidos.length, 1);
  assert.match(pedidos[0], /A receita é de bolo/);
  assert.doesNotMatch(pedidos[0], /enquanto_isso/);
  assert.match(pedidos[0], /"model":"oficina\/modelo"/);
  s.aprovacoes.decidir(cartao()!.id, true);
  while (!s.repoRodadas.buscar(rodada.id)?.terminadaEm && Date.now() - inicio < 20000) await esperar(20);
  assert.equal(pedidos.length, 2);
  assert.match(pedidos[1], /allow/);
  const final = s.repoRodadas.buscar(rodada.id)!;
  assert.equal(final.estado, "concluida");
  assert.equal(final.fonte, "chave");
  assert.equal(final.uso?.entrada, 30);
  assert.equal(s.repoMensagens.listar(bot.id).mensagens.at(-1)?.texto, "Tudo certo!");
  assert.equal(s.db.prepare("SELECT count(*) AS n FROM sessoes_motor").get()?.n, 0);
  s.repoRodadas.atualizar(rodada.id, { uso: { entrada: 30, saida: 8, cache: 4, custoUsd: 0.3 } });
  const outra = s.repoRodadas.criar({ botId: bot.id, conversaId: bot.id, origem: "conversa", motor: "claude", pessoaId: pessoa.id });
  s.repoRodadas.atualizar(outra.id, { uso: { entrada: 4, saida: 3, cache: 2, custoUsd: 1.25 } });
  for (const por of ["bot", "pessoa", "motor", "dia"]) {
    const { corpo } = await s.dona.pedir<ResumoUsoIa>(s.url + "/api/uso?por=" + por + "&dias=30");
    assert.equal(corpo.total.conta.custoUsd, 1.25);
    assert.equal(corpo.total.chaveApi.custoUsd, 0.3);
    assert.equal(corpo.total.cache, 6);
    assert.equal(corpo.porDia[0].chaveApi.entrada, 30);
    if (por === "pessoa") assert.equal(corpo.linhas[0].nome, pessoa.nome);
    if (por === "motor") assert.equal(corpo.linhas.length, 2);
  }
});
