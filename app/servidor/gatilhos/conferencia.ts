import crypto from "node:crypto";
import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import type { Conferencia, ResultadoTesteConferencia } from "../../compartilhado/rotina.ts";
import { CABECALHO_DO_FILTRO, type FiltroRede, iniciarFiltro, MENSAGEM_BLOQUEIO } from "../computador/filtro.ts";
import { classificarComandoSaida } from "../computador/terminal-regras.ts";
import type { ServicosDeRotinas } from "./contratos.ts";

const TIMEOUT_COMANDO_MS = 25_000;
const TIMEOUT_PAGINA_MS = 15_000;
const LIMITE_PAGINA_BYTES = 1024 * 1024;
const MAX_REDIRECIONAMENTOS = 3;
const LIMITE_TEXTO_SALVO = 32 * 1024;
const LIMITE_DIFERENCA = 12 * 1024;

export function validarConferencia(conferencia: Conferencia | null | undefined): { ok: true } | { ok: false; erro: string } {
  if (!conferencia) return { ok: true };
  const valor = conferencia.valor?.trim() ?? "";
  if (!valor) {
    return {
      ok: false,
      erro:
        conferencia.tipo === "pagina"
          ? "Informe o endereço da página para conferir."
          : "Informe o comando que vai conferir se há novidade.",
    };
  }
  if (conferencia.tipo === "pagina") {
    let url: URL;
    try {
      url = new URL(valor);
    } catch {
      return { ok: false, erro: "Endereço de página inválido. Comece com https:// ou http://." };
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return { ok: false, erro: "A conferência de página aceita apenas endereços http:// ou https://." };
    }
    return { ok: true };
  }
  if (conferencia.tipo === "comando") {
    if (valor.length > 4000) {
      return { ok: false, erro: "O comando de conferência é grande demais (máximo de 4000 caracteres)." };
    }
    // Roda sozinho, sem ninguém para dar licença: só pode ler.
    if (classificarComandoSaida(valor)) {
      return { ok: false, erro: "A conferência só pode ler. Este comando manda dados para fora do computador." };
    }
    return { ok: true };
  }
  return { ok: false, erro: "Tipo de conferência inválido. Use 'pagina' ou 'comando'." };
}

function decodificarEntidadesHtml(texto: string): string {
  return texto
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number.parseInt(n, 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    });
}

/** Extrai o texto útil de HTML ou limpa texto puro para comparação estável. */
export function extrairTextoUtil(conteudo: string, contentType = ""): string {
  const tipo = contentType.toLowerCase();
  const pareceHtml = tipo.includes("html") || /<!doctype\s+html|<html[\s>]|<body[\s>]/i.test(conteudo.slice(0, 600));
  if (!pareceHtml) {
    return conteudo
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((l) => l.trimEnd())
      .join("\n")
      .trim();
  }

  const semRuido = conteudo
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|head)\b[^>]*>[\s\S]*?<\/\1>/gi, "\n")
    .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article|\/header|\/footer|\/blockquote)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  const decodificado = decodificarEntidadesHtml(semRuido);
  const linhas = decodificado
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean);
  return linhas.join("\n").trim();
}

export function hashTextoUtil(texto: string): string {
  return crypto.createHash("sha256").update(texto, "utf8").digest("hex");
}

/** Calcula uma diferença legível entre o texto anterior e o atual (em linhas). */
export function calcularDiferencaTexto(anterior: string | null, atual: string): string {
  if (!anterior) {
    return atual.length > LIMITE_DIFERENCA ? `${atual.slice(0, LIMITE_DIFERENCA)}\n...(cortado)` : atual;
  }
  const antigas = anterior.split("\n");
  const novas = atual.split("\n");
  const contagemAntiga = new Map<string, number>();
  for (const l of antigas) contagemAntiga.set(l, (contagemAntiga.get(l) ?? 0) + 1);
  const contagemNova = new Map<string, number>();
  for (const l of novas) contagemNova.set(l, (contagemNova.get(l) ?? 0) + 1);

  const removidas: string[] = [];
  for (const l of antigas) {
    const rest = contagemNova.get(l) ?? 0;
    if (rest > 0) contagemNova.set(l, rest - 1);
    else removidas.push(`- ${l}`);
  }
  const adicionadas: string[] = [];
  for (const l of novas) {
    const rest = contagemAntiga.get(l) ?? 0;
    if (rest > 0) contagemAntiga.set(l, rest - 1);
    else adicionadas.push(`+ ${l}`);
  }

  const partes: string[] = [];
  if (removidas.length > 0) partes.push("Saiu:", ...removidas.slice(0, 80));
  if (adicionadas.length > 0) partes.push("Entrou:", ...adicionadas.slice(0, 120));
  const resultado = partes.length > 0 ? partes.join("\n") : atual;
  return resultado.length > LIMITE_DIFERENCA ? `${resultado.slice(0, LIMITE_DIFERENCA)}\n...(cortado)` : resultado;
}

