import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { Bot, Conversa, Mensagem } from "../compartilhado/tipos.ts";

// O mesmo pedaço de navegador de divisao-tela, com um servidor que cada teste dita.
const pedidos: string[] = [];
const guardado = new Map<string, string>();
let responder: (metodo: string, caminho: string) => Response = () => Response.json({});
Object.assign(globalThis, {
  window: globalThis,
  addEventListener: () => {},
  document: { hidden: false, documentElement: { dataset: {} } },
  location: new URL("http://127.0.0.1:18610/"),
  matchMedia: () => ({ matches: false }),
  localStorage: {
    getItem: (c: string) => guardado.get(c) ?? null,
    setItem: (c: string, v: string) => void guardado.set(c, v),
  },
  fetch: async (endereco: string | URL, opcoes?: RequestInit) => {
    const metodo = opcoes?.method ?? "GET";
    pedidos.push(`${metodo} ${String(endereco)}`);
    return responder(metodo, String(endereco));
  },
});

const { useLoja } = await import("../web/src/estado/loja.ts");
const { enderecoDe, lerRota } = await import("../web/src/estado/rota.ts");
const regras = await import("../web/src/telas/conversa/Abas.logica.ts");
const inicial = useLoja.getInitialState();
const loja = () => useLoja.getState();
const esperar = () => new Promise((r) => setTimeout(r, 20));

const bot = (id: string, dados: Partial<Bot> = {}) =>
  ({ id, nome: id, principal: false, estado: "parado", atividade: null, naoLidas: 0, rascunho: "", ordem: 0, ...dados }) as Bot;
const conversa = (id: string, botId: string, dados: Partial<Conversa> = {}): Conversa => ({
  id, botId, titulo: id, tituloManual: false, fixada: false, arquivadaEm: null, estado: "parado", atividade: null,
  naoLidas: 0, rascunho: "", ultima: null, criadaEm: "2026-12-01T10:00:00.000Z", ...dados,
});
const falada = (em: string) => ({ ultima: { em } as Conversa["ultima"] });

beforeEach(() => {
  pedidos.length = 0;
  guardado.clear();
  responder = () => Response.json({ mensagens: [], temMais: false });
  useLoja.setState(inicial, true);
});

test("abas: principal primeiro, fixadas, depois as mais recentes; arquivada só enquanto aberta", () => {
  const todas = [
    conversa("c_velha", "nina", falada("2026-12-02T00:00:00.000Z")),
    conversa("c_nova", "nina", falada("2026-12-20T00:00:00.000Z")),
    conversa("c_fixa", "nina", { fixada: true }),
    conversa("c_guardada", "nina", { arquivadaEm: "2026-12-10T00:00:00.000Z" }),
    conversa("c_alheia", "lia"),
  ];
  const ids = (ativa: string) => regras.ordenarAbas(bot("nina"), todas, ativa).map((a) => a.id);
  assert.deepEqual(ids("nina"), ["nina", "c_fixa", "c_nova", "c_velha"]);
  assert.ok(ids("c_guardada").includes("c_guardada"));
});

test("a aba Principal mostra só o que é dela, e não o total do bot", () => {
  const nina = bot("nina", { estado: "trabalhando", naoLidas: 5, estadoPrincipal: "parado", naoLidasPrincipal: 1 });
  const [principal] = regras.ordenarAbas(nina, [], "nina");
  assert.equal(principal.titulo, "Principal");
  assert.equal(principal.estado, "parado");
  assert.equal(principal.naoLidas, 1);
  assert.equal(regras.botNaConversa(nina, null).estado, "parado");
  assert.equal(regras.botNaConversa(nina, conversa("c_1", "nina", { estado: "esperando" })).estado, "esperando");
});

test("não lidas: ler a principal não apaga as das outras conversas", () => {
  const nina = bot("nina", { naoLidas: 5, naoLidasPrincipal: 2 });
  assert.equal(regras.comNaoLidasNaPrincipal(nina, 0).naoLidas, 3);
  assert.equal(regras.comNaoLidasNaExtra(nina, 3, 0).naoLidas, 2);
  assert.equal(regras.comNaoLidasNaExtra(nina, 0, 1).naoLidas, 6);
});

test("o que cabe na faixa, e a aberta sempre à vista", () => {
  assert.equal(regras.quantasCabem(768), 5);
  assert.equal(regras.quantasCabem(200), 2);
  const abas = regras.ordenarAbas(bot("nina"), Array.from({ length: 29 }, (_, i) => conversa(`c_${i}`, "nina")), "nina");
  assert.equal(abas.length, 30);
  const visiveis = regras.abasVisiveis(abas, "c_27", 5);
  assert.equal(visiveis.length, 5);
  assert.equal(visiveis[0].id, "nina");
  assert.equal(visiveis[4].id, "c_27");
});

test("qual conversa abrir ao clicar no bot, e com qual falar de outra tela", () => {
  const todas = [conversa("c_a", "nina"), conversa("c_g", "nina", { arquivadaEm: "2026-12-10T00:00:00.000Z" })];
  assert.equal(regras.ultimaDoBot("nina", todas, "c_a"), "c_a");
  assert.equal(regras.ultimaDoBot("nina", todas, "c_g"), "nina");
  assert.equal(regras.ultimaDoBot("nina", todas, "c_sumiu"), "nina");
  assert.equal(regras.conversaParaFalarCom("nina", "c_a", todas), "c_a");
  assert.equal(regras.conversaParaFalarCom("lia", "c_a", todas), "lia");
});

