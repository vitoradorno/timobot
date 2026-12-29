import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import type { EventoMotor, PedidoRodada } from "../servidor/motores/tipos.ts";
import { subirServidor } from "./apoio/servidor.ts";

test("HTTP e motor falso: líder passa a vez, colega lê a resposta e líder encerra com contexto", async t => {
  const pastaDados = mkdtempSync(join(tmpdir(), "timobot-grupos-"));
  const s = await subirServidor({ pastaDados, porta: Number(process.env.TIMOBOT_PORTA ?? 0) });
  t.after(async () => { await s.fechar(); rmSync(pastaDados, { recursive: true, force: true }); });
  const a = s.repoBots.criar({ nome: "Jade", motor: "simulado" });
  const b = s.repoBots.criar({ nome: "Flor", motor: "simulado" });
  const g = s.repoBots.criarGrupo({ nome: "Cores", membros: [b.id, a.id], liderId: a.id, modo: "lider" });
  const pedidos: PedidoRodada[] = [];
  let erro = "";
  t.mock.method(s.motores.simulado, "rodar", async function* (p: PedidoRodada): AsyncGenerator<EventoMotor> {
    pedidos.push(p);
    yield { tipo: "sessao", id: p.botId };
    if (pedidos.length === 1) {
      const resultado = await p.ferramentas!.chamar("passar_a_vez", { para: "Flor", pedido: "Veja o azul" }, p.sinal);
      if (resultado.erro) erro = JSON.stringify(resultado);
    }
    yield { tipo: "texto", acrescimo: ["Vou conferir", "Azul claro", "Vamos de azul claro"][pedidos.length - 1] };
  });
  const res = await s.dona.pedir(s.url + "/api/conversas/" + g.id + "/mensagens", { texto: "Qual cor?" });
  assert.equal(res.status, 201);
  for (let i = 0; i < 100 && pedidos.length < 3 && !erro; i++) await esperar(20);
  assert.equal(erro, "");
  assert.deepEqual(pedidos.map(p => p.botId), [a.id, b.id, a.id]);
  assert.match(pedidos[1].mensagem, /Vou conferir/);
  assert.match(pedidos[1].mensagem, /Veja o azul/);
  assert.match(pedidos[2].mensagem, /Azul claro/);
  assert.equal(pedidos[2].ferramentas!.listar().some(f => f.nome === "passar_a_vez"), false);
  const base = s.url + "/api/bots/" + a.id;
  assert.equal((await s.dona.pedir(base, { aprende: false }, "PATCH")).corpo.aprende, false);
  assert.equal((await s.dona.pedir(base + "/perfil", { antes: "", texto: "Com exemplos" }, "PATCH")).status, 200);
  assert.equal((await s.dona.pedir(base + "/conhecimento")).corpo.perfil, "Com exemplos");
  assert.equal((await s.dona.pedir(base + "/perfil", { antes: "", texto: "Outro" }, "PATCH")).status, 409);
});

test("mensagem nova deixa o bot concluir a frase, retira os colegas da fila e chama o novo destinatário", async t => {
  const pastaDados = mkdtempSync(join(tmpdir(), "timobot-fila-"));
  const s = await subirServidor({ pastaDados, porta: Number(process.env.TIMOBOT_PORTA_FILA ?? 0) });
  t.after(async () => { await s.fechar(); rmSync(pastaDados, { recursive: true, force: true }); });
  const bots = ["Jade", "Flor", "Lua"].map(nome => s.repoBots.criar({ nome, motor: "simulado" }));
  const g = s.repoBots.criarGrupo({ nome: "Cores", membros: bots.map(b => b.id), modo: "mencao" });
  const pedidos: string[] = [];
  let liberar!: () => void;
  const espera = new Promise<void>(r => { liberar = r; });
  t.mock.method(s.motores.simulado, "rodar", async function* (p: PedidoRodada): AsyncGenerator<EventoMotor> {
    pedidos.push(p.botId);
    if (p.botId === bots[0].id) {
      yield { tipo: "texto", acrescimo: "A cor" };
      await espera;
      yield { tipo: "texto", acrescimo: " é azul. Vou começar a pintar." };
    } else yield { tipo: "texto", acrescimo: "Recebi o novo pedido." };
  });
  const enviar = (texto: string) => s.dona.pedir(s.url + "/api/conversas/" + g.id + "/mensagens", { texto });
  await enviar("@Jade e @Flor");
  await enviar("@Lua, só faça um rascunho.");
  liberar();
  for (let i = 0; i < 100 && pedidos.length < 2; i++) await esperar(20);
  assert.deepEqual(pedidos, [bots[0].id, bots[2].id]);
  const textos = s.repoMensagens.listar(g.id).mensagens.filter(m => m.autor === "bot").map(m => m.texto);
  assert.deepEqual(textos, ["A cor é azul.", "Recebi o novo pedido."]);
});
