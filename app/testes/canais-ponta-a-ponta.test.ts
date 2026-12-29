import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { Canal, ContatoDoCanal } from "../compartilhado/canais.ts";
import type { Mensagem, Rotina } from "../compartilhado/tipos.ts";
import { TransporteTelegram } from "../servidor/canais/telegram/transporte.ts";
import { type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";
import { subirTelegramFalso } from "./apoio/telegram-falso.ts";

const TOKEN = "123456789:AAH_tokenDePontaAPonta_98765";

async function esperarAte<T>(ler: () => T | Promise<T>, oQue: string, limiteMs = 15_000): Promise<NonNullable<T>> {
  const fim = Date.now() + limiteMs;
  for (;;) {
    const achado = await ler();
    if (achado) return achado;
    if (Date.now() > fim) throw new Error(`Não aconteceu a tempo: ${oQue}`);
    await new Promise((r) => setTimeout(r, 40));
  }
}

test("Telegram de mentira: permitir, conversar, licença por botão, arquivo nos dois sentidos e rotina de canal", async () => {
  const telegram = await subirTelegramFalso(0);
  process.env.TIMOBOT_TELEGRAM_API = telegram.url;
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-canais-pp-"));
  let s: ServidorDeTeste | null = null;
  try {
    s = await subirServidor({ pastaDados: pasta });
    const app = s;
    const api = <T>(caminho: string, corpo?: unknown, metodo?: string) =>
      app.dona.pedir<T>(`${app.url}/api${caminho}`, corpo, metodo);
    const bot = app.repoBots.listar()[0];
    const mensagens = async () => (await api<{ mensagens: Mensagem[] }>(`/conversas/${bot.id}/mensagens?limite=100`)).corpo.mensagens;

    const canal = (await api<Canal>("/canais", { tipo: "telegram", botId: bot.id, codigo: TOKEN })).corpo;
    assert.equal(canal.endereco, "@timo_teste_bot");

    // Quem não foi permitido recebe só o código, e nem o arquivo dele é guardado.
    telegram.escrever(9001, "Ana Beatriz", "", { document: { file_id: "d1", file_name: "nota.txt", mime_type: "text/plain", file_size: 30 } });
    await esperarAte(() => telegram.enviadas.length >= 1, "código de pareamento");
    assert.equal(fs.readdirSync(app.config.pastaAnexos).length, 0);
    const [pedido] = (await api<ContatoDoCanal[]>(`/canais/${canal.id}/contatos`)).corpo;
    assert.ok(telegram.enviadas[0].text.includes(pedido.codigo!));
    assert.equal((await api(`/contatos/${pedido.id}`, { estado: "permitido" }, "PATCH")).status, 200);

    const rotina = (await api<Rotina>(`/bots/${bot.id}/rotinas`, {
      nome: "Anotar orçamentos",
      instrucoes: "Anote o pedido.",
      gatilho: { tipo: "canal", canalId: canal.id, contem: "orçamento" },
    })).corpo;

    // Mensagem chega, vira mensagem na conversa com a marca do canal, o bot responde e a resposta sai.
    telegram.escrever(9001, "Ana Beatriz", "Preciso de um orcamento para sábado");
    const doCanal = await esperarAte(async () => (await mensagens()).find((m) => m.canal && m.texto.startsWith("Preciso")), "mensagem na conversa");
    assert.equal(doCanal.texto, "Preciso de um orcamento para sábado");
    assert.deepEqual(doCanal.canal, { canalId: canal.id, tipo: "telegram", contato: "Ana Beatriz" });
    await esperarAte(() => telegram.enviadas.some((m) => /Recebi sua mensagem/.test(m.text)), "resposta no Telegram");
    await esperarAte(() => app.repoConhecimento.rotinas.listarExecucoes(rotina.id).length, "rotina disparada pelo canal");

    // O que se escreve no app não sai no Telegram.
    const antes = telegram.enviadas.length;
    await api(`/conversas/${bot.id}/mensagens`, { texto: "só entre nós aqui no app" });
    await esperarAte(async () => (await mensagens()).some((m) => m.autor === "bot" && m.texto.includes("só entre nós")), "resposta no app");
    assert.equal(telegram.enviadas.slice(antes).some((m) => m.text.includes("só entre nós")), false);

    // Contato comum não libera o que o bot pede: sem botão, e o "1" não vale.
    const decisoes = async () => (await mensagens()).flatMap((m) => (m.aprovacao ? [m.aprovacao.decisao] : []));
    const pedirLicenca = () =>
      telegram.escrever(9001, "Ana Beatriz", '/usar pedir_permissao {"tool_name":"Bash","input":{"command":"git push origin main"}}\n/dizer Segui depois da sua resposta.');
    const botoes = () => telegram.enviadas.filter((m) => m.reply_markup);
    const noApp = async () => {
      const cartao = (await mensagens()).find((m) => m.aprovacao?.decisao === "pendente")!;
      assert.equal((await api(`/mensagens/${cartao.id}/decisao`, { permitir: false })).status, 200);
    };

    pedirLicenca();
    await esperarAte(() => telegram.enviadas.find((m) => /Quem responde é alguém do time/.test(m.text)), "aviso sem botão");
    assert.equal(botoes().length, 0);
    telegram.escrever(9001, "Ana Beatriz", "1");
    await esperarAte(async () => (await mensagens()).some((m) => m.canal && m.texto === "1"), "o 1 chega como mensagem comum");
    assert.equal((await decisoes()).includes("permitida"), false);

    // Com a marca do admin, o botão aparece; tirada no meio, ele não vale mais.
    assert.equal((await api(`/contatos/${pedido.id}`, { podeAprovar: true }, "PATCH")).status, 200);
    pedirLicenca();
    const primeira = await esperarAte(() => botoes()[0], "botões de licença");
    assert.equal((await api(`/contatos/${pedido.id}`, { podeAprovar: false }, "PATCH")).status, 200);
    telegram.apertar(9001, "Ana Beatriz", primeira.reply_markup!.inline_keyboard[0][0].callback_data);
    await esperarAte(() => telegram.avisosDeBotao.some((a) => /alguém do time/.test(a)), "botão recusado");
    assert.ok((await decisoes()).includes("pendente"));
    await noApp();

    // Marcado de novo: aperta, o bot segue e responde pelo mesmo caminho.
    await api(`/contatos/${pedido.id}`, { podeAprovar: true }, "PATCH");
    pedirLicenca();
    const licenca = await esperarAte(() => botoes()[1], "botões de licença de novo");
    const [permitir, negar] = licenca.reply_markup!.inline_keyboard[0];
    assert.deepEqual([permitir.text, negar.text], ["Permitir", "Negar"]);
    telegram.apertar(4444, "Intruso", permitir.callback_data);
    await esperarAte(() => telegram.avisosDeBotao.length > 1, "intruso recusado");
    telegram.apertar(9001, "Ana Beatriz", permitir.callback_data);
    await esperarAte(() => telegram.avisosDeBotao.includes("Permitido."), "licença aceita");
    await esperarAte(async () => (await decisoes()).includes("permitida"), "cartão permitido");

    // Texto longo sai em pedaços de até 4.096, sem marcação solta.
    const comprido = `**${"palavra muito repetida. ".repeat(260)}**`;
    const marca = telegram.enviadas.length;
    telegram.escrever(9001, "Ana Beatriz", `/usar listar_rotinas\n/dizer ${comprido}`);
    const repeticoes = () => telegram.enviadas.slice(marca).reduce((total, m) => total + (m.text.match(/repetida/g)?.length ?? 0), 0);
    await esperarAte(() => repeticoes() >= 260, "texto em pedaços", 90_000);
    await new Promise((r) => setTimeout(r, 1200));
    assert.equal(repeticoes(), 260, "nenhum pedaço sai repetido");
    assert.ok(telegram.enviadas.length - marca >= 2);
    for (const m of telegram.enviadas.slice(marca)) {
      assert.ok(m.text.length <= 4096, `pedaço de ${m.text.length}`);
      assert.equal((m.text.match(/<b>/g) ?? []).length, (m.text.match(/<\/b>/g) ?? []).length);
    }

    // Arquivo do celular chega na conversa; arquivo que o bot faz chega no celular.
    telegram.escrever(9001, "Ana Beatriz", "", { document: { file_id: "d2", file_name: "pedido.txt", mime_type: "text/plain", file_size: 30 } });
    const comAnexo = await esperarAte(async () => (await mensagens()).find((m) => m.canal && m.anexos.length), "anexo na conversa");
    assert.equal(comAnexo.anexos[0].nome, "pedido.txt");
    telegram.escrever(9001, "Ana Beatriz", '/usar documento_criar {"tipo":"texto","nome":"Pedido de sábado","markdown":"# Pedido\\n\\nDoze pães."}');
    await esperarAte(() => telegram.documentos.some((d) => d.includes(".docx")), "documento no Telegram", 30_000);
  } finally {
    await s?.fechar();
    await telegram.fechar();
    delete process.env.TIMOBOT_TELEGRAM_API;
    fs.rmSync(pasta, { recursive: true, force: true });
  }
});

test("Telegram: texto que cresce em streaming edita o que já saiu e só acrescenta o resto", async () => {
  const telegram = await subirTelegramFalso(0);
  try {
    const transporte = new TransporteTelegram({ token: TOKEN, baseUrl: telegram.url });
    const mensagensExternas: string[] = [];
    for (const vezes of [10, 200, 260, 420]) {
      await transporte.enviar("9001", { texto: "palavra muito repetida. ".repeat(vezes), mensagensExternas });
    }
    const juntas = telegram.enviadas.map((m) => m.text).join(" ");
    assert.equal(juntas.match(/repetida/g)?.length, 420);
    assert.equal(telegram.enviadas.length, mensagensExternas.length);
    assert.ok(telegram.enviadas.every((m) => m.text.length <= 4096));
  } finally {
    await telegram.fechar();
  }
});
