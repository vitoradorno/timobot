import type { WAMessage, WASocket } from "baileys";
import { ARQUIVO_GRANDE, LIMITE_ANEXO_BYTES, limparNomeContato } from "../pareamento.ts";
import type {
  AnexoCanal,
  ConteudoSaida,
  MensagemRecebida,
  MudancaEstadoTransporte,
  Transporte,
} from "../tipos.ts";
import {
  dividirTextoWhatsApp,
  formatarNumeroWhatsApp,
  LIMITE_TEXTO_WHATSAPP,
  markdownParaWhatsApp,
} from "./formatacao.ts";
import { criarEstadoSessaoCifrada, limparPastaSessao } from "./sessao.ts";

export interface OpcoesTransporteWhatsApp {
  pastaSessao: string;
  chaveCofre: Buffer;
}

/** Quanto tempo cada código QR do WhatsApp fica válido antes da renovação automática. */
const PRAZO_QR_MS = 60_000;

interface LoggerSilencioso {
  level: string;
  trace: () => void;
  debug: () => void;
  info: () => void;
  warn: () => void;
  error: () => void;
  fatal: () => void;
  child: () => LoggerSilencioso;
}

function criarLoggerSilencioso(): LoggerSilencioso {
  const noop = () => {};
  const logger: LoggerSilencioso = {
    level: "silent",
    trace: noop,
    debug: noop,
    info: noop,
    warn: noop,
    error: noop,
    fatal: noop,
    child: () => logger,
  };
  return logger;
}

/**
 * Transporte de WhatsApp por aparelho conectado (Baileys).
 * Carrega `baileys` e `qrcode` por `import()` dinâmico só quando um canal de WhatsApp liga.
 */
export class TransporteWhatsApp implements Transporte {
  aoReceber: ((mensagem: MensagemRecebida) => Promise<void> | void) | null = null;
  aoMudarEstado: ((mudanca: MudancaEstadoTransporte) => void) | null = null;

  private sock: WASocket | null = null;
  private encerrando = false;
  /** muda a cada desligamento: uma partida antiga, ainda preparando, desiste */
  private partida = 0;
  private readonly idsEnviados = new Set<string>();

  constructor(private readonly opcoes: OpcoesTransporteWhatsApp) {}

