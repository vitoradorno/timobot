import type { IncomingMessage } from "node:http";
import { Aviso, bloqueado, invalido, lerJson, lerTexto, MAXIMO, type Objeto, objeto, type Rede, SemAcesso, tempoEsgotado } from "./rede.ts";
import { lerFluxoSse } from "./sse.ts";

const VERSAO_PREFERIDA = "2025-11-25";
const TIMEOUT_PADRAO_MS = 30_000;
const MAX_PAGINAS_FERRAMENTAS = 20;

export class ErroFerramentaAusente extends Aviso {
  constructor(readonly ferramenta: string) {
    super(`A ferramenta "${ferramenta}" não existe mais neste aplicativo.`);
  }
}

export interface FerramentaBruta {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: {
    title?: string;
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
}

export interface ResultadoChamadaExterna {
  conteudo: Array<{ type: string; text?: string; data?: string; mimeType?: string; resource?: unknown }>;
  erro: boolean;
}

export interface InfoServidorMcp {
  nome: string;
  versao?: string;
  protocolo: string;
}

export interface OpcoesClienteMcp {
  endereco: string;
  rede: Rede;
  cabecalhos?: () => Promise<Record<string, string>> | Record<string, string>;
  tempoLimiteMs?: number;
  limiteBytes?: number;
  aoMudarFerramentas?: () => void;
  aoAndamento?: (info: { progresso: number; total?: number; mensagem?: string }) => void;
}

interface EsperaSse {
  resolver: (msg: Objeto) => void;
  rejeitar: (erro: Error) => void;
}

/**
 * Cliente MCP por HTTP:
 * 1) Streamable HTTP (POST com resposta JSON ou SSE, Mcp-Session-Id, versão negociada, 404 recomeça 1x)
 * 2) Reserva SSE legado (2024-11-05: GET SSE com evento `endpoint` + POST)
 */
export class ClienteMcpHttp {
  private readonly endereco: string;
  private readonly rede: Rede;
  private readonly obterCabecalhos: () => Promise<Record<string, string>> | Record<string, string>;
  private readonly tempoLimiteMs: number;
  private readonly limiteBytes: number;
  private readonly aoMudarFerramentas?: () => void;
  private readonly aoAndamento?: (info: { progresso: number; total?: number; mensagem?: string }) => void;

  private proximoId = 1;
  private inicializado = false;
  private protocolo = VERSAO_PREFERIDA;
  private sessaoId: string | null = null;
  private infoServidor: InfoServidorMcp | null = null;

  // Estado do transporte legado (GET SSE + POST endpoint)
  private legadoAtivo = false;
  private legadoEndpoint: string | null = null;
  private legadoAbort: AbortController | null = null;
  private legadoEsperas = new Map<number, EsperaSse>();
  private legadoErro: Error | null = null;

  constructor(opcoes: OpcoesClienteMcp) {
    this.endereco = opcoes.endereco;
    this.rede = opcoes.rede;
    this.obterCabecalhos = opcoes.cabecalhos ?? (() => ({}));
    this.tempoLimiteMs = opcoes.tempoLimiteMs ?? TIMEOUT_PADRAO_MS;
    this.limiteBytes = opcoes.limiteBytes ?? MAXIMO;
    this.aoMudarFerramentas = opcoes.aoMudarFerramentas;
    this.aoAndamento = opcoes.aoAndamento;
  }

  async inicializar(sinal?: AbortSignal): Promise<InfoServidorMcp> {
    if (this.inicializado && this.infoServidor) return this.infoServidor;
    const params = {
      protocolVersion: VERSAO_PREFERIDA,
      capabilities: {},
      clientInfo: { name: "timobot", version: "1.0.0" },
    };

    let resultado: Objeto;
    try {
      resultado = await this.enviarStreamable("initialize", params, { sinal, permitirRecriarSessao: false });
    } catch (erro) {
      if (erro instanceof FallbackSseLegado) {
        await this.abrirSseLegado(sinal);
        resultado = await this.enviarLegado("initialize", params, sinal);
      } else {
        throw erro;
      }
    }

    const versaoNegociada = typeof resultado.protocolVersion === "string" ? resultado.protocolVersion : "2025-03-26";
    this.protocolo = versaoNegociada;
    const srv = objeto(resultado.serverInfo) ? resultado.serverInfo : {};
    this.infoServidor = {
      nome: typeof srv.name === "string" && srv.name.trim() ? srv.name.trim() : "Servidor MCP",
      versao: typeof srv.version === "string" ? srv.version : undefined,
      protocolo: versaoNegociada,
    };
    this.inicializado = true;

    // Notificação obrigatória após initialize (erros de resposta 202/204/200 são ignorados).
    await this.notificar("notifications/initialized", undefined, sinal).catch(() => {});
    return this.infoServidor;
  }

