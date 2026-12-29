import { reservaDoComputador } from "../cerebro/quem-usa-o-computador.ts";
import { naConversa } from "../cerebro/estado-vivo.ts";
import crypto from "node:crypto";
import path from "node:path";
import type { Barramento } from "../barramento.ts";
import type { Biblioteca } from "../biblioteca.ts";
import type { GerenciadorAprovacoes } from "../cerebro/aprovacoes.ts";
import { DadosDasConversas, DadosDaTarefa, type FonteDeDados } from "../cerebro/trava.ts";
import type { Cofre } from "../cofre.ts";
import { motivoDaParada } from "../computador/navegacao.ts";
import type { ComputadoresDosBots } from "../computador/navegador.ts";
import { vigiarRede } from "../computador/rede-da-tarefa.ts";
import type { ConfigServidor } from "../config.ts";
import type { RepoBots } from "../dados/bots.ts";
import type { RepoConhecimento } from "../dados/conhecimento.ts";
import type { RepoMensagens } from "../dados/mensagens.ts";
import type { AgendadorRotinas } from "../rotinas.ts";
import { usarNavegador } from "./ferramentas/computador.ts";
import { listarFerramentasAplicativos, ehFerramentaAplicativo, chamarFerramentaAplicativo } from "./ferramentas/aplicativos.ts";
import { paraVoceDe } from "../paravoce.ts";
import { FERRAMENTAS } from "./ferramentas/indice.ts";
import { decidirUso } from "./ferramentas/permissao.ts";
import type { ContextoRodadaMcp, ResultadoFerramenta, ServicosMcp } from "./tipos.ts";

type DadosParaRegistrar = Omit<
  ContextoRodadaMcp,
  "codigo" | "ficouQuieto" | "mostrouAlgo" | "perguntou" | "dados" | "navegacao" | "emAndamento"
> & {
  /** a sessão da IA continua a conversa anterior: ela ainda lembra do que leu há pouco */
  continuaConversa?: boolean;
  /** sites que a própria pessoa escreveu no pedido */
  sitesCitados?: string[];
  /** o que veio lido de fora: anexos, ou a tarefa de outro bot */
  fontes?: FonteDeDados[];
  /** o pedido já chega com texto escrito por outra pessoa: página conferida, chamada externa, contato de canal */
  deFora?: boolean;
};

export class ServidorMcp {
  private readonly sessoes = new Map<string, ContextoRodadaMcp>();
  private readonly apelidos = new Map<string, string>();
  private readonly dadosDasConversas: DadosDasConversas;
  private readonly servicos: ServicosMcp;
  /** por tarefa: para de vigiar a internet do computador e a deixa como a pasta manda */
  private readonly redes = new Map<string, () => void>();

  constructor(
    config: ConfigServidor,
    repoBots: RepoBots,
    repoMensagens: RepoMensagens,
    repoConhecimento: RepoConhecimento,
    biblioteca: Biblioteca,
    agendador: AgendadorRotinas,
    aprovacoes: GerenciadorAprovacoes,
    barramento: Barramento,
    computadores: ComputadoresDosBots,
    cofre: Cofre,
  ) {
    this.dadosDasConversas = new DadosDasConversas(path.join(config.pastaComputadores, "leituras.json"));
    this.servicos = {
      config,
      repoBots,
      repoMensagens,
      repoConhecimento,
      biblioteca,
      agendador,
      aprovacoes,
      barramento,
      computadores,
      cofre,
      aoNascer: null,
    };
  }

  /** O que fazer quando um bot cria outro: o recém-criado se apresenta na conversa dele. */
  definirNascimento(aoNascer: (botId: string) => void): void {
    this.servicos.aoNascer = aoNascer;
  }