export function limitarTextoSalvo(texto: string): string {
  return texto.length > LIMITE_TEXTO_SALVO ? texto.slice(0, LIMITE_TEXTO_SALVO) : texto;
}

/** Baixa uma página pública sempre passando pelo filtro de rede (`computador/filtro.ts`). */
async function baixarViaFiltro(
  filtro: FiltroRede,
  endereco: string,
  redirecionamentosRestantes = MAX_REDIRECIONAMENTOS,
): Promise<{ status: number; contentType: string; corpo: string }> {
  const url = new URL(endereco);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(MENSAGEM_BLOQUEIO);
  }

  const resposta =
    url.protocol === "http:"
      ? await requisicaoHttpViaProxy(filtro.porta, url)
      : await requisicaoHttpsViaConnect(filtro.porta, url);

  if (resposta.headers[CABECALHO_DO_FILTRO] === "1") {
    throw new Error(filtro.ultimaRecusa() ?? MENSAGEM_BLOQUEIO);
  }

  const loc = resposta.headers.location;
  if (resposta.status >= 300 && resposta.status < 400 && typeof loc === "string" && redirecionamentosRestantes > 0) {
    const proximo = new URL(loc, url).toString();
    return baixarViaFiltro(filtro, proximo, redirecionamentosRestantes - 1);
  }

  if (resposta.status >= 400) {
    throw new Error(`A página respondeu com erro ${resposta.status}.`);
  }

  const ct = typeof resposta.headers["content-type"] === "string" ? resposta.headers["content-type"] : "";
  return { status: resposta.status, contentType: ct, corpo: resposta.corpo };
}

function lerRespostaComLimite(res: http.IncomingMessage): Promise<{ status: number; headers: http.IncomingHttpHeaders; corpo: string }> {
  return new Promise((ok, falha) => {
    const pedacos: Buffer[] = [];
    let total = 0;
    res.on("data", (chunk: Buffer) => {
      if (total < LIMITE_PAGINA_BYTES) {
        const falta = LIMITE_PAGINA_BYTES - total;
        pedacos.push(chunk.byteLength > falta ? chunk.subarray(0, falta) : chunk);
      }
      total += chunk.byteLength;
    });
    res.on("end", () => {
      ok({
        status: res.statusCode ?? 502,
        headers: res.headers,
        corpo: Buffer.concat(pedacos).toString("utf8"),
      });
    });
    res.on("error", falha);
  });
}

function requisicaoHttpViaProxy(portaProxy: number, url: URL): Promise<{ status: number; headers: http.IncomingHttpHeaders; corpo: string }> {
  return new Promise((ok, falha) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: portaProxy,
        method: "GET",
        path: url.toString(),
        headers: {
          Host: url.host,
          "User-Agent": "Timobot/1.0 (Conferencia)",
          Accept: "text/html,application/json,text/plain;q=0.9,*/*;q=0.5",
          "Accept-Encoding": "identity",
        },
        timeout: TIMEOUT_PAGINA_MS,
      },
      (res) => {
        lerRespostaComLimite(res).then(ok, falha);
      },
    );
    req.on("timeout", () => {
      req.destroy(new Error("A página demorou demais para responder."));
    });
    req.on("error", falha);
    req.end();
  });
}

function requisicaoHttpsViaConnect(portaProxy: number, url: URL): Promise<{ status: number; headers: http.IncomingHttpHeaders; corpo: string }> {
  const portaDestino = url.port ? Number.parseInt(url.port, 10) : 443;
  return new Promise((ok, falha) => {
    const connectReq = http.request({
      host: "127.0.0.1",
      port: portaProxy,
      method: "CONNECT",
      path: `${url.hostname}:${portaDestino}`,
      timeout: TIMEOUT_PAGINA_MS,
    });

    connectReq.on("connect", (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        falha(new Error(res.statusCode === 403 ? MENSAGEM_BLOQUEIO : `O site não respondeu (erro ${res.statusCode}).`));
        return;
      }
      const tlsSocket = tls.connect({ socket, servername: url.hostname });
      const httpsReq = https.request(
        {
          hostname: url.hostname,
          port: portaDestino,
          path: `${url.pathname}${url.search}`,
          method: "GET",
          createConnection: () => tlsSocket,
          headers: {
            Host: url.host,
            "User-Agent": "Timobot/1.0 (Conferencia)",
            Accept: "text/html,application/json,text/plain;q=0.9,*/*;q=0.5",
            "Accept-Encoding": "identity",
          },
          timeout: TIMEOUT_PAGINA_MS,
        },
        (httpsRes) => {
          lerRespostaComLimite(httpsRes).then(ok, falha);
        },
      );
      httpsReq.on("timeout", () => {
        httpsReq.destroy(new Error("A página demorou demais para responder."));
      });
      httpsReq.on("error", falha);
      httpsReq.end();
    });

    connectReq.on("timeout", () => {
      connectReq.destroy(new Error("A página demorou demais para responder."));
    });
    connectReq.on("error", falha);
    connectReq.end();
  });
}