test("sinal da aba e falhas em que trocar de IA ajuda", () => {
  assert.equal(regras.sinalDa({ estado: "esperando", naoLidas: 3 }), "esperando");
  assert.equal(regras.sinalDa({ estado: "preparando", naoLidas: 3 }), "trabalhando");
  assert.equal(regras.sinalDa({ estado: "parado", naoLidas: 0 }), null);
  assert.ok(regras.falhaDeIa("O Claude não está conectado. Entre de novo."));
  assert.ok(regras.falhaDeIa("Você chegou no limite de uso do ChatGPT."));
  assert.ok(!regras.falhaDeIa("Não consegui abrir o arquivo relatorio.pdf."));
});

test("pedido em aberto marca a aba como esperando você", () => {
  const abas = regras.ordenarAbas(bot("nina"), [conversa("c_1", "nina")], "nina");
  const [principal, extra] = regras.comPedidos(abas, new Set(["c_1"]));
  assert.equal(regras.sinalDa(principal), null);
  assert.equal(regras.sinalDa(extra), "esperando");
});

test("o aviso de entregue no meio vale só para a tarefa da vez", () => {
  const m = (id: string, autor: "voce" | "bot", rodadaId: string | null, noMeio: Mensagem["noMeio"] = null) =>
    ({ id, autor, rodadaId, noMeio }) as Mensagem;
  const primeira = [m("p1", "voce", null), m("b1", "bot", "r1"), m("c1", "voce", "r1", "lida"), m("b2", "bot", "r1")];
  assert.deepEqual([...regras.noMeioDaVez(primeira)], ["c1"]);
  const segunda = [...primeira, m("p2", "voce", null)];
  assert.deepEqual([...regras.noMeioDaVez(segunda)], []);
  assert.deepEqual([...regras.noMeioDaVez([...segunda, m("b3", "bot", "r2"), m("c2", "voce", "r2", "entregue")])], ["c2"]);
  // Tarefa que começou sozinha, por uma rotina: o recado antigo não volta.
  assert.deepEqual([...regras.noMeioDaVez([...primeira, m("b9", "bot", "r9")])], []);
});

test("o endereço de uma conversa extra vai e volta", () => {
  const rota = { tela: "espaco" as const, espacoId: "1", conversaId: "c_abc-9", dentro: "m=msg_1" };
  const [caminho, busca] = enderecoDe(rota).split("?");
  assert.deepEqual(lerRota(caminho, busca), rota);
});

test("conversa nova é rascunho: nada vai ao servidor, e largar não deixa rastro", async () => {
  useLoja.setState({ bots: [bot("nina")], conversaAtivaId: "nina" });
  loja().novaConversa("nina");
  await esperar();
  assert.equal(loja().conversaAtivaId, "c_nova_nina");
  loja().atualizarRascunho("c_nova_nina", "metade");
  loja().novaConversa("nina");
  assert.equal(loja().conversas.filter((c) => c.id === "c_nova_nina").length, 1);
  assert.equal(loja().conversas[0].rascunho, "metade");
  loja().descartarRascunho("c_nova_nina");
  await esperar();
  assert.equal(loja().conversaAtivaId, "nina");
  assert.deepEqual(loja().conversas, []);
  assert.deepEqual(pedidos.filter((p) => p.startsWith("POST") && p.includes("/conversas") && !p.includes("lida")), []);
});

test("a primeira mensagem cria a conversa e a tela segue nela; se falhar, o texto volta", async () => {
  useLoja.setState({ bots: [bot("nina")], conversaAtivaId: "nina" });
  loja().novaConversa("nina");
  await esperar();

  responder = () => Response.json({ erro: "Sem conexão com o Timobot." }, { status: 500 });
  await loja().enviarMensagem("Feche o mês", "c_nova_nina");
  assert.equal(loja().conversaAtivaId, "c_nova_nina");
  assert.equal(loja().conversas[0].rascunho, "Feche o mês");
  assert.deepEqual(loja().mensagensPorConversa.c_nova_nina, []);

  const criada = conversa("c_1", "nina", { titulo: "Feche o mês" });
  const minha = { id: "m1", conversaId: "c_1", autor: "voce", tipo: "texto", texto: "Feche o mês", anexos: [] } as unknown as Mensagem;
  responder = (metodo, caminho) =>
    metodo === "POST" && caminho.endsWith("/bots/nina/conversas")
      ? Response.json({ conversa: criada, mensagem: minha })
      : Response.json({ mensagens: [minha], temMais: false });
  await loja().enviarMensagem("Feche o mês", "c_nova_nina");
  await esperar();
  assert.equal(loja().conversaAtivaId, "c_1");
  assert.deepEqual(loja().conversas.map((c) => c.id), ["c_1"]);
  assert.deepEqual(loja().mensagensPorConversa.c_1.map((m) => m.texto), ["Feche o mês"]);
  assert.equal(loja().mensagensPorConversa.c_nova_nina, undefined);
});

test("link de conversa apagada cai na principal, com aviso", async () => {
  useLoja.setState({ bots: [bot("nina", { principal: true })] });
  responder = (_, caminho) =>
    caminho.endsWith("/conversas/c_sumiu")
      ? Response.json({ erro: "Essa conversa não existe." }, { status: 404 })
      : Response.json({ mensagens: [], temMais: false });
  await loja().selecionarConversa("c_sumiu");
  await esperar();
  assert.equal(loja().conversaAtivaId, "nina");
  assert.equal(loja().notificacoes.at(-1)?.titulo, "Essa conversa foi apagada");
});

test("apagada noutra janela enquanto está aberta aqui", async () => {
  useLoja.setState({ bots: [bot("nina")], conversas: [conversa("c_1", "nina")], conversaAtivaId: "c_1" });
  loja().aplicarEvento({ tipo: "conversa.removida", id: "c_1", botId: "nina" });
  await esperar();
  assert.equal(loja().conversaAtivaId, "nina");
  assert.deepEqual(loja().conversas, []);
});
