import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import type { AddressInfo } from "node:net";

export interface EmailFalsoEntrada {
  de: string;
  para?: string;
  assunto: string;
  data?: string | Date;
  texto?: string;
  html?: string;
  anexos?: Array<{ nome: string; mime?: string; conteudo: Buffer | string }>;
}

interface MensagemArmazenada {
  uid: number;
  raw: Buffer;
  dataInterna: string;
  /** o que o servidor diz que ela pesa, para provar o caso do e-mail enorme sem mandar um */
  tamanhoDito: number;
  /** quantas vezes ainda falha ao ser baixada */
  falhasAoBaixar: number;
}

interface PastaArmazenada {
  nome: string;
  uidValidity: number;
  uidNext: number;
  mensagens: MensagemArmazenada[];
}

interface SessaoSocket {
  socket: tls.TLSSocket;
  autenticado: boolean;
  pastaAtual: string | null;
  emIdle: boolean;
  tagIdle: string | null;
}

export interface OpcoesImapFalso {
  usuario?: string;
  senha?: string;
  suportaIdle?: boolean;
  recusarSenha?: boolean;
  imapDesligado?: boolean;
  /** o "não" que o servidor dá ao entrar quando está ocupado, com o código dele */
  recusaPassageira?: string | null;
  /** aceita a senha e fecha a conexão em seguida */
  derrubaDepoisDeEntrar?: boolean;
  pastasIniciais?: string[];
}

let certCache: { key: Buffer; cert: Buffer } | null = null;

