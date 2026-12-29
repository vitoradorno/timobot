import dns from "node:dns/promises";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import { ehEnderecoInterno } from "../cerebro/aprovacoes.ts";

const TIMEOUT_CONEXAO_MS = 15_000;
export const MENSAGEM_BLOQUEIO = "Endereço bloqueado: o computador do bot não abre endereços internos.";
const MENSAGEM_NAO_EXISTE = "Este endereço não existe ou está fora do ar. Confira se está escrito certo.";
const MENSAGEM_SEM_RESPOSTA = "O site não respondeu. Pode estar fora do ar.";
/** Marca as páginas que são do próprio filtro: para o navegador elas parecem uma página qualquer. */
export const CABECALHO_DO_FILTRO = "x-timobot-filtro";

/** Quem acompanha o computador ao vivo também vê isto. */
function paginaDeAviso(mensagem: string): Buffer {
  return Buffer.from(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>A página não abriu</title><style>` +
      `body{display:grid;place-items:center;min-height:100vh;margin:0;background:#fafafa;color:#555;font:20px/1.5 system-ui,sans-serif}` +
      `p{max-width:26em;padding:24px;text-align:center}</style></head><body><p>${mensagem}</p></body></html>`,
    "utf8",
  );
}

export interface OpcoesFiltro {
  /** Lista de destinos "host:porta" liberados apenas para testes automáticos. */
  liberados?: string[];
  /** Gancho opcional para resolver DNS em testes sem depender da rede externa. */
  resolverDns?: (host: string) => Promise<string[]>;
}

export interface FiltroRede {
  porta: number;
  /** Por que a última conexão que não passou não passou: o navegador só sabe dizer que o túnel falhou. */
  ultimaRecusa(): string | null;
  fechar(): Promise<void>;
}

function ipsDasInterfacesLocais(): Set<string> {
  const ips = new Set<string>();
  const interfaces = os.networkInterfaces();
  for (const lista of Object.values(interfaces)) {
    if (!lista) continue;
    for (const info of lista) {
      if (info.address) ips.add(info.address.toLowerCase());
    }
  }
  return ips;
}

export function ehIpPrivadoOuReservado(ip: string, ipsLocais?: Set<string>): boolean {
  if (!net.isIPv4(ip)) return true;
  const partes = ip.split(".").map(Number);
  if (partes.length !== 4 || partes.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = partes;
  if (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    ip === "168.63.129.16"
  ) {
    return true;
  }
  const locais = ipsLocais ?? ipsDasInterfacesLocais();
  return locais.has(ip);
}

function responderAviso(res: http.ServerResponse, status: number, mensagem: string): void {
  if (res.writableEnded || res.destroyed) return;
  const corpo = paginaDeAviso(mensagem);
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Length": corpo.length,
    [CABECALHO_DO_FILTRO]: "1",
    Connection: "close",
  });
  res.end(corpo);
}

function responderBloqueioSocket(socket: net.Socket): void {
  if (socket.destroyed) return;
  const corpo = paginaDeAviso(MENSAGEM_BLOQUEIO);
  socket.write(
    `HTTP/1.1 403 Forbidden\r\n` +
      `Content-Type: text/html; charset=utf-8\r\n` +
      `Content-Length: ${corpo.length}\r\n` +
      `Connection: close\r\n\r\n`,
  );
  socket.end(corpo);
}

function responderErroSocket(socket: net.Socket, status: number, motivo: string): void {
  if (socket.destroyed) return;
  socket.end(`HTTP/1.1 ${status} ${motivo}\r\nConnection: close\r\n\r\n`);
}

function limparCabecalhosProxy(headers: http.IncomingHttpHeaders, hostDestino: string): Record<string, string | string[]> {
  const saida: Record<string, string | string[]> = {};
  for (const [chave, valor] of Object.entries(headers)) {
    if (valor === undefined) continue;
    const lower = chave.toLowerCase();
    if (lower.startsWith("proxy-")) continue;
    saida[chave] = valor;
  }
  saida.host = hostDestino;
  return saida;
}

