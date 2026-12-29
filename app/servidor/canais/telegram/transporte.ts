import { setTimeout as pausa } from "node:timers/promises";
import { ARQUIVO_GRANDE, LIMITE_ANEXO_BYTES, limparNomeContato } from "../pareamento.ts";
import type {
  AnexoCanal,
  ConteudoSaida,
  MensagemRecebida,
  MudancaEstadoTransporte,
  Transporte,
} from "../tipos.ts";
import {
  ApiTelegram,
  type BotaoInlineTelegram,
  ErroTelegram,
  type OpcoesApiTelegram,
  type TelegramCallbackQuery,
  type TelegramMensagem,
  type TelegramUpdate,
  type TelegramUsuario,
} from "./api.ts";
import { dividirHtmlTelegram, escaparHtml, LIMITE_TEXTO_TELEGRAM, markdownParaHtmlTelegram } from "./formatacao.ts";

export interface OpcoesTransporteTelegram extends OpcoesApiTelegram {
  token: string;
  offsetInicial?: number;
  aoSalvarOffset?: (offset: number) => void;
  /** Tempo de espera de cada getUpdates em segundos; padrão 25 (menor em testes). */
  timeoutPollingSegundos?: number;
  /** Pausa mínima entre erros de rede no loop de polling. */
  esperaErroBaseMs?: number;
}

const COMANDOS_PADRAO = [
  { command: "start", description: "Começar conversa com o bot" },
  { command: "parar", description: "Parar o que o bot está fazendo" },
  { command: "ajuda", description: "Ver como falar com o bot" },
];

/** O Telegram recusa a mensagem inteira quando não entende a marcação; aí vai só o texto. */
const semMarcacao = (html: string) => html.replace(/<[^>]+>/g, "");
const ehMarcacaoRecusada = (erro: unknown) => erro instanceof Error && /can't parse entities/i.test(erro.message);

export class TransporteTelegram implements Transporte {
  aoReceber: ((mensagem: MensagemRecebida) => Promise<void> | void) | null = null;
  aoMudarEstado: ((mudanca: MudancaEstadoTransporte) => void) | null = null;

  private readonly api: ApiTelegram;
  private readonly timeoutPollingSegundos: number;
  private readonly esperaErroBaseMs: number;
  private readonly aoSalvarOffset?: (offset: number) => void;

  private offset: number;
  private botInfo: TelegramUsuario | null = null;
  private rodando = false;
  private controlador: AbortController | null = null;
  private promessaLoop: Promise<void> | null = null;

  constructor(opcoes: OpcoesTransporteTelegram) {
    this.api = new ApiTelegram(opcoes.token, opcoes);
    this.offset = opcoes.offsetInicial ?? 0;
    this.aoSalvarOffset = opcoes.aoSalvarOffset;
    this.timeoutPollingSegundos = opcoes.timeoutPollingSegundos ?? 25;
    this.esperaErroBaseMs = opcoes.esperaErroBaseMs ?? 1500;
  }

  async ligar(): Promise<void> {
    if (this.rodando) return;
    const controlador = new AbortController();
    this.controlador = controlador;
    this.aoMudarEstado?.({ estado: "ligando", aviso: null });

    const me = await this.api.getMe(controlador.signal);
    this.botInfo = me;
    const endereco = me.username ? `@${me.username}` : me.first_name || "Telegram";

    // Registra os comandos no menu do Telegram sem derrubar a conexão se falhar.
    await this.api.setMyCommands(COMANDOS_PADRAO, controlador.signal).catch(() => {});

    // Desligaram durante a partida: não pode voltar a consultar.
    if (controlador.signal.aborted) return;
    this.rodando = true;
    this.aoMudarEstado?.({ estado: "ligado", endereco, aviso: null });
    this.promessaLoop = this.loopPolling();
  }

  async desligar(): Promise<void> {
    this.rodando = false;
    this.controlador?.abort();
    this.controlador = null;
    if (this.promessaLoop) {
      await this.promessaLoop.catch(() => {});
      this.promessaLoop = null;
    }
  }

  async digitando(contato: string): Promise<void> {
    await this.api.sendChatAction(contato, "typing").catch(() => {});
  }

