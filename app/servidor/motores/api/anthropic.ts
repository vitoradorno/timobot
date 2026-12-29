import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaContentBlockParam,
  BetaMessageParam,
  BetaRawMessageStreamEvent,
  BetaTool,
  BetaToolResultBlockParam,
  MessageCreateParamsStreaming,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { capacidadesClaude, custoClaude, esforcoAceito } from "./capacidades.ts";
import { classificarRespostaHttp, ErroApiProvedor } from "./erros.ts";
import type {
  ChamadaFerramenta,
  EventoFluxoModelo,
  MensagemConversa,
  MotivoParada,
  ParteConteudo,
  PedidoChamadaModelo,
  UsoChamada,
} from "./tipos.ts";

const ENDERECO_OFICIAL = "https://api.anthropic.com";
const TEMPO_ATE_RESPONDER_MS = 10 * 60_000;

/** Recados entre ferramentas chegam com texto em vez de vazios. */
const BETA_RECADOS = "thinking-display-updates-2026-08-18";
/** Quando a trava do modelo recusa por engano, a API tenta outro Claude na mesma chamada. */
const BETA_RESERVA = "server-side-fallback-2026-07-01";
/** A API põe esta frase no lugar de um recado que não chegou a terminar. */
const RECADO_INTERROMPIDO = "This part of the response was interrupted before it finished.";

const CACHE = { type: "ephemeral" } as const;

type MimeImagem = "image/jpeg" | "image/png" | "image/gif" | "image/webp";
type BlocoResultado = Exclude<BetaToolResultBlockParam["content"], string | undefined>[number];

interface BrutoAnthropic {
  de: "anthropic";
  blocos: BetaContentBlockParam[];
}

function lerBruto(bruto: unknown): BetaContentBlockParam[] | null {
  const b = bruto as Partial<BrutoAnthropic> | null | undefined;
  return b?.de === "anthropic" && Array.isArray(b.blocos) ? b.blocos : null;
}

/** O SDK completa o caminho; aqui fica só a base, venha o endereço como vier. */
export function montarBaseAnthropic(endereco: string | null): string {
  const base = (endereco?.trim() || ENDERECO_OFICIAL).replace(/\/+$/, "");
  return base.replace(/\/v1(\/messages|\/models)?$/, "");
}

export function ehEnderecoOficial(endereco: string | null): boolean {
  return montarBaseAnthropic(endereco) === ENDERECO_OFICIAL;
}

/** Cliente com a chave do espaço. `maxRetries: 0`: quem espera e tenta de novo é o motor, igual para todos os provedores. */
export function criarClienteAnthropic(chave: string, endereco: string | null, buscar?: typeof fetch): Anthropic {
  return new Anthropic({
    ...(buscar ? { fetch: buscar } : {}),
    apiKey: chave,
    baseURL: montarBaseAnthropic(endereco),
    maxRetries: 0,
    timeout: TEMPO_ATE_RESPONDER_MS,
    // Serviços que imitam a API costumam ler só este cabeçalho.
    ...(ehEnderecoOficial(endereco) ? {} : { defaultHeaders: { "x-api-key": chave } }),
  });
}

function converterPartes(partes: ParteConteudo[], vazio: string): Array<Extract<BlocoResultado, { type: "text" | "image" }>> {
  const blocos: Array<Extract<BlocoResultado, { type: "text" | "image" }>> = [];
  for (const parte of partes) {
    if (parte.tipo === "texto") {
      // Bloco de texto vazio faz a API recusar o pedido inteiro.
      if (parte.texto.trim()) blocos.push({ type: "text", text: parte.texto });
    } else {
      blocos.push({
        type: "image",
        source: { type: "base64", media_type: parte.mime as MimeImagem, data: parte.dadosBase64 },
      });
    }
  }
  return blocos.length > 0 ? blocos : [{ type: "text", text: vazio }];
}

function ehRaciocinio(bloco: { type: string }): boolean {
  return bloco.type === "thinking" || bloco.type === "redacted_thinking";
}

function blocosDoAssistente(
  msg: Extract<MensagemConversa, { papel: "assistente" }>,
  semRaciocinio: boolean,
): BetaContentBlockParam[] {
  const guardados = lerBruto(msg.bruto);
  if (guardados) {
    const blocos = semRaciocinio ? guardados.filter((b) => !ehRaciocinio(b)) : guardados;
    // Fala só com raciocínio (cortada antes de dizer algo) não é aceita de volta.
    if (blocos.some((b) => !ehRaciocinio(b))) return blocos;
  }
  const blocos: BetaContentBlockParam[] = [];
  if (msg.texto.trim()) blocos.push({ type: "text", text: msg.texto });
  for (const ch of msg.chamadas) {
    blocos.push({ type: "tool_use", id: ch.id, name: ch.nome, input: ch.argumentos });
  }
  return blocos;
}