function extrairHostPortaConnect(alvo: string): { host: string; porta: number; ipv6Literal: boolean } | null {
  const limpo = alvo.trim();
  if (!limpo) return null;
  if (limpo.startsWith("[")) {
    return { host: limpo, porta: 0, ipv6Literal: true };
  }
  const idx = limpo.lastIndexOf(":");
  if (idx <= 0 || idx === limpo.length - 1) return null;
  const host = limpo.slice(0, idx).toLowerCase();
  if (host.includes(":")) {
    return { host, porta: 0, ipv6Literal: true };
  }
  const porta = Number.parseInt(limpo.slice(idx + 1), 10);
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) return null;
  return { host, porta, ipv6Literal: false };
}

export async function iniciarFiltro(opcoes?: OpcoesFiltro): Promise<FiltroRede> {
  const liberados = new Set((opcoes?.liberados ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean));
  const socketsAbertos = new Set<net.Socket>();
  let ultimaRecusa: string | null = null;

  const recusar = (res: http.ServerResponse, status: number, mensagem: string) => {
    ultimaRecusa = mensagem;
    responderAviso(res, status, mensagem);
  };

  const registrarSocket = (sock: net.Socket) => {
    // A mesma conexão volta aqui a cada pedido que a reaproveita.
    if (socketsAbertos.has(sock)) return;
    socketsAbertos.add(sock);
    sock.on("error", () => {
      // Erros de socket do cliente ou destino nunca devem derrubar o processo.
    });
    sock.once("close", () => {
      socketsAbertos.delete(sock);
    });
  };

  const resolverDestinoSeguro = async (
    host: string,
    porta: number,
  ): Promise<{ permitido: true; ip: string } | { permitido: false; status: 403 | 502 }> => {
    const hostLower = host.trim().toLowerCase();
    const chave = `${hostLower}:${porta}`;

    if (liberados.has(chave)) {
      if (net.isIPv4(hostLower)) {
        return { permitido: true, ip: hostLower };
      }
      try {
        const ips = opcoes?.resolverDns
          ? await opcoes.resolverDns(hostLower)
          : (await dns.lookup(hostLower, { all: true, family: 4 })).map((r) => r.address);
        if (ips.length === 0 || !net.isIPv4(ips[0])) return { permitido: false, status: 502 };
        return { permitido: true, ip: ips[0] };
      } catch {
        return { permitido: false, status: 502 };
      }
    }

    if (hostLower.startsWith("[") || hostLower.includes(":") || net.isIPv6(hostLower)) {
      return { permitido: false, status: 403 };
    }

    if (ehEnderecoInterno(`http://${hostLower}/`)) {
      return { permitido: false, status: 403 };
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
        return { permitido: false, status: 502 };
      }
    }

    if (ips.length === 0) {
      return { permitido: false, status: 403 };
    }

    const ipsLocais = ipsDasInterfacesLocais();
    for (const ip of ips) {
      if (ehIpPrivadoOuReservado(ip, ipsLocais)) {
        return { permitido: false, status: 403 };
      }
    }

    return { permitido: true, ip: ips[0] };
  };

  const server = http.createServer();

  server.on("clientError", (_err, socket) => {
    if (!socket.destroyed) {
      socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    }
  });

  server.on("connection", (socket) => {
    registrarSocket(socket);
  });

  server.on("request", (req, res) => {
    req.on("error", () => {});
    res.on("error", () => {});

    void (async () => {
      let url: URL;
      try {
        url = new URL(req.url ?? "");
      } catch {
        recusar(res, 400, MENSAGEM_NAO_EXISTE);
        return;
      }

      if (url.protocol !== "http:") {
        recusar(res, 403, MENSAGEM_BLOQUEIO);
        return;
      }

      const hostBruto = url.hostname.toLowerCase();
      if (hostBruto.startsWith("[") || hostBruto.includes(":") || net.isIPv6(hostBruto.replace(/^\[|\]$/g, ""))) {
        recusar(res, 403, MENSAGEM_BLOQUEIO);
        return;
      }

      const porta = url.port ? Number.parseInt(url.port, 10) : 80;
      if (!Number.isInteger(porta) || porta < 1 || porta > 65535) {
        recusar(res, 400, MENSAGEM_NAO_EXISTE);
        return;
      }

      const decisao = await resolverDestinoSeguro(hostBruto, porta);
      if (!decisao.permitido) {
        recusar(res, decisao.status, decisao.status === 403 ? MENSAGEM_BLOQUEIO : MENSAGEM_NAO_EXISTE);
        return;
      }

      const upstreamReq = http.request(
        {
          host: decisao.ip,
          port: porta,
          method: req.method,
          path: `${url.pathname}${url.search}`,
          headers: limparCabecalhosProxy(req.headers, url.host),
          timeout: TIMEOUT_CONEXAO_MS,
        },
        (upstreamRes) => {
          upstreamRes.on("error", () => {
            if (!res.destroyed) res.destroy();
          });
          if (res.writableEnded || res.destroyed) {
            upstreamRes.resume();
            return;
          }
          res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
          upstreamRes.pipe(res);
        },
      );

      upstreamReq.on("socket", (sock) => {
        registrarSocket(sock);
      });

      upstreamReq.on("timeout", () => {
        upstreamReq.destroy(new Error("Tempo limite excedido"));
        recusar(res, 504, MENSAGEM_SEM_RESPOSTA);
      });

      upstreamReq.on("error", () => {
        if (!res.headersSent) {
          recusar(res, 502, MENSAGEM_SEM_RESPOSTA);
        } else if (!res.destroyed) {
          res.destroy();
        }
      });

      req.on("aborted", () => {
        upstreamReq.destroy();
      });

      req.pipe(upstreamReq);
    })();
  });

  server.on("connect", (req, clientSocket, head) => {
    const sock = clientSocket as net.Socket;
    registrarSocket(sock);

    void (async () => {
      const parsed = extrairHostPortaConnect(req.url ?? "");
      if (!parsed || parsed.ipv6Literal) {
        ultimaRecusa = MENSAGEM_BLOQUEIO;
        responderBloqueioSocket(sock);
        return;
      }

      const decisao = await resolverDestinoSeguro(parsed.host, parsed.porta);
      if (!decisao.permitido) {
        ultimaRecusa = decisao.status === 403 ? MENSAGEM_BLOQUEIO : MENSAGEM_NAO_EXISTE;
        if (decisao.status === 403) responderBloqueioSocket(sock);
        else responderErroSocket(sock, 502, "Bad Gateway");
        return;
      }

      const upstream = net.connect({ host: decisao.ip, port: parsed.porta });
      registrarSocket(upstream);
      upstream.setTimeout(TIMEOUT_CONEXAO_MS);

      let conectado = false;

      upstream.once("connect", () => {
        conectado = true;
        upstream.setTimeout(0);
        if (sock.destroyed) {
          upstream.destroy();
          return;
        }
        sock.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head && head.length > 0) {
          upstream.write(head);
        }
        upstream.pipe(sock);
        sock.pipe(upstream);
      });

      upstream.on("timeout", () => {
        upstream.destroy();
        if (!conectado) {
          ultimaRecusa = MENSAGEM_SEM_RESPOSTA;
          responderErroSocket(sock, 504, "Gateway Timeout");
        } else if (!sock.destroyed) {
          sock.destroy();
        }
      });

      upstream.on("error", () => {
        if (!conectado) {
          ultimaRecusa = MENSAGEM_SEM_RESPOSTA;
          responderErroSocket(sock, 502, "Bad Gateway");
        } else if (!sock.destroyed) {
          sock.destroy();
        }
      });

      sock.on("error", () => {
        upstream.destroy();
      });

      sock.on("close", () => {
        upstream.destroy();
      });
    })();
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  const porta = addr && typeof addr === "object" ? addr.port : 0;

  let fechado = false;
  return {
    porta,
    ultimaRecusa: () => ultimaRecusa,
    fechar: async () => {
      if (fechado) return;
      fechado = true;
      for (const s of socketsAbertos) {
        s.destroy();
      }
      socketsAbertos.clear();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}
