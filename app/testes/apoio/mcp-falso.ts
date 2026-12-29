/** Servidor MCP de mentira, com OAuth completo, para os testes de aplicativos. Só escuta a própria máquina. */
import crypto from "node:crypto";
import http from "node:http";

interface EstadoFake {
  tokenAtual: string;
  refreshAtual: string;
  renovacoes: number;
  recusarRefresh: boolean;
  exigirSessao: boolean;
  sessaoAtiva: string | null;
  proximaSessao404: boolean;
  proximo401: boolean;
  codigoExpirado: boolean;
  ferramentas: Array<{
    name: string;
    description?: string;
    inputSchema?: Record<string, unknown>;
    annotations?: Record<string, unknown>;
  }>;
  responderEmSse: boolean;
  respostaGigante: boolean;
  descobertaMaliciosa: string | null;
  redirecionarPara: string | null;
  apenasSseLegado: boolean;
  ultimoResourceAuth: string | null;
  ultimoResourceToken: string | null;
  clientes: Map<string, { redirectUris: string[] }>;
  codigos: Map<string, { challenge: string; clientId: string; resource: string; expirado: boolean }>;
  notificacoesListChanged: boolean;
}

export function criarServidorMcpOAuthFalso() {
  const estado: EstadoFake = {
    tokenAtual: "tok_inicial",
    refreshAtual: "ref_inicial",
    renovacoes: 0,
    recusarRefresh: false,
    exigirSessao: true,
    sessaoAtiva: null,
    proximaSessao404: false,
    proximo401: false,
    codigoExpirado: false,
    ferramentas: [
      {
        name: "list_pages",
        description: "Lista páginas do espaço",
        inputSchema: { type: "object", properties: { query: { type: "string" } } },
        annotations: { readOnlyHint: true },
      },
      {
        name: "create_page",
        description: "Cria uma página nova",
        inputSchema: { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
        annotations: { readOnlyHint: false },
      },
    ],
    responderEmSse: false,
    respostaGigante: false,
    descobertaMaliciosa: null,
    redirecionarPara: null,
    apenasSseLegado: false,
    ultimoResourceAuth: null,
    ultimoResourceToken: null,
    clientes: new Map(),
    codigos: new Map(),
    notificacoesListChanged: false,
  };

  let sseLegadoRes: http.ServerResponse | null = null;
  let origem = "";

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", origem);
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    const corpo = Buffer.concat(chunks).toString("utf8");

    if (estado.redirecionarPara && url.pathname === "/redir") {
      res.writeHead(302, { Location: estado.redirecionarPara });
      res.end();
      return;
    }

    // RFC 9728 Protected Resource Metadata
    if (url.pathname === "/.well-known/oauth-protected-resource" || url.pathname === "/.well-known/oauth-protected-resource/mcp") {
      const authServer = estado.descobertaMaliciosa ?? origem;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          resource: `${origem}/mcp`,
          authorization_servers: [authServer],
          scopes_supported: ["mcp:read", "mcp:write"],
        }),
      );
      return;
    }

    // RFC 8414 Authorization Server Metadata
    if (url.pathname === "/.well-known/oauth-authorization-server") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          issuer: origem,
          authorization_endpoint: `${origem}/oauth/authorize`,
          token_endpoint: `${origem}/oauth/token`,
          registration_endpoint: `${origem}/oauth/register`,
          code_challenge_methods_supported: ["S256"],
        }),
      );
      return;
    }

    // RFC 7591 Dynamic Client Registration
    if (url.pathname === "/oauth/register" && req.method === "POST") {
      const json = JSON.parse(corpo) as { redirect_uris?: string[] };
      const clientId = `cli_${crypto.randomBytes(4).toString("hex")}`;
      estado.clientes.set(clientId, { redirectUris: json.redirect_uris ?? [] });
      res.writeHead(201, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ client_id: clientId }));
      return;
    }

    // Authorization endpoint (simula usuário clicando em Autorizar e gerando code)
    if (url.pathname === "/oauth/authorize" && req.method === "GET") {
      const clientId = url.searchParams.get("client_id") ?? "";
      const challenge = url.searchParams.get("code_challenge") ?? "";
      const method = url.searchParams.get("code_challenge_method") ?? "";
      const resource = url.searchParams.get("resource") ?? "";
      const state = url.searchParams.get("state") ?? "";
      if (!estado.clientes.has(clientId) || method !== "S256" || !challenge) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "invalid_request" }));
        return;
      }
      estado.ultimoResourceAuth = resource;
      const code = `cod_${crypto.randomBytes(6).toString("hex")}`;
      estado.codigos.set(code, { challenge, clientId, resource, expirado: estado.codigoExpirado });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code, state }));
      return;
    }

    // Token endpoint (authorization_code com PKCE S256 + refresh_token)
    if (url.pathname === "/oauth/token" && req.method === "POST") {
      const params = new URLSearchParams(corpo);
      const grant = params.get("grant_type");
      if (grant === "authorization_code") {
        const code = params.get("code") ?? "";
        const verifier = params.get("code_verifier") ?? "";
        const clientId = params.get("client_id") ?? "";
        const resource = params.get("resource") ?? "";
        const reg = estado.codigos.get(code);
        estado.codigos.delete(code);
        const esperado = crypto.createHash("sha256").update(verifier).digest("base64url");
        if (!reg || reg.expirado || reg.clientId !== clientId || reg.challenge !== esperado) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "invalid_grant" }));
          return;
        }
        estado.ultimoResourceToken = resource;
        estado.tokenAtual = `tok_${crypto.randomBytes(6).toString("hex")}`;
        estado.refreshAtual = `ref_${crypto.randomBytes(6).toString("hex")}`;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            access_token: estado.tokenAtual,
            refresh_token: estado.refreshAtual,
            token_type: "Bearer",
            expires_in: 3600,
            email: "marina@estudioaurora.com.br",
          }),
        );
        return;
      }

      if (grant === "refresh_token") {
        estado.renovacoes += 1;
        // Pequeno atraso para garantir que duas chamadas paralelas encontrem a mesma promessa em voo.
        await new Promise((r) => setTimeout(r, 40));
        const ref = params.get("refresh_token");
        if (estado.recusarRefresh || ref !== estado.refreshAtual) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "invalid_grant" }));
          return;
        }
        estado.tokenAtual = `tok_${crypto.randomBytes(6).toString("hex")}`;
        estado.refreshAtual = `ref_${crypto.randomBytes(6).toString("hex")}`;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            access_token: estado.tokenAtual,
            refresh_token: estado.refreshAtual,
            token_type: "Bearer",
            expires_in: 3600,
          }),
        );
        return;
      }
    }

    // Legacy SSE endpoint
    if (url.pathname === "/mcp" && req.method === "GET" && estado.apenasSseLegado) {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
      sseLegadoRes = res;
      res.write("event: endpoint\ndata: /mcp-legado-msg\n\n");
      req.on("close", () => {
        if (sseLegadoRes === res) sseLegadoRes = null;
      });
      return;
    }

    if (url.pathname === "/mcp-legado-msg" && req.method === "POST") {
      const rpc = JSON.parse(corpo) as { id?: number; method: string };
      res.writeHead(202).end();
      if (sseLegadoRes && rpc.id !== undefined) {
        const result =
          rpc.method === "initialize"
            ? { protocolVersion: "2024-11-05", serverInfo: { name: "LegadoApp", version: "1.0" }, capabilities: { tools: {} } }
            : rpc.method === "tools/list"
              ? { tools: estado.ferramentas }
              : { content: [{ type: "text", text: "ok-legado" }] };
        sseLegadoRes.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result })}\n\n`);
      }
      return;
    }

    // Streamable HTTP MCP endpoint
    if (url.pathname === "/mcp") {
      if (req.method === "DELETE") {
        estado.sessaoAtiva = null;
        res.writeHead(204).end();
        return;
      }

      if (estado.apenasSseLegado && req.method === "POST") {
        res.writeHead(405).end();
        return;
      }

      const auth = req.headers.authorization;
      if (estado.proximo401 || auth !== `Bearer ${estado.tokenAtual}`) {
        estado.proximo401 = false;
        res.writeHead(401, {
          "WWW-Authenticate": `Bearer resource_metadata="${origem}/.well-known/oauth-protected-resource/mcp", scope="mcp:read"`,
        });
        res.end();
        return;
      }

      const rpc = JSON.parse(corpo) as { id?: number; method: string; params?: Record<string, unknown> };
      if (rpc.method === "notifications/initialized") {
        res.writeHead(202).end();
        return;
      }

      if (rpc.method === "initialize") {
        estado.sessaoAtiva = `ses_${crypto.randomBytes(4).toString("hex")}`;
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Mcp-Session-Id": estado.sessaoAtiva,
        });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: rpc.id,
            result: {
              protocolVersion: "2025-11-25",
              serverInfo: { name: "AuroraDocs", version: "2.0" },
              capabilities: { tools: { listChanged: true } },
            },
          }),
        );
        return;
      }

      if (estado.exigirSessao) {
        const sid = req.headers["mcp-session-id"];
        if (estado.proximaSessao404 || sid !== estado.sessaoAtiva) {
          estado.proximaSessao404 = false;
          res.writeHead(404).end();
          return;
        }
      }

      if (rpc.method === "tools/list") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: { tools: estado.ferramentas } }));
        return;
      }

      if (rpc.method === "tools/call") {
        const nome = String(rpc.params?.name ?? "");
        const existe = estado.ferramentas.some((t) => t.name === nome);
        if (!existe) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              jsonrpc: "2.0",
              id: rpc.id,
              error: { code: -32601, message: `Unknown tool: ${nome}` },
            }),
          );
          return;
        }

        if (estado.respostaGigante) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: { content: [{ type: "text", text: "x".repeat(50_000) }] } }));
          return;
        }

        if (estado.responderEmSse) {
          res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
          const progresso = `data: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/progress", params: { progress: 1, total: 2, message: "Lendo" } })}\n\n`;
          const mudou = estado.notificacoesListChanged
            ? `data: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/tools/list_changed" })}\n\n`
            : "";
          const final = `data: ${JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: { content: [{ type: "text", text: "Olá com acentuação: café!" }] } })}\n\n`;
          const tudo = Buffer.from(progresso + mudou + final, "utf8");
          // Envia em pedaços de 7 bytes, cortando linhas e caracteres UTF-8 no meio.
          for (let i = 0; i < tudo.length; i += 7) {
            res.write(tudo.subarray(i, i + 7));
            await new Promise((r) => setTimeout(r, 2));
          }
          res.end();
          return;
        }

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: rpc.id,
            result: { content: [{ type: "text", text: `chamou:${nome}` }] },
          }),
        );
        return;
      }
    }

    res.writeHead(404).end();
  });

  return {
    estado,
    async iniciar(): Promise<string> {
      await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
      const addr = server.address();
      const porta = addr && typeof addr === "object" ? addr.port : 0;
      origem = `http://localhost:${porta}`;
      return origem;
    },
    fechar(): Promise<void> {
      sseLegadoRes?.end();
      return new Promise((ok) => {
        server.close(() => ok());
        server.closeAllConnections();
      });
    },
  };
}