  async enviar(contato: string, conteudo: ConteudoSaida): Promise<{ externaId?: string } | void> {
    const botoes = this.montarTeclado(conteudo);

    let ultimaExternaId: string | undefined;

    if (conteudo.texto) {
      const partes = dividirHtmlTelegram(markdownParaHtmlTelegram(conteudo.texto), LIMITE_TEXTO_TELEGRAM);
      // Texto que cresceu em streaming: cada pedaço volta para a mensagem que já é dele.
      const ids = conteudo.mensagensExternas ?? [];
      for (let i = 0; i < partes.length; i++) {
        const teclado = i === partes.length - 1 ? botoes : undefined;
        if (ids[i]) await this.editarTrechoHtml(contato, Number(ids[i]), partes[i], teclado);
        else ids[i] = String((await this.enviarTrechoHtml(contato, partes[i], teclado)).message_id);
        ultimaExternaId = ids[i];
      }
    } else if (botoes && conteudo.aprovacao) {
      const html = `<b>${escaparHtml(conteudo.aprovacao.titulo)}</b>\n${escaparHtml(conteudo.aprovacao.detalhe)}`;
      const enviada = await this.api.sendMessage({
        chat_id: contato,
        text: html.slice(0, LIMITE_TEXTO_TELEGRAM),
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: botoes },
      });
      ultimaExternaId = String(enviada.message_id);
    }

    if (conteudo.anexos && conteudo.anexos.length > 0) {
      for (const anexo of conteudo.anexos) {
        const enviada = await this.api.sendMedia(contato, anexo);
        ultimaExternaId = String(enviada.message_id);
      }
    }

