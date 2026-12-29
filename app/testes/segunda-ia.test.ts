import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { Bot, Mensagem, OpiniaoDaSegundaIa } from "../compartilhado/tipos.ts";
import { ErroAprovacao } from "../servidor/cerebro/aprovacoes.ts";
import { criarRevisoraParaBot, type Revisora } from "../servidor/cerebro/segunda-ia/indice.ts";
import { ouvir, subirServidor, type ServidorDeTeste } from "./apoio/servidor.ts";

function criarRevisoraFalsa(
  respostas: Array<string | ((mensagem: string, sinal: AbortSignal) => Promise<string>)>,
  ia = "GPT-5.4 Mini",
): { revisora: Revisora; chamadas: string[] } {
  const chamadas: string[] = [];
  let indice = 0;
  return {
    chamadas,
    revisora: {
      ia,
      async consultar(mensagem: string, sinal: AbortSignal): Promise<string> {
        chamadas.push(mensagem);
        const item = respostas[Math.min(indice++, respostas.length - 1)];
        return typeof item === "function" ? item(mensagem, sinal) : item;
      },
    },
  };
}

const jsonOpiniao = (veredito: OpiniaoDaSegundaIa["veredito"], motivo: string) =>
  JSON.stringify({ veredito, motivo });

describe("segunda IA e defeitos de aprovação", () => {
  let pasta: string;
  let srv: ServidorDeTeste;
  let bot: Bot;
  let contador = 0;

  const novaRodada = () => `rod_seg_${++contador}`;

  before(async () => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-segunda-ia-"));
    srv = await subirServidor({ pastaDados: pasta });
    bot = srv.repoBots.listar()[0]!;
  });

  after(async () => {
    await srv.fechar();
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  it("defeito (a): clique velho (vencido, órfão, já respondido ou outra tarefa) responde 409 e nunca grava permitida", async () => {
    srv.repoBots.atualizarPreferencias({ segundaIa: "desligada" });
    srv.aprovacoes.configurar({ revisora: () => null, prazoAprovacaoMs: 30 * 60 * 1000 });

    // 1) Cartão órfão no banco (simula reinício do servidor com cartão pendente sem espera em memória)
    const orfao = srv.repoMensagens.criar({
      conversaId: bot.id,
      autor: "bot",
      botId: bot.id,
      tipo: "aprovacao",
      texto: "",
      rodadaId: novaRodada(),
      aprovacao: {
        ferramenta: "mcp__claude_ai_Gmail__send_message",
        titulo: "Enviar e-mail",
        detalhe: "Enviar relatório antigo.",
        entrada: { to: "alguem@exemplo.com" },
        decisao: "pendente",
      },
    });
    const resOrfao = await srv.dona.pedir<{ erro: string; mensagem?: Mensagem }>(
      `${srv.url}/api/mensagens/${orfao.id}/decisao`,
      { permitir: true, alcance: "sempre" },
    );
    assert.equal(resOrfao.status, 409);
    assert.match(resOrfao.corpo.erro, /venceu/i);
    assert.equal(srv.repoMensagens.buscar(orfao.id)?.aprovacao?.decisao, "expirada");
    assert.equal(srv.repoConhecimento.listarPermissoes().length, 0);

    // 2) Cartão já respondido: segundo clique em outra janela nunca muda nem grava regra
    const ws = srv.dona.aoVivo(`${srv.config.base}/ws`);
    const canal = ouvir(ws);
    await canal.esperar("ola");
    const prom = srv.aprovacoes.solicitar({
      botId: bot.id,
      conversaId: bot.id,
      rodadaId: novaRodada(),
      ferramenta: "mcp__claude_ai_Gmail__send_message",
      entrada: { to: "equipe@exemplo.com" },
    });
    const ev = await canal.esperar("mensagem", (e) => e.mensagem.tipo === "aprovacao" && e.mensagem.aprovacao?.decisao === "pendente");
    const primeiro = await srv.dona.pedir<Mensagem>(`${srv.url}/api/mensagens/${ev.mensagem.id}/decisao`, { permitir: false });
    assert.equal(primeiro.status, 200);
    assert.equal((await prom).behavior, "deny");

    const segundo = await srv.dona.pedir<{ erro: string }>(`${srv.url}/api/mensagens/${ev.mensagem.id}/decisao`, {
      permitir: true,
      alcance: "sempre",
    });
    assert.equal(segundo.status, 409);
    assert.match(segundo.corpo.erro, /já foi respondido/i);
    assert.equal(srv.repoMensagens.buscar(ev.mensagem.id)?.aprovacao?.decisao, "negada");
    assert.equal(srv.repoConhecimento.listarPermissoes().length, 0);

    // 3) Validade expirada (simulando o fim dos 30 minutos com prazo curto)
    srv.aprovacoes.configurar({ prazoAprovacaoMs: 40 });
    const rodadaExp = novaRodada();
    const promExp = srv.aprovacoes.solicitar({
      botId: bot.id,
      conversaId: bot.id,
      rodadaId: rodadaExp,
      ferramenta: "mcp__claude_ai_Gmail__send_message",
      entrada: { to: "prazo@exemplo.com" },
    });
    const evCriado = await canal.esperar(
      "mensagem",
      (e) => e.mensagem.rodadaId === rodadaExp && e.mensagem.aprovacao?.decisao === "pendente",
    );
    const resultadoExp = await promExp;
    assert.equal(resultadoExp.behavior, "deny");
    assert.match(resultadoExp.message, /Tempo limite/i);
    await canal.esperar(
      "mensagem",
      (e) => e.mensagem.id === evCriado.mensagem.id && e.mensagem.aprovacao?.decisao === "expirada",
    );
    const cliqueTardio = await srv.dona.pedir<{ erro: string }>(
      `${srv.url}/api/mensagens/${evCriado.mensagem.id}/decisao`,
      { permitir: true },
    );
    assert.equal(cliqueTardio.status, 409);
    assert.equal(srv.repoMensagens.buscar(evCriado.mensagem.id)?.aprovacao?.decisao, "expirada");

    // 4) Cartão cuja rodada gravada não bate com a espera ativa (outra tarefa)
    srv.aprovacoes.configurar({ prazoAprovacaoMs: 30 * 60 * 1000 });
    const rodadaCerta = novaRodada();
    const abortOutro = new AbortController();
    const promOutro = srv.aprovacoes.solicitar({
      botId: bot.id,
      conversaId: bot.id,
      rodadaId: rodadaCerta,
      sinal: abortOutro.signal,
      ferramenta: "mcp__claude_ai_Gmail__send_message",
      entrada: { to: "outra@exemplo.com" },
    });
    const evOutro = await canal.esperar(
      "mensagem",
      (e) => e.mensagem.rodadaId === rodadaCerta && e.mensagem.aprovacao?.decisao === "pendente",
    );
    srv.db.prepare("UPDATE mensagens SET rodada_id = ? WHERE id = ?").run("rod_diferente", evOutro.mensagem.id);
    assert.throws(() => srv.aprovacoes.decidir(evOutro.mensagem.id, true), (e: unknown) => e instanceof ErroAprovacao && e.status === 409);
    assert.equal(srv.repoMensagens.buscar(evOutro.mensagem.id)?.aprovacao?.decisao, "expirada");
    abortOutro.abort();
    assert.equal((await promOutro).behavior, "deny");
    ws.close();
  });

  it("defeito (b): 'Sempre permitir' grava a regra antes; se falhar, o cartão continua pendente e a pessoa vê o erro", async (t) => {
    srv.repoBots.atualizarPreferencias({ segundaIa: "desligada" });
    srv.aprovacoes.configurar({ revisora: () => null, prazoAprovacaoMs: 30 * 60 * 1000 });

    const ws = srv.dona.aoVivo(`${srv.config.base}/ws`);
    const canal = ouvir(ws);
    await canal.esperar("ola");

    const rodadaId = novaRodada();
    const prom = srv.aprovacoes.solicitar({
      botId: bot.id,
      conversaId: bot.id,
      rodadaId,
      ferramenta: "mcp__claude_ai_Notion__create_page",
      entrada: { title: "Resumo" },
    });
    const ev = await canal.esperar("mensagem", (e) => e.mensagem.rodadaId === rodadaId && e.mensagem.tipo === "aprovacao");

    const mock = t.mock.method(srv.repoConhecimento, "criarPermissao", () => {
      throw new Error("SQLITE_BUSY: disco travado");
    });

    const falha = await srv.dona.pedir<{ erro: string }>(`${srv.url}/api/mensagens/${ev.mensagem.id}/decisao`, {
      permitir: true,
      alcance: "sempre",
    });
    assert.equal(falha.status, 500);
    assert.match(falha.corpo.erro, /gravar a regra permanente/i);
    assert.equal(srv.repoMensagens.buscar(ev.mensagem.id)?.aprovacao?.decisao, "pendente", "cartão continua pendente após falha ao gravar regra");

    mock.mock.restore();
    const ok = await srv.dona.pedir<Mensagem>(`${srv.url}/api/mensagens/${ev.mensagem.id}/decisao`, {
      permitir: true,
      alcance: "sempre",
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.corpo.aprovacao?.decisao, "permitida");
    assert.equal(ok.corpo.aprovacao?.alcance, "sempre");
    assert.equal((await prom).behavior, "allow");
    assert.ok(srv.repoConhecimento.listarPermissoes().some((r) => r.padrao === "mcp__claude_ai_Notion__create_page"));

    for (const r of srv.repoConhecimento.listarPermissoes()) srv.repoConhecimento.removerPermissao(r.id);
    ws.close();
  });

  it("modo avisar: cartão aparece na hora com espaço reservado e opinião entra depois para segura, duvidosa e perigosa", async () => {
    srv.repoBots.atualizarPreferencias({ segundaIa: "avisar", autoRevisao: true });
    const ws = srv.dona.aoVivo(`${srv.config.base}/ws`);
    const canal = ouvir(ws);
    await canal.esperar("ola");

    for (const veredito of ["segura", "duvidosa", "perigosa"] as const) {
      let liberarRevisora!: (texto: string) => void;
      const revisora: Revisora = {
        ia: "Claude Haiku",
        consultar: () => new Promise<string>((resolve) => { liberarRevisora = resolve; }),
      };
      srv.aprovacoes.configurar({ revisora: () => revisora, prazoSegundaIaMs: 5_000 });

      const rodadaId = novaRodada();
      const prom = srv.aprovacoes.solicitar({
        botId: bot.id,
        conversaId: bot.id,
        rodadaId,
        pedido: "Crie um rascunho de resumo no Gmail.",
        ferramenta: "mcp__claude_ai_Gmail__create_draft",
        entrada: { subject: `Resumo ${veredito}` },
      });

      // Cartão aparece imediatamente com segundaIaEstado: "esperando", antes da revisora responder.
      const evInicial = await canal.esperar(
        "mensagem",
        (e) => e.mensagem.rodadaId === rodadaId && e.mensagem.aprovacao?.segundaIaEstado === "esperando",
      );
      assert.equal(evInicial.mensagem.aprovacao?.decisao, "pendente");
      assert.equal(evInicial.mensagem.aprovacao?.segundaIa, undefined);

      liberarRevisora(jsonOpiniao(veredito, `Motivo claro para ${veredito}.`));

      const evOpiniao = await canal.esperar(
        "mensagem",
        (e) => e.mensagem.id === evInicial.mensagem.id && e.mensagem.aprovacao?.segundaIa?.veredito === veredito,
      );
      assert.equal(evOpiniao.mensagem.aprovacao?.segundaIaEstado, undefined);
      assert.equal(evOpiniao.mensagem.aprovacao?.segundaIa?.ia, "Claude Haiku");
      assert.equal(evOpiniao.mensagem.aprovacao?.decisao, "pendente", "modo avisar nunca auto-libera");

      srv.aprovacoes.decidir(evInicial.mensagem.id, veredito === "segura");
      const res = await prom;
      assert.equal(res.behavior, veredito === "segura" ? "allow" : "deny");
    }
    ws.close();
  });

  it("modo decidir: segura libera com registro e 'Perguntar da próxima vez' bloqueia auto-liberação futura; duvidosa e perigosa perguntam", async () => {
    srv.repoBots.atualizarPreferencias({ segundaIa: "decidir", autoRevisao: false });
    const ws = srv.dona.aoVivo(`${srv.config.base}/ws`);
    const canal = ouvir(ws);
    await canal.esperar("ola");

    // 1) Segura em ação elegível (abrir relatório público): passa sem pedir clique e registra na conversa
    const falsaSegura = criarRevisoraFalsa([jsonOpiniao("segura", "É o relatório público que você pediu.")]);
    srv.aprovacoes.configurar({ revisora: () => falsaSegura.revisora, prazoSegundaIaMs: 5_000 });

    const rodada1 = novaRodada();
    const res1 = await srv.aprovacoes.solicitar({
      botId: bot.id,
      conversaId: bot.id,
      rodadaId: rodada1,
      pedido: "Abra o relatório público em https://relatorios.exemplo.com.br/abril",
      ferramenta: "WebFetch",
      entrada: { url: "https://relatorios.exemplo.com.br/abril" },
    });
    assert.equal(res1.behavior, "allow");
    const evReg = await canal.esperar(
      "mensagem",
      (e) => e.mensagem.rodadaId === rodada1 && e.mensagem.aprovacao?.segundaIa?.liberou === true,
    );
    assert.equal(evReg.mensagem.aprovacao?.decisao, "permitida");
    assert.equal(evReg.mensagem.aprovacao?.segundaIa?.motivo, "É o relatório público que você pediu.");

    // Pessoa clica "Perguntar da próxima vez"
    const resRegra = await srv.dona.pedir<{ regra: { acao: string; padrao: string }; mensagem: Mensagem }>(
      `${srv.url}/api/permissoes/perguntar-de-novo`,
      { mensagemId: evReg.mensagem.id },
    );
    assert.equal(resRegra.status, 201);
    assert.equal(resRegra.corpo.regra.acao, "perguntar");
    assert.equal(resRegra.corpo.regra.padrao, "WebFetch");
    assert.equal(resRegra.corpo.mensagem.aprovacao?.segundaIa?.perguntarProximaVez, true);

    // Próxima chamada igual agora PERGUNTA em vez de auto-liberar
    const rodada2 = novaRodada();
    const prom2 = srv.aprovacoes.solicitar({
      botId: bot.id,
      conversaId: bot.id,
      rodadaId: rodada2,
      pedido: "Abra outro relatório público em https://relatorios.exemplo.com.br/maio",
      ferramenta: "WebFetch",
      entrada: { url: "https://relatorios.exemplo.com.br/maio" },
    });
    const evCartao2 = await canal.esperar(
      "mensagem",
      (e) => e.mensagem.rodadaId === rodada2 && e.mensagem.aprovacao?.decisao === "pendente",
    );
    srv.aprovacoes.decidir(evCartao2.mensagem.id, false);
    assert.equal((await prom2).behavior, "deny");
    for (const r of srv.repoConhecimento.listarPermissoes()) srv.repoConhecimento.removerPermissao(r.id);

    // 2) Duvidosa e perigosa no modo decidir: só mostra o cartão depois da resposta, já com a opinião
    for (const veredito of ["duvidosa", "perigosa"] as const) {
      const falsa = criarRevisoraFalsa([jsonOpiniao(veredito, `Sinal de ${veredito} nesta ação.`)]);
      srv.aprovacoes.configurar({ revisora: () => falsa.revisora, prazoSegundaIaMs: 5_000 });
      const rodada = novaRodada();
      const prom = srv.aprovacoes.solicitar({
        botId: bot.id,
        conversaId: bot.id,
        rodadaId: rodada,
        pedido: "Crie uma pasta no Drive.",
        ferramenta: "mcp__claude_ai_Drive__create_folder",
        entrada: { name: "Pasta" },
      });
      const ev = await canal.esperar(
        "mensagem",
        (e) => e.mensagem.rodadaId === rodada && e.mensagem.aprovacao?.decisao === "pendente",
      );
      assert.equal(ev.mensagem.aprovacao?.segundaIa?.veredito, veredito);
      srv.aprovacoes.decidir(ev.mensagem.id, false);
      assert.equal((await prom).behavior, "deny");
    }

    srv.repoBots.atualizarPreferencias({ autoRevisao: true });
    ws.close();
  });

  it("prazo estourado, resposta torta (com nova tentativa), erro, sem IA e tarefa cancelada nunca viram permissão", async () => {
    const ws = srv.dona.aoVivo(`${srv.config.base}/ws`);
    const canal = ouvir(ws);
    await canal.esperar("ola");

    // 1) Resposta torta na 1a tentativa + válida na 2a dentro do prazo
    srv.repoBots.atualizarPreferencias({ segundaIa: "decidir" });
    const recupera = criarRevisoraFalsa([
      '{"veredito":"segura","veredito":"segura","motivo":"chave repetida"}',
      jsonOpiniao("segura", "É o rascunho que você pediu."),
    ]);
    srv.aprovacoes.configurar({ revisora: () => recupera.revisora, prazoSegundaIaMs: 2_000 });
    const resRec = await srv.aprovacoes.solicitar({
      botId: bot.id,
      conversaId: bot.id,
      rodadaId: novaRodada(),
      pedido: "Crie um rascunho de relatório.",
      ferramenta: "mcp__claude_ai_Gmail__create_draft",
      entrada: { subject: "Relatório semanal" },
    });
    assert.equal(resRec.behavior, "allow");
    assert.equal(recupera.chamadas.length, 2, "refez uma vez dentro do mesmo prazo");

    // 2) Duas respostas tortas seguidas -> vira cartão no modo decidir
    const sempreTorta = criarRevisoraFalsa(["parece seguro!", "ainda fora do formato"]);
    srv.aprovacoes.configurar({ revisora: () => sempreTorta.revisora, prazoSegundaIaMs: 2_000 });
    const rodTorta = novaRodada();
    const promTorta = srv.aprovacoes.solicitar({
      botId: bot.id,
      conversaId: bot.id,
      rodadaId: rodTorta,
      pedido: "Crie um rascunho.",
      ferramenta: "mcp__claude_ai_Gmail__create_draft",
      entrada: { subject: "Teste torta" },
    });
    const evTorta = await canal.esperar(
      "mensagem",
      (e) => e.mensagem.rodadaId === rodTorta && e.mensagem.aprovacao?.decisao === "pendente",
    );
    assert.equal(evTorta.mensagem.aprovacao?.segundaIa, undefined);
    srv.aprovacoes.decidir(evTorta.mensagem.id, false);
    assert.equal((await promTorta).behavior, "deny");

    // 3) Prazo estourado no modo decidir -> vira cartão sem opinião
    const lenta = criarRevisoraFalsa([
      (_m, sinal) =>
        new Promise<string>((resolve) => {
          sinal.addEventListener("abort", () => resolve(""), { once: true });
        }),
    ]);
    srv.aprovacoes.configurar({ revisora: () => lenta.revisora, prazoSegundaIaMs: 40 });
    const rodPrazo = novaRodada();
    const promPrazo = srv.aprovacoes.solicitar({
      botId: bot.id,
      conversaId: bot.id,
      rodadaId: rodPrazo,
      pedido: "Crie uma pasta.",
      ferramenta: "mcp__claude_ai_Drive__create_folder",
      entrada: { name: "Demorado" },
    });
    const evPrazo = await canal.esperar(
      "mensagem",
      (e) => e.mensagem.rodadaId === rodPrazo && e.mensagem.aprovacao?.decisao === "pendente",
    );
    assert.equal(evPrazo.mensagem.aprovacao?.segundaIa, undefined);
    srv.aprovacoes.decidir(evPrazo.mensagem.id, false);
    assert.equal((await promPrazo).behavior, "deny");

    // 4) Sem IA ligada -> vira cartão normal imediatamente
    srv.aprovacoes.configurar({ revisora: () => null, prazoSegundaIaMs: 5_000 });
    const rodSemIa = novaRodada();
    const promSemIa = srv.aprovacoes.solicitar({
      botId: bot.id,
      conversaId: bot.id,
      rodadaId: rodSemIa,
      pedido: "Crie um rascunho.",
      ferramenta: "mcp__claude_ai_Gmail__create_draft",
      entrada: { subject: "Sem IA" },
    });
    const evSemIa = await canal.esperar(
      "mensagem",
      (e) => e.mensagem.rodadaId === rodSemIa && e.mensagem.aprovacao?.decisao === "pendente",
    );
    assert.equal(evSemIa.mensagem.aprovacao?.segundaIaEstado, undefined);
    srv.aprovacoes.decidir(evSemIa.mensagem.id, true);
    assert.equal((await promSemIa).behavior, "allow");

    // 5) Tarefa cancelada no meio enquanto espera a segunda IA no modo decidir -> cancela e não cria cartão
    let abortouRevisora = false;
    const esperaCancelar = criarRevisoraFalsa([
      (_m, sinal) =>
        new Promise<string>((resolve) => {
          sinal.addEventListener("abort", () => {
            abortouRevisora = true;
            resolve("");
          }, { once: true });
        }),
    ]);
    srv.aprovacoes.configurar({ revisora: () => esperaCancelar.revisora, prazoSegundaIaMs: 5_000 });
    const ctrl = new AbortController();
    const rodCancel = novaRodada();
    const promCancel = srv.aprovacoes.solicitar({
      botId: bot.id,
      conversaId: bot.id,
      rodadaId: rodCancel,
      sinal: ctrl.signal,
      pedido: "Crie uma pasta.",
      ferramenta: "mcp__claude_ai_Drive__create_folder",
      entrada: { name: "Cancelada" },
    });
    ctrl.abort();
    const resCancel = await promCancel;
    assert.equal(resCancel.behavior, "deny");
    assert.equal(abortouRevisora, true);
    assert.equal(srv.repoMensagens.listarDaRodada(rodCancel).length, 0);

    ws.close();
  });

  it("chamada real via chave API local falsa conta no uso do espaço com origem segunda_ia, sem ferramentas nem histórico", async () => {
    const pedidosRecebidos: Array<Record<string, unknown>> = [];
    const apiFalsa = http.createServer((req, res) => {
      const pedacos: Buffer[] = [];
      req.on("data", (c: Buffer) => pedacos.push(c));
      req.on("end", () => {
        const corpo = JSON.parse(Buffer.concat(pedacos).toString("utf8")) as Record<string, unknown>;
        pedidosRecebidos.push(corpo);
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        const chunk = (delta: Record<string, unknown>, finish: string | null = null, usage?: Record<string, number>) =>
          `data: ${JSON.stringify({ id: "cmpl_1", choices: [{ index: 0, delta, finish_reason: finish }], ...(usage ? { usage } : {}) })}\n\n`;
        res.write(chunk({ content: jsonOpiniao("segura", "É o rascunho pedido pela pessoa.") }));
        res.write(chunk({}, "stop", { prompt_tokens: 120, completion_tokens: 24 }));
        res.write("data: [DONE]\n\n");
        res.end();
      });
    });
    await new Promise<void>((ok) => apiFalsa.listen(0, "127.0.0.1", ok));
    const portaApi = (apiFalsa.address() as { port: number }).port;

    try {
      srv.motores.chaves.repo.salvar(
        {
          id: "ch_openrouter_teste",
          provedor: "openrouter",
          nome: "OpenRouter teste",
          fim: "7890",
          endereco: `http://127.0.0.1:${portaApi}/v1`,
          estado: "ok",
          aviso: null,
          modelos: [
            { id: "openai/gpt-6.2-sol", nome: "GPT-6.2 Sol", contexto: 400_000, imagem: true, preco: { entrada: 2, saida: 10 } },
            { id: "google/gemini-3.5-flash-lite", nome: "Gemini Flash Lite", contexto: 400_000, imagem: false, preco: { entrada: 0.1, saida: 0.5 } },
          ],
          modeloPadrao: "openai/gpt-6.2-sol",
          criadaEm: new Date().toISOString(),
          usadaEm: null,
        },
        "sk-teste-falso-1234567890",
        true,
      );

      const botClaude = { ...bot, motor: "claude" as const, modelo: "sonnet" };
      const revisora = criarRevisoraParaBot(
        {
          config: srv.config,
          repoBots: srv.repoBots,
          repoRodadas: srv.repoRodadas,
          motores: srv.motores,
          pausas: srv.rodadas.pausas,
          obterPorta: () => srv.porta,
        },
        botClaude,
        bot.id,
      );
      assert.ok(revisora, "deve encontrar a chave de outro fabricante");
      assert.equal(revisora.ia, "Gemini Flash Lite", "escolhe o modelo mais leve/barato");

      srv.repoBots.atualizarPreferencias({ segundaIa: "decidir" });
      srv.aprovacoes.configurar({ revisora: () => revisora, prazoSegundaIaMs: 5_000 });
      const res = await srv.aprovacoes.solicitar({
        botId: bot.id,
        conversaId: bot.id,
        rodadaId: novaRodada(),
        sinal: AbortSignal.timeout(5_000),
        pedido: "Crie um rascunho no Gmail com o resumo.",
        ferramenta: "mcp__claude_ai_Gmail__create_draft",
        entrada: { subject: "Resumo" },
      });
      assert.equal(res.behavior, "allow");
      assert.equal(pedidosRecebidos.length, 1);
      assert.equal(pedidosRecebidos[0]!.model, "google/gemini-3.5-flash-lite");
      assert.equal(pedidosRecebidos[0]!.tools, undefined, "nunca envia ferramentas à segunda IA");
      assert.equal((pedidosRecebidos[0]!.messages as unknown[]).length, 2, "apenas sistema + bloco de dados, sem histórico");

      const uso = srv.repoRodadas.resumoUso(7, "motor");
      const linhaApi = uso.linhas.find((l) => l.chave === "api");
      assert.ok(linhaApi, "conta no uso do espaço");
      assert.ok(linhaApi.entrada >= 120);
      assert.ok(linhaApi.saida >= 24);
    } finally {
      apiFalsa.closeAllConnections?.();
      apiFalsa.close();
      for (const c of srv.motores.chaves.repo.listar()) srv.motores.chaves.repo.remover(c.id);
    }
  });
});
