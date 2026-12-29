import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ArmazemAplicativos, descobrirOAuth, GerenciadorEntrada, Rede } from "../servidor/aplicativos.ts";
import { internet } from "../servidor/computador/caixa/internet.ts";
import { ehIpPrivadoOuReservado, iniciarFiltro } from "../servidor/computador/filtro.ts";
import { MotorCodex } from "../servidor/motores/codex.ts";
import { programaDeMentira } from "./apoio/programa.ts";

const local = "127.0.0.1";

test("OAuth confere origem, caminho e emissor antes de trocar o código", async (t) => {
  const origem = "http://127.0.0.1:18544";
  const enderecoMcp = origem + "/time/mcp";
  let resource = origem + "/time";
  let exigeIss = true;
  let trocas = 0;
  const servidor = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/token") {
      trocas++;
      res.end(JSON.stringify({ access_token: "teste" }));
    } else if (req.url?.includes("oauth-protected-resource")) {
      res.end(JSON.stringify({ resource, authorization_servers: [origem] }));
    } else {
      res.end(JSON.stringify({ issuer: origem, authorization_endpoint: origem + "/entrar",
        token_endpoint: origem + "/token", authorization_response_iss_parameter_supported: exigeIss }));
    }
  });
  servidor.listen(18544, local);
  await once(servidor, "listening");
  t.after(() => { servidor.close(); });
  const rede = new Rede(enderecoMcp, true);
  for (resource of ["https://outro.test/time", "http://127.0.0.1:18545/time", origem + "/ti", origem + "/outro"]) {
    await assert.rejects(descobrirOAuth(enderecoMcp, rede), /não corresponde/);
  }
  for (resource of [origem, origem + "/time/", origem + "/time", enderecoMcp]) {
    assert.equal((await descobrirOAuth(enderecoMcp, rede)).resource, resource);
  }
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "tb-oauth-"));
  const armazem = new ArmazemAplicativos({ caminhoBanco: ":memory:", caminhoChaveCofre: path.join(pasta, "chave") });
  t.after(() => { armazem.fechar(); fs.rmSync(pasta, { recursive: true }); });
  const entrada = new GerenciadorEntrada(armazem);
  const conectorId = armazem.criar({ nome: "Teste", endereco: enderecoMcp }).id;
  const sessao = { pessoaId: "p", espacoId: "e" };
  const voltar = async (iss?: string) => {
    const { state } = await entrada.iniciarEntrada({ ...sessao, conectorId, enderecoMcp, rede,
      redirectUri: origem + "/volta", clienteId: "local" });
    return entrada.concluirRetorno({ ...sessao, code: "ok", state, error: null, iss, redePara: () => rede });
  };
  for (const iss of [undefined, "", " ", "https://outro.test"]) assert.equal((await voltar(iss)).ok, false);
  assert.equal(trocas, 0);
  assert.ok((await voltar(origem)).ok);
  exigeIss = false;
  assert.ok((await voltar()).ok);
  assert.equal(trocas, 2);
});

test("filtro e caixa recusam os mesmos endereços reservados e IPv6", async (t) => {
  const ips = ["192.0.0.255", "198.18.0.0", "198.19.255.255", "168.63.129.16",
    "192.0.2.1", "198.51.100.1", "203.0.113.1", "::ffff:127.0.0.1", "64:ff9b::7f00:1", "fc00::1",
    "fdff::1", "fe80::1", "febf::1", "::1"];
  for (const ip of ["198.20.0.1", "168.63.129.17", "192.0.3.1"]) assert.equal(ehIpPrivadoOuReservado(ip, new Set()), false);
  const ouvir = net.Server.prototype.listen;
  t.mock.method(net.Server.prototype, "listen", function (this: net.Server, porta: number, host: string, ok: () => void) {
    return Reflect.apply(ouvir, this, [porta || 18545, host, ok]);
  });
  const saida = internet().terminal;
  const caixa = net.createServer(socket => saida.aceitar(socket));
  const filtro = await iniciarFiltro();
  t.mock.restoreAll();
  t.after(() => filtro.fechar());
  caixa.listen(18546, local);
  await once(caixa, "listening");
  t.after(() => { caixa.close(); });
  t.mock.method(http, "request", () => assert.fail("Não pode abrir conexão com o destino"));
  for (const ip of ips) {
    assert.ok(ehIpPrivadoOuReservado(ip), ip);
    const host = ip.includes(":") ? `[${ip}]` : ip;
    for (const porta of [filtro.porta, 18546]) {
      const cliente = net.connect(porta, local);
      cliente.write(`GET http://${host}/ HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);
      let resposta = "";
      for await (const parte of cliente) resposta += parte;
      assert.match(resposta, /^HTTP\/1\.1 403 /, ip + " na porta " + porta);
    }
  }
});

test("o motor desliga as ferramentas próprias do Codex em sessões novas e retomadas", async (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "tb-codex-"));
  const anterior = process.env.PATH;
  t.after(() => { process.env.PATH = anterior; fs.rmSync(pasta, { recursive: true }); });
  const roteiro = path.join(pasta, "anotar.mjs");
  fs.writeFileSync(roteiro, `import fs from "node:fs";
fs.writeFileSync("argumentos", process.argv.slice(2).join("\\n"));
console.log(JSON.stringify({ type: "turn.completed" }));`);
  programaDeMentira(pasta, "codex", roteiro);
  process.env.PATH = pasta;
  for (const sessao of [null, "anterior"]) {
    const eventos = new MotorCodex().rodar({ sessao, pasta, botId: "b", rodadaId: "r", sistema: "teste",
      mensagem: "oi", modelo: null, esforco: null, anexos: [], conectores: [],
      mcpUrl: "http://127.0.0.1:18547/mcp", sinal: new AbortController().signal });
    for await (const evento of eventos) assert.fail(JSON.stringify(evento));
    const args = fs.readFileSync(path.join(pasta, "argumentos"), "utf8").split("\n");
    assert.equal(args.includes("--no-subagents"), !sessao);
    assert.ok(args.includes("agents.max_depth=0"));
    assert.equal(args[args.indexOf("--web-search") + 1], "disabled");
    assert.ok(args.includes('mcp_servers.timobot.url="http://127.0.0.1:18547/mcp"'));
    for (const nome of ["shell_tool", "unified_exec", "view_image", "multi_agent", "multi_agent_v2",
      "image_generation", "browser_use", "browser_use_external", "computer_use", "code_mode", "apps", "plugins"]) {
      assert.equal(args[args.indexOf(nome) - 1], "--disable", nome);
    }
  }
});
