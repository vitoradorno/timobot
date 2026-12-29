import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { Hono } from "hono";
import { DadosDaTarefa } from "../servidor/cerebro/trava.ts";
import type { Rotina } from "../compartilhado/tipos.ts";
import { Barramento } from "../servidor/barramento.ts";
import { abrirBanco } from "../servidor/dados/banco.ts";
import { RepoBots } from "../servidor/dados/bots.ts";
import { RepoConhecimento } from "../servidor/dados/conhecimento.ts";
import { ROTINAS as FERRAMENTAS_ROTINAS } from "../servidor/mcp/ferramentas/rotinas.ts";
import type { ContextoRodadaMcp, ServicosMcp } from "../servidor/mcp/tipos.ts";
import {
  AgendadorRotinas,
  type AvisoParaVoceRotina,
  type ResultadoAcionamentoRotina,
} from "../servidor/rotinas.ts";
import type { AmbienteDoEspaco } from "../servidor/rotas/ambiente.ts";
import type { DependenciasRotas } from "../servidor/rotas/comum.ts";
import { registrarGatilhos } from "../servidor/rotas/gatilhos.ts";
import { registrarRotinas } from "../servidor/rotas/rotinas.ts";

function criarAmbiente() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-rotinas-conf-"));
  const db = abrirBanco(path.join(dir, "timobot.db"));
  const barramento = new Barramento();
  const repoBots = new RepoBots(db);
  const bot = repoBots.criar({
    nome: "Clara de Operações",
    forma: "bolinha",
    cor: "azul",
    motor: "simulado",
  });
  const repoConhecimento = new RepoConhecimento(db, () => "https://bots.exemplo.com/e/e_0123456789ab");
  const agendador = new AgendadorRotinas(repoConhecimento, barramento);

  const limpar = () => {
    agendador.pararTudo();
    barramento.fecharTodos();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  };

  return { dir, db, barramento, repoBots, bot, repoConhecimento, repoRotinas: repoConhecimento.rotinas, agendador, limpar };
}