  async listarFerramentas(sinal?: AbortSignal): Promise<FerramentaBruta[]> {
    await this.inicializar(sinal);
    const todas: FerramentaBruta[] = [];
    let cursor: string | undefined;

    for (let pagina = 0; pagina < MAX_PAGINAS_FERRAMENTAS; pagina++) {
      const params = cursor ? { cursor } : {};
      const res = await this.pedir("tools/list", params, sinal);
      const lista = Array.isArray(res.tools) ? res.tools : [];
      for (const item of lista) {
        if (!objeto(item) || typeof item.name !== "string" || !item.name.trim()) continue;
        todas.push({
          name: item.name,
          title: typeof item.title === "string" ? item.title : undefined,
          description: typeof item.description === "string" ? item.description : undefined,
          inputSchema: objeto(item.inputSchema) ? item.inputSchema : undefined,
          annotations: objeto(item.annotations) ? (item.annotations as FerramentaBruta["annotations"]) : undefined,
        });
      }
      if (typeof res.nextCursor === "string" && res.nextCursor) {
        cursor = res.nextCursor;
      } else {
        break;
      }
    }
    return todas;
  }

  async chamarFerramenta(
    nome: string,
    argumentos: Record<string, unknown>,
    sinal?: AbortSignal,
  ): Promise<ResultadoChamadaExterna> {
    await this.inicializar(sinal);
    const ficha = `tb_${this.proximoId}`;
    const res = await this.pedir(
      "tools/call",
      {
        name: nome,
        arguments: argumentos,
        _meta: { progressToken: ficha },
      },
      sinal,
      nome,
    );

    const erro = res.isError === true;
    const bruto = Array.isArray(res.content) ? res.content : [];
    const conteudo: ResultadoChamadaExterna["conteudo"] = [];
    for (const item of bruto) {
      if (!objeto(item) || typeof item.type !== "string") continue;
      conteudo.push({
        type: item.type,
        text: typeof item.text === "string" ? item.text : undefined,
        data: typeof item.data === "string" ? item.data : undefined,
        mimeType: typeof item.mimeType === "string" ? item.mimeType : undefined,
        resource: item.resource,
      });
    }
    if (conteudo.length === 0 && res.structuredContent !== undefined) {
      conteudo.push({ type: "text", text: JSON.stringify(res.structuredContent) });
    }
    return { conteudo, erro };
  }

  async fechar(): Promise<void> {
    if (this.legadoAbort) {
      this.legadoAbort.abort();
      this.legadoAbort = null;
      this.legadoAtivo = false;
      this.legadoEndpoint = null;
      for (const espera of this.legadoEsperas.values()) {
        espera.rejeitar(new Aviso("Conexão com o aplicativo encerrada."));
      }
      this.legadoEsperas.clear();
    }

    if (this.sessaoId) {
      const sid = this.sessaoId;
      this.sessaoId = null;
      this.inicializado = false;
      try {
        const extras = await this.obterCabecalhos();
        const res = await this.rede.abrir(this.endereco, {
          metodo: "DELETE",
          cabecalhos: {
            ...extras,
            "Mcp-Session-Id": sid,
            "MCP-Protocol-Version": this.protocolo,
          },
          sinal: AbortSignal.timeout(3_000),
        });
        res.destroy();
      } catch {
        // Encerramento de sessão é melhor esforço.
      }
    } else {
      this.inicializado = false;
    }
  }

  private async pedir(
    metodo: string,
    params: Record<string, unknown>,
    sinal?: AbortSignal,
    nomeFerramenta?: string,
  ): Promise<Objeto> {
    if (this.legadoAtivo) {
      return this.enviarLegado(metodo, params, sinal, nomeFerramenta);
    }
    return this.enviarStreamable(metodo, params, {
      sinal,
      permitirRecriarSessao: true,
      nomeFerramenta,
    });
  }