    return ultimaExternaId ? { externaId: ultimaExternaId } : undefined;
  }

  private async enviarTrechoHtml(
    contato: string,
    html: string,
    botoes?: BotaoInlineTelegram[][],
  ): Promise<TelegramMensagem> {
    const comum = { chat_id: contato, ...(botoes ? { reply_markup: { inline_keyboard: botoes } } : {}) };
    try {
      return await this.api.sendMessage({ ...comum, text: html, parse_mode: "HTML", disable_web_page_preview: true });
    } catch (erro) {
      if (!ehMarcacaoRecusada(erro)) throw erro;
      return this.api.sendMessage({ ...comum, text: semMarcacao(html), parse_mode: "HTML" });
    }
  }

  private async editarTrechoHtml(
    contato: string,
    id: number,
    html: string,
    botoes?: BotaoInlineTelegram[][],
  ): Promise<void> {
    const comum = { chat_id: contato, message_id: id, ...(botoes ? { reply_markup: { inline_keyboard: botoes } } : {}) };
    try {
      await this.api.editMessageText({ ...comum, text: html, parse_mode: "HTML" });
    } catch (erro) {
      if (erro instanceof Error && /message is not modified/i.test(erro.message)) return;
      if (!ehMarcacaoRecusada(erro)) throw erro;
      await this.api.editMessageText({ ...comum, text: semMarcacao(html), parse_mode: "HTML" });
    }
  }

  private montarTeclado(conteudo: ConteudoSaida): BotaoInlineTelegram[][] | undefined {
    if (conteudo.aprovacao) {
      return [
        [
          { text: "Permitir", callback_data: `ap:${conteudo.aprovacao.token}:1` },
          { text: "Negar", callback_data: `ap:${conteudo.aprovacao.token}:0` },
        ],
      ];
    }
    if (conteudo.opcoes && conteudo.opcoes.length > 0 && conteudo.perguntaToken) {
      return conteudo.opcoes.map((op, idx) => [
        {
          text: op.rotulo.slice(0, 64),
          callback_data: `pg:${conteudo.perguntaToken}:${idx}`,
        },
      ]);
    }
    return undefined;
  }

  private async loopPolling(): Promise<void> {
    let errosSeguidos = 0;

    while (this.rodando) {
      const sinal = this.controlador?.signal;
      try {
        const updates = await this.api.getUpdates(this.offset, this.timeoutPollingSegundos, sinal);
        if (errosSeguidos > 0) {
          errosSeguidos = 0;
          const endereco = this.botInfo?.username ? `@${this.botInfo.username}` : null;
          this.aoMudarEstado?.({ estado: "ligado", endereco, aviso: null });
        }
        for (const update of updates) {
          if (!this.rodando) break;
          // Salva o próximo offset antes de despachar para nunca repetir uma mensagem se o processo cair.
          const proximoOffset = update.update_id + 1;
          if (proximoOffset > this.offset) {
            this.offset = proximoOffset;
            this.aoSalvarOffset?.(this.offset);
          }
          await this.tratarUpdate(update);
        }
      } catch (erro) {
        if (!this.rodando || sinal?.aborted) break;
        errosSeguidos++;
        const permanente = erro instanceof ErroTelegram && erro.permanente;
        const aviso = erro instanceof Error ? erro.message : "A conexão com o Telegram caiu.";

        this.aoMudarEstado?.({
          estado: "erro",
          aviso,
          desconectadoPermanentemente: permanente,
        });

        if (permanente) {
          this.rodando = false;
          break;
        }

        const esperaMs =
          erro instanceof ErroTelegram && erro.retryAfterSegundos
            ? erro.retryAfterSegundos * 1000
            : Math.min(this.esperaErroBaseMs * 2 ** (errosSeguidos - 1), 30_000);

        // A pausa do Node tira o próprio ouvinte do sinal; rejeita quando desligam.
        await pausa(esperaMs, undefined, { signal: sinal }).catch(() => {});
      }
    }
  }

  private async tratarUpdate(update: TelegramUpdate): Promise<void> {
    if (update.callback_query) {
      await this.tratarCallback(update.callback_query);
      return;
    }
    if (update.message) {
      await this.tratarMensagem(update.message);
    }
  }

  private async tratarCallback(cb: TelegramCallbackQuery): Promise<void> {
    if (!cb.message || !cb.data) {
      await this.api.answerCallbackQuery(cb.id).catch(() => {});
      return;
    }
    const chat = cb.message.chat;
    const ehGrupo = chat.type === "group" || chat.type === "supergroup";
    const nomeContato = nomeDoChat(chat, cb.from);

    await this.aoReceber?.({
      externo: String(chat.id),
      nomeContato,
      tipoContato: ehGrupo ? "grupo" : "pessoa",
      remetenteExterno: String(cb.from.id),
      remetenteNome: nomeDoUsuario(cb.from),
      texto: "",
      anexos: [],
      mencionouBot: false,
      respondeuBot: false,
      callback: {
        id: cb.id,
        dados: cb.data,
        usuarioExterno: String(cb.from.id),
        responder: async (aviso?: string) => {
          await this.api.answerCallbackQuery(cb.id, aviso).catch(() => {});
        },
      },
    });
  }

  private async tratarMensagem(msg: TelegramMensagem): Promise<void> {
    // Ignora canais de transmissão e mensagens enviadas por outros bots.
    if (msg.chat.type === "channel" || msg.from?.is_bot) return;

    const ehGrupo = msg.chat.type === "group" || msg.chat.type === "supergroup";
    const textoBruto = (msg.text ?? msg.caption ?? "").trim();
    const entidades = msg.entities ?? msg.caption_entities ?? [];
    const usernameBot = this.botInfo?.username?.toLowerCase() ?? "";

    let mencionouBot = false;
    const respondeuBot = Boolean(this.botInfo?.id && msg.reply_to_message?.from?.id === this.botInfo.id);

    let comando: string | undefined;
    let textoLimpo = textoBruto;

    // Só os três registrados são comando. Qualquer outra barra é texto da pessoa.
    const matchCmd = textoBruto.match(/^\/(start|parar|ajuda)(?:@([a-zA-Z0-9_]+))?(?:\s+([\s\S]*))?$/i);
    if (matchCmd) {
      const cmdNome = matchCmd[1].toLowerCase();
      const cmdAlvo = matchCmd[2]?.toLowerCase();
      if (!cmdAlvo || (usernameBot && cmdAlvo === usernameBot)) {
        comando = cmdNome;
        if (cmdAlvo && usernameBot && cmdAlvo === usernameBot) mencionouBot = true;
        textoLimpo = (matchCmd[3] ?? "").trim();
      }
    }

    // Detecta menção por @username nas entidades ou no texto.
    if (usernameBot) {
      const alvoArroba = `@${usernameBot}`;
      if (textoBruto.toLowerCase().includes(alvoArroba)) {
        mencionouBot = true;
      }
      for (const ent of entidades) {
        if (ent.type === "mention") {
          const trecho = textoBruto.slice(ent.offset, ent.offset + ent.length).toLowerCase();
          if (trecho === alvoArroba) mencionouBot = true;
        }
      }
    }

    const arquivo = extrairArquivoMensagem(msg);
    if (!textoLimpo && !comando && !arquivo) return;

    await this.aoReceber?.({
      externo: String(msg.chat.id),
      nomeContato: nomeDoChat(msg.chat, msg.from),
      tipoContato: ehGrupo ? "grupo" : "pessoa",
      remetenteExterno: msg.from ? String(msg.from.id) : undefined,
      remetenteNome: msg.from ? nomeDoUsuario(msg.from) : undefined,
      texto: textoLimpo,
      anexos: [],
      ...(arquivo ? { baixarAnexos: () => this.baixar(arquivo) } : {}),
      mencionouBot,
      respondeuBot,
      comando,
    });
  }

  private async baixar(arquivo: NonNullable<ReturnType<typeof extrairArquivoMensagem>>): Promise<AnexoCanal[]> {
    if (arquivo.tamanho && arquivo.tamanho > LIMITE_ANEXO_BYTES) throw new Error(ARQUIVO_GRANDE);
    const baixado = await this.api.baixarArquivo(arquivo.fileId, LIMITE_ANEXO_BYTES, this.controlador?.signal);
    return [{ nome: arquivo.nome || baixado.nomeSugerido, mime: arquivo.mime, bytes: baixado.bytes }];
  }
}

