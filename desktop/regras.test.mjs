import assert from "node:assert/strict";
import test from "node:test";
import { conferir, conversa, diagnostico, endereco, escolherPorta, limites, navegar } from "./regras.mjs";

test("endereço: https em qualquer lugar, http só em rede particular", () => {
  assert.equal(endereco("  https://bots.acme.com.br/ "), "https://bots.acme.com.br");
  for (const bom of ["http://localhost:8466", "http://127.0.0.1:8466", "http://192.168.0.9", "http://10.1.2.3:80", "http://172.20.0.2", "http://[::1]:8466"]) assert.ok(endereco(bom));
  for (const ruim of ["http://bots.acme.com.br", "http://172.32.0.1", "http://192.168.evil.com"]) assert.throws(() => endereco(ruim), /https/);
  for (const ruim of ["", "bots.acme.com.br", "ftp://x", "file:///etc/passwd", "https://a:b@x.com", "https://x.com/entrar", "https://x.com?a=1", "https://x.com:0", null]) assert.throws(() => endereco(ruim));
});

test("navegação presa ao endereço escolhido", () => {
  const o = "https://bots.acme.com.br";
  assert.equal(navegar(`${o}/e/e_1/c/b_2`, o), "aqui");
  assert.equal(navegar("https://bots.acme.com.br.evil.com/", o), "fora");
  assert.equal(navegar("http://bots.acme.com.br/", o), "fora");
  for (const ruim of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "https://a:b@bots.acme.com.br/", "não é endereço"]) assert.equal(navegar(ruim, o), "negar");
});

test("link timobot:// só abre conversa", () => {
  assert.equal(conversa("timobot://e/e_1/c/b_2"), "/e/e_1/c/b_2");
  for (const ruim of ["timobot://e/e_1/c/../../x", "timobot://entrar", "https://e/a/c/b", "timobot://e/a/c/b?m=1"]) assert.equal(conversa(ruim), null);
});

test("janela guardada: volta ao lugar, e não some junto com o monitor que saiu", () => {
  const telas = [{ x: 0, y: 0, width: 1920, height: 1040 }];
  assert.deepEqual(limites({ x: 100, y: 50, width: 900, height: 700 }, telas), { width: 900, height: 700, x: 100, y: 50 });
  assert.deepEqual(limites({ x: 2500, y: 50, width: 900, height: 700 }, telas), { width: 900, height: 700 });
  assert.deepEqual(limites(undefined, telas), { width: 1220, height: 820 });
  assert.deepEqual(limites({ x: 1700, y: 900, width: 9000, height: 10 }, telas), { width: 1920, height: 420, x: 0, y: 620 });
});

test("porta: a livre, a que já é Timobot, ou outra sem brigar", async () => {
  const nao = async () => false;
  const sim = async () => true;
  assert.deepEqual(await escolherPorta(8466, sim, nao), { porta: 8466, existente: false });
  assert.deepEqual(await escolherPorta(8466, nao, sim), { porta: 8466, existente: true });
  assert.deepEqual(await escolherPorta(8466, nao, nao), { porta: 0, existente: false });
});

const responde = (status, corpo) => async () => new Response(corpo, { status });

test("conferir o servidor: aceita só quem responde como Timobot", async () => {
  assert.equal(await conferir("https://a.com", responde(200, '{"ok":true,"versao":"1.1.0"}')), "1.1.0");
  for (const [status, corpo] of [[200, "<html>"], [200, '{"ok":true}'], [302, ""], [404, "x"], [200, `{"ok":true,"versao":"1.1.0","x":"${"a".repeat(5000)}"}`]]) {
    await assert.rejects(conferir("https://a.com", responde(status, corpo)), /não respondeu como Timobot/);
  }
});

test("conferir o servidor: cada falha tem a própria frase", () => {
  const frase = (code) => diagnostico(Object.assign(Error("fetch failed"), { cause: { code } }));
  assert.match(frase("ENOTFOUND"), /Não encontrei/);
  assert.match(frase("SELF_SIGNED_CERT_IN_CHAIN"), /certificado/);
  assert.match(frase("ECONNREFUSED"), /não aceitou/);
  assert.match(frase("ETIMEDOUT"), /demorou/);
  assert.match(frase("ENETUNREACH"), /Confira a rede/);
});

test("o servidor que termina sozinho com código zero também avisa o aplicativo", async t => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { ligarEmbutido } = await import("./servidor.mjs");
  const pasta = fs.mkdtempSync(path.join(tmpdir(), "Área de teste "));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 5 }));
  const shell = process.env.SHELL;
  process.env.SHELL = path.join(pasta, "sem-terminal");
  t.after(() => { if (shell === undefined) delete process.env.SHELL; else process.env.SHELL = shell; });
  fs.mkdirSync(path.join(pasta, "servidor"));
  fs.writeFileSync(path.join(pasta, "servidor/index.js"), "");
  const lancador = path.join(pasta, "início.mjs");
  fs.writeFileSync(lancador, 'process.send({ pronto: true, porta: 1 }, () => process.exit(0));');
  let mortes = 0;
  const filho = await ligarEmbutido({ node: process.execPath, pasta, lancador, dados: pasta, porta: 1,
    registro: path.join(pasta, "registro.log"), aoMorrer: () => mortes++ });
  for (let i = 0; i < 100 && filho.vivo(); i++) await new Promise(ok => setTimeout(ok, 20));
  assert.equal(filho.vivo(), false);
  assert.equal(mortes, 1);
});
