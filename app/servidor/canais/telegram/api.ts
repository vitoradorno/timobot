import { sanitizarSegredos } from "../cifra.ts";
import { LIMITE_ANEXO_BYTES } from "../pareamento.ts";
import type { AnexoCanal } from "../tipos.ts";

export interface TelegramUsuario {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
}

export interface TelegramChat {
  id: number;
  type: "private" | "group" | "supergroup" | "channel";
  title?: string;
  first_name?: string;
  last_name?: string;
  username?: string;
}

export interface TelegramEntidade {
  type: string;
  offset: number;
  length: number;
}

export interface TelegramFoto {
  file_id: string;
  file_size?: number;
  width: number;
  height: number;
}

export interface TelegramDocumento {
  file_id: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
}

export interface TelegramAudio {
  file_id: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
}

export interface TelegramMensagem {
  message_id: number;
  from?: TelegramUsuario;
  chat: TelegramChat;
  date: number;
  text?: string;
  caption?: string;
  entities?: TelegramEntidade[];
  caption_entities?: TelegramEntidade[];
  reply_to_message?: { from?: TelegramUsuario; message_id?: number };
  photo?: TelegramFoto[];
  document?: TelegramDocumento;
  voice?: TelegramAudio;
  audio?: TelegramAudio;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUsuario;
  message?: TelegramMensagem;
  data?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMensagem;
  callback_query?: TelegramCallbackQuery;
}

export interface BotaoInlineTelegram {
  text: string;
  callback_data: string;
}

export class ErroTelegram extends Error {
  readonly codigoHttp: number;
  readonly retryAfterSegundos: number | null;
  readonly permanente: boolean;

  constructor(mensagem: string, opcoes: { codigoHttp?: number; retryAfterSegundos?: number | null; permanente?: boolean } = {}) {
    super(mensagem);
    this.name = "ErroTelegram";
    this.codigoHttp = opcoes.codigoHttp ?? 0;
    this.retryAfterSegundos = opcoes.retryAfterSegundos ?? null;
    this.permanente = opcoes.permanente ?? false;
  }
}

export interface OpcoesApiTelegram {
  /** Endereço base da Bot API. Em testes aponta para o servidor falso local. */
  baseUrl?: string;
  /** Espera entre retentativas de 429; injetável em testes para rodar sem atraso real. */
  esperar?: (ms: number, sinal?: AbortSignal) => Promise<void>;
  /** Limite máximo de retentativas em 429 antes de propagar o erro. */
  maxTentativas429?: number;
  /** Escala para converter retry_after (segundos) em ms; padrão 1000. */
  escalaRetryMs?: number;
}

function esperarPadrao(ms: number, sinal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (sinal?.aborted) {
      reject(sinal.reason ?? new Error("Cancelado"));
      return;
    }
    const timer = setTimeout(() => {
      sinal?.removeEventListener("abort", aoAbortar);
      resolve();
    }, ms);
    const aoAbortar = () => {
      clearTimeout(timer);
      reject(sinal?.reason ?? new Error("Cancelado"));
    };
    sinal?.addEventListener("abort", aoAbortar, { once: true });
  });
}

/**
 * O sinal que desliga o canal vive meses e passa por milhares de pedidos; o `fetch` só solta o ouvinte dele
 * quando o lixo é coletado. Cada pedido ganha o próprio sinal, solto assim que a resposta chega.
 */
async function comSinalProprio<T>(sinal: AbortSignal | undefined, pedir: (proprio: AbortSignal) => Promise<T>): Promise<T> {
  const controle = new AbortController();
  const cortar = () => controle.abort(sinal?.reason);
  if (sinal?.aborted) cortar();
  else sinal?.addEventListener("abort", cortar, { once: true });
  try {
    return await pedir(controle.signal);
  } finally {
    sinal?.removeEventListener("abort", cortar);
  }
}

export class ApiTelegram {
  private readonly baseUrl: string;
  private readonly esperar: (ms: number, sinal?: AbortSignal) => Promise<void>;
  private readonly maxTentativas429: number;
  private readonly escalaRetryMs: number;