function nomeDoUsuario(u?: TelegramUsuario): string {
  if (!u) return "Contato";
  const completo = [u.first_name, u.last_name].filter(Boolean).join(" ").trim();
  if (completo) return limparNomeContato(completo);
  if (u.username) return limparNomeContato(`@${u.username}`);
  return `Usuário ${u.id}`;
}

function nomeDoChat(chat: TelegramMensagem["chat"], from?: TelegramUsuario): string {
  if (chat.type === "group" || chat.type === "supergroup") {
    return limparNomeContato(chat.title, `Grupo ${chat.id}`);
  }
  const doChat = [chat.first_name, chat.last_name].filter(Boolean).join(" ").trim();
  if (doChat) return limparNomeContato(doChat);
  if (chat.username) return limparNomeContato(`@${chat.username}`);
  return nomeDoUsuario(from);
}

function extrairArquivoMensagem(
  msg: TelegramMensagem,
): { fileId: string; nome?: string; mime: string; tamanho?: number } | null {
  if (msg.photo && msg.photo.length > 0) {
    // Último item é a maior resolução enviada pelo Telegram.
    const maior = msg.photo[msg.photo.length - 1];
    return { fileId: maior.file_id, nome: `foto_${msg.message_id}.jpg`, mime: "image/jpeg", tamanho: maior.file_size };
  }
  if (msg.document) {
    return {
      fileId: msg.document.file_id,
      nome: msg.document.file_name || `arquivo_${msg.message_id}`,
      mime: msg.document.mime_type || "application/octet-stream",
      tamanho: msg.document.file_size,
    };
  }
  if (msg.voice) {
    return {
      fileId: msg.voice.file_id,
      nome: `audio_${msg.message_id}.ogg`,
      mime: msg.voice.mime_type || "audio/ogg",
      tamanho: msg.voice.file_size,
    };
  }
  if (msg.audio) {
    return {
      fileId: msg.audio.file_id,
      nome: msg.audio.file_name || `audio_${msg.message_id}.mp3`,
      mime: msg.audio.mime_type || "audio/mpeg",
      tamanho: msg.audio.file_size,
    };
  }
  return null;
}
