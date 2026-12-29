import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { ehEnderecoInterno } from "../../cerebro/aprovacoes.ts";
import { ehIpPrivadoOuReservado } from "../../computador/filtro.ts";

const MAX_BYTES_WEB_PADRAO = 512 * 1024;
const MAX_TEXTO_WEB_CHARS = 30_000;
const TIMEOUT_WEB_PADRAO_MS = 15_000;
const MAX_REDIRECIONAMENTOS = 5;

export const MENSAGEM_ENDERECO_INTERNO =
  "Endereço bloqueado: o bot não pode abrir endereços internos ou privados.";

export interface OpcoesWeb {
  /** Destinos "host:porta" liberados apenas para testes automáticos locais. */
  webLiberados?: string[];
  /** Gancho opcional para resolver DNS em testes sem rede externa. */
  resolverDns?: (host: string) => Promise<string[]>;
  webMaxBytes?: number;
  webTimeoutMs?: number;
}

async function resolverDestinoWebSeguro(
  urlStr: string,
  opcoes?: OpcoesWeb,
): Promise<{ url: URL; ip: string; porta: number }> {
  let url: URL;
  try {
    url = new URL(urlStr);
  } catch {
    throw new Error("Endereço inválido. Use um endereço completo começando com http:// ou https://.");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(MENSAGEM_ENDERECO_INTERNO);
  }

  const hostLower = url.hostname.toLowerCase();
  const porta = url.port ? Number.parseInt(url.port, 10) : url.protocol === "https:" ? 443 : 80;
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) {
    throw new Error("Porta inválida no endereço.");
  }

  const liberados = new Set((opcoes?.webLiberados ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean));
  const chave = `${hostLower}:${porta}`;
  if (liberados.has(chave)) {
    if (net.isIPv4(hostLower)) {
      return { url, ip: hostLower, porta };
    }
    const ips = opcoes?.resolverDns
      ? await opcoes.resolverDns(hostLower)
      : (await dns.lookup(hostLower, { all: true, family: 4 })).map((r) => r.address);
    if (ips.length === 0 || !net.isIPv4(ips[0])) {
      throw new Error("Não foi possível resolver o endereço informado.");
    }
    return { url, ip: ips[0], porta };
  }

  if (hostLower.startsWith("[") || hostLower.includes(":") || net.isIPv6(hostLower)) {
    throw new Error(MENSAGEM_ENDERECO_INTERNO);
  }
  if (ehEnderecoInterno(url.toString())) {
    throw new Error(MENSAGEM_ENDERECO_INTERNO);
  }

  let ips: string[];
  if (net.isIPv4(hostLower)) {
    ips = [hostLower];
  } else {
    try {
      ips = opcoes?.resolverDns
        ? await opcoes.resolverDns(hostLower)
        : (await dns.lookup(hostLower, { all: true, family: 4 })).map((r) => r.address);
    } catch {
      throw new Error("Não foi possível encontrar este endereço. Confira se está escrito certo.");
    }
  }

  if (ips.length === 0) {
    throw new Error(MENSAGEM_ENDERECO_INTERNO);
  }
  for (const ip of ips) {
    if (ehIpPrivadoOuReservado(ip)) {
      throw new Error(MENSAGEM_ENDERECO_INTERNO);
    }
  }

  return { url, ip: ips[0], porta };
}

function decodificarEntidadesHtml(texto: string): string {
  const mapa: Record<string, string> = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
    "&apos;": "'",
    "&nbsp;": " ",
  };
  return texto
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/gi, (m) => mapa[m.toLowerCase()] ?? m)
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number.parseInt(n, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => {
      const code = Number.parseInt(h, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    });
}

export function extrairTextoDeHtml(html: string): string {
  const mTitulo = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const titulo = mTitulo ? decodificarEntidadesHtml(mTitulo[1]).replace(/\s+/g, " ").trim() : "";

  const semRuido = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|iframe|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|header|footer|main|li|tr|h[1-6]|blockquote|pre)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  const limpo = decodificarEntidadesHtml(semRuido)
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (titulo && !limpo.startsWith(titulo)) {
    return `${titulo}\n\n${limpo}`.trim();
  }
  return limpo;
}

interface RespostaWebBruta {
  status: number;
  headers: http.IncomingHttpHeaders;
  corpo: Buffer;
  cortadoPorTamanho: boolean;
}

