import assert from "node:assert/strict";
import { test } from "node:test";
import { IncomingMessage } from "node:http";
import { Socket } from "node:net";
import { lerConfiguracao } from "../compartilhado/aplicativos.ts";
import { buscarNoCatalogo, catalogoSem, Rede, type PedidoRede } from "../servidor/aplicativos.ts";
import { reconhecerServidor } from "../servidor/aplicativos/catalogo.ts";
import { comRetorno } from "../servidor/aplicativos/catalogo/entrada.ts";
import provas from "../servidor/aplicativos/catalogo/conferido.json" with { type: "json" };
import { extrairRemotos, procurarRegistro } from "../servidor/aplicativos/registro.ts";

const catalogo = catalogoSem([]);
test("catalogo mantém identificadores, fichas e provas de rede", () => {
  assert.ok(catalogo.length >= 120);
  assert.equal(new Set(catalogo.map(c => c.id)).size, catalogo.length);
  assert.equal(catalogo.length, Object.keys(provas).length);
  for (const c of catalogo) {
    assert.equal(c.id, "cat:" + c.marca);
    const prova = provas[c.marca as keyof typeof provas];
    assert.ok(prova && [200, 401].includes(prova.status), c.nome);
    assert.match(prova.data, /^\d{4}-\d\d-\d\d$/);
    assert.equal(new URL(prova.endereco).protocol, "https:");
    if (c.modoEntrada === "ponte") {
      assert.equal(c.endereco, null);
      assert.ok(c.pontes?.every(m => buscarNoCatalogo(m)?.endereco));
    } else assert.equal(c.endereco, prova.endereco);
    if (c.modoEntrada === "oauth") assert.ok(prova.registro && prova.pkce);
    if (["chave", "oauth_cliente", "ponte"].includes(c.modoEntrada!)) assert.ok(c.passos?.length);
    assert.ok(c.descricao && !c.descricao.includes("—"));
    assert.ok(c.apelidos?.length && c.grupo);
    assert.equal(new URL(c.documentacao!).protocol, "https:");
    assert.equal(new Set(c.exemplos).size, 2);
  }
  for (const marca of "notion asana clickup box agenda drive airtable claude slack intercom gmail microsoft canva figma miro webflow wix adobe elevenlabs stripe hubspot mlabs supabase ahrefs linear github jira vercel cloudflare sentry composio zapier make".split(" ")) {
    assert.ok(catalogo.some(c => c.id === "cat:" + marca));
  }
  assert.equal(buscarNoCatalogo("Google Calendar")?.marca, "agenda");
  assert.equal(buscarNoCatalogo("anúncios"), null);
  assert.equal(reconhecerServidor("Notion", "https://outro.exemplo.org/mcp"), null);
  assert.equal(reconhecerServidor("Notion", "https://mcp.notion.com/mcp")?.marca, "notion");
});

test("retorno local e exceções de registro têm prioridade sobre os metadados", () => {
  for (const marca of ["canva", "intercom", "square", "vercel", "mercadopago", "semrush"]) {
    const app = catalogo.find(c => c.marca === marca)!;
    assert.equal(comRetorno(app, "http://localhost:18601/voltar").modoEntrada, "oauth");
    assert.equal(comRetorno(app, "https://localhost.exemplo.com/voltar").modoEntrada, "ponte");
    assert.equal(comRetorno({ ...app, estado: "conectado" }, "https://empresa.com/voltar").modoEntrada, "oauth");
  }
  for (const marca of ["hubspot", "asana", "slack", "box", "meta-ads", "gmail"]) {
    assert.equal(buscarNoCatalogo(marca)?.modoEntrada, "oauth_cliente");
  }
  for (const marca of ["figma", "dropbox", "pipedrive", "revenuecat"]) {
    assert.equal(buscarNoCatalogo(marca)?.modoEntrada, "ponte");
  }
  assert.equal(buscarNoCatalogo("render")?.modoEntrada, "chave");
});

test("configuração aceita um servidor remoto e preserva o cabeçalho, sem executar programas", () => {
  const url = "https://exemplo.test/mcp";
  const texto = JSON.stringify({ mcpServers: { Aurora: { url, headers: { "X-Api-Key": "teste" } } } });
  assert.deepEqual(lerConfiguracao(texto), { nome: "Aurora", endereco: url, cabecalhoNome: "X-Api-Key", cabecalhoValor: "teste" });
  assert.throws(() => lerConfiguracao('{"mcpServers":{"local":{"command":"teste"}}}'), /programa local/);
  assert.throws(() => lerConfiguracao('{"url":"http://exemplo.test"}'), /https/);
  assert.throws(() => lerConfiguracao('{"mcpServers":{"a":{},"b":{}}}'), /um servidor/);
  assert.throws(() => lerConfiguracao(JSON.stringify({ url, headers: { A: "a", B: "b" } })), /cabeçalho/);
  assert.throws(() => lerConfiguracao("{"));
});

test("registro filtra locais, credenciais, variáveis, esquemas e duplicados", () => {
  const enderecos = ["https://exemplo.org/mcp", "https://mcp.notion.com/mcp", "https://exemplo.org/mcp", "http://exemplo.org", "https://localhost",
    "https://127.0.0.1", "https://conta:senha@exemplo.org", "https://exemplo.org/{token}"];
  const remotes = enderecos.map(url => ({ type: "streamable-http", url }));
  assert.deepEqual(extrairRemotos({ servers: [{ server: { name: "Teste", remotes } }, null] }),
    [{ nome: "Teste", dominio: "exemplo.org", endereco: enderecos[0] }]);
  assert.throws(() => extrairRemotos({}));
});

test("consulta só envia o termo e parâmetros fixos, limita a resposta e usa cache", async () => {
  let chamadas = 0;
  class RedeFalsa extends Rede {
    override async abrir(endereco: string, pedido: PedidoRede) {
      chamadas++;
      const url = new URL(endereco);
      assert.equal(url.origin, "https://registry.modelcontextprotocol.io");
      assert.equal(url.pathname, "/v0.1/servers");
      assert.equal(url.searchParams.get("search"), "ação & teste");
      assert.deepEqual([...url.searchParams.keys()], ["search", "version", "limit"]);
      assert.equal(pedido.semRedirecionar, true);
      assert.ok(pedido.sinal);
      const res = new IncomingMessage(new Socket());
      res.statusCode = 200;
      res.push(Buffer.from('{"servers":[]}'));
      res.push(null);
      return res;
    }
  }
  const rede = new RedeFalsa("https://exemplo.org");
  await procurarRegistro(" ação & teste ", rede);
  await procurarRegistro("ação & teste", rede);
  assert.equal(chamadas, 1);
  await assert.rejects(procurarRegistro("a".repeat(101), rede), /100/);
});
