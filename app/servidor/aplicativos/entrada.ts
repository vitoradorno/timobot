import crypto from "node:crypto";
import type { ArmazemAplicativos } from "./armazem.ts";
import {
  analisarWwwAuthenticate,
  descobrirOAuth,
  type MetadadosOAuth,
  paginaRetorno,
  registrarClienteDinamico,
  type ResultadoRetornoOAuth,
} from "./descoberta.ts";
import { Aviso, lerJson, type Objeto, objeto, type Rede, SemAcesso, urlDe } from "./rede.ts";
import type { SegredoAcesso } from "./tipos.ts";

export {
  analisarWwwAuthenticate,
  descobrirOAuth,
  type MetadadosOAuth,
  paginaRetorno,
  registrarClienteDinamico,
  type ResultadoRetornoOAuth,
};

const TTL_FLUXO_MS = 10 * 60 * 1000;
const FOLGA_EXPIRACAO_MS = 60 * 1000;

export class PrecisaClienteProprio extends Aviso {
  constructor(readonly redirecionamento: string) {
    super("Este aplicativo pede ID e segredo de cliente para conectar. Preencha os campos abaixo ou use uma chave de acesso.");
  }
}

interface FluxoPendente {
  conectorId: string;
  espacoId: string;
  pessoaId: string | null;
  codeVerifier: string;
  redirectUri: string;
  resource: string;
  issuer: string | null;
  exigeIss: boolean;
  tokenEndpoint: string;
  authorizationEndpoint: string;
  clientId: string;
  clientSecret?: string;
  scope?: string;
  expiraEm: number;
}

/** Gerencia fluxos OAuth 2.1, PKCE S256, state de uso único e renovação sem corrida. */
export class GerenciadorEntrada {
  private readonly fluxos = new Map<string, FluxoPendente>();
  private readonly renovando = new Map<string, Promise<string>>();

  constructor(private readonly armazem: ArmazemAplicativos) {}

  cancelar(conectorId: string, espacoId: string, pessoaId: string | null): void {
    for (const [estado, fluxo] of this.fluxos) {
      if (fluxo.conectorId === conectorId && fluxo.espacoId === espacoId && fluxo.pessoaId === pessoaId) {
        this.fluxos.delete(estado);
      }
    }
  }