export class ExecutorDeConferencia {
  private filtroPromessa: Promise<FiltroRede> | null = null;
  private filtroAtivo: FiltroRede | null = null;

  constructor(private readonly obterServicos: () => ServicosDeRotinas | null) {}

  async executar(
    botId: string,
    conferencia: Conferencia,
    anterior: { hash: string | null; texto: string | null },
    sinal?: AbortSignal,
  ): Promise<ResultadoTesteConferencia & { novoHash?: string; textoSalvo?: string }> {
    const inicio = Date.now();
    const validacao = validarConferencia(conferencia);
    if (!validacao.ok) {
      return {
        ok: false,
        situacao: "erro",
        texto: "",
        diferenca: null,
        duracaoMs: Date.now() - inicio,
        erro: validacao.erro,
      };
    }

    try {
      let textoUtil = "";

      if (conferencia.tipo === "comando") {
        const servicos = this.obterServicos();
        const res = servicos?.executarComandoComputador
          ? await servicos.executarComandoComputador({
              botId,
              comando: conferencia.valor.trim(),
              limiteMs: TIMEOUT_COMANDO_MS,
              sinal,
            })
          : null;
        if (!res) {
          return {
            ok: false,
            situacao: "erro",
            texto: "",
            diferenca: null,
            duracaoMs: Date.now() - inicio,
            erro: "A conferência por comando precisa do computador completo ligado para este bot.",
          };
        }
        if (res.motivo === "tempo") {
          return {
            ok: false,
            situacao: "erro",
            texto: res.saida.trim(),
            diferenca: null,
            duracaoMs: Date.now() - inicio,
            erro: "O comando de conferência passou do tempo limite de 25 segundos.",
          };
        }
        if (res.motivo === "interrompido") {
          return {
            ok: false,
            situacao: "erro",
            texto: res.saida.trim(),
            diferenca: null,
            duracaoMs: Date.now() - inicio,
            erro: "A conferência foi interrompida.",
          };
        }
        if (res.codigo !== 0) {
          return {
            ok: false,
            situacao: "erro",
            texto: res.saida.trim(),
            diferenca: null,
            duracaoMs: Date.now() - inicio,
            erro: `O comando de conferência falhou (código ${res.codigo ?? "?"}).`,
          };
        }
        textoUtil = res.saida.replace(/\r\n/g, "\n").trim();
      } else {
        const filtro = await this.obterFiltro();
        const pagina = await baixarViaFiltro(filtro, conferencia.valor.trim());
        textoUtil = extrairTextoUtil(pagina.corpo, pagina.contentType);
      }

      const duracaoMs = Date.now() - inicio;
      if (!textoUtil) {
        return {
          ok: true,
          situacao: "vazio",
          texto: "",
          diferenca: null,
          duracaoMs,
        };
      }

      const novoHash = hashTextoUtil(textoUtil);
      if (anterior.hash && anterior.hash === novoHash) {
        return {
          ok: true,
          situacao: "sem_novidade",
          texto: textoUtil.slice(0, 4000),
          diferenca: null,
          duracaoMs,
          novoHash,
        };
      }

      const diferenca = calcularDiferencaTexto(anterior.texto, textoUtil);
      return {
        ok: true,
        situacao: "novidade",
        texto: textoUtil.slice(0, 4000),
        diferenca,
        duracaoMs,
        novoHash,
        textoSalvo: limitarTextoSalvo(textoUtil),
      };
    } catch (erro) {
      return {
        ok: false,
        situacao: "erro",
        texto: "",
        diferenca: null,
        duracaoMs: Date.now() - inicio,
        erro: erro instanceof Error ? erro.message : "Não foi possível completar a conferência.",
      };
    }
  }

  async fechar(): Promise<void> {
    const f = this.filtroAtivo ?? (this.filtroPromessa ? await this.filtroPromessa.catch(() => null) : null);
    this.filtroAtivo = null;
    this.filtroPromessa = null;
    if (f) await f.fechar();
  }

  private async obterFiltro(): Promise<FiltroRede> {
    if (this.filtroAtivo) return this.filtroAtivo;
    if (!this.filtroPromessa) {
      const servicos = this.obterServicos();
      this.filtroPromessa = iniciarFiltro({
        liberados: servicos?.filtroLiberados,
        resolverDns: servicos?.resolverDns,
      }).then((f) => {
        this.filtroAtivo = f;
        return f;
      });
    }
    return this.filtroPromessa;
  }
}
