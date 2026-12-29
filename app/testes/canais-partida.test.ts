// Partida e queda dos canais: o que falha num canal não derruba o app nem fica para trás.
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { setTimeout as pausa } from "node:timers/promises";
import { GerenteDeCanais, type OpcoesGerenteCanais } from "../servidor/canais/gerente.ts";
import { type ContextoInteracoes, GerenciadorInteracoesCanais, PRAZO_INTERACAO_MS } from "../servidor/canais/interacoes.ts";
import { TransporteTelegram } from "../servidor/canais/telegram/transporte.ts";
import type { Transporte } from "../servidor/canais/tipos.ts";
import { abrirBanco } from "../servidor/dados/banco.ts";
import { RepoBots } from "../servidor/dados/bots.ts";

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-partida-"));
after(() => fs.rmSync(pasta, { recursive: true, force: true }));

function gerente(opcoes: Partial<OpcoesGerenteCanais> = {}) {
  const db = abrirBanco(":memory:");
  const bot = new RepoBots(db).criar({ nome: "Exemplo" });
  const g = new GerenteDeCanais({
    db,
    config: { caminhoChaveCofre: path.join(pasta, "chave"), pastaDados: pasta } as OpcoesGerenteCanais["config"],
    barramento: { emitir() {} } as unknown as OpcoesGerenteCanais["barramento"],
    ponte: { ouvir: () => () => {} } as unknown as OpcoesGerenteCanais["ponte"],
    buscarBot: () => bot,
    esperaReconexaoMs: () => 1,
    ...opcoes,
  });
  const canal = g.repo.criar({ tipo: "telegram", botId: bot.id, nome: "Canal", ativo: true, endereco: null, segredo: null });
  return { db, g, canal };
}

test("código ilegível ou ausente vira aviso no canal, sem rejeição solta", async () => {
  const soltas: unknown[] = [];
  const anotar = (e: unknown) => void soltas.push(e);
  process.on("unhandledRejection", anotar);
  try {
    for (const estragar of [false, true]) {
      const { db, g, canal } = gerente();
      if (estragar) db.prepare("UPDATE canais SET iv = 'AAAA', tag = 'AAAA', cifrado = 'AAAA'").run();
      g.iniciar();
      await pausa(20);
      assert.equal(g.buscar(canal.id)!.estado, "erro");
      assert.match(g.buscar(canal.id)!.aviso!, /código/);
      await g.fechar();
    }
    assert.deepEqual(soltas, []);
  } finally {
    process.off("unhandledRejection", anotar);
  }
});

test("falha passageira ao ligar tenta de novo, com um transporte novo", async () => {
  let tentativas = 0;
  let desligados = 0;
  const falho = () =>
    ({
      ligar: async () => {
        tentativas++;
        if (tentativas < 3) throw new Error("sem rede");
      },
      desligar: async () => void desligados++,
    }) as unknown as Transporte;
  const { g } = gerente({ criarTransporte: falho });
  g.iniciar();
  for (let i = 0; tentativas < 3 && i < 300; i++) await pausa(10);
  await pausa(20);
  assert.equal(tentativas, 3);
  assert.equal(desligados, 2);
  await g.fechar();
});

test("Telegram: desligar durante a partida não deixa consultando, e a queda não acumula ouvintes", async () => {
  let soltar!: () => void;
  let registrando!: () => void;
  const chegou = new Promise<void>((ok) => (registrando = ok));
  let consultas = 0;
  const t = new TransporteTelegram({ token: "ficticio" });
  Object.assign(t, {
    api: {
      getMe: async () => ({ id: 1 }),
      setMyCommands: () => new Promise<void>((ok) => ((soltar = ok), registrando())),
      getUpdates: async () => void consultas++,
    },
  });
  const ligando = t.ligar();
  await chegou;
  await t.desligar();
  soltar();
  await ligando;
  await pausa(10);
  assert.equal(consultas, 0);

  let erros = 0;
  const u = new TransporteTelegram({ token: "ficticio", esperaErroBaseMs: 1 });
  Object.assign(u, {
    api: {
      getMe: async () => ({ id: 1 }),
      setMyCommands: async () => {},
      getUpdates: async () => {
        erros++;
        throw new Error("sem rede");
      },
    },
  });
  await u.ligar();
  await pausa(150);
  const sinal = (u as unknown as { controlador: AbortController }).controlador.signal;
  assert.ok(erros >= 3, `${erros} erros`);
  assert.ok(getEventListeners(sinal, "abort").length <= 1);
  await u.desligar();
});

test("pedidos e perguntas vencidos não ficam na memória", async () => {
  let agora = 0;
  const interacoes = new GerenciadorInteracoesCanais({ agora: () => agora, segredosAtivos: () => [] } as unknown as ContextoInteracoes);
  const transporte = { enviar: async () => {} } as unknown as Transporte;
  const destino = { canalId: "c", externo: "1", tipoContato: "pessoa" as const };
  const perguntar = (i: number) =>
    interacoes.enviarPergunta({ id: `m${i}`, pergunta: { titulo: "?", opcoes: [] } } as never, destino, transporte);
  for (let i = 0; i < 50; i++) await perguntar(i);
  agora = 3 * PRAZO_INTERACAO_MS;
  await perguntar(50);
  const dentro = interacoes as unknown as { abertas: Map<string, unknown>; porMensagem: Map<string, string> };
  assert.equal(dentro.abertas.size, 1);
  assert.equal(dentro.porMensagem.size, 1);
});
