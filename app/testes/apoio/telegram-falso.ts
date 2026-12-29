import http from "node:http";
import type { AddressInfo } from "node:net";

export interface MensagemAoTelegram {
  chat_id: string;
  text: string;
  reply_markup?: { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> };
}

/** Bot API de mentira: guarda o que o app mandou e entrega o que o "celular" escreveu. */
export async function subirTelegramFalso(porta: number) {
  const updates: Array<{ update_id: number } & Record<string, unknown>> = [];
  const enviadas: MensagemAoTelegram[] = [];
  const documentos: string[] = [];
  const avisosDeBotao: string[] = [];
  let proximo = 100;

  const servidor = http.createServer(async (req, res) => {
    const pedacos: Buffer[] = [];
    for await (const p of req) pedacos.push(p as Buffer);
    const bruto = Buffer.concat(pedacos).toString("utf8");
    const corpo = (bruto.startsWith("{") ? JSON.parse(bruto) : {}) as Record<string, unknown>;
    const metodo = (req.url ?? "").split("/").at(-1) ?? "";
    const responder = (result: unknown) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, result }));
    };

    if ((req.url ?? "").startsWith("/file/")) {
      res.end("conteudo do arquivo do celular");
    } else if (metodo === "getMe") {
      responder({ id: 777, is_bot: true, first_name: "Timo Bot", username: "timo_teste_bot" });
    } else if (metodo === "getUpdates") {
      const offset = Number(corpo.offset ?? 0);
      const pendentes = updates.filter((u) => u.update_id >= offset);
      if (pendentes.length === 0) await new Promise((r) => setTimeout(r, 25));
      responder(pendentes);
    } else if (metodo === "getFile") {
      responder({ file_id: corpo.file_id, file_path: "docs/nota.txt", file_size: 30 });
    } else if (metodo === "sendMessage") {
      enviadas.push({ ...(corpo as unknown as MensagemAoTelegram), chat_id: String(corpo.chat_id) });
      responder({ message_id: enviadas.length, chat: { id: corpo.chat_id, type: "private" }, date: 1 });
    } else if (metodo === "editMessageText") {
      const antes = enviadas[Number(corpo.message_id) - 1];
      if (antes) antes.text = String(corpo.text);
      responder({ message_id: corpo.message_id, chat: { id: corpo.chat_id, type: "private" }, date: 1 });
    } else if (metodo === "sendDocument" || metodo === "sendPhoto") {
      documentos.push(bruto);
      responder({ message_id: 900 + documentos.length, chat: { id: 1, type: "private" }, date: 1 });
    } else {
      if (metodo === "answerCallbackQuery" && corpo.text) avisosDeBotao.push(String(corpo.text));
      responder(true);
    }
  });
  await new Promise<void>((ok) => servidor.listen(porta, "127.0.0.1", ok));

  const pessoa = (id: number, nome: string) => ({ id, first_name: nome });
  return {
    url: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`,
    enviadas,
    documentos,
    avisosDeBotao,
    escrever(id: number, nome: string, texto: string, extra: Record<string, unknown> = {}) {
      const update_id = proximo++;
      updates.push({
        update_id,
        message: { message_id: update_id, from: pessoa(id, nome), chat: { id, type: "private", first_name: nome }, date: 1, text: texto, ...extra },
      });
    },
    apertar(id: number, nome: string, dados: string) {
      const update_id = proximo++;
      updates.push({
        update_id,
        callback_query: { id: `cb${update_id}`, from: pessoa(id, nome), data: dados, message: { message_id: 1, chat: { id, type: "private" }, date: 1 } },
      });
    },
    fechar: () => new Promise<void>((ok) => servidor.close(() => ok())),
  };
}