  private sinalCombinado(sinal?: AbortSignal): AbortSignal {
    const limite = AbortSignal.timeout(this.tempoLimiteMs);
    return sinal ? AbortSignal.any([sinal, limite]) : limite;
  }

  private async notificar(metodo: string, params: Record<string, unknown> | undefined, sinal?: AbortSignal): Promise<void> {
    const corpo = JSON.stringify({ jsonrpc: "2.0", method: metodo, ...(params ? { params } : {}) });
    const extras = await this.obterCabecalhos();
    const url = this.legadoAtivo && this.legadoEndpoint ? this.legadoEndpoint : this.endereco;
    const cabecalhos: Record<string, string> = {
      ...extras,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": this.protocolo,
    };
    if (this.sessaoId) cabecalhos["Mcp-Session-Id"] = this.sessaoId;
    const res = await this.rede.abrir(url, {
      metodo: "POST",
      corpo,
      cabecalhos,
      sinal: sinal ? AbortSignal.any([sinal, AbortSignal.timeout(5_000)]) : AbortSignal.timeout(5_000),
    });
    res.destroy();
  }

  private async enviarStreamable(
    metodo: string,
    params: Record<string, unknown>,
    opcoes: { sinal?: AbortSignal; permitirRecriarSessao: boolean; nomeFerramenta?: string },
  ): Promise<Objeto> {
    const id = this.proximoId++;
    const sinal = this.sinalCombinado(opcoes.sinal);
    const corpo = JSON.stringify({ jsonrpc: "2.0", id, method: metodo, params });
    const extras = await this.obterCabecalhos();
    const cabecalhos: Record<string, string> = {
      ...extras,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": this.protocolo,
    };
    if (this.sessaoId) cabecalhos["Mcp-Session-Id"] = this.sessaoId;

    const aoCancelar = () => {
      void this.notificar("notifications/cancelled", { requestId: id }).catch(() => {});
    };
    opcoes.sinal?.addEventListener("abort", aoCancelar, { once: true });

    try {
      const res = await this.rede.abrir(this.endereco, { metodo: "POST", corpo, cabecalhos, sinal });
      const status = res.statusCode ?? 0;

      // Sessão perdida (404 com Mcp-Session-Id): recomeça uma única vez.
      if (status === 404 && this.sessaoId && opcoes.permitirRecriarSessao) {
        res.destroy();
        this.sessaoId = null;
        this.inicializado = false;
        this.infoServidor = null;
        await this.inicializar(opcoes.sinal);
        return this.enviarStreamable(metodo, params, { ...opcoes, permitirRecriarSessao: false });
      }

      // Na primeira chamada (initialize), 404/405/400/501 sinalizam servidor SSE legado (2024-11-05).
      if (metodo === "initialize" && !this.sessaoId && (status === 404 || status === 405 || status === 400 || status === 501)) {
        res.destroy();
        throw new FallbackSseLegado();
      }

      if (status < 200 || status >= 300) {
        res.destroy();
        throw new Aviso(`O aplicativo devolveu erro ${status}. Tente de novo.`);
      }

      const novaSessao = res.headers["mcp-session-id"];
      if (typeof novaSessao === "string" && novaSessao.trim()) {
        this.sessaoId = novaSessao.trim();
      }

      const tipo = String(res.headers["content-type"] ?? "").toLowerCase();
      if (tipo.includes("text/event-stream")) {
        const msg = await this.lerRespostaSse(res, id, sinal);
        return this.extrairResultadoRpc(msg, opcoes.nomeFerramenta);
      }

      const json = await lerJson(res, this.limiteBytes);
      return this.extrairResultadoRpc(json, opcoes.nomeFerramenta);
    } catch (erro) {
      if (sinal.aborted && !opcoes.sinal?.aborted) throw tempoEsgotado();
      throw erro;
    } finally {
      opcoes.sinal?.removeEventListener("abort", aoCancelar);
    }
  }

