import { lookup } from "node:dns/promises";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import { ehEnderecoInterno } from "../cerebro/aprovacoes.ts";
import { ehIpPrivadoOuReservado } from "../computador/filtro.ts";

export class Aviso extends Error {}

export class SemAcesso extends Aviso {
  constructor(
    readonly desafio = "",
    readonly status = 401,
  ) {
    super("O aplicativo recusou o acesso. Entre de novo ou confira a chave.");
  }
}

export const invalido = () => new Aviso("O aplicativo respondeu em um formato inesperado. Confira o endereço.");
export const bloqueado = () => new Aviso("Endereço bloqueado. Use um endereço público com https.");
export const grande = () => new Aviso("A resposta é grande demais. Tente uma consulta menor.");
export const tempoEsgotado = () => new Aviso("O aplicativo demorou demais para responder. Tente de novo.");

export const aviso = (e: unknown): string => {
  if (e instanceof Aviso) return e.message;
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return tempoEsgotado().message;
  return "Não consegui falar com o aplicativo. Confira o endereço e tente de novo.";
};

export type Objeto = Record<string, unknown>;
export function objeto(v: unknown): v is Objeto {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

export function urlDe(texto: unknown): URL {
  if (typeof texto !== "string" || texto.length > 4096 || !URL.canParse(texto)) throw bloqueado();
  const url = new URL(texto);
  if (url.username || url.password || url.hash) throw bloqueado();
  return url;
}

export interface PedidoRede {
  semRedirecionar?: boolean;
  metodo?: "GET" | "POST" | "DELETE";
  corpo?: string;
  cabecalhos?: Record<string, string>;
  sinal?: AbortSignal;
}

export interface OpcoesRede {
  permiteLocal?: boolean;
  /** Gancho opcional para testes sem depender de DNS externo. */
  resolverDns?: (host: string) => Promise<string[]>;
}

export const MAXIMO = 2 * 1024 * 1024;

export async function lerTexto(res: IncomingMessage, limite = MAXIMO): Promise<string> {
  const tamanhoDeclarado = Number(res.headers["content-length"]);
  if (Number.isFinite(tamanhoDeclarado) && tamanhoDeclarado > limite) {
    res.destroy();
    throw grande();
  }
  const partes: Buffer[] = [];
  let bytes = 0;
  for await (const parte of res) {
    const buf = Buffer.isBuffer(parte) ? parte : Buffer.from(parte);
    bytes += buf.length;
    if (bytes > limite) {
      res.destroy();
      throw grande();
    }
    partes.push(buf);
  }
  return Buffer.concat(partes).toString("utf8");
}

export async function lerJson(res: IncomingMessage, limite = MAXIMO): Promise<Objeto> {
  return analisar(await lerTexto(res, limite));
}

export function analisar(texto: string): Objeto {
  try {
    const valor: unknown = JSON.parse(texto);
    if (objeto(valor)) return valor;
  } catch {
    // Não repetir dados da resposta no erro.
  }
  throw invalido();
}

/** O que pode seguir para outra origem. O resto veio da configuração do aplicativo e pode ser a chave, com qualquer nome. */
const NEUTROS = new Set(["accept", "content-type", "mcp-protocol-version", "user-agent"]);

function soNeutros(cabecalhos?: Record<string, string>): Record<string, string> | undefined {
  return cabecalhos && Object.fromEntries(Object.entries(cabecalhos).filter(([nome]) => NEUTROS.has(nome.toLowerCase())));
}

/** Uma exceção local só vale para a origem exata que quem administra a instalação informou. */
export class Rede {
  private readonly local: string | null;
  private readonly resolverDns?: (host: string) => Promise<string[]>;

  constructor(endereco: string, opcoes: boolean | OpcoesRede = false) {
    const url = urlDe(endereco);
    const opts = typeof opcoes === "boolean" ? { permiteLocal: opcoes } : opcoes;
    this.resolverDns = opts.resolverDns;
    this.local =
      opts.permiteLocal && ["localhost", "127.0.0.1"].includes(url.hostname) && (url.protocol === "http:" || url.protocol === "https:")
        ? url.origin
        : null;
  }

  async conferir(url: URL): Promise<string> {
    urlDe(url.href);
    if (url.origin === this.local) return "127.0.0.1";
    if (url.protocol !== "https:" || ehEnderecoInterno(url.href)) throw bloqueado();
    const ips = this.resolverDns
      ? await this.resolverDns(url.hostname)
      : (await lookup(url.hostname, { family: 4, all: true })).map((r) => r.address);
    if (!ips.length || ips.some((ip) => ehIpPrivadoOuReservado(ip))) throw bloqueado();
    return ips[0];
  }

  async abrir(endereco: string, pedido: PedidoRede = {}, saltos = 0): Promise<IncomingMessage> {
    const url = urlDe(endereco);
    const sinal = pedido.sinal ?? AbortSignal.timeout(15_000);
    sinal.throwIfAborted();
    const ip = await this.conferir(url);
    sinal.throwIfAborted();
    const transporte = url.protocol === "https:" ? https : http;
    const metodo = pedido.metodo ?? (pedido.corpo === undefined ? "GET" : "POST");

    // A conexão usa exatamente o IP conferido, preservando Host e a validação TLS pelo nome.
    const res = await new Promise<IncomingMessage>((resolve, reject) => {
      const req = transporte.request(
        url,
        {
          method: metodo,
          agent: false,
          family: 4,
          lookup: (_nome, _opcoes, pronto) => pronto(null, ip, 4),
          signal: sinal,
          headers: pedido.cabecalhos,
        },
        resolve,
      );
      req.on("error", reject);
      req.end(pedido.corpo);
    });

    const status = res.statusCode ?? 0;
    if ([301, 302, 303, 307, 308].includes(status)) {
      res.destroy();
      if (pedido.semRedirecionar || !res.headers.location || saltos >= 3) throw bloqueado();
      let destino: URL;
      try {
        destino = new URL(res.headers.location, url);
      } catch {
        throw bloqueado();
      }
      // Revalida o destino em toda troca de endereço, incluindo redirecionamentos para rede interna.
      await this.conferir(destino);
      const mesmaOrigem = destino.origin === url.origin;
      const temCredencial = Object.keys(pedido.cabecalhos ?? {}).some((k) => {
        const l = k.toLowerCase();
        return l === "authorization" || l === "x-api-key" || l === "api-key";
      });
      // Redirecionamento para outra origem não pode repassar credenciais.
      if (!mesmaOrigem && temCredencial) throw bloqueado();
      const proximoMetodo = status === 303 ? "GET" : metodo;
      const proximoCorpo = status === 303 ? undefined : pedido.corpo;
      const proximosCabecalhos = mesmaOrigem ? pedido.cabecalhos : soNeutros(pedido.cabecalhos);
      return this.abrir(
        destino.href,
        { metodo: proximoMetodo, corpo: proximoCorpo, cabecalhos: proximosCabecalhos, sinal },
        saltos + 1,
      );
    }

    if (status === 401) {
      res.destroy();
      const desafio = typeof res.headers["www-authenticate"] === "string" ? res.headers["www-authenticate"] : "";
      throw new SemAcesso(desafio, 401);
    }
    if (status === 403 && typeof res.headers["www-authenticate"] === "string" && /insufficient_scope/i.test(res.headers["www-authenticate"])) {
      res.destroy();
      throw new SemAcesso(res.headers["www-authenticate"], 403);
    }

    return res;
  }
}