  async ligar(): Promise<void> {
    if (this.sock) return;
    this.encerrando = false;
    const partida = this.partida;
    this.aoMudarEstado?.({ estado: "ligando", aviso: null });

    const [baileys, qrcode] = await Promise.all([import("baileys"), import("qrcode")]);
    // Antes de abrir a sessão: canal apagado no meio não pode ganhar a pasta de volta.
    if (partida !== this.partida) return;
    const { state, saveCreds } = await criarEstadoSessaoCifrada(this.opcoes.pastaSessao, this.opcoes.chaveCofre, {
      initAuthCreds: baileys.initAuthCreds,
      bufferJson: baileys.BufferJSON,
      reviverAppStateSyncKey: (valor) =>
        baileys.proto.Message.AppStateSyncKeyData.fromObject(valor as Record<string, unknown>),
    });

    const versaoInfo = await baileys.fetchLatestWaWebVersion().catch(() => null);
    if (partida !== this.partida) return;
    const sock = baileys.makeWASocket({
      auth: state,
      logger: criarLoggerSilencioso(),
      printQRInTerminal: false,
      markOnlineOnConnect: false,
      syncFullHistory: false,
      browser: ["Timobot", "Desktop", "1.0"],
      ...(versaoInfo?.version ? { version: versaoInfo.version } : {}),
    });

    this.sock = sock;

    sock.ev.on("creds.update", () => {
      void saveCreds().catch(() => {});
    });

    sock.ev.on("connection.update", async (update) => {
      if (this.sock !== sock) return;

      if (update.qr) {
        try {
          const svg = await qrcode.toString(update.qr, {
            type: "svg",
            margin: 1,
            width: 240,
            color: { dark: "#111111", light: "#ffffff" },
          });
          this.aoMudarEstado?.({
            estado: "lendo",
            codigoQr: svg,
            qrExpiraEm: new Date(Date.now() + PRAZO_QR_MS).toISOString(),
            aviso: null,
          });
        } catch {
          this.aoMudarEstado?.({
            estado: "erro",
            aviso: "Não consegui gerar o código QR do WhatsApp. Tente desligar e ligar o canal.",
          });
        }
      }

      if (update.connection === "open") {
        const endereco = formatarNumeroWhatsApp(sock.user?.id);
        this.aoMudarEstado?.({
          estado: "ligado",
          endereco,
          codigoQr: null,
          qrExpiraEm: null,
          aviso: null,
        });
      }

      if (update.connection === "close") {
        this.sock = null;
        if (this.encerrando) return;

        const codigo = extrairCodigoDesconexao(update.lastDisconnect?.error);
        const desconectado =
          codigo === baileys.DisconnectReason.loggedOut ||
          codigo === baileys.DisconnectReason.badSession;

        if (desconectado) {
          limparPastaSessao(this.opcoes.pastaSessao);
          this.aoMudarEstado?.({
            estado: "erro",
            codigoQr: null,
            qrExpiraEm: null,
            desconectadoPermanentemente: true,
            aviso: "O aparelho foi desconectado no WhatsApp. Ligue o canal de novo para ler outro código QR.",
          });
          return;
        }

        this.aoMudarEstado?.({
          estado: "erro",
          codigoQr: null,
          qrExpiraEm: null,
          aviso: "A conexão com o WhatsApp caiu. Tentando voltar sozinho.",
        });
      }
    });

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
      if (type !== "notify" || this.sock !== sock) return;
      for (const msg of messages) {
        await this.tratarMensagemRecebida(sock, msg, baileys);
      }
    });
  }

  async desligar(opcoes?: { sairDaConta?: boolean }): Promise<void> {
    this.encerrando = true;
    this.partida++;
    const atual = this.sock;
    this.sock = null;

    if (atual) {
      if (opcoes?.sairDaConta) {
        await atual.logout().catch(() => {});
      }
      try {
        atual.end(undefined);
      } catch {
        // Ignora erro ao encerrar socket já fechado.
      }
    }

    if (opcoes?.sairDaConta) {
      limparPastaSessao(this.opcoes.pastaSessao);
    }
  }

  async digitando(contato: string): Promise<void> {
    if (!this.sock) return;
    await this.sock.sendPresenceUpdate("composing", contato).catch(() => {});
  }

  async enviar(contato: string, conteudo: ConteudoSaida): Promise<{ externaId?: string } | void> {
    const sock = this.sock;
    if (!sock) throw new Error("O WhatsApp não está conectado no momento.");

    let ultimaId: string | undefined;

    // Monta texto com opções numeradas para perguntas e pedidos de licença (botões não funcionam em conta comum).
    let textoFinal = conteudo.texto ? markdownParaWhatsApp(conteudo.texto) : "";
    if (conteudo.aprovacao) {
      const bloco = [
        `*${conteudo.aprovacao.titulo}*`,
        conteudo.aprovacao.detalhe,
        "",
        "Responda *1* para permitir",
        "Responda *2* para negar",
      ]
        .filter((l, i) => i !== 1 || Boolean(l))
        .join("\n");
      textoFinal = textoFinal ? `${textoFinal}\n\n${bloco}` : bloco;
    } else if (conteudo.opcoes && conteudo.opcoes.length > 0) {
      const opcoesNumeradas = conteudo.opcoes.map((o, idx) => `${idx + 1}. ${o.rotulo}`).join("\n");
      const rodape = `${opcoesNumeradas}\n\nResponda com o número da opção.`;
      textoFinal = textoFinal ? `${textoFinal}\n\n${rodape}` : rodape;
    }

    if (textoFinal) {
      const partes = dividirTextoWhatsApp(textoFinal, LIMITE_TEXTO_WHATSAPP);
      for (const parte of partes) {
        const res = await sock.sendMessage(contato, { text: parte });
        if (res?.key?.id) {
          this.registrarIdEnviado(res.key.id);
          ultimaId = res.key.id;
        }
      }
    }

    if (conteudo.anexos && conteudo.anexos.length > 0) {
      for (const anexo of conteudo.anexos) {
        if (anexo.bytes.length > LIMITE_ANEXO_BYTES) {
          throw new Error("O anexo passa de 20 MB e não pôde ser enviado pelo WhatsApp.");
        }
        let res: WAMessage | undefined;
        if (anexo.mime.startsWith("image/") && anexo.mime !== "image/svg+xml") {
          res = await sock.sendMessage(contato, { image: anexo.bytes, mimetype: anexo.mime });
        } else if (anexo.mime.startsWith("audio/")) {
          res = await sock.sendMessage(contato, { audio: anexo.bytes, mimetype: anexo.mime });
        } else {
          res = await sock.sendMessage(contato, {
            document: anexo.bytes,
            mimetype: anexo.mime || "application/octet-stream",
            fileName: anexo.nome || "arquivo",
          });
        }
        if (res?.key?.id) {
          this.registrarIdEnviado(res.key.id);
          ultimaId = res.key.id;
        }
      }
    }

    return ultimaId ? { externaId: ultimaId } : undefined;
  }

  private registrarIdEnviado(id: string): void {
    this.idsEnviados.add(id);
    if (this.idsEnviados.size > 300) {
      const primeiro = this.idsEnviados.values().next().value;
      if (primeiro) this.idsEnviados.delete(primeiro);
    }
  }

  private async tratarMensagemRecebida(
    sock: WASocket,
    msg: WAMessage,
    baileys: typeof import("baileys"),
  ): Promise<void> {
    const jid = msg.key.remoteJid;
    if (!jid || jid === "status@broadcast") return;
    if (msg.key.fromMe) return;
    if (msg.key.id && this.idsEnviados.has(msg.key.id)) return;

    const conteudo = msg.message;
    if (!conteudo) return;

    const ehGrupo = jid.endsWith("@g.us");
    const textoBruto = extrairTextoWhatsApp(conteudo).trim();

    const contexto =
      conteudo.extendedTextMessage?.contextInfo ??
      conteudo.imageMessage?.contextInfo ??
      conteudo.documentMessage?.contextInfo ??
      conteudo.audioMessage?.contextInfo ??
      undefined;

    const meuJidNormalizado = sock.user?.id ? baileys.jidNormalizedUser(sock.user.id) : "";
    const mencionados = contexto?.mentionedJid ?? [];
    const mencionouBot = Boolean(
      meuJidNormalizado && mencionados.some((m) => baileys.jidNormalizedUser(m) === meuJidNormalizado),
    );
    const respondeuBot = Boolean(
      meuJidNormalizado &&
        contexto?.participant &&
        baileys.jidNormalizedUser(contexto.participant) === meuJidNormalizado,
    );

    const midia = extrairMetadadosMidia(conteudo, msg.key.id ?? "arquivo");
    if (!textoBruto && !midia) return;

    const baixar = async (): Promise<AnexoCanal[]> => {
      if (!midia) return [];
      if (midia.tamanho && midia.tamanho > LIMITE_ANEXO_BYTES) throw new Error(ARQUIVO_GRANDE);
      const buffer = (await baileys
        .downloadMediaMessage(msg, "buffer", {}, { logger: criarLoggerSilencioso(), reuploadRequest: sock.updateMediaMessage })
        .catch(() => {
          throw new Error("Não consegui baixar esse arquivo do WhatsApp. Tente enviar de novo.");
        })) as Buffer;
      if (buffer.length > LIMITE_ANEXO_BYTES) throw new Error(ARQUIVO_GRANDE);
      return [{ nome: midia.nome, mime: midia.mime, bytes: buffer }];
    };

    let comando: string | undefined;
    let textoLimpo = textoBruto;
    const matchCmd = textoBruto.match(/^\/(start|parar|ajuda)(?:\s+([\s\S]*))?$/i);
    if (matchCmd) {
      comando = matchCmd[1].toLowerCase();
      textoLimpo = (matchCmd[2] ?? "").trim();
    }

    let nomeContato = limparNomeContato(msg.pushName, formatarNumeroWhatsApp(jid) ?? "Contato");
    if (ehGrupo) {
      const meta = await sock.groupMetadata(jid).catch(() => null);
      nomeContato = limparNomeContato(meta?.subject, "Grupo do WhatsApp");
    }

    await this.aoReceber?.({
      externo: jid,
      nomeContato,
      tipoContato: ehGrupo ? "grupo" : "pessoa",
      remetenteExterno: msg.key.participant ?? jid,
      remetenteNome: limparNomeContato(msg.pushName, formatarNumeroWhatsApp(msg.key.participant ?? jid) ?? "Contato"),
      texto: textoLimpo,
      anexos: [],
      ...(midia ? { baixarAnexos: baixar } : {}),
      mencionouBot,
      respondeuBot,
      comando,
      marcarLida: async () => {
        await sock.readMessages([msg.key]).catch(() => {});
      },
    });
  }
}