  private async lerRespostaSse(res: IncomingMessage, esperadoId: number, sinal: AbortSignal): Promise<Objeto> {
    let resposta: Objeto | null = null;
    await lerFluxoSse(res, {
      limiteBytes: this.limiteBytes,
      sinal,
      aoEvento: (_evento, dados) => {
        if (!dados.trim()) return false;
        let parsed: unknown;
        try {
          parsed = JSON.parse(dados);
        } catch {
          return false;
        }
        const itens = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of itens) {
          if (!objeto(item)) continue;
          if (typeof item.method === "string") {
            this.tratarNotificacao(item);
            continue;
          }
          if (item.id === esperadoId) {
            resposta = item;
            return true;
          }
        }
        return false;
      },
    });
    if (!resposta) throw invalido();
    return resposta;
  }

  private async abrirSseLegado(sinal?: AbortSignal): Promise<void> {
    const extras = await this.obterCabecalhos();
    const ac = new AbortController();
    this.legadoAbort = ac;
    this.legadoErro = null;

    // O prazo vale desde o pedido até o endereço de envio chegar. Depois disso o fluxo fica aberto.
    const sinalAbertura = this.sinalCombinado(sinal);
    const aoVencer = () => ac.abort();
    sinalAbertura.addEventListener("abort", aoVencer, { once: true });
    if (sinalAbertura.aborted) ac.abort();
    try {
      await this.ligarFluxoLegado(extras, ac, sinal);
    } catch (erro) {
      ac.abort();
      if (sinalAbertura.aborted && !sinal?.aborted) throw tempoEsgotado();
      throw erro;
    } finally {
      sinalAbertura.removeEventListener("abort", aoVencer);
    }
  }

  private async ligarFluxoLegado(extras: Record<string, string>, ac: AbortController, sinal?: AbortSignal): Promise<void> {
    const sinalFluxo = sinal ? AbortSignal.any([ac.signal, sinal]) : ac.signal;
    const res = await this.rede.abrir(this.endereco, {
      metodo: "GET",
      cabecalhos: {
        ...extras,
        Accept: "text/event-stream",
      },
      sinal: sinalFluxo,
    });

    const status = res.statusCode ?? 0;
    const tipo = String(res.headers["content-type"] ?? "").toLowerCase();
    if (ac.signal.aborted || status < 200 || status >= 300 || !tipo.includes("text/event-stream")) {
      res.destroy();
      throw invalido();
    }

    const origemBase = new URL(this.endereco).origin;
    let resolverEndpoint: ((url: string) => void) | null = null;
    let rejeitarEndpoint: ((e: Error) => void) | null = null;
    const promessaEndpoint = new Promise<string>((resolve, reject) => {
      resolverEndpoint = resolve;
      rejeitarEndpoint = reject;
    });
    ac.signal.addEventListener("abort", () => rejeitarEndpoint?.(tempoEsgotado()), { once: true });

    void lerFluxoSse(res, {
      limiteBytes: this.limiteBytes * 4,
      sinal: ac.signal,
      aoEvento: (evento, dados) => {
        if (evento === "endpoint" && !this.legadoEndpoint) {
          try {
            const resolvido = new URL(dados.trim(), this.endereco);
            // O endpoint de POST precisa estar na mesma origem para não vazar credenciais.
            if (resolvido.origin !== origemBase) throw bloqueado();
            this.legadoEndpoint = resolvido.href;
            this.legadoAtivo = true;
            resolverEndpoint?.(resolvido.href);
          } catch (e) {
            rejeitarEndpoint?.(e instanceof Error ? e : bloqueado());
            return true;
          }
          return false;
        }
        if (!dados.trim()) return false;
        let parsed: unknown;
        try {
          parsed = JSON.parse(dados);
        } catch {
          return false;
        }
        if (!objeto(parsed)) return false;
        if (typeof parsed.method === "string") {
          this.tratarNotificacao(parsed);
          return false;
        }
        if (typeof parsed.id === "number") {
          const espera = this.legadoEsperas.get(parsed.id);
          if (espera) {
            this.legadoEsperas.delete(parsed.id);
            espera.resolver(parsed);
          }
        }
        return false;
      },
    }).catch((e) => {
      const erro = e instanceof Error ? e : new Aviso("A conexão com o aplicativo caiu.");
      this.legadoErro = erro;
      rejeitarEndpoint?.(erro);
      for (const espera of this.legadoEsperas.values()) espera.rejeitar(erro);
      this.legadoEsperas.clear();
    });

    await this.rede.conferir(new URL(await promessaEndpoint));
  }

