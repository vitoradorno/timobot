// Adaptado de Hermes Agent (MIT): agent/retry_utils.py (parsing de Retry-After, extração de reset e espera com sorteio)

export function sugerirTroca(texto: string) {
  const dica = "Escolha outra IA no nome que aparece ao lado do campo de mensagem.";
  return texto.includes(dica) ? texto : texto + " " + dica;
}

export type CodigoErroMotor = "limite" | "login" | "rede" | "outro";

const MAX_REINTENTOS_PADRAO = 4;
const ATRASO_BASE_PADRAO_MS = 1_000;
const ATRASO_MAXIMO_PADRAO_MS = 30_000;
/** Acima disto, esperar parado na tentativa trava a conversa: devolve o limite com a hora da volta. */
const LIMITE_ESPERA_CURTA_MS = 30_000;

export class ErroApiProvedor extends Error {
  readonly codigo: CodigoErroMotor;
  readonly status: number | null;
  readonly tentavel: boolean;
  readonly esperaMs: number | null;
  readonly voltaEm: string | null;
  readonly semCredito: boolean;
  readonly contextoExcedido: boolean;

  constructor(dados: {
    mensagem: string;
    codigo: CodigoErroMotor;
    status?: number | null;
    tentavel?: boolean;
    esperaMs?: number | null;
    voltaEm?: string | null;
    semCredito?: boolean;
    contextoExcedido?: boolean;
  }) {
    super(dados.codigo !== "outro" || (dados.status ?? 0) >= 500 ? sugerirTroca(dados.mensagem) : dados.mensagem);
    this.name = "ErroApiProvedor";
    this.codigo = dados.codigo;
    this.status = dados.status ?? null;
    this.tentavel = dados.tentavel ?? false;
    this.esperaMs = dados.esperaMs ?? null;
    this.voltaEm = dados.voltaEm ?? null;
    this.semCredito = dados.semCredito ?? false;
    this.contextoExcedido = dados.contextoExcedido ?? false;
  }
}