function esperar(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

describe("conferência sem IA (comando e página via filtro)", () => {
  it("pula IA quando saída é vazia ou igual, chama IA com diferença quando muda e avisa após 3 erros seguidos", async () => {
    const amb = criarAmbiente();
    try {
      const chamadasIa: string[] = [];
      const avisos: AvisoParaVoceRotina[] = [];
      let saidaComando = "";
      let codigoComando = 0;

      amb.agendador.iniciar({
        executarComandoComputador: async () => ({
          codigo: codigoComando,
          saida: saidaComando,
          motivo: "terminou",
        }),
        avisarParaVoce: (a) => avisos.push(a),
        acionarRotina: async ({ mensagem }) => {
          chamadasIa.push(mensagem);
          return { rodadaId: "rd_c", resultado: "concluida", texto: "avisei", mensagemId: "msg_c" };
        },
      });

      const r = amb.repoRotinas.criar({
        botId: amb.bot.id,
        nome: "Novos pedidos",
        instrucoes: "Avise os pedidos novos.",
        cron: "*/15 * * * *",
        fuso: "America/Sao_Paulo",
        quando: "A cada 15 minutos",
        conferencia: { tipo: "comando", valor: "python3 conferir.py" },
      });

      saidaComando = "   \n ";
      const e1 = await amb.agendador.executarRotina(r.id);
      assert.equal(e1?.resultado, "sem_novidade");
      assert.equal(chamadasIa.length, 0);

      saidaComando = "Pedido #101\nPedido #102";
      const e2 = await amb.agendador.executarRotina(r.id);
      assert.equal(e2?.resultado, "concluida");
      assert.equal(chamadasIa.length, 1);
      assert.match(chamadasIa[0], /Pedido #101/);

      const e3 = await amb.agendador.executarRotina(r.id);
      assert.equal(e3?.resultado, "sem_novidade");
      assert.equal(chamadasIa.length, 1);

      saidaComando = "Pedido #101\nPedido #102\nPedido #103";
      const e4 = await amb.agendador.executarRotina(r.id);
      assert.equal(e4?.resultado, "concluida");
      assert.equal(chamadasIa.length, 2);
      assert.match(chamadasIa[1], /\+ Pedido #103/);

      saidaComando = "Pedido #999";
      const teste = await amb.agendador.testarConferencia(amb.bot.id, r.conferencia!, r.id);
      assert.equal(teste.ok, true);
      assert.equal(teste.situacao, "novidade");
      assert.equal(chamadasIa.length, 2);

      codigoComando = 2;
      saidaComando = "erro de banco";
      await amb.agendador.executarRotina(r.id);
      await amb.agendador.executarRotina(r.id);
      assert.equal(avisos.length, 0);
      await amb.agendador.executarRotina(r.id);
      assert.equal(avisos.length, 1);
      assert.match(avisos[0].titulo, /falhou 3 vezes/);
    } finally {
      amb.limpar();
    }
  });

  it("baixa página pelo filtro de rede, ignora script/style e bloqueia endereço interno", async () => {
    let htmlAtual =
      "<html><head><style>body{color:red}</style></head><body><script>var x=1;</script><h1>Status</h1><p>Tudo normal</p></body></html>";
    const srv = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(htmlAtual);
    });
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", () => ok()));
    const porta = (srv.address() as { port: number }).port;

    const amb = criarAmbiente();
    try {
      const chamadasIa: string[] = [];
      amb.agendador.iniciar({
        filtroLiberados: [`127.0.0.1:${porta}`],
        acionarRotina: async ({ mensagem }) => {
          chamadasIa.push(mensagem);
          return { rodadaId: null, resultado: "concluida", texto: "ok", mensagemId: null };
        },
      });

      const r = amb.repoRotinas.criar({
        botId: amb.bot.id,
        nome: "Vigiar página",
        instrucoes: "Avise mudanças.",
        cron: "0 * * * *",
        fuso: "America/Sao_Paulo",
        quando: "A cada hora",
        conferencia: { tipo: "pagina", valor: `http://127.0.0.1:${porta}/status` },
      });

      const e1 = await amb.agendador.executarRotina(r.id);
      assert.equal(e1?.resultado, "concluida");
      assert.equal(chamadasIa.length, 1);
      assert.match(chamadasIa[0], /Tudo normal/);
      assert.doesNotMatch(chamadasIa[0], /var x=1/);

      htmlAtual =
        "<html><head><style>body{color:blue}</style></head><body><script>var x=999;</script><h1>Status</h1><p>Tudo normal</p></body></html>";
      const e2 = await amb.agendador.executarRotina(r.id);
      assert.equal(e2?.resultado, "sem_novidade");
      assert.equal(chamadasIa.length, 1);

      htmlAtual = "<html><body><h1>Status</h1><p>Manutenção programada</p></body></html>";
      const e3 = await amb.agendador.executarRotina(r.id);
      assert.equal(e3?.resultado, "concluida");
      assert.equal(chamadasIa.length, 2);
      assert.match(chamadasIa[1], /\+ Manutenção programada/);

      const bloqueado = await amb.agendador.testarConferencia(amb.bot.id, {
        tipo: "pagina",
        valor: "http://169.254.169.254/latest/meta-data/",
      });
      assert.equal(bloqueado.ok, false);
      assert.equal(bloqueado.situacao, "erro");
      assert.match(bloqueado.erro ?? "", /bloqueado/i);
    } finally {
      amb.limpar();
      await new Promise<void>((ok) => srv.close(() => ok()));
    }
  });
});

describe("concorrência, falhas seguidas, histórico e rotas/MCP", () => {
  it("nunca executa a mesma rotina duas vezes ao mesmo tempo, pausa após 3 falhas seguidas e mantém últimas 100 execuções", async () => {
    const amb = criarAmbiente();
    try {
      const avisos: AvisoParaVoceRotina[] = [];
      let liberarPrimeira!: () => void;
      let bloquear = true;
      let modoResultado: ResultadoAcionamentoRotina["resultado"] = "concluida";
      let totalChamadas = 0;

      amb.agendador.iniciar({
        avisarParaVoce: (a) => avisos.push(a),
        acionarRotina: async () => {
          totalChamadas += 1;
          if (bloquear) {
            bloquear = false;
            await new Promise<void>((r) => {
              liberarPrimeira = r;
            });
          }
          return {
            rodadaId: `rd_${totalChamadas}`,
            resultado: modoResultado,
            texto: modoResultado === "erro" ? "Falha de conexão com a planilha" : "Tudo certo",
            mensagemId: null,
          };
        },
      });

      const r = amb.repoRotinas.criar({
        botId: amb.bot.id,
        nome: "Fechamento",
        instrucoes: "Fechar caixa.",
        cron: "0 18 * * *",
        fuso: "America/Sao_Paulo",
        quando: "Todos os dias às 18:00",
      });

      const p1 = amb.agendador.executarRotina(r.id);
      await esperar(10);
      assert.equal(amb.agendador.estaRodando(r.id), true);
      const p2 = await amb.agendador.executarRotina(r.id);
      assert.equal(p2, null);
      const manual = await amb.agendador.executarAgora(r.id);
      assert.equal(manual.ok, false);
      if (!manual.ok) assert.equal(manual.status, 409);

      liberarPrimeira();
      await p1;
      assert.equal(totalChamadas, 1);

      modoResultado = "erro";
      await amb.agendador.executarRotina(r.id);
      assert.equal(amb.repoRotinas.buscar(r.id)!.ativa, true);
      await amb.agendador.executarRotina(r.id);
      assert.equal(amb.repoRotinas.buscar(r.id)!.ativa, true);
      await amb.agendador.executarRotina(r.id);

      const pausada = amb.repoRotinas.buscar(r.id)!;
      assert.equal(pausada.ativa, false);
      assert.match(pausada.pausadaPor ?? "", /3 falhas seguidas/);
      assert.equal(avisos.length, 1);
      assert.equal(avisos[0].rotinaId, r.id);

      const religada = amb.repoRotinas.atualizar(r.id, { ativa: true })!;
      assert.equal(religada.ativa, true);
      assert.equal(religada.pausadaPor, null);

      const baseTs = Date.now() + 60_000;
      for (let i = 0; i < 108; i++) {
        amb.repoRotinas.registrarExecucao(r.id, {
          rodadaId: null,
          em: new Date(baseTs + i * 1000).toISOString(),
          resultado: "concluida",
          texto: `exec ${i}`,
          mensagemId: null,
        });
      }
      const hist = amb.repoRotinas.listarExecucoes(r.id);
      assert.equal(hist.length, 100);
      assert.equal(hist[0].texto, "exec 107");
    } finally {
      amb.limpar();
    }
  });

  it("atende CRUD, histórico, conferência, webhook e ferramentas MCP com os campos novos", async () => {
    const amb = criarAmbiente();
    try {
      amb.agendador.iniciar({
        executarComandoComputador: async () => ({ codigo: 0, saida: "ok 123", motivo: "terminou" }),
        acionarRotina: async () => ({
          rodadaId: "rd_api",
          resultado: "concluida",
          texto: "Resumo pronto",
          mensagemId: "msg_api",
        }),
      });

      const app = new Hono<AmbienteDoEspaco>();
      const api = new Hono<AmbienteDoEspaco>();
      const deps = {
        repoBots: amb.repoBots,
        repoConhecimento: amb.repoConhecimento,
        agendador: amb.agendador,
        barramento: amb.barramento,
      } as unknown as DependenciasRotas;

      registrarGatilhos(app, deps);
      registrarRotinas(api, deps);
      app.route("/api", api);

      const resCriar = await app.request(`/api/bots/${amb.bot.id}/rotinas`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nome: "Webhook CRM",
          instrucoes: "Classifique o lead.",
          gatilho: { tipo: "chamada" },
          conferencia: { tipo: "comando", valor: "echo ok" },
        }),
      });
      assert.equal(resCriar.status, 201);
      const criada = (await resCriar.json()) as Rotina;
      assert.ok(criada.enderecoChamada);
      const codigo = criada.enderecoChamada.split("/gatilhos/")[1];

      // A15: o pedido que chega com o corpo atrasado não desfaz o que outra aba gravou. A16: frase que não se entende é recusada.
      const horaria = amb.repoRotinas.criar({ botId: amb.bot.id, nome: "Manhã", instrucoes: "x", cron: "0 9 * * *", fuso: "America/Sao_Paulo", quando: "Todos os dias às 9:00" });
      const patch = (corpo: BodyInit) =>
        app.request(`/api/rotinas/${horaria.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: corpo, duplex: "half" } as RequestInit);
      let soltar!: () => void;
      const lento = patch(new ReadableStream({
        async start(c) {
          await new Promise<void>((ok) => (soltar = ok));
          c.enqueue(new TextEncoder().encode(JSON.stringify({ nome: "Outro nome" })));
          c.close();
        },
      }));
      await esperar(10);
      assert.equal((await patch(JSON.stringify({ cron: "0 15 * * *" }))).status, 200);
      soltar();
      assert.equal((await lento).status, 200);
      assert.equal(amb.repoRotinas.buscar(horaria.id)!.cron, "0 15 * * *");
      const antes = amb.repoRotinas.buscar(horaria.id)!;
      assert.equal((await patch(JSON.stringify({ quando: "horário a combinar" }))).status, 400);
      assert.equal(amb.repoRotinas.buscar(horaria.id)!.quando, antes.quando);
      amb.repoRotinas.remover(horaria.id);

      const resHook = await app.request(`/gatilhos/${codigo}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": "k1" },
        body: JSON.stringify({ cliente: "Padaria São Jorge" }),
      });
      assert.equal(resHook.status, 202);
      await esperar(30);

      const resHist = await app.request(`/api/rotinas/${criada.id}/execucoes`);
      assert.equal(resHist.status, 200);
      const hist = (await resHist.json()) as Array<{ resultado: string }>;
      assert.equal(hist.length, 1);
      assert.equal(hist[0].resultado, "concluida");

      const resConf = await app.request(`/api/rotinas/${criada.id}/testar-conferencia`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      assert.equal(resConf.status, 200);
      const conf = (await resConf.json()) as { ok: boolean; situacao: string };
      assert.equal(conf.ok, true);
      assert.equal(conf.situacao, "sem_novidade");

      const resRodar = await app.request(`/api/rotinas/${criada.id}/rodar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aguardar: true }),
      });
      assert.equal(resRodar.status, 202);
      const rodarJson = (await resRodar.json()) as { ok: boolean; resultado: string };
      assert.equal(rodarJson.ok, true);
      assert.equal(rodarJson.resultado, "sem_novidade");

      const criarTool = FERRAMENTAS_ROTINAS.find((f) => f.nome === "criar_rotina")!;
      assert.match(criarTool.descricao, /conferencia|conferência/i);

      const ctxFake = {
        botId: amb.bot.id,
        conversaId: amb.bot.id,
        rodadaId: "rd_mcp",
        mostrouAlgo: false,
        dados: new DadosDaTarefa(),
      } as unknown as ContextoRodadaMcp;
      const servFake = {
        repoBots: amb.repoBots,
        repoConhecimento: amb.repoConhecimento,
        agendador: amb.agendador,
        barramento: amb.barramento,
        repoMensagens: {
          ultimaDaConversa: () => null,
          criar: () => ({ id: "m1" }),
        },
      } as unknown as ServicosMcp;

      const mcpRes = await criarTool.executar(
        {
          nome: "Resumo semanal",
          instrucoes: "Faça um resumo curto.",
          quando: "Toda segunda e quinta às 9:00",
          conferencia: { tipo: "comando", valor: "echo novidade" },
        },
        ctxFake,
        servFake,
        new AbortController().signal,
      );
      assert.equal(mcpRes.erro, undefined);
      const rotMcp = JSON.parse(mcpRes.texto) as Rotina;
      assert.equal(rotMcp.cron, "0 9 * * 1,4");
      assert.deepEqual(rotMcp.conferencia, { tipo: "comando", valor: "echo novidade" });
    } finally {
      amb.limpar();
    }
  });
});
