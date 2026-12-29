import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { Canal, ContatoDoCanal } from "../compartilhado/canais.ts";
import type { EventoServidor } from "../compartilhado/tipos.ts";
import { Barramento } from "../servidor/barramento.ts";
import { GerenteDeCanais } from "../servidor/canais/gerente.ts";
import type { PonteDosBots } from "../servidor/canais/tipos.ts";
import { carregarConfig } from "../servidor/config.ts";
import { abrirBanco } from "../servidor/dados/banco.ts";
import { RepoBots } from "../servidor/dados/bots.ts";

class PonteSimples implements PonteDosBots {
  recebidas: Array<{ canal: Canal; contato: ContatoDoCanal; texto: string; anexos: Array<{ nome: string; mime: string; bytes: Buffer }> }> = [];
  private readonly ouvintes = new Set<(e: EventoServidor) => void>();

  async receber(m: {
    canal: Canal;
    contato: ContatoDoCanal;
    texto: string;
    anexos: Array<{ nome: string; mime: string; bytes: Buffer }>;
  }): Promise<{ mensagemId: string }> {
    this.recebidas.push(m);
    return { mensagemId: `m_${this.recebidas.length}` };
  }

  async responder(): Promise<void> {}
  parar(): void {}

  ouvir(fn: (e: EventoServidor) => void): () => void {
    this.ouvintes.add(fn);
    return () => this.ouvintes.delete(fn);
  }

  emitir(evento: EventoServidor): void {
    for (const fn of this.ouvintes) fn(evento);
  }
}

async function esperarAte(condicao: () => boolean, limiteMs: number): Promise<void> {
  const fim = Date.now() + limiteMs;
  while (!condicao()) {
    if (Date.now() > fim) throw new Error("Tempo esgotado esperando condição do teste.");
    await new Promise((r) => setTimeout(r, 15));
  }
}

