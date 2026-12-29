import crypto from "node:crypto";
import { Aviso, invalido, lerJson, type Objeto, type Rede, urlDe } from "./rede.ts";

export interface MetadadosOAuth {
  resource: string;
  /** quem emite a autorização, para conferir o `iss` da volta (RFC 9207) */
  issuer: string | null;
  exigeIss: boolean;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string | null;
  pkce?: boolean;
  scopes: string[];
}

export interface ResultadoRetornoOAuth {
  ok: boolean;
  conectorId: string | null;
  conta?: string;
  mensagem: string;
}

/** Extrai parâmetros de `WWW-Authenticate: Bearer resource_metadata="...", scope="..."`. */
export function analisarWwwAuthenticate(cabecalho: string): {
  resourceMetadata?: string;
  scope?: string;
  error?: string;
} {
  const resultado: { resourceMetadata?: string; scope?: string; error?: string } = {};
  if (!cabecalho) return resultado;
  const regex = /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|([^\s,]+))/g;
  for (const m of cabecalho.matchAll(regex)) {
    const chave = m[1].toLowerCase();
    const valor = m[2] ?? m[3] ?? "";
    if (chave === "resource_metadata") resultado.resourceMetadata = valor;
    else if (chave === "scope") resultado.scope = valor;
    else if (chave === "error") resultado.error = valor;
  }
  return resultado;
}

function recursoCanonico(enderecoMcp: string): string {
  const u = urlDe(enderecoMcp);
  u.search = "";
  u.hash = "";
  return u.href;
}

function caminhosRecursoProtegido(enderecoMcp: string): string[] {
  const u = urlDe(enderecoMcp);
  const caminho = u.pathname.replace(/\/+$/, "");
  const lista: string[] = [];
  if (caminho && caminho !== "/") {
    lista.push(`${u.origin}/.well-known/oauth-protected-resource${caminho}`);
  }
  lista.push(`${u.origin}/.well-known/oauth-protected-resource`);
  return lista;
}

function caminhosServidorAutorizacao(emissor: string): string[] {
  const u = urlDe(emissor);
  const caminho = u.pathname.replace(/\/+$/, "");
  if (caminho && caminho !== "/") {
    return [
      `${u.origin}/.well-known/oauth-authorization-server${caminho}`,
      `${u.origin}/.well-known/openid-configuration${caminho}`,
      `${u.origin}${caminho}/.well-known/openid-configuration`,
    ];
  }
  return [
    `${u.origin}/.well-known/oauth-authorization-server`,
    `${u.origin}/.well-known/openid-configuration`,
  ];
}

async function buscarJsonOpcional(endereco: string, rede: Rede, sinal?: AbortSignal): Promise<Objeto | null> {
  const url = urlDe(endereco);
  await rede.conferir(url);
  try {
    const res = await rede.abrir(url.href, {
      metodo: "GET",
      cabecalhos: { Accept: "application/json", "User-Agent": "Timobot/1.1" },
      sinal,
    });
    const status = res.statusCode ?? 0;
    if (status < 200 || status >= 300) {
      res.destroy();
      return null;
    }
    return await lerJson(res);
  } catch (erro) {
    if (erro instanceof Aviso && erro.message.startsWith("Endereço bloqueado")) throw erro;
    return null;
  }
}

/** Descobre endpoints OAuth 2.1 conforme MCP (RFC 9728 + RFC 8414 / OIDC). */
export async function descobrirOAuth(
  enderecoMcp: string,
  rede: Rede,
  opcoes?: { desafio?: string; sinal?: AbortSignal },
): Promise<MetadadosOAuth> {
  const desafio = analisarWwwAuthenticate(opcoes?.desafio ?? "");
  const candidatosRecurso = desafio.resourceMetadata
    ? [desafio.resourceMetadata, ...caminhosRecursoProtegido(enderecoMcp)]
    : caminhosRecursoProtegido(enderecoMcp);

  let metaRecurso: Objeto | null = null;
  for (const url of candidatosRecurso) {
    metaRecurso = await buscarJsonOpcional(url, rede, opcoes?.sinal);
    if (metaRecurso) break;
  }

  const resource =
    typeof metaRecurso?.resource === "string" && metaRecurso.resource.trim()
      ? metaRecurso.resource.trim()
      : recursoCanonico(enderecoMcp);
  const conectado = urlDe(enderecoMcp);
  const recurso = urlDe(resource);
  const prefixo = recurso.pathname.endsWith("/") ? recurso.pathname : recurso.pathname + "/";
  if (conectado.origin !== recurso.origin ||
      (conectado.pathname !== recurso.pathname && !conectado.pathname.startsWith(prefixo))) {
    throw new Aviso("Endereço bloqueado. O acesso pedido não corresponde ao endereço do aplicativo.");
  }
  await rede.conferir(recurso);

  const emissoresBrutos = Array.isArray(metaRecurso?.authorization_servers)
    ? metaRecurso.authorization_servers.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    : [];
  const emissores = emissoresBrutos.length > 0 ? emissoresBrutos : [urlDe(enderecoMcp).origin];

  let metaAuth: Objeto | null = null;
  for (const emissor of emissores) {
    for (const url of caminhosServidorAutorizacao(emissor)) {
      metaAuth = await buscarJsonOpcional(url, rede, opcoes?.sinal);
      if (metaAuth && typeof metaAuth.authorization_endpoint === "string" && typeof metaAuth.token_endpoint === "string") {
        break;
      }
      metaAuth = null;
    }
    if (metaAuth) break;
  }

  if (!metaAuth) {
    throw new Aviso("Não encontrei as informações de entrada (OAuth) deste servidor. Você pode conectar usando uma chave de acesso.");
  }

  const authorizationEndpoint = String(metaAuth.authorization_endpoint);
  const tokenEndpoint = String(metaAuth.token_endpoint);
  const registrationEndpoint = typeof metaAuth.registration_endpoint === "string" ? metaAuth.registration_endpoint : null;

  await rede.conferir(urlDe(authorizationEndpoint));
  await rede.conferir(urlDe(tokenEndpoint));
  if (registrationEndpoint) await rede.conferir(urlDe(registrationEndpoint));

  if (Array.isArray(metaAuth.code_challenge_methods_supported)) {
    const metodos = metaAuth.code_challenge_methods_supported.map(String);
    if (!metodos.includes("S256")) {
      throw new Aviso("Este servidor não aceita o padrão seguro de entrada (PKCE S256).");
    }
  }

  const escoposRecurso = Array.isArray(metaRecurso?.scopes_supported)
    ? metaRecurso.scopes_supported.filter((x): x is string => typeof x === "string")
    : [];
  const escoposDesafio = desafio.scope ? desafio.scope.split(/\s+/).filter(Boolean) : [];
  const scopes = escoposDesafio.length > 0 ? escoposDesafio : escoposRecurso;

  return {
    resource,
    issuer: typeof metaAuth.issuer === "string" ? metaAuth.issuer : null,
    exigeIss: metaAuth.authorization_response_iss_parameter_supported === true,
    authorizationEndpoint,
    tokenEndpoint,
    registrationEndpoint,
    pkce: Array.isArray(metaAuth.code_challenge_methods_supported) ? true : undefined,
    scopes,
  };
}

