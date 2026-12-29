import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function ambiente() {
  const eventos = new Map<string, (e: object) => void>();
  const abertas: string[] = [];
  const fechadas: string[] = [];
  const exibidas: NotificationOptions[] = [];
  const origem = "https://timobot.test";
  const self = {
    location: { origin: origem },
    addEventListener: (nome: string, fn: (e: object) => void) => eventos.set(nome, fn),
    clients: {
      matchAll: async () => [{ url: origem + "/e/a/c/b", focus: () => abertas.push("foco"), navigate: (url: string) => abertas.push(url) }],
      openWindow: (url: string) => abertas.push(url),
    },
    registration: {
      getNotifications: async () => ["a:b", "a:c", "b:d"].map(tag => ({ tag, close: () => fechadas.push(tag) })),
      showNotification: (_nome: string, dados: NotificationOptions) => exibidas.push(dados),
    },
  };
  runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"),
    { self, URL, Response, fetch: async () => { throw new Error("Sem rede"); } });
  function disparar(nome: string, dados: object) {
    let resposta: Promise<unknown> | undefined;
    const receber = (promessa: Promise<unknown>) => { resposta = promessa; };
    eventos.get(nome)!({ ...dados, waitUntil: receber, respondWith: receber });
    return resposta;
  }
  return { disparar, abertas, fechadas, exibidas };
}

test("resumo fecha os avisos do próprio espaço e respeita o som", async () => {
  const a = ambiente();
  await a.disparar("push", { data: { json: () => ({ titulo: "Timo", tag: "a:resumo", agrupar: "a:", som: false }) } });
  assert.deepEqual(a.fechadas, ["a:b", "a:c"]);
  assert.equal(a.exibidas[0].silent, true);
});

test("Permitir apenas abre o pedido. Não sai da origem", async () => {
  const a = ambiente();
  for (const data of ["/e/a/c/b?m=m", "https://outra.test/e/a", "/e/b/c/c"]) {
    await a.disparar("notificationclick", { action: "ver", notification: { data, close() {} } });
  }
  assert.deepEqual(a.abertas, ["foco", "https://timobot.test/e/a/c/b?m=m", "https://timobot.test/e/b/c/c"]);
});

test("abre a conversa extra do aviso", async () => {
  const a = ambiente();
  await a.disparar("notificationclick", { notification: { data: "/e/e_1/c/c_bd60ab646bcd?m=m_1", close() {} } });
  assert.deepEqual(a.abertas, ["https://timobot.test/e/e_1/c/c_bd60ab646bcd?m=m_1"]);
});

test("sem rede, só a navegação recebe a página temporária", async () => {
  const a = ambiente();
  const request = { url: "https://timobot.test/e/a/c/b", method: "GET", mode: "navigate" };
  const pagina = await a.disparar("fetch", { request }) as Response;
  assert.equal(pagina.headers.get("cache-control"), "no-store");
  assert.match(await pagina.text(), /Sem conexão/);
  assert.equal(a.disparar("fetch", { request: { ...request, mode: "cors" } }), undefined);
});
