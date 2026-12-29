import { isIPv4 } from "node:net";
import https from "node:https";
import { Readable } from "node:stream";

/**
 * Endereços compatíveis são escolhidos por quem administra o espaço. Só endereços locais
 * explícitos passam pela exceção da instalação. Um domínio público não pode trocar o IP
 * entre o cadastro e o envio da conversa, nem redirecionar o pedido para a rede interna.
 */
export const buscarCompativel: typeof fetch = async (entrada, opcoes) => {
  const url = new URL(entrada instanceof Request ? entrada.url : entrada);
  const host = url.hostname;
  const local = localExplicito(host);
  if (local) {
    if (host === "localhost") url.hostname = "127.0.0.1";
    return fetch(url, { ...opcoes, redirect: "error" });
  }
  const { Rede } = await import("../aplicativos.ts");
  const ip = await new Rede(url.href).conferir(url);
  const cabecalhos = Object.fromEntries(new Headers(opcoes?.headers));
  return new Promise<Response>((resolve, reject) => {
    const req = https.request(url, {
      method: opcoes?.method, headers: cabecalhos, signal: opcoes?.signal ?? undefined, agent: false, family: 4,
      lookup: (_nome, _opcoes, pronto) => pronto(null, ip, 4),
    }, (res) => {
      const status = res.statusCode ?? 500;
      if (status >= 300 && status < 400 || status === 204 || status === 205) {
        res.destroy();
        reject(new Error("Confira o endereço final da API."));
        return;
      }
      const headers = new Headers();
      for (const [nome, valor] of Object.entries(res.headers)) if (valor) headers.set(nome, String(valor));
      resolve(new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>, { status, headers }));
    });
    req.on("error", reject);
    req.end(opcoes?.body);
  });
};

export function localExplicito(h: string): boolean {
  return h === "localhost" || h === "[::1]" || /^\[f[cd][0-9a-f]{2}:/.test(h) ||
    (isIPv4(h) && /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h));
}