  async iniciarEntrada(dados: {
    conectorId: string;
    enderecoMcp: string;
    redirectUri: string;
    espacoId: string;
    pessoaId: string | null;
    rede: Rede;
    clienteId?: string;
    clienteSegredo?: string;
    desafio?: string;
    sinal?: AbortSignal;
  }): Promise<{ endereco: string; state: string }> {
    this.limparExpirados();
    const meta = await descobrirOAuth(dados.enderecoMcp, dados.rede, {
      desafio: dados.desafio,
      sinal: dados.sinal,
    });

    const salvo = this.armazem.lerAcesso(dados.conectorId)?.segredo;
    let clientId = dados.clienteId?.trim() || salvo?.clientId || "";
    let clientSecret = dados.clienteSegredo?.trim() || (dados.clienteId ? undefined : salvo?.clientSecret);

    if (!clientId) {
      if (!meta.registrationEndpoint) {
        throw new PrecisaClienteProprio(dados.redirectUri);
      }
      try {
        const reg = await registrarClienteDinamico(meta.registrationEndpoint, dados.redirectUri, dados.rede, dados.sinal);
        clientId = reg.clientId;
        clientSecret = reg.clientSecret;
      } catch (erro) {
        if (erro instanceof Aviso && erro.message.startsWith("Endereço bloqueado")) throw erro;
        throw new PrecisaClienteProprio(dados.redirectUri);
      }
    }

    this.armazem.guardarAcesso(dados.conectorId, {
      conta: this.armazem.lerAcesso(dados.conectorId)?.conta ?? "",
      segredo: {
        tipo: "oauth",
        clientId,
        clientSecret,
        tokenEndpoint: meta.tokenEndpoint,
        authorizationEndpoint: meta.authorizationEndpoint,
        resource: meta.resource,
        accessToken: salvo?.accessToken,
        refreshToken: salvo?.refreshToken,
        tokenType: salvo?.tokenType,
        scope: salvo?.scope,
      },
      expiraEm: this.armazem.lerAcesso(dados.conectorId)?.expiraEm ?? null,
    });

    const codeVerifier = crypto.randomBytes(32).toString("base64url");
    const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
    const state = crypto.randomBytes(32).toString("base64url");
    const scope = meta.scopes.length > 0 ? meta.scopes.join(" ") : undefined;

    this.fluxos.set(state, {
      conectorId: dados.conectorId,
      espacoId: dados.espacoId,
      pessoaId: dados.pessoaId,
      codeVerifier,
      redirectUri: dados.redirectUri,
      resource: meta.resource,
      issuer: meta.issuer,
      exigeIss: meta.exigeIss,
      tokenEndpoint: meta.tokenEndpoint,
      authorizationEndpoint: meta.authorizationEndpoint,
      clientId,
      clientSecret,
      scope,
      expiraEm: Date.now() + TTL_FLUXO_MS,
    });

    const authUrl = urlDe(meta.authorizationEndpoint);
    if (authUrl.origin === "https://accounts.google.com") {
      authUrl.searchParams.set("access_type", "offline");
      authUrl.searchParams.set("prompt", "consent");
    }
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("client_id", clientId);
    authUrl.searchParams.set("redirect_uri", dados.redirectUri);
    authUrl.searchParams.set("code_challenge", codeChallenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("resource", meta.resource);
    if (scope) authUrl.searchParams.set("scope", scope);

    return { endereco: authUrl.href, state };
  }

  async concluirRetorno(dados: {
    code: string | null;
    state: string | null;
    error: string | null;
    /** quem diz ter autorizado, quando o aplicativo manda (RFC 9207) */
    iss?: string | null;
    espacoId: string;
    pessoaId: string | null;
    redePara: (conectorId: string) => Rede;
    sinal?: AbortSignal;
  }): Promise<ResultadoRetornoOAuth> {
    this.limparExpirados();
    if (!dados.state) {
      return { ok: false, conectorId: null, mensagem: "Pedido de entrada inválido. Tente conectar de novo pelo Timobot." };
    }

    const fluxo = this.fluxos.get(dados.state);
    this.fluxos.delete(dados.state);

    if (!fluxo || fluxo.expiraEm < Date.now()) {
      return { ok: false, conectorId: null, mensagem: "Esta tentativa de entrada venceu ou já foi usada. Tente conectar de novo." };
    }

    // Vale só para quem começou: sem isso, mandar o link do login para outra pessoa conectaria a conta dela aqui.
    if (fluxo.espacoId !== dados.espacoId || fluxo.pessoaId !== dados.pessoaId) {
      return { ok: false, conectorId: fluxo.conectorId, mensagem: "Esta autorização pertence a outra sessão ou espaço. Tente conectar de novo." };
    }
    // Um servidor mal-intencionado pode mandar a pessoa ao login de outro aplicativo para ficar com o código dele.
    if ((fluxo.exigeIss && (!dados.iss?.trim() || !fluxo.issuer)) ||
        (dados.iss && fluxo.issuer && semBarra(dados.iss) !== semBarra(fluxo.issuer))) {
      const msg = "Quem respondeu não foi o aplicativo que você escolheu. A entrada foi cancelada.";
      this.armazem.atualizar(fluxo.conectorId, { estado: "precisa_entrar", aviso: msg });
      return { ok: false, conectorId: fluxo.conectorId, mensagem: msg };
    }

    if (dados.error) {
      const msg =
        dados.error === "access_denied"
          ? "Entrada cancelada. Você pode tentar de novo quando quiser."
          : "O aplicativo não autorizou a entrada. Tente de novo.";
      this.armazem.atualizar(fluxo.conectorId, { estado: "precisa_entrar", aviso: msg });
      return { ok: false, conectorId: fluxo.conectorId, mensagem: msg };
    }

    if (!dados.code) {
      return { ok: false, conectorId: fluxo.conectorId, mensagem: "Faltou o código de autorização na volta do aplicativo." };
    }

    const rede = dados.redePara(fluxo.conectorId);
    const corpo = new URLSearchParams({
      grant_type: "authorization_code",
      code: dados.code,
      redirect_uri: fluxo.redirectUri,
      client_id: fluxo.clientId,
      code_verifier: fluxo.codeVerifier,
      resource: fluxo.resource,
    });
    if (fluxo.clientSecret) corpo.set("client_secret", fluxo.clientSecret);

    let tokens: Objeto;
    try {
      const res = await rede.abrir(fluxo.tokenEndpoint, {
        metodo: "POST",
        cabecalhos: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        corpo: corpo.toString(),
        sinal: dados.sinal,
      });
      const status = res.statusCode ?? 0;
      if (status < 200 || status >= 300) {
        res.destroy();
        const msg = "O código de entrada não valeu ou venceu. Tente conectar de novo.";
        this.armazem.atualizar(fluxo.conectorId, { estado: "precisa_entrar", aviso: msg });
        return { ok: false, conectorId: fluxo.conectorId, mensagem: msg };
      }
      tokens = await lerJson(res);
    } catch (erro) {
      const msg = erro instanceof Aviso ? erro.message : "Não consegui concluir a entrada no aplicativo. Tente de novo.";
      this.armazem.atualizar(fluxo.conectorId, { estado: "precisa_entrar", aviso: msg });
      return { ok: false, conectorId: fluxo.conectorId, mensagem: msg };
    }

    if (typeof tokens.access_token !== "string" || !tokens.access_token) {
      const msg = "O aplicativo não devolveu a chave de acesso. Tente de novo.";
      this.armazem.atualizar(fluxo.conectorId, { estado: "erro", aviso: msg });
      return { ok: false, conectorId: fluxo.conectorId, mensagem: msg };
    }

    const expiraEm = calcularExpiracao(tokens.expires_in);
    const conta = extrairConta(tokens);
    const segredo: SegredoAcesso = {
      tipo: "oauth",
      accessToken: tokens.access_token,
      refreshToken: typeof tokens.refresh_token === "string" && tokens.refresh_token ? tokens.refresh_token : undefined,
      tokenType: typeof tokens.token_type === "string" && tokens.token_type ? tokens.token_type : "Bearer",
      scope: typeof tokens.scope === "string" ? tokens.scope : fluxo.scope,
      clientId: fluxo.clientId,
      clientSecret: fluxo.clientSecret,
      tokenEndpoint: fluxo.tokenEndpoint,
      authorizationEndpoint: fluxo.authorizationEndpoint,
      resource: fluxo.resource,
    };

    this.armazem.guardarAcesso(fluxo.conectorId, { conta, segredo, expiraEm });
    return { ok: true, conectorId: fluxo.conectorId, conta, mensagem: "Aplicativo conectado. Você já pode fechar esta janela." };
  }

  /** Retorna os cabeçalhos de autorização válidos, renovando o token sem corrida se necessário. */
  async obterCabecalhos(
    conectorId: string,
    rede: Rede,
    opcoes?: { forcarRenovacao?: boolean; sinal?: AbortSignal },
  ): Promise<Record<string, string>> {
    const acesso = this.armazem.lerAcesso(conectorId);
    if (!acesso) return {};

    const { segredo } = acesso;
    if (segredo.tipo === "nenhum") return {};
    if (segredo.tipo === "chave") {
      if (!segredo.cabecalhoNome || !segredo.cabecalhoValor) return {};
      return { [segredo.cabecalhoNome]: segredo.cabecalhoValor };
    }

    const vencendo = acesso.expiraEm ? Date.parse(acesso.expiraEm) <= Date.now() + FOLGA_EXPIRACAO_MS : false;
    if (segredo.accessToken && !vencendo && !opcoes?.forcarRenovacao) {
      return { Authorization: `${segredo.tokenType || "Bearer"} ${segredo.accessToken}` };
    }

    const novoToken = await this.renovarSemCorrida(conectorId, rede, opcoes?.sinal);
    const atualizado = this.armazem.lerAcesso(conectorId)?.segredo;
    return { Authorization: `${atualizado?.tokenType || "Bearer"} ${novoToken}` };
  }

  /** Duas chamadas simultâneas para o mesmo conector compartilham a mesma renovação. */
  async renovarSemCorrida(conectorId: string, rede: Rede, sinal?: AbortSignal): Promise<string> {
    const emCurso = this.renovando.get(conectorId);
    if (emCurso) return emCurso;

    const tarefa = this.executarRenovacao(conectorId, rede, sinal).finally(() => {
      if (this.renovando.get(conectorId) === tarefa) {
        this.renovando.delete(conectorId);
      }
    });
    this.renovando.set(conectorId, tarefa);
    return tarefa;
  }

  private async executarRenovacao(conectorId: string, rede: Rede, sinal?: AbortSignal): Promise<string> {
    const acesso = this.armazem.lerAcesso(conectorId);
    const segredo = acesso?.segredo;
    if (!segredo || segredo.tipo !== "oauth" || !segredo.refreshToken || !segredo.tokenEndpoint || !segredo.clientId) {
      this.marcarPrecisaEntrar(conectorId, segredo);
      throw new SemAcesso();
    }

    const corpo = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: segredo.refreshToken,
      client_id: segredo.clientId,
    });
    if (segredo.clientSecret) corpo.set("client_secret", segredo.clientSecret);
    if (segredo.resource) corpo.set("resource", segredo.resource);

