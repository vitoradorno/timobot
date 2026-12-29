import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { criarGerenciadorDeCaixas } from "../servidor/computador/caixa/indice.ts";
import type { GerenciadorDeCaixas } from "../servidor/computador/caixa/tipos.ts";
import { pastaDoBot } from "../servidor/config.ts";
import { type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";

const RODAR = process.env.TIMOBOT_TESTE_DOCKER === "1";

async function lerBytesWs(ws: import("ws").WebSocket, minimo: number, prazoMs = 15_000): Promise<Buffer> {
  const pedacos: Buffer[] = [];
  let total = 0;
  return new Promise<Buffer>((resolve, reject) => {
    const prazo = setTimeout(() => {
      limpar();
      reject(new Error(`Tempo esgotado lendo ${minimo} bytes do RFB (recebidos: ${total})`));
    }, prazoMs);
    const aoDado = (d: import("ws").RawData) => {
      const buf = Buffer.isBuffer(d) ? d : Buffer.from(d as ArrayBuffer);
      pedacos.push(buf);
      total += buf.length;
      if (total >= minimo) {
        limpar();
        resolve(Buffer.concat(pedacos));
      }
    };
    const aoFechar = (cod: number) => {
      limpar();
      reject(new Error(`WebSocket fechou antes de entregar ${minimo} bytes (código ${cod})`));
    };
    const limpar = () => {
      clearTimeout(prazo);
      ws.off("message", aoDado);
      ws.off("close", aoFechar);
    };
    ws.on("message", aoDado);
    ws.once("close", aoFechar);
  });
}

describe("computador completo de ponta a ponta com Docker real", { skip: !RODAR }, () => {
  let pasta: string;
  let caixas: GerenciadorDeCaixas;
  let srv: ServidorDeTeste;
  let botId = "";

  before(async () => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-docker-e2e-"));
    caixas = criarGerenciadorDeCaixas("oficinamesa");
    const est = await caixas.verificar();
    assert.notEqual(est.situacao, "sem_docker", "Docker precisa estar acessível para TIMOBOT_TESTE_DOCKER=1");
    if (est.situacao !== "pronta") {
      await caixas.preparar();
    }
    assert.equal(caixas.estado().situacao, "pronta");

    srv = await subirServidor({
      pastaDados: pasta,
      porta: 18493,
      simuladoHabilitado: true,
      caixas,
    });
  });

  after(async () => {
    if (botId) await srv.computadores.esquecer(botId).catch(() => {});
    await srv?.fechar();
    await caixas?.desligarTodas();
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  it("cria planilha no terminal, abre um PDF na área de trabalho, tira foto, entrega, perde internet após ler anexo e aceita controle RFB", async () => {
    const bot = srv.repoBots.criar({ nome: "Timo Planilhas", motor: "simulado" });
    botId = bot.id;
    const pastaBot = pastaDoBot(srv.config, botId);

    const rodadaId = `rod_${crypto.randomBytes(4).toString("hex")}`;
    const parar = new AbortController();
    const ctx = srv.mcp.registrar({
      rodadaId,
      botId,
      conversaId: botId,
      principal: false,
      profundidade: 0,
      pastaBot,
      sinal: parar.signal,
      falarComBot: async () => "",
    });

    const chamar = async (name: string, args: Record<string, unknown> = {}) => {
      const res = await srv.fetch(`${srv.url}/mcp/${ctx.codigo}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      });
      const bruto = await res.text();
      const linha = bruto.split("\n").find((l) => l.startsWith("data:"));
      const corpo = JSON.parse(linha ? linha.slice(5) : bruto) as {
        result: { content: Array<{ type: string; text?: string; data?: string }>; isError?: boolean };
      };
      return {
        erro: corpo.result.isError === true,
        texto: corpo.result.content.find((c) => c.type === "text")?.text ?? "",
        imagem: corpo.result.content.find((c) => c.type === "image")?.data ?? null,
      };
    };

    try {
      // 1) Bot cria uma planilha .xlsx de verdade em /trabalho usando Python + openpyxl no terminal.
      const script = [
        "python3 - <<'PY'",
        "import openpyxl",
        "wb = openpyxl.Workbook()",
        "ws = wb.active",
        "ws.title = 'Vendas'",
        "ws.append(['Produto', 'Qtd', 'Unitario', 'Total'])",
        "ws.append(['Pao Frances', 120, 0.85, '=B2*C2'])",
        "ws.append(['Bolo de Fuba', 14, 24.0, '=B3*C3'])",
        "wb.save('/trabalho/vendas-padaria.xlsx')",
        "print('PLANILHA_CRIADA')",
        "PY",
      ].join("\n");

      const rTerm = await chamar("computador_terminal", {
        comando: script,
        titulo: "Criando planilha de vendas",
        segundos: 60,
      });
      assert.equal(rTerm.erro, false, rTerm.texto);
      assert.match(rTerm.texto, /PLANILHA_CRIADA/);
      assert.equal(fs.existsSync(path.join(pastaBot, "vendas-padaria.xlsx")), true);

      // Confere que a rota de arquivos lista e baixa a planilha criada dentro da caixa.
      const rBaixar = await srv.fetch(`${srv.url}/api/bots/${botId}/arquivos/baixar?caminho=vendas-padaria.xlsx`);
      assert.equal(rBaixar.status, 200);
      const bytesXlsx = Buffer.from(await rBaixar.arrayBuffer());
      assert.equal(bytesXlsx[0], 0x50); // ZIP magic "PK"
      assert.equal(bytesXlsx[1], 0x4b);

      // 2) Planilha não tem programa na área de trabalho, e a recusa ensina o caminho. PDF abre no navegador, e a foto mostra.
      const rPlanilha = await chamar("computador_tela", { abrir: "vendas-padaria.xlsx" });
      assert.equal(rPlanilha.erro, true);
      assert.match(rPlanilha.texto, /openpyxl/);
      const rPdf = await chamar("computador_terminal", { comando: "echo '# Vendas da padaria' > vendas.md && para-pdf vendas.md", titulo: "Montando o PDF", segundos: 60 });
      assert.equal(rPdf.erro, false, rPdf.texto);
      const rAbrir = await chamar("computador_tela", { abrir: "vendas.pdf" });
      assert.equal(rAbrir.erro, false, rAbrir.texto);
      const rFoto = await chamar("computador_tela");
      assert.equal(rFoto.erro, false, rFoto.texto);
      assert.ok(rFoto.imagem, "computador_tela precisa devolver imagem JPEG");
      const jpeg = Buffer.from(rFoto.imagem!, "base64");
      assert.equal(jpeg[0], 0xff);
      assert.equal(jpeg[1], 0xd8);

      // 3) Entrega a planilha na conversa via guardar_arquivo.
      const rEntrega = await chamar("guardar_arquivo", {
        caminho: "vendas-padaria.xlsx",
        nome: "Planilha de vendas da padaria",
      });
      assert.equal(rEntrega.erro, false, rEntrega.texto);

      // 4) Bot lê um anexo da pessoa -> internet do terminal cai na rede de verdade!
      ctx.dados.leu({ nome: "o anexo folha-sigilosa.csv" });
      const rBloq = await chamar("computador_terminal", {
        comando: `python3 -c "import urllib.request; print(urllib.request.urlopen('https://example.com', timeout=6).status)"`,
        titulo: "Tentando acessar a internet após ler anexo",
        segundos: 20,
      });
      assert.equal(rBloq.erro, true, "script Python não pode alcançar a internet depois de ler dado da pessoa");
      assert.match(rBloq.texto, /internet do terminal está desligada|403|Forbidden|proteger/i);

      // 5) Pessoa assiste à tela real por RFB, assume controle, clica e devolve.
      const wsTela = srv.dona.aoVivo(`${srv.config.base}/ws/computador/${botId}/tela`);
      const versao = await lerBytesWs(wsTela, 12);
      assert.match(versao.toString("ascii"), /^RFB 003\.008/);

      const rAssumir = await srv.dona.pedir(`${srv.config.base}/api/bots/${botId}/computador/controle`, { quem: "voce" });
      assert.equal(rAssumir.status, 200);
      assert.equal(rAssumir.corpo.controle, "voce");

      // Handshake RFB mínimo (versão -> segurança None -> ClientInit) e um clique de mouse (PointerEvent).
      wsTela.send(Buffer.from("RFB 003.008\n"));
      const tiposSeg = await lerBytesWs(wsTela, 2);
      assert.ok(tiposSeg[0] >= 1);
      wsTela.send(Buffer.from([1])); // SecurityType None
      await lerBytesWs(wsTela, 4); // SecurityResult (0)
      wsTela.send(Buffer.from([1])); // ClientInit shared=1
      await lerBytesWs(wsTela, 24); // ServerInit

      // PointerEvent (tipo 5): aperta e solta botão esquerdo em (400, 300).
      const cliqueBaixo = Buffer.from([5, 1, 0x01, 0x90, 0x01, 0x2c]);
      const cliqueCima = Buffer.from([5, 0, 0x01, 0x90, 0x01, 0x2c]);
      wsTela.send(cliqueBaixo);
      wsTela.send(cliqueCima);
      await new Promise((r) => setTimeout(r, 200));
      assert.equal(wsTela.readyState, wsTela.OPEN);

      const rDevolver = await srv.dona.pedir(`${srv.config.base}/api/bots/${botId}/computador/controle`, { quem: "bot" });
      assert.equal(rDevolver.status, 200);
      assert.equal(rDevolver.corpo.controle, "bot");

      wsTela.close();
    } finally {
      srv.mcp.encerrarNavegacao(ctx, "concluido");
      srv.mcp.revogar(ctx.codigo);
    }
  });
});