  private async enviarLegado(
    metodo: string,
    params: Record<string, unknown>,
    sinal?: AbortSignal,
    nomeFerramenta?: string,
  ): Promise<Objeto> {
    if (!this.legadoEndpoint) throw this.legadoErro ?? invalido();
    const id = this.proximoId++;
    const sinalReq = this.sinalCombinado(sinal);
    const corpo = JSON.stringify({ jsonrpc: "2.0", id, method: metodo, params });
    const extras = await this.obterCabecalhos();

    let aoAbortar = () => {};
    const respostaPromessa = new Promise<Objeto>((resolve, reject) => {
      this.legadoEsperas.set(id, { resolver: resolve, rejeitar: reject });
      aoAbortar = () => reject(sinal?.aborted ? new Aviso("Chamada cancelada.") : tempoEsgotado());
      sinalReq.addEventListener("abort", aoAbortar, { once: true });
    });
    // O prazo pode vencer durante o envio, antes de alguém esperar por ela: sem isto, derruba o servidor.
    respostaPromessa.catch(() => {});

    try {
      const direta = await this.enviarPeloPost(corpo, extras, sinalReq);
      return this.extrairResultadoRpc(direta ?? await respostaPromessa, nomeFerramenta);
    } finally {
      // A resposta pode ter vindo no próprio envio, ou ele ter falhado: nada fica esperando.
      sinalReq.removeEventListener("abort", aoAbortar);
      this.legadoEsperas.delete(id);
    }
  }

  /** Devolve a resposta quando ela vem no próprio POST; `null` quando vai chegar pelo fluxo. */
  private async enviarPeloPost(corpo: string, extras: Record<string, string>, sinal: AbortSignal): Promise<Objeto | null> {
    if (!this.legadoEndpoint) throw this.legadoErro ?? invalido();
    const res = await this.rede.abrir(this.legadoEndpoint, {
      metodo: "POST",
      corpo,
      cabecalhos: {
        ...extras,
        "Content-Type": "application/json",
      },
      sinal,
    });
    const status = res.statusCode ?? 0;
    if (status < 200 || status >= 300) {
      res.destroy();
      if (status === 401) throw new SemAcesso();
      throw new Aviso(`O aplicativo devolveu erro ${status}. Tente de novo.`);
    }
    // Alguns servidores devolvem 200 com JSON direto; outros respondem 202 e mandam no SSE.
    const tipo = String(res.headers["content-type"] ?? "").toLowerCase();
    if (status === 200 && tipo.includes("application/json")) {
      const texto = await lerTexto(res, this.limiteBytes);
      if (texto.trim()) return JSON.parse(texto) as Objeto;
    } else {
      res.destroy();
    }
    return null;
  }

  private tratarNotificacao(msg: Objeto): void {
    if (msg.method === "notifications/tools/list_changed") {
      this.aoMudarFerramentas?.();
      return;
    }
    if (msg.method === "notifications/progress" && objeto(msg.params)) {
      const p = msg.params;
      if (typeof p.progress === "number") {
        this.aoAndamento?.({
          progresso: p.progress,
          total: typeof p.total === "number" ? p.total : undefined,
          mensagem: typeof p.message === "string" ? p.message : undefined,
        });
      }
    }
  }

  private extrairResultadoRpc(msg: Objeto, nomeFerramenta?: string): Objeto {
    if (objeto(msg.error)) {
      const codigo = typeof msg.error.code === "number" ? msg.error.code : 0;
      const texto = typeof msg.error.message === "string" ? msg.error.message : "O aplicativo recusou a chamada.";
      if (nomeFerramenta && (codigo === -32601 || codigo === -32602 || /unknown tool|not found|does not exist/i.test(texto))) {
        throw new ErroFerramentaAusente(nomeFerramenta);
      }
      throw new Aviso(texto.slice(0, 300));
    }
    if (!objeto(msg.result)) throw invalido();
    return msg.result;
  }
}

class FallbackSseLegado extends Error {}