/** Remove qualquer rastro da chave de API de textos de erro, logs ou eventos. */
export function ocultarChave(texto: string, chave: string | null | undefined): string {
  let limpo = texto;
  if (chave) {
    const aparada = chave.trim();
    if (aparada.length >= 4) {
      limpo = limpo.split(aparada).join("[chave oculta]");
    }
  }
  // Cobre chaves comuns caso o provedor devolva um eco parcial ou formato de cabeçalho.
  limpo = limpo.replace(/\b(sk-(?:ant|or|proj|live|test)?-?[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{12,})\b/g, "[chave oculta]");
  limpo = limpo.replace(/(Bearer\s+)[A-Za-z0-9._-]{8,}/gi, "$1[chave oculta]");
  limpo = limpo.replace(/(x-api-key['":\s=]+)[A-Za-z0-9._-]{8,}/gi, "$1[chave oculta]");
  return limpo;
}

/** Lê o cabeçalho Retry-After (segundos ou data HTTP) e devolve milissegundos >= 0, ou null. */
export function lerRetryAfterMs(headers: Headers | Record<string, string | undefined> | null | undefined): number | null {
  if (!headers) return null;
  let bruto: string | null = null;
  if (headers instanceof Headers) {
    bruto = headers.get("retry-after") ?? headers.get("retry-after-ms");
    if (headers.get("retry-after-ms") && !headers.get("retry-after")) {
      const ms = Number(bruto);
      return Number.isFinite(ms) && ms >= 0 ? ms : null;
    }
  } else {
    for (const [k, v] of Object.entries(headers)) {
      const lower = k.toLowerCase();
      if (lower === "retry-after" && v) {
        bruto = v;
        break;
      }
      if (lower === "retry-after-ms" && v) {
        const ms = Number(v);
        return Number.isFinite(ms) && ms >= 0 ? ms : null;
      }
    }
  }
  if (!bruto) return null;
  const aparado = bruto.trim();
  const num = Number(aparado);
  if (Number.isFinite(num) && aparado !== "") {
    return Math.max(0, Math.round(num * 1000));
  }
  const dataMs = Date.parse(aparado);
  if (Number.isFinite(dataMs)) {
    return Math.max(0, dataMs - Date.now());
  }
  return null;
}

const RE_QUOTA_RESET = /quotaResetDelay[:\s"]+(\d+(?:\.\d+)?)(ms|s)/i;
const RE_RETRY_SECONDS = /retry\s+(?:after\s+)?(\d+(?:\.\d+)?)\s*(?:sec|secs|seconds|s\b)/i;
const RE_RESETS_IN_SECONDS = /\bresets_in_seconds['"]?\s*[:=]\s*['"]?(\d+(?:\.\d+)?)['"]?/i;
const RE_RESETS_IN =
  /(?:resets?|try\s+again|retry|available(?:\s+again)?)\s+(?:in|after)\s+(?:(\d+(?:\.\d+)?)\s*(?:d|day|days)(?![a-z])\s*,?\s*)?(?:(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)(?![a-z])\s*,?\s*)?(?:(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes)(?![a-z])\s*,?\s*)?(?:(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)(?![a-z]))?(?:(\d+(?:\.\d+)?)\s*(?:ms|msec|milliseconds)(?![a-z]))?/i;
const RE_ISO_RESET =
  /(?:resets?|try\s+again|retry|available(?:\s+again)?)\s+(?:at|on)\s+(\d{4}-\d{2}-\d{2}[t ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:z|[+-]\d{2}:?\d{2})?)/i;

/** Tenta extrair quanto tempo falta (ms) até o limite liberar, lendo o texto de erro do provedor. */
export function extrairEsperaDoCorpoMs(texto: string): number | null {
  if (!texto) return null;

  const mQuota = texto.match(RE_QUOTA_RESET);
  if (mQuota) {
    const val = Number(mQuota[1]);
    if (Number.isFinite(val)) return mQuota[2].toLowerCase() === "ms" ? Math.round(val) : Math.round(val * 1000);
  }

  const mRetry = texto.match(RE_RETRY_SECONDS);
  if (mRetry) {
    const val = Number(mRetry[1]);
    if (Number.isFinite(val)) return Math.round(val * 1000);
  }

  const mSec = texto.match(RE_RESETS_IN_SECONDS);
  if (mSec) {
    const val = Number(mSec[1]);
    if (Number.isFinite(val)) return Math.round(val * 1000);
  }

  const mIn = texto.match(RE_RESETS_IN);
  if (mIn && (mIn[1] || mIn[2] || mIn[3] || mIn[4] || mIn[5])) {
    const d = Number(mIn[1] || 0);
    const h = Number(mIn[2] || 0);
    const m = Number(mIn[3] || 0);
    const s = Number(mIn[4] || 0);
    const ms = Number(mIn[5] || 0);
    const total = ((d * 86400 + h * 3600 + m * 60 + s) * 1000) + ms;
    if (Number.isFinite(total) && total >= 0) return Math.round(total);
  }

  const mIso = texto.match(RE_ISO_RESET);
  if (mIso) {
    const alvo = Date.parse(mIso[1].replace(" ", "T"));
    if (Number.isFinite(alvo)) return Math.max(0, alvo - Date.now());
  }

  return null;
}

export function formatarHoraVolta(voltaIso: string): string | null {
  const data = new Date(voltaIso);
  if (Number.isNaN(data.getTime())) return null;
  try {
    return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(data);
  } catch {
    return null;
  }
}

function extrairMensagemDoCorpo(corpo: string): string {
  const aparado = corpo.trim();
  if (!aparado) return "";
  try {
    const json = JSON.parse(aparado) as Record<string, unknown>;
    const err = json.error;
    if (typeof err === "string") return err;
    if (err && typeof err === "object") {
      const e = err as Record<string, unknown>;
      if (typeof e.message === "string" && e.message.trim()) return e.message.trim();
      if (typeof e.type === "string" && e.type.trim()) return e.type.trim();
    }
    if (typeof json.message === "string" && json.message.trim()) return json.message.trim();
    if (typeof json.detail === "string" && json.detail.trim()) return json.detail.trim();
  } catch {
    // Corpo não é JSON.
  }
  return aparado.slice(0, 300);
}

function pareceSemCredito(textoLower: string): boolean {
  return (
    textoLower.includes("insufficient_quota") ||
    textoLower.includes("credit balance") ||
    textoLower.includes("out of credits") ||
    textoLower.includes("insufficient credits") ||
    textoLower.includes("exceeded your current quota") ||
    textoLower.includes("billing hard limit") ||
    textoLower.includes("payment required") ||
    textoLower.includes("add credits") ||
    textoLower.includes("balance is too low")
  );
}

function pareceContextoExcedido(textoLower: string): boolean {
  return (
    textoLower.includes("context_length_exceeded") ||
    textoLower.includes("maximum context length") ||
    textoLower.includes("prompt is too long") ||
    textoLower.includes("too many tokens") ||
    textoLower.includes("context window") ||
    textoLower.includes("exceeds the maximum number of tokens")
  );
}

export function classificarRespostaHttp(dados: {
  status: number;
  corpo: string;
  headers?: Headers | Record<string, string | undefined> | null;
  chave: string;
}): ErroApiProvedor {
  const detalheBruto = extrairMensagemDoCorpo(dados.corpo);
  const detalheLimpo = ocultarChave(detalheBruto, dados.chave);
  const lower = `${detalheLimpo} ${dados.corpo}`.toLowerCase();

  const esperaHeader = lerRetryAfterMs(dados.headers);
  const esperaCorpo = extrairEsperaDoCorpoMs(detalheBruto || dados.corpo);
  const esperaMs = esperaHeader ?? esperaCorpo;
  const voltaEm = esperaMs !== null && esperaMs > 0 ? new Date(Date.now() + esperaMs).toISOString() : null;

  if (dados.status === 401) {
    return new ErroApiProvedor({
      mensagem: "A chave de API foi recusada pelo provedor. Confira a chave nos ajustes e tente de novo.",
      codigo: "login",
      status: dados.status,
      tentavel: false,
    });
  }

  if (dados.status === 403) {
    return new ErroApiProvedor({
      mensagem: "Esta chave não tem permissão para acessar este modelo no provedor. Confira as permissões da chave nos ajustes.",
      codigo: "login",
      status: dados.status,
      tentavel: false,
    });
  }

  if (dados.status === 402 || (dados.status === 429 && pareceSemCredito(lower))) {
    return new ErroApiProvedor({
      mensagem: "Os créditos desta chave de API acabaram no provedor. Adicione saldo ou troque a chave nos ajustes.",
      codigo: "limite",
      status: dados.status,
      tentavel: false,
      semCredito: true,
    });
  }

  if (dados.status === 429) {
    const hora = voltaEm ? formatarHoraVolta(voltaEm) : null;
    const trechoHora = hora ? ` Tente de novo às ${hora}.` : " Tente de novo em instantes.";
    const tentavel = esperaMs === null || esperaMs <= LIMITE_ESPERA_CURTA_MS;
    return new ErroApiProvedor({
      mensagem: `O limite de uso do provedor foi atingido.${trechoHora}`,
      codigo: "limite",
      status: dados.status,
      tentavel,
      esperaMs,
      voltaEm,
    });
  }

  if (dados.status === 500 || dados.status === 502 || dados.status === 503 || dados.status === 529) {
    return new ErroApiProvedor({
      mensagem: "O provedor de IA está temporariamente indisponível. Tente de novo em alguns instantes.",
      codigo: "outro",
      status: dados.status,
      tentavel: true,
      esperaMs,
      voltaEm,
    });
  }

  if (dados.status === 400 && pareceContextoExcedido(lower)) {
    return new ErroApiProvedor({
      mensagem: "A conversa ficou longa demais para esta IA. Escolha outra IA no nome que aparece ao lado do campo de mensagem.",
      codigo: "outro",
      status: dados.status,
      tentavel: false,
      contextoExcedido: true,
    });
  }

  if (dados.status === 404) {
    return new ErroApiProvedor({
      mensagem: "O modelo ou o endereço informado não foi encontrado no provedor. Confira o modelo e o endereço nos ajustes.",
      codigo: "outro",
      status: dados.status,
      tentavel: false,
    });
  }

  const resumo = detalheLimpo ? ` (${detalheLimpo.slice(0, 180)})` : "";
  return new ErroApiProvedor({
    mensagem: `O provedor recusou o pedido com erro ${dados.status}${resumo}.`,
    codigo: "outro",
    status: dados.status,
    tentavel: false,
  });
}

export function classificarErroRede(erro: unknown, chave: string, aposTexto: boolean): ErroApiProvedor {
  if (erro instanceof ErroApiProvedor) {
    if (aposTexto && erro.tentavel) {
      return new ErroApiProvedor({
        mensagem: "A conexão com o provedor caiu no meio da resposta. Peça para continuar.",
        codigo: "rede",
        status: erro.status,
        tentavel: false,
      });
    }
    return erro;
  }

  if (aposTexto) {
    return new ErroApiProvedor({
      mensagem: "A conexão com o provedor caiu no meio da resposta. Peça para continuar.",
      codigo: "rede",
      tentavel: false,
    });
  }

  const msg = ocultarChave(erro instanceof Error ? erro.message : String(erro), chave);
  const lower = msg.toLowerCase();
  const ehRede =
    lower.includes("fetch failed") ||
    lower.includes("econn") ||
    lower.includes("enotfound") ||
    lower.includes("etimedout") ||
    lower.includes("ehostunreach") ||
    lower.includes("socket") ||
    lower.includes("network") ||
    lower.includes("terminated") ||
    lower.includes("premature close") ||
    lower.includes("conexão caiu");

  if (ehRede) {
    return new ErroApiProvedor({
      mensagem: "Não consegui falar com o provedor. Confira a internet e o endereço da API e tente de novo.",
      codigo: "rede",
      tentavel: true,
    });
  }

  return new ErroApiProvedor({
    mensagem: msg || "Erro inesperado ao conversar com o provedor.",
    codigo: "outro",
    tentavel: false,
  });
}

/** Calcula espera exponencial com sorteio para evitar rajadas sincronizadas. */
export function calcularEsperaMs(
  tentativa: number,
  opcoes: { baseMs?: number; maxMs?: number; retryAfterMs?: number | null },
): number {
  const base = opcoes.baseMs ?? ATRASO_BASE_PADRAO_MS;
  const max = opcoes.maxMs ?? ATRASO_MAXIMO_PADRAO_MS;
  const exp = Math.max(0, tentativa - 1);
  const exponencial = base <= 0 ? 0 : Math.min(base * 2 ** exp, max);
  const sorteio = Math.random() * 0.5 * exponencial;
  const calculado = Math.round(exponencial + sorteio);
  if (opcoes.retryAfterMs !== undefined && opcoes.retryAfterMs !== null) {
    return Math.min(Math.max(0, opcoes.retryAfterMs), max);
  }
  return Math.min(calculado, max);
}

export function esperarComSinal(ms: number, sinal: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return sinal.aborted ? Promise.reject(new DOMException("Operação cancelada.", "AbortError")) : Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    if (sinal.aborted) {
      reject(new DOMException("Operação cancelada.", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      sinal.removeEventListener("abort", aoAbortar);
      resolve();
    }, ms);
    const aoAbortar = () => {
      clearTimeout(timer);
      reject(new DOMException("Operação cancelada.", "AbortError"));
    };
    sinal.addEventListener("abort", aoAbortar, { once: true });
  });
}

export function ehErroAborto(erro: unknown, sinal?: AbortSignal): boolean {
  if (sinal?.aborted) return true;
  if (!erro || typeof erro !== "object") return false;
  const nome = (erro as { name?: unknown }).name;
  return nome === "AbortError";
}

export interface OpcoesTentativa {
  maxReintentos?: number;
  atrasoBaseMs?: number;
  atrasoMaximoMs?: number;
  chave: string;
  sinal: AbortSignal;
}

/**
 * Executa uma chamada em fluxo com novas tentativas apenas enquanto nenhum pedaço foi entregue.
 * Depois que o primeiro pedaço saiu, uma queda encerra sem recomeçar do zero.
 */
export async function* tentarFluxo<T>(
  criarFluxo: () => AsyncIterable<T>,
  opcoes: OpcoesTentativa,
): AsyncGenerator<T> {
  const maxReintentos = opcoes.maxReintentos ?? MAX_REINTENTOS_PADRAO;

  for (let tentativa = 0; tentativa <= maxReintentos; tentativa++) {
    let entregouAlgo = false;
    try {
      for await (const item of criarFluxo()) {
        entregouAlgo = true;
        yield item;
      }
      return;
    } catch (erro) {
      if (ehErroAborto(erro, opcoes.sinal)) {
        throw erro;
      }

      const classificado = classificarErroRede(erro, opcoes.chave, entregouAlgo);
      if (entregouAlgo || !classificado.tentavel || tentativa >= maxReintentos) {
        throw classificado;
      }

      const espera = calcularEsperaMs(tentativa + 1, {
        baseMs: opcoes.atrasoBaseMs,
        maxMs: opcoes.atrasoMaximoMs,
        retryAfterMs: classificado.esperaMs,
      });
      await esperarComSinal(espera, opcoes.sinal);
    }
  }
}