function baixarUmaRequisicao(
  destino: { url: URL; ip: string; porta: number },
  opcoes: { maxBytes: number; timeoutMs: number; sinal: AbortSignal },
): Promise<RespostaWebBruta> {
  return new Promise((resolve, reject) => {
    if (opcoes.sinal.aborted) {
      reject(new DOMException("Operação cancelada.", "AbortError"));
      return;
    }

    const modulo = destino.url.protocol === "https:" ? https : http;
    const req = modulo.request(
      {
        host: destino.ip,
        port: destino.porta,
        method: "GET",
        path: `${destino.url.pathname}${destino.url.search}`,
        headers: {
          Host: destino.url.host,
          "User-Agent": "Timobot/1.0",
          Accept: "text/html, text/plain, application/json, text/markdown;q=0.9, */*;q=0.1",
          "Accept-Encoding": "identity",
        },
        ...(destino.url.protocol === "https:" ? { servername: destino.url.hostname } : {}),
        timeout: opcoes.timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        let cortadoPorTamanho = false;
        let resolvido = false;

        const concluir = () => {
          if (resolvido) return;
          resolvido = true;
          limparSinal();
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            corpo: Buffer.concat(chunks),
            cortadoPorTamanho,
          });
        };

        res.on("data", (chunk: Buffer) => {
          if (resolvido) return;
          if (total + chunk.length > opcoes.maxBytes) {
            const falta = opcoes.maxBytes - total;
            if (falta > 0) chunks.push(chunk.subarray(0, falta));
            cortadoPorTamanho = true;
            res.destroy();
            concluir();
            return;
          }
          chunks.push(chunk);
          total += chunk.length;
        });

        res.on("end", concluir);
        res.on("error", (err) => {
          if (resolvido) return;
          limparSinal();
          reject(err);
        });
      },
    );

    const aoAbortar = () => {
      req.destroy(new DOMException("Operação cancelada.", "AbortError"));
    };
    const limparSinal = () => {
      opcoes.sinal.removeEventListener("abort", aoAbortar);
    };
    opcoes.sinal.addEventListener("abort", aoAbortar, { once: true });

    req.on("timeout", () => {
      req.destroy(new Error("O site demorou demais para responder."));
    });
    req.on("error", (err) => {
      limparSinal();
      reject(err);
    });

    req.end();
  });
}

export async function lerPaginaWeb(
  enderecoInicial: string,
  sinal: AbortSignal,
  opcoes?: OpcoesWeb,
): Promise<string> {
  const maxBytes = opcoes?.webMaxBytes ?? MAX_BYTES_WEB_PADRAO;
  const timeoutMs = opcoes?.webTimeoutMs ?? TIMEOUT_WEB_PADRAO_MS;
  let atual = enderecoInicial.trim();

  for (let saltos = 0; saltos <= MAX_REDIRECIONAMENTOS; saltos++) {
    const destino = await resolverDestinoWebSeguro(atual, opcoes);
    const res = await baixarUmaRequisicao(destino, { maxBytes, timeoutMs, sinal });

    if (
      (res.status === 301 || res.status === 302 || res.status === 303 || res.status === 307 || res.status === 308) &&
      typeof res.headers.location === "string" &&
      res.headers.location.trim()
    ) {
      if (saltos >= MAX_REDIRECIONAMENTOS) {
        throw new Error("A página redirecionou vezes demais.");
      }
      atual = new URL(res.headers.location.trim(), destino.url).toString();
      continue;
    }

    if (res.status < 200 || res.status >= 300) {
      throw new Error(`O site respondeu com erro HTTP ${res.status}.`);
    }

    const contentType = String(res.headers["content-type"] ?? "").toLowerCase();
    const ehTexto =
      !contentType ||
      contentType.includes("text/") ||
      contentType.includes("json") ||
      contentType.includes("xml") ||
      contentType.includes("xhtml");
    if (!ehTexto) {
      throw new Error(`Tipo de conteúdo não suportado para leitura de texto (${contentType.split(";")[0]}).`);
    }

    const bruto = res.corpo.toString("utf8");
    const ehHtml = contentType.includes("html") || /<!doctype\s+html|<html\b/i.test(bruto.slice(0, 512));
    let texto = ehHtml ? extrairTextoDeHtml(bruto) : bruto.trim();

    if (texto.length > MAX_TEXTO_WEB_CHARS) {
      texto = `${texto.slice(0, MAX_TEXTO_WEB_CHARS)}\n\n[Conteúdo truncado por tamanho.]`;
    } else if (res.cortadoPorTamanho) {
      texto = `${texto}\n\n[Conteúdo truncado por limite de tamanho.]`;
    }

    return texto || "(página sem texto legível)";
  }

  throw new Error("A página redirecionou vezes demais.");
}