/** Registro dinâmico de cliente (RFC 7591). */
export async function registrarClienteDinamico(
  registrationEndpoint: string,
  redirectUri: string,
  rede: Rede,
  sinal?: AbortSignal,
): Promise<{ clientId: string; clientSecret?: string }> {
  const res = await rede.abrir(registrationEndpoint, {
    metodo: "POST",
    cabecalhos: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    corpo: JSON.stringify({
      client_name: "Timobot",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
    sinal,
  });
  const status = res.statusCode ?? 0;
  if (status < 200 || status >= 300) {
    res.destroy();
    throw new Aviso("O servidor recusou o registro automático do aplicativo.");
  }
  const dados = await lerJson(res);
  if (typeof dados.client_id !== "string" || !dados.client_id.trim()) throw invalido();
  return {
    clientId: dados.client_id.trim(),
    clientSecret: typeof dados.client_secret === "string" && dados.client_secret ? dados.client_secret : undefined,
  };
}

function escaparHtml(texto: string): string {
  return texto
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Página simples exibida na janela de retorno do OAuth, que avisa a janela principal e fecha.
 * A mensagem pode trazer texto do outro servidor: vai escapada no HTML e no script, e só roda o script deste `nonce`.
 */
export function paginaRetorno(resultado: ResultadoRetornoOAuth): { html: string; csp: string } {
  const nonce = crypto.randomBytes(16).toString("base64");
  return {
    html: paginaRetornoHtml(resultado, nonce),
    csp: `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  };
}

function paginaRetornoHtml(resultado: ResultadoRetornoOAuth, nonce: string): string {
  const titulo = resultado.ok ? "Aplicativo conectado" : "Não foi possível conectar";
  const mensagem = escaparHtml(resultado.mensagem);
  const payload = JSON.stringify({
    tipo: "timobot:conector",
    ok: resultado.ok,
    conectorId: resultado.conectorId,
    mensagem: resultado.mensagem,
  }).replaceAll("<", "\\u003c");

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${titulo} - Timobot</title>
  <style>
    :root { color-scheme: light dark; }
    body {
      margin: 0; min-height: 100vh; display: grid; place-items: center;
      background: #fcfcfc; color: #1c1c1c;
      font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    @media (prefers-color-scheme: dark) {
      body { background: #121212; color: #f2f2f2; }
      .card { background: #1b1b1b; border-color: #2a2a2a; }
      .sub { color: #a3a3a3; }
    }
    .card {
      max-width: 380px; width: calc(100% - 32px); padding: 28px 24px;
      border-radius: 20px; background: #fff; border: 1px solid #e6e6e6;
      text-align: center;
    }
    h1 { margin: 0 0 8px; font-size: 18px; font-weight: 540; }
    .sub { margin: 0 0 20px; color: #636363; font-size: 14px; }
    button {
      height: 36px; padding: 0 18px; border: 0; border-radius: 9999px;
      background: #1c1c1c; color: #fff; font: inherit; font-size: 14px; cursor: pointer;
    }
    @media (prefers-color-scheme: dark) {
      button { background: #f2f2f2; color: #121212; }
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>${titulo}</h1>
    <p class="sub">${mensagem}</p>
    <button type="button">Fechar janela</button>
  </div>
  <script nonce="${nonce}">
    (function () {
      document.querySelector("button").addEventListener("click", function () { window.close(); });
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(${payload}, window.location.origin);
        }
      } catch (e) {}
      if (${resultado.ok ? "true" : "false"}) {
        setTimeout(function () { window.close(); }, 900);
      }
    })();
  </script>
</body>
</html>`;
}