  registrar({ continuaConversa, sitesCitados, fontes, deFora, ...dados }: DadosParaRegistrar): ContextoRodadaMcp {
    const codigo = crypto.randomBytes(24).toString("hex");
    const memoria = continuaConversa ? this.dadosDasConversas : null;
    const chaves = [dados.conversaId];
    const lidos = new DadosDaTarefa(
      memoria?.recentes(chaves),
      sitesCitados,
      (f) => memoria?.anotar(chaves, f),
      memoria?.leituraDeFora(chaves),
    );
    for (const fonte of fontes ?? []) lidos.leu(fonte);
    if (deFora) lidos.marcarLeituraDeFora();
    const ctx: ContextoRodadaMcp = {
      ...dados,
      porFora: continuaConversa === false,
      codigo,
      ficouQuieto: false,
      mostrouAlgo: false,
      perguntou: false,
      dados: lidos,
      navegacao: null,
      emAndamento: new Map(),
    };
    this.sessoes.set(codigo, ctx);
    this.redes.set(codigo, vigiarRede(this.servicos, ctx));
    return ctx;
  }

  /** A tarefa acabou: o cartão do navegador para de se mexer e conta como terminou. */
  encerrarNavegacao(ctx: ContextoRodadaMcp, fim: "concluido" | "parado" | "erro"): void {
    ctx.navegacao?.encerrar(fim, {
      quieto: ctx.ficouQuieto,
      atividade: fim === "parado" ? motivoDaParada(ctx.sinal) : undefined,
    });
  }

  esquecerBot(botId: string): void {
    this.dadosDasConversas.esquecer(botId);
  }

  /**
   * Permite que um processo persistente (Claude) encaminhe chamadas de um código de processo
   * apenas enquanto uma rodada daquele bot estiver ativa.
   */
  vincularApelido(apelido: string, codigoRodada: string): void {
    this.apelidos.set(apelido, codigoRodada);
  }

  desvincularApelido(apelido: string): void {
    this.apelidos.delete(apelido);
  }

  revogar(codigo: string): void {
    const ctx = this.sessoes.get(codigo);
    if (ctx) reservaDoComputador(this.servicos.computadores).liberar(ctx);
    this.redes.get(codigo)?.();
    this.redes.delete(codigo);
    this.sessoes.delete(codigo);
    for (const [apelido, alvo] of this.apelidos.entries()) {
      if (alvo === codigo) this.apelidos.delete(apelido);
    }
  }

  buscar(codigo: string): ContextoRodadaMcp | null {
    const real = this.apelidos.get(codigo) ?? codigo;
    return this.sessoes.get(real) ?? null;
  }

  /** As ferramentas que este bot vê nesta rodada. */
  listar(ctx: ContextoRodadaMcp): { nome: string; descricao: string; esquema: Record<string, unknown> }[] {
    const base = FERRAMENTAS.filter((f) => f.disponivel?.(ctx, this.servicos) ?? true).map(({ nome, descricao, esquema }) => ({
      nome,
      descricao: nome === "notificar"
        ? [descricao, paraVoceDe(this.servicos.barramento)?.contexto(ctx.botId, ctx.rodadaId)].filter(Boolean).join(" ")
        : descricao,
      esquema,
    }));
    return [...base, ...listarFerramentasAplicativos(ctx, this.servicos)];
  }

  /** Mesma decisão do WebFetch do Claude, reutilizada pelo `web_ler` do motor de API. */
  conferirWebFetch(ctx: ContextoRodadaMcp, url: string, sinal: AbortSignal) {
    return naConversa(ctx.botId, ctx.conversaId, !!ctx.porFora, () =>
      decidirUso(this.servicos, { ...ctx, desistencia: sinal }, "WebFetch", { url }));
  }

  /** Recusa prevista volta com `erro: true`; falha inesperada (cron inválido, arquivo que não existe) vem como exceção. */
  async chamar(
    ctx: ContextoRodadaMcp,
    nome: string,
    args: Record<string, unknown>,
    sinal: AbortSignal,
  ): Promise<ResultadoFerramenta> {
    return naConversa(ctx.botId, ctx.conversaId, !!ctx.porFora, async () => {
      if (ehFerramentaAplicativo(nome)) return chamarFerramentaAplicativo(nome, args, ctx, this.servicos, sinal);
      const ferramenta = FERRAMENTAS.find((f) => f.nome === nome);
      if (ferramenta) return ferramenta.executar(args, ctx, this.servicos, sinal);
      if (nome.startsWith("computador_")) return usarNavegador(nome, args, ctx, this.servicos, sinal);
      return { texto: `Ferramenta desconhecida: ${nome}`, erro: true };
    });
  }

