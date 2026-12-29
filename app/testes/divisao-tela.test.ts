import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { Bot, Grupo, ItemBiblioteca, Mensagem, Rodada, Rotina } from "../compartilhado/tipos.ts";

// A loja só precisa de um pedaço do navegador: relógio, armazenamento, documento e fetch.
const pedidos: string[] = [];
const guardado = new Map<string, string>();
Object.assign(globalThis, {
  window: globalThis,
  addEventListener: () => {},
  document: { hidden: false, documentElement: { dataset: {} } },
  location: new URL("http://127.0.0.1:18471/"),
  matchMedia: () => ({ matches: false }),
  localStorage: {
    getItem: (c: string) => guardado.get(c) ?? null,
    setItem: (c: string, v: string) => void guardado.set(c, v),
  },
  fetch: async (endereco: string | URL, opcoes?: RequestInit) => {
    pedidos.push(`${opcoes?.method ?? "GET"} ${String(endereco)}`);
    return Response.json({ mensagens: [], temMais: false });
  },
});

const { useLoja } = await import("../web/src/estado/loja.ts");
const { alcanca } = await import("../web/src/telas/ajustes/papel.ts");
const inicial = useLoja.getInitialState();
const loja = () => useLoja.getState();

const bot = (id: string, dados: Partial<Bot> = {}) =>
  ({ id, nome: id, principal: false, estado: "parado", naoLidas: 0, rascunho: "", ordem: 0, ...dados }) as Bot;
const grupo = (id: string, dados: Partial<Grupo> = {}) => ({ id, nome: id, naoLidas: 0, rascunho: "", ...dados }) as Grupo;
const mensagem = (id: string, conversaId: string, texto = "") => ({ id, conversaId, texto, autor: "bot" }) as Mensagem;

beforeEach(() => {
  pedidos.length = 0;
  useLoja.setState(inicial, true);
});

test("bot que chega do servidor não apaga o que está sendo digitado", () => {
  useLoja.setState({ bots: [bot("nina", { rascunho: "metade de uma fra" })] });
  loja().aplicarEvento({ tipo: "bot", bot: bot("nina", { rascunho: "", nome: "Nina Contas a Pagar" }) });
  assert.equal(loja().bots[0].nome, "Nina Contas a Pagar");
  assert.equal(loja().bots[0].rascunho, "metade de uma fra");
});

test("a conversa aberta à vista chega como lida; a outra guarda o número", () => {
  useLoja.setState({ bots: [bot("nina"), bot("lia")], conversaAtivaId: "nina" });
  loja().aplicarEvento({ tipo: "bot", bot: bot("nina", { naoLidas: 2 }) });
  loja().aplicarEvento({ tipo: "bot", bot: bot("lia", { naoLidas: 3 }) });
  assert.deepEqual(loja().bots.map((b) => b.naoLidas), [0, 3]);
  assert.equal(pedidos.length, 1);
  assert.match(pedidos[0], /nina/);
});

test("bot ou grupo aberto que some leva para o bot principal", () => {
  useLoja.setState({ bots: [bot("nina", { principal: true }), bot("lia")], conversaAtivaId: "lia", paginaBotAbertaId: "lia" });
  loja().aplicarEvento({ tipo: "bot.removido", id: "lia" });
  assert.equal(loja().conversaAtivaId, "nina");
  assert.equal(loja().paginaBotAbertaId, null);

  loja().aplicarEvento({ tipo: "grupo", grupo: grupo("g_obra") });
  useLoja.setState({ conversaAtivaId: "g_obra" });
  loja().aplicarEvento({ tipo: "grupo.removido", id: "g_obra" });
  assert.equal(loja().grupos.length, 0);
  assert.equal(loja().conversaAtivaId, "nina");

  loja().aplicarEvento({ tipo: "bot.removido", id: "nina" });
  assert.equal(loja().conversaAtivaId, null);
});

test("mensagem entra, cresce, é trocada e sai, só em conversa já aberta", () => {
  loja().aplicarEvento({ tipo: "mensagem", mensagem: mensagem("m0", "lia") });
  assert.equal(loja().mensagensPorConversa.lia, undefined);

  useLoja.setState({ mensagensPorConversa: { nina: [] } });
  loja().aplicarEvento({ tipo: "mensagem", mensagem: mensagem("m1", "nina", "Oi") });
  loja().aplicarEvento({ tipo: "mensagem.texto", conversaId: "nina", id: "m1", acrescimo: ", tudo certo?" });
  assert.equal(loja().mensagensPorConversa.nina[0].texto, "Oi, tudo certo?");
  assert.equal(loja().mensagensPorConversa.nina[0].parcial, true);
  loja().aplicarEvento({ tipo: "mensagem", mensagem: mensagem("m1", "nina", "Pronto") });
  assert.deepEqual(loja().mensagensPorConversa.nina.map((m) => m.texto), ["Pronto"]);
  loja().aplicarEvento({ tipo: "mensagem.removida", conversaId: "nina", id: "m1" });
  assert.deepEqual(loja().mensagensPorConversa.nina, []);
});

test("rodada nova vai para cima, rotina nova para baixo, e item apagado fecha o visor", () => {
  const rodada = (id: string) => ({ id, botId: "nina" }) as Rodada;
  const rotina = (id: string, ativa = false) => ({ id, botId: "nina", ativa }) as Rotina;
  loja().aplicarEvento({ tipo: "rodada", rodada: rodada("r1") });
  loja().aplicarEvento({ tipo: "rodada", rodada: rodada("r2") });
  assert.deepEqual(loja().rodadasPorBot.nina.map((r) => r.id), ["r2", "r1"]);

  loja().aplicarEvento({ tipo: "rotina", rotina: rotina("a") });
  loja().aplicarEvento({ tipo: "rotina", rotina: rotina("b") });
  loja().aplicarEvento({ tipo: "rotina", rotina: rotina("a", true) });
  assert.deepEqual(loja().rotinasPorBot.nina.map((r) => [r.id, r.ativa]), [["a", true], ["b", false]]);
  loja().aplicarEvento({ tipo: "rotina.removida", id: "a", botId: "nina" });
  assert.deepEqual(loja().rotinasPorBot.nina.map((r) => r.id), ["b"]);

  loja().aplicarEvento({ tipo: "item", item: { id: "i1", botId: "nina" } as ItemBiblioteca });
  useLoja.setState({ itemVisorAbertoId: "i1" });
  loja().aplicarEvento({ tipo: "item.removido", id: "i1", botId: "nina" });
  assert.deepEqual([loja().itensBiblioteca.length, loja().itemVisorAbertoId], [0, null]);
});

test("aba com papel mínimo só aparece para quem alcança", () => {
  assert.equal(alcanca("membro", undefined), true);
  assert.equal(alcanca("membro", "admin"), false);
  assert.equal(alcanca("admin", "admin"), true);
  assert.equal(alcanca("dono", "admin"), true);
  assert.equal(alcanca("admin", "dono"), false);
});