/** Marca o fim do que vale guardar. Bloco de raciocínio não aceita a marca. */
function marcarCache(blocos: BetaContentBlockParam[]): BetaContentBlockParam[] {
  for (let i = blocos.length - 1; i >= 0; i--) {
    const bloco = blocos[i];
    if (ehRaciocinio(bloco) || bloco.type === "fallback") continue;
    const copia = [...blocos];
    copia[i] = { ...bloco, cache_control: CACHE } as BetaContentBlockParam;
    return copia;
  }
  return blocos;
}

export function converterMensagensAnthropic(
  mensagens: MensagemConversa[],
  opcoes: { semRaciocinioAntigo?: boolean } = {},
): BetaMessageParam[] {
  const convertidas: Array<{ role: "user" | "assistant"; content: BetaContentBlockParam[] }> = [];
  const adicionar = (role: "user" | "assistant", blocos: BetaContentBlockParam[]) => {
    if (blocos.length === 0) return;
    const anterior = convertidas[convertidas.length - 1];
    // Todos os resultados de uma volta vão juntos numa fala só: separados, o modelo para de pedir ferramentas em paralelo.
    if (anterior?.role === role) anterior.content.push(...blocos);
    else convertidas.push({ role, content: [...blocos] });
  };

  for (const msg of mensagens) {
    if (msg.papel === "usuario") {
      adicionar("user", converterPartes(msg.conteudo, "(mensagem vazia)"));
    } else if (msg.papel === "assistente") {
      adicionar("assistant", blocosDoAssistente(msg, opcoes.semRaciocinioAntigo === true));
    } else {
      adicionar("user", [
        {
          type: "tool_result",
          tool_use_id: msg.chamadaId,
          ...(msg.erro ? { is_error: true } : {}),
          content: converterPartes(msg.conteudo, "(sem saída)"),
        },
      ]);
    }
  }

  // A conversa tem de começar por quem pede e não pode terminar na fala do modelo.
  if (convertidas[0] && convertidas[0].role !== "user") {
    convertidas.unshift({ role: "user", content: [{ type: "text", text: "Continue a conversa." }] });
  }

  // Dois pontos de cache aqui, mais o das instruções e o das ferramentas: quatro é o máximo por pedido.
  for (const i of [convertidas.length - 2, convertidas.length - 1]) {
    if (convertidas[i]) convertidas[i] = { ...convertidas[i], content: marcarCache(convertidas[i].content) };
  }
  return convertidas;
}

function motivoDaParada(bruto: string | null | undefined): MotivoParada {
  switch (bruto) {
    case "end_turn":
    case "stop_sequence":
      return "fim";
    case "tool_use":
      return "ferramenta";
    case "max_tokens":
    case "model_context_window_exceeded":
    case "server_timeout":
      return "tamanho";
    case "refusal":
      return "filtro";
    default:
      return "outro";
  }
}

function lerArgumentos(partes: string[]): { argumentos: Record<string, unknown>; erroParse?: string } {
  const texto = partes.join("").trim();
  if (!texto) return { argumentos: {} };
  try {
    const lido: unknown = JSON.parse(texto);
    if (lido && typeof lido === "object" && !Array.isArray(lido)) return { argumentos: lido as Record<string, unknown> };
    return { argumentos: {}, erroParse: "Os argumentos precisam ser um objeto JSON." };
  } catch {
    return { argumentos: {}, erroParse: "Os argumentos chegaram incompletos ou com JSON inválido." };
  }
}

const STATUS_DO_TIPO: Record<string, number> = {
  rate_limit_error: 429,
  overloaded_error: 529,
  authentication_error: 401,
  billing_error: 402,
  permission_error: 403,
  not_found_error: 404,
  request_too_large: 413,
  invalid_request_error: 400,
};

export function traduzirErroAnthropic(erro: unknown, chave: string): unknown {
  if (!(erro instanceof Anthropic.APIError) || erro instanceof Anthropic.APIUserAbortError) return erro;
  if (erro instanceof Anthropic.APIConnectionError) {
    return new ErroApiProvedor({
      mensagem: "Não consegui falar com a Anthropic. Confira a internet e tente de novo.",
      codigo: "rede",
      tentavel: true,
    });
  }
  return classificarRespostaHttp({
    status: erro.status ?? STATUS_DO_TIPO[erro.type ?? ""] ?? 500,
    corpo: JSON.stringify(erro.error ?? { error: { message: erro.message } }),
    headers: erro.headers ?? null,
    chave,
  });
}

