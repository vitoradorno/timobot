import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import { inferirMime } from "../biblioteca.ts";
import type { ConfigServidor } from "../config.ts";

/** Imagem e quadro só da própria máquina: texto de bot não consegue levar dados para fora escondidos num endereço. */
const CSP_COMUM = "img-src 'self' data: blob:; media-src 'self' data: blob:; frame-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'";
const CSP_DO_APP = `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' ws: wss:; form-action 'none'; ${CSP_COMUM}`;

export interface Interface {
  servir(req: http.IncomingMessage, res: http.ServerResponse): void;
  /** o Vite usa um WebSocket próprio para recarregar a página */
  cuidaDoWebSocket: boolean;
  fechar(): Promise<void>;
}

/** As telas: do Vite enquanto se desenvolve, da pasta compilada no resto. */
export async function abrirInterface(config: ConfigServidor, servidor: http.Server): Promise<Interface> {
  if (!config.dev) {
    return { servir: (req, res) => servirCompilado(config.pastaDist, req, res), cuidaDoWebSocket: false, fechar: async () => {} };
  }
  const { createServer } = await import("vite");
  const vite = await createServer({
    configFile: path.join(config.pastaApp, "vite.config.ts"),
    server: { middlewareMode: true, hmr: { server: servidor } },
    appType: "spa",
  });
  return {
    servir: (req, res) => {
      res.setHeader("Content-Security-Policy", CSP_COMUM);
      vite.middlewares(req, res, () => {
        if (!res.writableEnded) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Página não encontrada.");
        }
      });
    },
    cuidaDoWebSocket: true,
    fechar: () => vite.close(),
  };
}

function servirCompilado(pastaDist: string, req: http.IncomingMessage, res: http.ServerResponse): void {
  const raiz = path.resolve(pastaDist);
  let alvo: string;
  try {
    alvo = path.resolve(raiz, decodeURIComponent(new URL(req.url ?? "/", "http://local").pathname).replace(/^\/+/, ""));
  } catch {
    res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ erro: "Endereço inválido." }));
    return;
  }
  if (alvo !== raiz && !alvo.startsWith(raiz + path.sep)) {
    res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ erro: "Caminho não permitido." }));
    return;
  }

  // Endereço de tela (/entrar, /e/<id>/c/<conversa>) não é arquivo: quem resolve é a própria interface.
  if (!fs.existsSync(alvo) || fs.statSync(alvo).isDirectory()) alvo = path.join(raiz, "index.html");
  if (!fs.existsSync(alvo)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Interface ainda não compilada. Rode 'npm run build' ou use 'npm run dev'.");
    return;
  }

  res.writeHead(200, {
    ...(alvo.endsWith(".html") ? { "Content-Security-Policy": CSP_DO_APP } : {}),
    // Código de convite e de senha nova vai no endereço da tela: não pode sair como referência para lugar nenhum.
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Type": inferirMime(alvo),
    // O Vite põe um código no nome de cada arquivo de `assets`: conteúdo novo, nome novo.
    "Cache-Control": alvo.startsWith(path.join(raiz, "assets") + path.sep) ? "public, max-age=31536000, immutable" : "no-cache",
  });
  res.end(fs.readFileSync(alvo));
}