  async atenderPost(codigo: string, req: Request): Promise<Response> {
    const ctx = this.buscar(codigo);
    if (!ctx) {
      return Response.json({ erro: "Sessão MCP expirada ou inválida." }, { status: 404 });
    }

    let body: {
      jsonrpc?: string;
      id?: string | number | null;
      method?: string;
      params?: Record<string, unknown>;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return Response.json(
        { jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON inválido." } },
        { status: 400 },
      );
    }

    const id = body.id ?? null;
    const method = body.method ?? "";

    if (method === "notifications/cancelled") {
      ctx.emAndamento.get(body.params?.requestId as string | number)?.abort();
      return new Response(null, { status: 202 });
    }

    if (method === "notifications/initialized") {
      return new Response(null, { status: 202 });
    }

    if (method === "initialize") {
      const protocolVersion =
        typeof body.params?.protocolVersion === "string" ? body.params.protocolVersion : "2025-03-26";
      return Response.json({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "timobot", version: this.servicos.config.versao },
        },
      });
    }

    if (method === "ping") {
      return Response.json({ jsonrpc: "2.0", id, result: {} });
    }

    if (method === "tools/list") {
      const tools = this.listar(ctx).map(({ nome, descricao, esquema }) => ({
        name: nome,
        description: descricao,
        inputSchema: esquema,
      }));
      return Response.json({ jsonrpc: "2.0", id, result: { tools } });
    }

    if (method === "tools/call") {
      const name = typeof body.params?.name === "string" ? body.params.name : "";
      const args =
        body.params?.arguments && typeof body.params.arguments === "object"
          ? (body.params.arguments as Record<string, unknown>)
          : {};

      // Um pedido de licença pode esperar meia hora. Quem mede o silêncio e desiste só se acalma com aviso de andamento.
      const ficha = (body.params?._meta as { progressToken?: string | number } | undefined)?.progressToken;
      let avisos = 0;
      const sinalDeVida = () =>
        ficha === undefined
          ? ": keepalive\n\n"
          : `data: ${JSON.stringify({
              jsonrpc: "2.0",
              method: "notifications/progress",
              params: { progressToken: ficha, progress: ++avisos },
            })}\n\n`;

      const desistencia = new AbortController();
      if (id !== null) ctx.emAndamento.set(id, desistencia);

      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        start: async (controller) => {
          // Envia comentário inicial para liberar os cabeçalhos HTTP de imediato e mantém vivo a cada 15 s.
          controller.enqueue(encoder.encode(": conectado\n\n"));
          const keepalive = setInterval(() => {
            try {
              controller.enqueue(encoder.encode(sinalDeVida()));
            } catch {
              clearInterval(keepalive);
            }
          }, 15_000);

          try {
            const resultado = await this.chamar(ctx, name, args, desistencia.signal);
            const resposta = {
              jsonrpc: "2.0",
              id,
              result: {
                content: resultado.conteudo ?? [{ type: "text", text: resultado.texto }],
                isError: resultado.erro ? true : undefined,
              },
            };
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(resposta)}\n\n`));
          } catch (erro) {
            const msg = erro instanceof Error ? erro.message : "Erro ao executar ferramenta.";
            const resposta = {
              jsonrpc: "2.0",
              id,
              result: {
                content: [{ type: "text", text: msg }],
                isError: true,
              },
            };
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(resposta)}\n\n`));
          } finally {
            clearInterval(keepalive);
            if (id !== null && ctx.emAndamento.get(id) === desistencia) ctx.emAndamento.delete(id);
            try {
              controller.close();
            } catch {
              // Stream já fechado pelo cliente.
            }
          }
        },
        cancel: () => desistencia.abort(),
      });

      return new Response(stream, {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
    }

    return Response.json(
      { jsonrpc: "2.0", id, error: { code: -32601, message: `Método desconhecido: ${method}` } },
      { status: 200 },
    );
  }
}