    let tokens: Objeto;
    try {
      const res = await rede.abrir(segredo.tokenEndpoint, {
        metodo: "POST",
        cabecalhos: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        corpo: corpo.toString(),
        sinal,
      });
      const status = res.statusCode ?? 0;
      if (status === 400 || status === 401 || status === 403) {
        res.destroy();
        this.marcarPrecisaEntrar(conectorId, segredo);
        throw new SemAcesso();
      }
      if (status < 200 || status >= 300) {
        res.destroy();
        throw new Aviso(`O aplicativo não renovou o acesso (erro ${status}). Tente de novo.`);
      }
      tokens = await lerJson(res);
    } catch (erro) {
      if (erro instanceof SemAcesso) {
        this.marcarPrecisaEntrar(conectorId, segredo);
        throw erro;
      }
      throw erro;
    }

    if (typeof tokens.access_token !== "string" || !tokens.access_token) {
      this.marcarPrecisaEntrar(conectorId, segredo);
      throw new SemAcesso();
    }

    const novoSegredo: SegredoAcesso = {
      ...segredo,
      accessToken: tokens.access_token,
      refreshToken: typeof tokens.refresh_token === "string" && tokens.refresh_token ? tokens.refresh_token : segredo.refreshToken,
      tokenType: typeof tokens.token_type === "string" && tokens.token_type ? tokens.token_type : segredo.tokenType,
      scope: typeof tokens.scope === "string" ? tokens.scope : segredo.scope,
    };