/** Modelos (por endereço) que recusaram algum recurso novo: daí em diante recebem só o básico. */
const soBasico = new Set<string>();
const RE_RECURSO_NOVO = /thinking|effort|output_config|display|fallback|eager_input_streaming|anthropic-beta|extra inputs/i;
/** O raciocínio guardado é de outra conversa, de outro modelo ou veio alterado. */
const RE_RACIOCINIO_INVALIDO = /signature|bound to a different/i;

function montarCorpo(p: PedidoChamadaModelo, basico: boolean): MessageCreateParamsStreaming {
  const capacidades = capacidadesClaude(p.modelo);
  const oficial = ehEnderecoOficial(p.endereco);
  const recados = !basico && oficial && capacidades.recados;
  const reserva = !basico && oficial && capacidades.reserva;
  const esforco = basico ? null : esforcoAceito(p.esforco, capacidades.esforcos);
  const betas = [...(recados ? [BETA_RECADOS] : []), ...(reserva ? [BETA_RESERVA] : [])];

  const tools: BetaTool[] = p.ferramentas.map((f, i) => ({
    name: f.nome,
    description: f.descricao,
    input_schema: { ...f.esquema, type: "object" },
    ...(oficial && !basico ? { eager_input_streaming: true } : {}),
    ...(i === p.ferramentas.length - 1 ? { cache_control: CACHE } : {}),
  }));

  return {
    model: p.modelo,
    max_tokens: p.maxTokens ?? capacidades.saidaMaxima,
    stream: true,
    messages: converterMensagensAnthropic(p.mensagens, { semRaciocinioAntigo: p.semRaciocinioAntigo || basico }),
    ...(p.sistema.trim() ? { system: [{ type: "text", text: p.sistema, cache_control: CACHE }] } : {}),
    ...(tools.length > 0 ? { tools } : {}),
    ...(tools.length > 0 && p.semUsarFerramentas ? { tool_choice: { type: "none" } } : {}),
    ...(capacidades.raciocinio && !basico
      ? { thinking: { type: "adaptive", ...(recados ? { display: "updates" as const } : {}) } }
      : {}),
    ...(esforco ? { output_config: { effort: esforco } } : {}),
    ...(reserva ? { fallbacks: "default" } : {}),
    ...(betas.length > 0 ? { betas } : {}),
  };
}

async function abrirFluxo(p: PedidoChamadaModelo): Promise<AsyncIterable<BetaRawMessageStreamEvent>> {
  const cliente = criarClienteAnthropic(p.chave, p.endereco, p.buscar);
  const marca = `${montarBaseAnthropic(p.endereco)}|${p.modelo}`;
  const abrir = (pedido: PedidoChamadaModelo, basico: boolean) =>
    cliente.beta.messages.create(montarCorpo(pedido, basico), { signal: p.sinal });

  const basico = soBasico.has(marca);
  try {
    return await abrir(p, basico);
  } catch (erro) {
    if (basico || !(erro instanceof Anthropic.BadRequestError)) throw erro;
    // Perder o raciocínio de uma volta é melhor do que perder a resposta.
    if (!p.semRaciocinioAntigo && RE_RACIOCINIO_INVALIDO.test(erro.message)) {
      return abrir({ ...p, semRaciocinioAntigo: true }, false);
    }
    // Modelo ou serviço que ainda não conhece um dos recursos: vale mais responder simples do que não responder.
    if (RE_RECURSO_NOVO.test(erro.message)) {
      const fluxo = await abrir(p, true);
      soBasico.add(marca);
      return fluxo;
    }
    throw erro;
  }
}

interface BlocoEmCurso {
  bloco: Record<string, unknown> & { type: string };
  json: string[];
}