function extrairCodigoDesconexao(erro: unknown): number | undefined {
  if (!erro || typeof erro !== "object") return undefined;
  const output = (erro as { output?: { statusCode?: unknown } }).output;
  if (typeof output?.statusCode === "number") return output.statusCode;
  return undefined;
}

function extrairTextoWhatsApp(conteudo: NonNullable<WAMessage["message"]>): string {
  return (
    conteudo.conversation ??
    conteudo.extendedTextMessage?.text ??
    conteudo.imageMessage?.caption ??
    conteudo.documentMessage?.caption ??
    ""
  );
}

function extrairMetadadosMidia(
  conteudo: NonNullable<WAMessage["message"]>,
  id: string,
): { nome: string; mime: string; tamanho?: number } | null {
  if (conteudo.imageMessage) {
    return {
      nome: `imagem_${id}.jpg`,
      mime: conteudo.imageMessage.mimetype || "image/jpeg",
      tamanho: Number(conteudo.imageMessage.fileLength ?? 0) || undefined,
    };
  }
  if (conteudo.documentMessage) {
    return {
      nome: conteudo.documentMessage.fileName || `arquivo_${id}`,
      mime: conteudo.documentMessage.mimetype || "application/octet-stream",
      tamanho: Number(conteudo.documentMessage.fileLength ?? 0) || undefined,
    };
  }
  if (conteudo.audioMessage) {
    return {
      nome: `audio_${id}.ogg`,
      mime: conteudo.audioMessage.mimetype || "audio/ogg",
      tamanho: Number(conteudo.audioMessage.fileLength ?? 0) || undefined,
    };
  }
  return null;
}