  constructor(
    private readonly token: string,
    opcoes: OpcoesApiTelegram = {},
  ) {
    this.baseUrl = (opcoes.baseUrl ?? "https://api.telegram.org").replace(/\/+$/, "");
    this.esperar = opcoes.esperar ?? esperarPadrao;
    this.maxTentativas429 = opcoes.maxTentativas429 ?? 3;
    this.escalaRetryMs = opcoes.escalaRetryMs ?? 1000;
  }

  /** Garante que o token nunca vaze em qualquer texto de erro retornado pela classe. */
  private limpar(texto: string): string {
    return sanitizarSegredos(texto, [this.token]);
  }

  private async chamar<T>(
    metodo: string,
    corpo?: Record<string, unknown> | FormData,
    sinal?: AbortSignal,
  ): Promise<T> {
    const url = `${this.baseUrl}/bot${this.token}/${metodo}`;
    let tentativa = 0;

    while (true) {
      let res: Response;
      try {
        const ehForm = corpo instanceof FormData;
        res = await comSinalProprio(sinal, (proprio) =>
          fetch(url, {
            method: corpo ? "POST" : "GET",
            headers: corpo && !ehForm ? { "Content-Type": "application/json" } : undefined,
            body: corpo ? (ehForm ? corpo : JSON.stringify(corpo)) : undefined,
            signal: proprio,
          }),
        );
      } catch (erro) {
        if (sinal?.aborted) throw erro;
        const msg = this.limpar(erro instanceof Error ? erro.message : "Falha de conexão com o Telegram.");
        throw new ErroTelegram(`Não consegui falar com o Telegram (${msg}).`);
      }

      const dados = (await res.json().catch(() => null)) as {
        ok?: boolean;
        result?: T;
        description?: string;
        error_code?: number;
        parameters?: { retry_after?: number };
      } | null;

      if (res.status === 429 || dados?.error_code === 429) {
        const retryAfter = Math.max(1, Number(dados?.parameters?.retry_after ?? res.headers.get("retry-after") ?? 1));
        if (tentativa < this.maxTentativas429) {
          tentativa++;
          await this.esperar(retryAfter * this.escalaRetryMs, sinal);
          continue;
        }
        throw new ErroTelegram(`O Telegram pediu para aguardar ${retryAfter}s antes de enviar de novo.`, {
          codigoHttp: 429,
          retryAfterSegundos: retryAfter,
        });
      }

      if (!res.ok || !dados?.ok) {
        const desc = this.limpar(dados?.description ?? `erro HTTP ${res.status}`);
        const codigo = dados?.error_code ?? res.status;
        if (codigo === 401 || codigo === 404) {
          throw new ErroTelegram("O código do bot no Telegram foi recusado. Confira no BotFather e tente de novo.", {
            codigoHttp: codigo,
            permanente: true,
          });
        }
        if (codigo === 409) {
          throw new ErroTelegram(
            "Outro aplicativo já está usando este mesmo bot do Telegram. Crie um bot só para o Timobot no BotFather.",
            { codigoHttp: 409 },
          );
        }
        throw new ErroTelegram(`O Telegram recusou o pedido: ${desc}`, { codigoHttp: codigo });
      }

      return dados.result as T;
    }
  }

  getMe(sinal?: AbortSignal): Promise<TelegramUsuario> {
    return this.chamar<TelegramUsuario>("getMe", undefined, sinal);
  }

  setMyCommands(commands: Array<{ command: string; description: string }>, sinal?: AbortSignal): Promise<boolean> {
    return this.chamar<boolean>("setMyCommands", { commands }, sinal);
  }

  getUpdates(offset: number, timeoutSegundos: number, sinal?: AbortSignal): Promise<TelegramUpdate[]> {
    return this.chamar<TelegramUpdate[]>(
      "getUpdates",
      {
        offset,
        timeout: timeoutSegundos,
        allowed_updates: ["message", "callback_query"],
      },
      sinal,
    );
  }

  sendMessage(params: {
    chat_id: string | number;
    text: string;
    parse_mode?: "HTML";
    reply_markup?: { inline_keyboard: BotaoInlineTelegram[][] };
    disable_web_page_preview?: boolean;
  }): Promise<TelegramMensagem> {
    return this.chamar<TelegramMensagem>("sendMessage", params);
  }