test("Telegram falso local: getMe, 429 com retry_after, anexo > 20MB, download sem vazar token e offset após queda", async () => {
  const tokenValido = "123456789:AAH_tokenRealmenteSecretoDeTeste98765";
  const tokenInvalido = "111222333:AAH_tokenRecusadoSuperSecreto00000";

  const filaUpdates: Array<Record<string, unknown>> = [];
  const mensagensEnviadas: Array<{ chat_id: string | number; text: string; parse_mode?: string }> = [];
  const edicoesEnviadas: Array<{ chat_id: string | number; message_id: number; text: string }> = [];
  const offsetsRecebidos: number[] = [];
  let comandosRegistrados: Array<{ command: string; description: string }> = [];
  let devolver429NaProximaMensagem = true;
  let falharGetUpdatesUmaVez = true;

  const servidorTg = http.createServer(async (req, res) => {
    const url = req.url ?? "/";
    const chunks: Buffer[] = [];
    for await (const ch of req) chunks.push(ch as Buffer);
    const corpoTexto = Buffer.concat(chunks).toString("utf8");
    const corpo = corpoTexto.startsWith("{") ? (JSON.parse(corpoTexto) as Record<string, unknown>) : {};

    // Download de arquivo (carrega token no caminho, que nunca pode aparecer em log/erro).
    const matchArq = url.match(/^\/file\/bot([^/]+)\/(.+)$/);
    if (matchArq) {
      if (matchArq[1] !== tokenValido) {
        res.writeHead(401).end();
        return;
      }
      if (matchArq[2] === "docs/quebrado.pdf") {
        res.writeHead(500).end("falha interna");
        return;
      }
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end(Buffer.from("conteudo do arquivo"));
      return;
    }

    const match = url.match(/^\/bot([^/]+)\/([a-zA-Z0-9_]+)$/);
    if (!match) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error_code: 404, description: "Not Found" }));
      return;
    }

    const [, tokenReq, metodo] = match;
    if (tokenReq !== tokenValido) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error_code: 401, description: `Unauthorized for ${tokenReq}` }));
      return;
    }

    if (metodo === "getMe") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, result: { id: 777, is_bot: true, first_name: "Timo Bot", username: "timo_teste_bot" } }));
      return;
    }

    if (metodo === "setMyCommands") {
      comandosRegistrados = (corpo.commands as Array<{ command: string; description: string }>) ?? [];
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, result: true }));
      return;
    }

    if (metodo === "getFile") {
      const fid = String(corpo.file_id ?? "");
      const filePath = fid === "arquivo_quebrado" ? "docs/quebrado.pdf" : "docs/nota.txt";
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, result: { file_id: fid, file_path: filePath, file_size: 19 } }));
      return;
    }

    if (metodo === "getUpdates") {
      const offset = Number(corpo.offset ?? 0);
      offsetsRecebidos.push(offset);

      if (falharGetUpdatesUmaVez && offset > 0) {
        falharGetUpdatesUmaVez = false;
        res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error_code: 502, description: "Bad Gateway" }));
        return;
      }

      const pendentes = filaUpdates.filter((u) => Number(u.update_id) >= offset);
      if (pendentes.length > 0) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, result: pendentes }));
        return;
      }
      await new Promise((r) => setTimeout(r, 25));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, result: [] }));
      return;
    }

    if (metodo === "sendMessage") {
      if (devolver429NaProximaMensagem) {
        devolver429NaProximaMensagem = false;
        res.writeHead(429, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error_code: 429, description: "Too Many Requests", parameters: { retry_after: 1 } }));
        return;
      }
      mensagensEnviadas.push({
        chat_id: corpo.chat_id as string | number,
        text: String(corpo.text ?? ""),
        parse_mode: corpo.parse_mode as string | undefined,
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, result: { message_id: mensagensEnviadas.length, chat: { id: corpo.chat_id, type: "private" }, date: 1 } }));
      return;
    }

    if (metodo === "editMessageText") {
      edicoesEnviadas.push({
        chat_id: corpo.chat_id as string | number,
        message_id: Number(corpo.message_id),
        text: String(corpo.text ?? ""),
      });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, result: { message_id: Number(corpo.message_id), chat: { id: corpo.chat_id, type: "private" }, date: 1 } }));
      return;
    }

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, result: true }));
  });

  await new Promise<void>((resolve) => servidorTg.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${(servidorTg.address() as AddressInfo).port}`;
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-tg-test-"));
  const config = carregarConfig({ pastaDados: pasta, simuladoHabilitado: true });
  const db = abrirBanco(config.caminhoBanco);
  const repoBots = new RepoBots(db);
  const bot = repoBots.criar({ nome: "Timo", forma: "bolinha", cor: "preto", principal: true });
  const barramento = new Barramento();
  const ponte = new PonteSimples();

  const gerente = new GerenteDeCanais({
    db,
    config,
    ponte,
    barramento,
    buscarBot: () => ({ id: bot.id, nome: bot.nome }),
    opcoesTelegram: { baseUrl, escalaRetryMs: 10 },
  });
  gerente.iniciar();

  try {
    // 1. Token recusado: erro claro e sem vazar segredo.
    await assert.rejects(
      () => gerente.criar({ tipo: "telegram", botId: bot.id, codigo: tokenInvalido }),
      (erro: Error) => {
        assert.match(erro.message, /recusado/i);
        assert.equal(erro.message.includes(tokenInvalido), false);
        return true;
      },
    );

    // 2. Token válido: cria canal, registra comandos e nunca devolve o segredo na resposta.
    const canal = await gerente.criar({ tipo: "telegram", botId: bot.id, codigo: tokenValido });
    assert.equal(canal.endereco, "@timo_teste_bot");
    assert.equal(canal.fimSegredo, "••••8765");
    assert.equal(JSON.stringify(canal).includes(tokenValido), false);
    assert.deepEqual(
      comandosRegistrados.map((c) => c.command),
      ["start", "parar", "ajuda"],
    );

    // 3. Contato novo (com HTML no nome) -> passa por 429 retry_after e envia código de 6 letras.
    filaUpdates.push({
      update_id: 500,
      message: {
        message_id: 10,
        from: { id: 9001, first_name: "Ana <script>x</script>" },
        chat: { id: 9001, type: "private", first_name: "Ana <script>x</script>" },
        date: 1700000000,
        text: "Oi Timo!",
      },
    });
    await esperarAte(() => mensagensEnviadas.length >= 1, 2000);
    assert.equal(devolver429NaProximaMensagem, false);

    const contatos = gerente.listarContatos(canal.id)!;
    assert.equal(contatos.length, 1);
    assert.ok(mensagensEnviadas[0].text.includes(contatos[0].codigo!));

    // Permite Ana e aguarda a confirmação de liberação.
    gerente.atualizarContato(contatos[0].id, "permitido");
    await esperarAte(() => mensagensEnviadas.some((m) => /acesso foi liberado/i.test(m.text)), 2000);

    // 4. Anexo > 20 MB -> recusado educadamente sem encaminhar ao bot.
    filaUpdates.push({
      update_id: 501,
      message: {
        message_id: 11,
        from: { id: 9001, first_name: "Ana" },
        chat: { id: 9001, type: "private", first_name: "Ana" },
        date: 1700000001,
        document: { file_id: "grande_demais", file_name: "video.mp4", mime_type: "video/mp4", file_size: 25 * 1024 * 1024 },
      },
    });
    await esperarAte(() => mensagensEnviadas.some((m) => /20 MB/i.test(m.text)), 2000);
    assert.equal(ponte.recebidas.length, 0);

    // 5. Falha no download de arquivo nunca vaza o token na mensagem enviada ao usuário.
    filaUpdates.push({
      update_id: 502,
      message: {
        message_id: 12,
        from: { id: 9001, first_name: "Ana" },
        chat: { id: 9001, type: "private", first_name: "Ana" },
        date: 1700000002,
        document: { file_id: "arquivo_quebrado", file_name: "quebrado.pdf", mime_type: "application/pdf", file_size: 19 },
      },
    });
    await esperarAte(() => mensagensEnviadas.some((m) => /baixar o arquivo/i.test(m.text)), 2000);
    for (const m of mensagensEnviadas) {
      assert.equal(m.text.includes(tokenValido), false);
    }

    // 6. Queda e volta do gerente no mesmo banco: retoma do offset 503 sem repetir mensagens anteriores.
    await gerente.fechar();
    const gerente2 = new GerenteDeCanais({
      db,
      config,
      ponte,
      barramento,
      buscarBot: () => ({ id: bot.id, nome: bot.nome }),
      opcoesTelegram: { baseUrl, escalaRetryMs: 10 },
    });
    gerente2.iniciar();

    filaUpdates.push({
      update_id: 503,
      message: {
        message_id: 13,
        from: { id: 9001, first_name: "Ana" },
        chat: { id: 9001, type: "private", first_name: "Ana" },
        date: 1700000003,
        text: "Mensagem depois da volta",
      },
    });
    await esperarAte(() => ponte.recebidas.length >= 1, 2000);
    assert.equal(ponte.recebidas.length, 1);
    assert.match(ponte.recebidas[0].texto, /Mensagem depois da volta/);
    assert.ok(offsetsRecebidos.includes(503));

    // 7. Streaming no Telegram: envia mensagem parcial e atualiza via editMessageText até finalizar.
    ponte.emitir({
      tipo: "rodada",
      rodada: {
        id: "rod_stream",
        conversaId: bot.id,
        botId: bot.id,
        origem: "conversa",
        rotinaId: null,
        estado: "rodando",
        motor: "simulado",
        modelo: null,
        fonte: "conta",
        pessoaId: null,
        passos: [],
        uso: null,
        erro: null,
        iniciadaEm: new Date().toISOString(),
        terminadaEm: null,
      },
    });
    ponte.emitir({
      tipo: "mensagem",
      mensagem: {
        id: "m_stream",
        conversaId: bot.id,
        autor: "bot",
        botId: bot.id,
        tipo: "texto",
        texto: "Começo da resposta",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: null,
        itemId: null,
        evento: null,
        navegador: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: "rod_stream",
        parcial: true,
        criadaEm: new Date().toISOString(),
      },
    });
    await esperarAte(() => mensagensEnviadas.some((m) => m.text.includes("Começo da resposta")), 2000);

    ponte.emitir({ tipo: "mensagem.texto", id: "m_stream", conversaId: bot.id, acrescimo: " com mais detalhes" });
    ponte.emitir({
      tipo: "mensagem",
      mensagem: {
        id: "m_stream",
        conversaId: bot.id,
        autor: "bot",
        botId: bot.id,
        tipo: "texto",
        texto: "Começo da resposta com mais detalhes e **fim**.",
        citacao: null,
        anexos: [],
        pergunta: null,
        aprovacao: null,
        itemId: null,
        evento: null,
        navegador: null,
        cartao: null,
        pessoa: null,
        canal: null,
        reacao: null,
        rodadaId: "rod_stream",
        parcial: false,
        criadaEm: new Date().toISOString(),
      },
    });
    await esperarAte(() => edicoesEnviadas.some((e) => e.text.includes("<b>fim</b>")), 2000);
    assert.ok(edicoesEnviadas.length >= 1);

    await gerente2.fechar();
  } finally {
    await gerente.fechar();
    db.close();
    fs.rmSync(pasta, { recursive: true, force: true });
    await new Promise<void>((resolve) => servidorTg.close(() => resolve()));
  }
});