function obterCertificadoLocal(): { key: Buffer; cert: Buffer } {
  if (certCache) return certCache;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-imap-cert-"));
  const keyPath = path.join(dir, "key.pem");
  const certPath = path.join(dir, "cert.pem");
  try {
    execFileSync(
      "openssl",
      [
        "req", "-x509", "-newkey", "rsa:2048",
        "-keyout", keyPath, "-out", certPath,
        "-days", "1", "-nodes",
        "-subj", "/CN=127.0.0.1",
        "-addext", "subjectAltName=IP:127.0.0.1,DNS:localhost",
      ],
      { stdio: "ignore", windowsHide: true },
    );
    certCache = { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
    return certCache;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function montarEmailMime(entrada: EmailFalsoEntrada): Buffer {
  const data = entrada.data ? new Date(entrada.data) : new Date();
  const dataHeader = Number.isNaN(data.getTime()) ? new Date().toUTCString() : data.toUTCString();
  const cabecalhos = [
    `From: ${entrada.de}`,
    `To: ${entrada.para ?? "caixa@exemplo.com"}`,
    `Subject: ${entrada.assunto}`,
    `Date: ${dataHeader}`,
    `MIME-Version: 1.0`,
  ];

  const temAnexos = Boolean(entrada.anexos && entrada.anexos.length > 0);
  const temHtml = entrada.html !== undefined;
  const temTexto = entrada.texto !== undefined;

  if (!temAnexos && !temHtml) {
    cabecalhos.push(`Content-Type: text/plain; charset="utf-8"`, "", entrada.texto ?? "");
    return Buffer.from(cabecalhos.join("\r\n"), "utf8");
  }

  if (!temAnexos && temHtml && !temTexto) {
    cabecalhos.push(`Content-Type: text/html; charset="utf-8"`, "", entrada.html ?? "");
    return Buffer.from(cabecalhos.join("\r\n"), "utf8");
  }

  const boundary = `----timobot_${Math.random().toString(36).slice(2)}`;
  const subtipo = temAnexos ? "mixed" : "alternative";
  cabecalhos.push(`Content-Type: multipart/${subtipo}; boundary="${boundary}"`, "");

  const partes: string[] = [];
  if (temTexto) partes.push(`--${boundary}`, `Content-Type: text/plain; charset="utf-8"`, "", entrada.texto ?? "");
  if (temHtml) partes.push(`--${boundary}`, `Content-Type: text/html; charset="utf-8"`, "", entrada.html ?? "");
  for (const a of entrada.anexos ?? []) {
    const buf = Buffer.isBuffer(a.conteudo) ? a.conteudo : Buffer.from(a.conteudo, "utf8");
    partes.push(
      `--${boundary}`,
      `Content-Type: ${a.mime ?? "application/octet-stream"}; name="${a.nome}"`,
      `Content-Disposition: attachment; filename="${a.nome}"`,
      `Content-Transfer-Encoding: base64`,
      "",
      buf.toString("base64"),
    );
  }
  partes.push(`--${boundary}--`, "");
  return Buffer.from([...cabecalhos, ...partes].join("\r\n"), "utf8");
}

const textoImap = (s: string | null) => (s === null ? "NIL" : `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`);

/** ENVELOPE (RFC 3501): data, assunto, de, sender, reply-to, para, cc, bcc, in-reply-to e message-id. */
function montarEnvelope(raw: Buffer): string {
  const cabecalhos = raw.toString("utf8").split("\r\n\r\n")[0];
  const ler = (nome: string) => new RegExp(`^${nome}:[ \\t]*(.*)$`, "im").exec(cabecalhos)?.[1].trim() ?? null;
  const pessoas = (valor: string | null) => {
    const lista = (valor ?? "").split(/,(?=[^"]*(?:"[^"]*"[^"]*)*$)/).map((x) => x.trim()).filter(Boolean).map((x) => {
      const m = /^(?:"?([^"<]*)"?\s*)?<([^>]*)>$/.exec(x);
      const [caixa, dominio = ""] = (m ? m[2] : x).split("@");
      return `(${textoImap(m?.[1]?.trim() || null)} NIL ${textoImap(caixa)} ${textoImap(dominio)})`;
    });
    return lista.length ? `(${lista.join("")})` : "NIL";
  };
  const de = pessoas(ler("From"));
  return `(${textoImap(ler("Date"))} ${textoImap(ler("Subject"))} ${de} ${de} ${de} ${pessoas(ler("To"))} NIL NIL NIL NIL)`;
}

function formatarDataImap(d: Date): string {
  const meses = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dia = String(d.getUTCDate()).padStart(2, "0");
  const mes = meses[d.getUTCMonth()];
  const ano = d.getUTCFullYear();
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${dia}-${mes}-${ano} ${hh}:${mm}:${ss} +0000`;
}

function selecionarPorFaixa(
  mensagens: MensagemArmazenada[],
  faixa: string,
  porUid: boolean,
): Array<{ seq: number; msg: MensagemArmazenada }> {
  if (mensagens.length === 0) return [];
  const maxValor = porUid ? mensagens[mensagens.length - 1].uid : mensagens.length;
  const itens = faixa.split(",").map((p) => p.trim()).filter(Boolean);
  const escolhidos = new Set<number>();

  for (const item of itens) {
    if (item.includes(":")) {
      const [aRaw, bRaw] = item.split(":");
      let a = aRaw === "*" ? maxValor : Number.parseInt(aRaw, 10);
      let b = bRaw === "*" ? maxValor : Number.parseInt(bRaw, 10);
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      if (a > b) [a, b] = [b, a];
      for (let i = 0; i < mensagens.length; i++) {
        const val = porUid ? mensagens[i].uid : i + 1;
        if (val >= a && val <= b) escolhidos.add(i);
      }
      // RFC 3501: em `UID FETCH N:*`, se a caixa não está vazia, `*` inclui a última mensagem.
      if (porUid && (aRaw === "*" || bRaw === "*")) {
        escolhidos.add(mensagens.length - 1);
      }
    } else {
      const v = item === "*" ? maxValor : Number.parseInt(item, 10);
      if (!Number.isFinite(v)) continue;
      for (let i = 0; i < mensagens.length; i++) {
        const val = porUid ? mensagens[i].uid : i + 1;
        if (val === v) escolhidos.add(i);
      }
    }
  }

  return [...escolhidos]
    .sort((x, y) => x - y)
    .map((idx) => ({ seq: idx + 1, msg: mensagens[idx] }));
}

function parseTokensComando(linha: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < linha.length) {
    while (i < linha.length && linha[i] === " ") i++;
    if (i >= linha.length) break;
    if (linha[i] === '"') {
      i++;
      let s = "";
      while (i < linha.length && linha[i] !== '"') {
        if (linha[i] === "\\" && i + 1 < linha.length) {
          s += linha[i + 1];
          i += 2;
        } else {
          s += linha[i];
          i++;
        }
      }
      i++;
      tokens.push(s);
    } else if (linha[i] === "(") {
      let prof = 0;
      const inicio = i;
      while (i < linha.length) {
        if (linha[i] === "(") prof++;
        else if (linha[i] === ")") {
          prof--;
          if (prof === 0) {
            i++;
            break;
          }
        }
        i++;
      }
      tokens.push(linha.slice(inicio, i));
    } else {
      const inicio = i;
      while (i < linha.length && linha[i] !== " ") i++;
      tokens.push(linha.slice(inicio, i));
    }
  }
  return tokens;
}

/**
 * Servidor IMAP4rev1 mínimo sobre TLS para testes automáticos com `imapflow`.
 * Suporta LOGIN, AUTHENTICATE PLAIN, LIST, SELECT, STATUS, FETCH/UID FETCH, SEARCH, IDLE e falhas simuladas.
 */
export class ServidorImapFalso {
  private readonly server: tls.Server;
  private readonly pastas = new Map<string, PastaArmazenada>();
  private readonly sessoes = new Set<SessaoSocket>();
  private readonly historicoComandos: string[] = [];
  private usuario: string;
  private senha: string;
  private suportaIdle: boolean;
  private recusarSenha: boolean;
  private imapDesligado: boolean;
  private recusaPassageira: string | null;
  private derrubaDepoisDeEntrar: boolean;
  private contadorConexoes = 0;
  porta = 0;

  constructor(opcoes: OpcoesImapFalso = {}) {
    this.usuario = opcoes.usuario ?? "teste@exemplo.com";
    this.senha = opcoes.senha ?? "senha-de-app-valida";
    this.suportaIdle = opcoes.suportaIdle !== false;
    this.recusarSenha = opcoes.recusarSenha === true;
    this.imapDesligado = opcoes.imapDesligado === true;
    this.recusaPassageira = opcoes.recusaPassageira ?? null;
    this.derrubaDepoisDeEntrar = opcoes.derrubaDepoisDeEntrar === true;

    this.criarPasta("INBOX");
    for (const nome of opcoes.pastasIniciais ?? []) {
      this.criarPasta(nome);
    }

    const { key, cert } = obterCertificadoLocal();
    this.server = tls.createServer({ key, cert }, (socket) => this.atender(socket));
  }

  async iniciar(): Promise<number> {
    await new Promise<void>((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(0, "127.0.0.1", () => {
        this.server.off("error", reject);
        resolve();
      });
    });
    const addr = this.server.address() as AddressInfo;
    this.porta = addr.port;
    return this.porta;
  }

  async fechar(): Promise<void> {
    for (const s of this.sessoes) {
      s.socket.destroy();
    }
    this.sessoes.clear();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  definirEstado(estado: Partial<Pick<OpcoesImapFalso, "usuario" | "senha" | "suportaIdle" | "recusarSenha" | "imapDesligado" | "recusaPassageira" | "derrubaDepoisDeEntrar">>): void {
    if (estado.usuario !== undefined) this.usuario = estado.usuario;
    if (estado.senha !== undefined) this.senha = estado.senha;
    if (estado.suportaIdle !== undefined) this.suportaIdle = estado.suportaIdle;
    if (estado.recusarSenha !== undefined) this.recusarSenha = estado.recusarSenha;
    if (estado.imapDesligado !== undefined) this.imapDesligado = estado.imapDesligado;
    if (estado.recusaPassageira !== undefined) this.recusaPassageira = estado.recusaPassageira;
    if (estado.derrubaDepoisDeEntrar !== undefined) this.derrubaDepoisDeEntrar = estado.derrubaDepoisDeEntrar;
  }

  criarPasta(nome: string): void {
    if (this.pastas.has(nome)) return;
    this.pastas.set(nome, { nome, uidValidity: 1001, uidNext: 1, mensagens: [] });
  }

  /** Entrega um e-mail na pasta e avisa imediatamente todas as conexões em IDLE nessa pasta. */
  entregar(
    entrada: EmailFalsoEntrada | Buffer | string,
    pastaNome = "INBOX",
    opcoes: { tamanhoDito?: number; falhasAoBaixar?: number } = {},
  ): number {
    this.criarPasta(pastaNome);
    const pasta = this.pastas.get(pastaNome)!;
    const raw = Buffer.isBuffer(entrada)
      ? entrada
      : typeof entrada === "string"
        ? Buffer.from(entrada, "utf8")
        : montarEmailMime(entrada);
    const uid = pasta.uidNext++;
    pasta.mensagens.push({
      uid, raw, dataInterna: formatarDataImap(new Date()),
      tamanhoDito: opcoes.tamanhoDito ?? raw.length, falhasAoBaixar: opcoes.falhasAoBaixar ?? 0,
    });

    for (const s of this.sessoes) {
      if (s.emIdle && s.pastaAtual?.toLowerCase() === pastaNome.toLowerCase() && !s.socket.destroyed) {
        s.socket.write(`* ${pasta.mensagens.length} EXISTS\r\n`);
      }
    }
    return uid;
  }

  apagarPasta(nome: string): void {
    this.pastas.delete(nome);
  }

  /** Simula reorganização da caixa pelo provedor (mudança de UIDVALIDITY). */
  mudarUidValidity(pastaNome = "INBOX", novoUidValidity?: number, reiniciarUids = true): number {
    this.criarPasta(pastaNome);
    const pasta = this.pastas.get(pastaNome)!;
    pasta.uidValidity = novoUidValidity ?? pasta.uidValidity + 1;
    if (reiniciarUids) {
      pasta.mensagens = [];
      pasta.uidNext = 1;
    }
    return pasta.uidValidity;
  }

  /** Derruba todas as conexões abertas abruptamente para testar reconexão. */
  derrubarConexoes(): void {
    for (const s of [...this.sessoes]) {
      s.socket.destroy();
    }
  }

  conexoesAbertas(): number {
    return this.sessoes.size;
  }

  totalConexoes(): number {
    return this.contadorConexoes;
  }

  comandosRecebidos(): string[] {
    return [...this.historicoComandos];
  }

  private buscarPasta(nome: string): PastaArmazenada | null {
    const exata = this.pastas.get(nome);
    if (exata) return exata;
    const lower = nome.toLowerCase();
    for (const p of this.pastas.values()) {
      if (p.nome.toLowerCase() === lower) return p;
    }
    return null;
  }

  private capabilities(): string {
    const caps = ["IMAP4rev1", "LITERAL+"];
    if (this.suportaIdle) caps.push("IDLE");
    return caps.join(" ");
  }

  private atender(socket: tls.TLSSocket): void {
    this.contadorConexoes++;
    const sessao: SessaoSocket = { socket, autenticado: false, pastaAtual: null, emIdle: false, tagIdle: null };
    this.sessoes.add(sessao);

    let buffer = Buffer.alloc(0);
    let esperandoLiteral: { bytes: number; prefixo: string } | null = null;
    let esperandoAuthPlainTag: string | null = null;

    socket.on("error", () => {});
    socket.on("close", () => {
      this.sessoes.delete(sessao);
    });

    socket.write(`* OK [CAPABILITY ${this.capabilities()}] Timobot IMAP falso pronto\r\n`);

    const processarBuffer = () => {
      while (!socket.destroyed) {
        if (esperandoLiteral) {
          if (buffer.length < esperandoLiteral.bytes) return;
          const literalTexto = buffer.subarray(0, esperandoLiteral.bytes).toString("utf8");
          buffer = buffer.subarray(esperandoLiteral.bytes);
          const escapado = `"${literalTexto.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
          const prefixo = esperandoLiteral.prefixo;
          esperandoLiteral = null;
          // Continua lendo o resto da linha após o literal.
          buffer = Buffer.concat([Buffer.from(prefixo + escapado, "utf8"), buffer]);
          continue;
        }

        const idx = buffer.indexOf("\r\n");
        if (idx === -1) return;
        const linha = buffer.subarray(0, idx).toString("utf8");
        buffer = buffer.subarray(idx + 2);

        if (esperandoAuthPlainTag) {
          const tag = esperandoAuthPlainTag;
          esperandoAuthPlainTag = null;
          const decoded = Buffer.from(linha.trim(), "base64").toString("utf8").split("\0");
          const user = decoded[1] ?? "";
          const pass = decoded[2] ?? "";
          this.responderLogin(sessao, tag, user, pass);
          continue;
        }

        // Literal IMAP no fim da linha: `{12}` ou `{12+}`
        const lit = /\{(\d+)(\+)?\}$/.exec(linha);
        if (lit) {
          const bytes = Number.parseInt(lit[1], 10);
          const semContinuacao = lit[2] === "+";
          if (!semContinuacao) socket.write("+ go ahead\r\n");
          esperandoLiteral = { bytes, prefixo: linha.slice(0, lit.index) };
          continue;
        }

        this.processarLinha(sessao, linha, (tag) => {
          esperandoAuthPlainTag = tag;
        });
      }
    };

    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      processarBuffer();
    });
  }

  private responderLogin(sessao: SessaoSocket, tag: string, user: string, pass: string): void {
    if (this.imapDesligado) {
      sessao.socket.write(`${tag} NO [ALERT] IMAP access is disabled for your account\r\n`);
      return;
    }
    if (this.recusaPassageira) {
      sessao.socket.write(`${tag} NO ${this.recusaPassageira}\r\n`);
      return;
    }
    if (this.recusarSenha || user !== this.usuario || pass !== this.senha) {
      sessao.socket.write(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)\r\n`);
      return;
    }
    sessao.autenticado = true;
    sessao.socket.write(`${tag} OK [CAPABILITY ${this.capabilities()}] LOGIN completed\r\n`);
    if (this.derrubaDepoisDeEntrar) setTimeout(() => sessao.socket.destroy(), 5);
  }

  private processarLinha(sessao: SessaoSocket, linha: string, aoPedirAuthPlain: (tag: string) => void): void {
    const limpa = linha.trim();
    if (!limpa) return;

    if (sessao.emIdle) {
      if (limpa.toUpperCase() === "DONE") {
        sessao.emIdle = false;
        const tag = sessao.tagIdle ?? "A";
        sessao.tagIdle = null;
        sessao.socket.write(`${tag} OK IDLE terminated\r\n`);
      }
      return;
    }

    const tokens = parseTokensComando(limpa);
    if (tokens.length < 2) return;
    const tag = tokens[0];
    const cmd = tokens[1].toUpperCase();
    // Nunca guarda senha no histórico de comandos.
    this.historicoComandos.push(cmd === "LOGIN" ? "LOGIN ***" : `${cmd} ${tokens.slice(2).join(" ")}`.trim());

    if (cmd === "CAPABILITY") return void sessao.socket.write(`* CAPABILITY ${this.capabilities()}\r\n${tag} OK CAPABILITY completed\r\n`);
    if (cmd === "NOOP") {
      const p = sessao.pastaAtual ? this.buscarPasta(sessao.pastaAtual) : null;
      if (p) sessao.socket.write(`* ${p.mensagens.length} EXISTS\r\n`);
      return void sessao.socket.write(`${tag} OK NOOP completed\r\n`);
    }
    if (cmd === "LOGOUT") {
      sessao.socket.write(`* BYE Timobot IMAP falso encerrando\r\n${tag} OK LOGOUT completed\r\n`);
      return void sessao.socket.end();
    }
    if (cmd === "ID") return void sessao.socket.write(`* ID NIL\r\n${tag} OK ID completed\r\n`);
    if (cmd === "NAMESPACE") return void sessao.socket.write(`* NAMESPACE (("" "/")) NIL NIL\r\n${tag} OK NAMESPACE completed\r\n`);
    if (cmd === "LOGIN") return void this.responderLogin(sessao, tag, tokens[2] ?? "", tokens[3] ?? "");
    if (cmd === "AUTHENTICATE" && (tokens[2] ?? "").toUpperCase() === "PLAIN") {
      if (tokens[3]) {
        const decoded = Buffer.from(tokens[3], "base64").toString("utf8").split("\0");
        this.responderLogin(sessao, tag, decoded[1] ?? "", decoded[2] ?? "");
      } else {
        aoPedirAuthPlain(tag);
        sessao.socket.write("+\r\n");
      }
      return;
    }

    if (!sessao.autenticado) {
      sessao.socket.write(`${tag} NO Authenticate first\r\n`);
      return;
    }

    if (cmd === "LIST" || cmd === "LSUB") {
      if ((tokens[3] ?? "") === "") {
        sessao.socket.write(`* LIST (\\Noselect) "/" ""\r\n${tag} OK LIST completed\r\n`);
        return;
      }
      for (const p of this.pastas.values()) {
        sessao.socket.write(`* LIST (\\HasNoChildren) "/" "${p.nome}"\r\n`);
      }
      sessao.socket.write(`${tag} OK LIST completed\r\n`);
      return;
    }

    if (cmd === "SELECT" || cmd === "EXAMINE") {
      const nome = tokens[2] ?? "INBOX";
      const pasta = this.buscarPasta(nome);
      if (!pasta) {
        sessao.socket.write(`${tag} NO [NONEXISTENT] Mailbox does not exist\r\n`);
        return;
      }
      sessao.pastaAtual = pasta.nome;
      sessao.socket.write(
        [
          `* ${pasta.mensagens.length} EXISTS`,
          `* 0 RECENT`,
          `* FLAGS (\\Answered \\Flagged \\Deleted \\Seen \\Draft)`,
          `* OK [PERMANENTFLAGS (\\Answered \\Flagged \\Deleted \\Seen \\Draft \\*)] Flags permitted`,
          `* OK [UIDVALIDITY ${pasta.uidValidity}] UIDs valid`,
          `* OK [UIDNEXT ${pasta.uidNext}] Predicted next UID`,
          `${tag} OK [${cmd === "EXAMINE" ? "READ-ONLY" : "READ-WRITE"}] ${cmd} completed`,
          "",
        ].join("\r\n"),
      );
      return;
    }

    if (cmd === "CLOSE" || cmd === "UNSELECT") {
      sessao.pastaAtual = null;
      sessao.socket.write(`${tag} OK ${cmd} completed\r\n`);
      return;
    }

    if (cmd === "STATUS") {
      const pasta = this.buscarPasta(tokens[2] ?? "INBOX");
      if (!pasta) {
        sessao.socket.write(`${tag} NO [NONEXISTENT] Mailbox does not exist\r\n`);
        return;
      }
      sessao.socket.write(
        `* STATUS "${pasta.nome}" (MESSAGES ${pasta.mensagens.length} UIDNEXT ${pasta.uidNext} UIDVALIDITY ${pasta.uidValidity} UNSEEN ${pasta.mensagens.length})\r\n` +
          `${tag} OK STATUS completed\r\n`,
      );
      return;
    }

    if (cmd === "IDLE") {
      if (!this.suportaIdle) {
        sessao.socket.write(`${tag} BAD IDLE not supported\r\n`);
        return;
      }
      sessao.emIdle = true;
      sessao.tagIdle = tag;
      sessao.socket.write("+ idling\r\n");
      return;
    }

    if (cmd === "UID" && (tokens[2] ?? "").toUpperCase() === "FETCH") {
      this.responderFetch(sessao, tag, tokens[3] ?? "", tokens.slice(4).join(" "), true);
      return;
    }
    if (cmd === "FETCH") {
      this.responderFetch(sessao, tag, tokens[2] ?? "", tokens.slice(3).join(" "), false);
      return;
    }
    if (cmd === "UID" && (tokens[2] ?? "").toUpperCase() === "SEARCH") {
      const pasta = sessao.pastaAtual ? this.buscarPasta(sessao.pastaAtual) : null;
      const ids = pasta ? pasta.mensagens.map((m) => m.uid).join(" ") : "";
      sessao.socket.write(`* SEARCH${ids ? ` ${ids}` : ""}\r\n${tag} OK SEARCH completed\r\n`);
      return;
    }
    if (cmd === "SEARCH") {
      const pasta = sessao.pastaAtual ? this.buscarPasta(sessao.pastaAtual) : null;
      const ids = pasta ? pasta.mensagens.map((_, i) => i + 1).join(" ") : "";
      sessao.socket.write(`* SEARCH${ids ? ` ${ids}` : ""}\r\n${tag} OK SEARCH completed\r\n`);
      return;
    }

    sessao.socket.write(`${tag} OK ${cmd} completed\r\n`);
  }

  private responderFetch(sessao: SessaoSocket, tag: string, faixa: string, itensRaw: string, porUid: boolean): void {
    const pasta = sessao.pastaAtual ? this.buscarPasta(sessao.pastaAtual) : null;
    if (!pasta) {
      sessao.socket.write(`${tag} NO No mailbox selected\r\n`);
      return;
    }
    const pedaco = /BODY(?:\.PEEK)?\[\]<(\d+)\.(\d+)>/i.exec(itensRaw);
    const querBody = /BODY(?:\.PEEK)?\[|RFC822(?!\.SIZE)/i.test(itensRaw);
    const querEnvelope = /ENVELOPE/i.test(itensRaw);
    const selecionadas = selecionarPorFaixa(pasta.mensagens, faixa, porUid);

    for (const { seq, msg } of selecionadas) {
      if (querBody && msg.falhasAoBaixar > 0) {
        msg.falhasAoBaixar--;
        sessao.socket.write(`${tag} NO [SERVERBUG] Cannot read this message\r\n`);
        return;
      }
      const partes: Buffer[] = [
        Buffer.from(
          `* ${seq} FETCH (UID ${msg.uid} FLAGS () INTERNALDATE "${msg.dataInterna}" RFC822.SIZE ${msg.tamanhoDito}` +
            (querEnvelope ? ` ENVELOPE ${montarEnvelope(msg.raw)}` : ""),
          "utf8",
        ),
      ];
      if (querBody) {
        const de = pedaco ? Number(pedaco[1]) : 0;
        const corpo = pedaco ? msg.raw.subarray(de, de + Number(pedaco[2])) : msg.raw;
        partes.push(Buffer.from(` BODY[]${pedaco ? `<${de}>` : ""} {${corpo.length}}\r\n`, "utf8"), corpo);
      }
      partes.push(Buffer.from(`)\r\n`, "utf8"));
      sessao.socket.write(Buffer.concat(partes));
    }
    sessao.socket.write(`${tag} OK FETCH completed\r\n`);
  }
}