    const conta = extrairConta(tokens) || acesso.conta;
    this.armazem.guardarAcesso(conectorId, {
      conta,
      segredo: novoSegredo,
      expiraEm: calcularExpiracao(tokens.expires_in),
    });
    return tokens.access_token;
  }

  private marcarPrecisaEntrar(conectorId: string, segredo?: SegredoAcesso): void {
    const aviso = "A autorização venceu. Entre de novo no aplicativo.";
    this.armazem.atualizar(conectorId, { estado: "precisa_entrar", aviso });
    if (segredo && segredo.tipo === "oauth") {
      this.armazem.guardarAcesso(conectorId, {
        conta: "",
        segredo: {
          tipo: "oauth",
          clientId: segredo.clientId,
          clientSecret: segredo.clientSecret,
          tokenEndpoint: segredo.tokenEndpoint,
          authorizationEndpoint: segredo.authorizationEndpoint,
          resource: segredo.resource,
        },
        expiraEm: null,
      });
    }
  }

  private limparExpirados(): void {
    const agora = Date.now();
    for (const [state, fluxo] of this.fluxos) {
      if (fluxo.expiraEm < agora) this.fluxos.delete(state);
    }
  }
}

const semBarra = (endereco: string) => endereco.replace(/\/+$/, "");

function calcularExpiracao(expiresIn: unknown): string | null {
  const segundos = typeof expiresIn === "number" ? expiresIn : typeof expiresIn === "string" ? Number(expiresIn) : NaN;
  if (!Number.isFinite(segundos) || segundos <= 0) return null;
  return new Date(Date.now() + segundos * 1000).toISOString();
}

function extrairConta(tokens: Objeto): string {
  for (const campo of ["email", "account", "workspace_name", "owner", "user"]) {
    const v = tokens[campo];
    if (typeof v === "string" && v.trim()) return v.trim().slice(0, 120);
  }
  if (typeof tokens.id_token === "string") {
    const partes = tokens.id_token.split(".");
    if (partes.length === 3) {
      try {
        const carga = JSON.parse(Buffer.from(partes[1], "base64url").toString("utf8")) as unknown;
        if (objeto(carga)) {
          for (const campo of ["email", "preferred_username", "name"]) {
            if (typeof carga[campo] === "string" && carga[campo].trim()) {
              return carga[campo].trim().slice(0, 120);
            }
          }
        }
      } catch {
        // id_token opaco ou inválido: segue sem rótulo de conta.
      }
    }
  }
  return "";
}