  editMessageText(params: {
    chat_id: string | number;
    message_id: number;
    text: string;
    parse_mode?: "HTML";
    reply_markup?: { inline_keyboard: BotaoInlineTelegram[][] };
  }): Promise<TelegramMensagem | boolean> {
    return this.chamar<TelegramMensagem | boolean>("editMessageText", params);
  }

  sendChatAction(chatId: string | number, action: "typing" = "typing"): Promise<boolean> {
    return this.chamar<boolean>("sendChatAction", { chat_id: chatId, action });
  }

  answerCallbackQuery(callbackQueryId: string, text?: string): Promise<boolean> {
    return this.chamar<boolean>("answerCallbackQuery", {
      callback_query_id: callbackQueryId,
      ...(text ? { text } : {}),
    });
  }

  async sendMedia(
    chatId: string | number,
    anexo: AnexoCanal,
    caption?: string,
  ): Promise<TelegramMensagem> {
    if (anexo.bytes.length > LIMITE_ANEXO_BYTES) {
      throw new ErroTelegram("O anexo passa de 20 MB e o Telegram não aceita arquivos maiores que isso.");
    }
    const form = new FormData();
    form.set("chat_id", String(chatId));
    const blob = new Blob([new Uint8Array(anexo.bytes)], { type: anexo.mime || "application/octet-stream" });

    let metodo = "sendDocument";
    let campo = "document";
    if (anexo.mime.startsWith("image/") && anexo.mime !== "image/svg+xml") {
      metodo = "sendPhoto";
      campo = "photo";
    } else if (anexo.mime.startsWith("audio/")) {
      metodo = "sendAudio";
      campo = "audio";
    }
    form.set(campo, blob, anexo.nome || "arquivo");
    if (caption) {
      form.set("caption", caption.slice(0, 1024));
      form.set("parse_mode", "HTML");
    }
    return this.chamar<TelegramMensagem>(metodo, form);
  }

  /** Baixa um arquivo do Telegram sem nunca expor o endereço (que carrega o token do bot). */
  async baixarArquivo(fileId: string, limiteBytes = LIMITE_ANEXO_BYTES, sinal?: AbortSignal): Promise<{ bytes: Buffer; nomeSugerido: string }> {
    const info = await this.chamar<{ file_id: string; file_path?: string; file_size?: number }>(
      "getFile",
      { file_id: fileId },
      sinal,
    );
    if (info.file_size && info.file_size > limiteBytes) {
      throw new ErroTelegram("O arquivo enviado passa de 20 MB e não pôde ser baixado.");
    }
    if (!info.file_path) {
      throw new ErroTelegram("O Telegram não devolveu o arquivo pedido.");
    }

    const urlArquivo = `${this.baseUrl}/file/bot${this.token}/${info.file_path.replace(/^\/+/, "")}`;
    let res: Response;
    try {
      res = await fetch(urlArquivo, { signal: sinal });
    } catch (erro) {
      if (sinal?.aborted) throw erro;
      throw new ErroTelegram("Não consegui baixar o arquivo do Telegram. Tente enviar de novo.");
    }

    if (!res.ok) {
      throw new ErroTelegram(`Não consegui baixar o arquivo do Telegram (erro ${res.status}).`, {
        codigoHttp: res.status,
      });
    }

    const tamanhoHeader = Number(res.headers.get("content-length") ?? 0);
    if (tamanhoHeader > limiteBytes) {
      throw new ErroTelegram("O arquivo enviado passa de 20 MB e não pôde ser baixado.");
    }

    const leitor = res.body?.getReader();
    if (!leitor) {
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > limiteBytes) {
        throw new ErroTelegram("O arquivo enviado passa de 20 MB e não pôde ser baixado.");
      }
      return { bytes: buf, nomeSugerido: info.file_path.split("/").pop() || "arquivo" };
    }

    const pedacos: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await leitor.read();
      if (done) break;
      total += value.byteLength;
      if (total > limiteBytes) {
        await leitor.cancel().catch(() => {});
        throw new ErroTelegram("O arquivo enviado passa de 20 MB e não pôde ser baixado.");
      }
      pedacos.push(value);
    }

    return {
      bytes: Buffer.concat(pedacos),
      nomeSugerido: info.file_path.split("/").pop() || "arquivo",
    };
  }
}