export async function* chamarAnthropic(p: PedidoChamadaModelo): AsyncGenerator<EventoFluxoModelo> {
  const emCurso = new Map<number, BlocoEmCurso>();
  let prontos: BetaContentBlockParam[] = [];
  let chamadas: ChamadaFerramenta[] = [];
  const uso: UsoChamada = { entrada: 0, saida: 0, cacheLeitura: 0, cacheEscrita: 0, custoUsd: 0 };
  let recebeuUso = false;
  let respondeu = p.modelo;
  let motivo: MotivoParada | null = null;

  const lerUso = (u: object | null | undefined) => {
    if (!u) return;
    const campos = u as Record<string, unknown>;
    recebeuUso = true;
    // O fim do fluxo repete o total com o valor certo; campo que não vier fica como estava.
    if (typeof campos.input_tokens === "number") uso.entrada = campos.input_tokens;
    if (typeof campos.output_tokens === "number") uso.saida = campos.output_tokens;
    if (typeof campos.cache_read_input_tokens === "number") uso.cacheLeitura = campos.cache_read_input_tokens;
    if (typeof campos.cache_creation_input_tokens === "number") uso.cacheEscrita = campos.cache_creation_input_tokens;
  };

  const fecharBloco = function* (indice: number, incompleto: boolean): Generator<EventoFluxoModelo> {
    const atual = emCurso.get(indice);
    if (!atual) return;
    emCurso.delete(indice);
    const { bloco, json } = atual;

    // Cortado no meio, só o texto se aproveita: ferramenta pela metade nunca roda e raciocínio sem assinatura não volta.
    if (incompleto && bloco.type !== "text") return;
    if (bloco.type === "text" && !String(bloco.text ?? "").trim()) return;
    if (bloco.type === "tool_use") {
      const { argumentos, erroParse } = lerArgumentos(json);
      bloco.input = argumentos;
      chamadas.push({ id: String(bloco.id), nome: String(bloco.name), argumentos, ...(erroParse ? { erroParse } : {}) });
    }
    if (bloco.type === "thinking") {
      const recado = String(bloco.thinking ?? "").trim();
      if (recado && recado !== RECADO_INTERROMPIDO) yield { tipo: "nota", texto: recado };
    }
    if (bloco.type === "fallback") {
      // Outro modelo assumiu daqui: o raciocínio e os pedidos do primeiro não valem mais.
      prontos = prontos.filter((b) => !ehRaciocinio(b) && b.type !== "tool_use");
      chamadas = [];
    }
    prontos.push(bloco as unknown as BetaContentBlockParam);
  };

  try {
    for await (const ev of await abrirFluxo(p)) {
      if (p.sinal.aborted) return;
      switch (ev.type) {
        case "message_start":
          lerUso(ev.message?.usage);
          if (ev.message?.model) respondeu = ev.message.model;
          break;
        case "content_block_start": {
          const bloco = structuredClone(ev.content_block) as unknown as BlocoEmCurso["bloco"];
          emCurso.set(ev.index, { bloco, json: [] });
          if (bloco.type === "text" && bloco.text) yield { tipo: "texto", acrescimo: String(bloco.text) };
          break;
        }
        case "content_block_delta": {
          const atual = emCurso.get(ev.index);
          if (!atual) break;
          const { delta } = ev;
          if (delta.type === "text_delta") {
            atual.bloco.text = `${String(atual.bloco.text ?? "")}${delta.text}`;
            if (delta.text) yield { tipo: "texto", acrescimo: delta.text };
          } else if (delta.type === "thinking_delta") {
            atual.bloco.thinking = `${String(atual.bloco.thinking ?? "")}${delta.thinking}`;
          } else if (delta.type === "signature_delta") {
            atual.bloco.signature = delta.signature;
          } else if (delta.type === "input_json_delta") {
            atual.json.push(delta.partial_json);
          }
          break;
        }
        case "content_block_stop":
          yield* fecharBloco(ev.index, ev.incomplete === true);
          break;
        case "message_delta":
          if (ev.delta?.stop_reason) motivo = motivoDaParada(ev.delta.stop_reason);
          lerUso(ev.usage);
          break;
        case "message_stop":
          motivo ??= "fim";
          break;
      }
    }
  } catch (erro) {
    if (p.sinal.aborted) return;
    throw traduzirErroAnthropic(erro, p.chave);
  }

  if (p.sinal.aborted) return;
  if (motivo === null) {
    throw new ErroApiProvedor({
      mensagem: "A conexão caiu antes de terminar a resposta do provedor.",
      codigo: "rede",
      tentavel: true,
    });
  }
  // Bloco que ficou aberto quando a resposta foi cortada.
  for (const indice of [...emCurso.keys()]) yield* fecharBloco(indice, true);

  // Pedido de ferramenta em resposta recusada pode estar pela metade: nunca roda.
  if (motivo !== "filtro") {
    for (const chamada of chamadas) yield { tipo: "chamada", chamada };
  }
  if (prontos.length > 0) yield { tipo: "bruto", bruto: { de: "anthropic", blocos: prontos } satisfies BrutoAnthropic };
  if (recebeuUso) {
    uso.custoUsd = custoClaude(respondeu, uso);
    yield { tipo: "uso", uso };
  }
  yield { tipo: "parada", motivo, ...(respondeu !== p.modelo ? { modelo: respondeu } : {}) };
}
