// Adaptado de Hermes Agent (MIT): agent/chat_completion_helpers_tool_calls.py (acumulador de tool_calls em pedaços)

import { enviarPedido, parseArgumentosOpenAi } from "./openai-pedido.ts";
import { chamarRespostas } from "./respostas.ts";
export { parseArgumentosOpenAi } from "./openai-pedido.ts";
import crypto from "node:crypto";
import type { ProvedorIa } from "../../../compartilhado/ia.ts";
import { classificarRespostaHttp, ErroApiProvedor } from "./erros.ts";
import { lerSse } from "./sse.ts";
import type {
  ChamadaFerramenta,
  EventoFluxoModelo,
  MensagemConversa,
  MotivoParada,
  ParteConteudo,
  PedidoChamadaModelo,
  UsoChamada,
} from "./tipos.ts";

const ENDERECOS_PADRAO: Record<Exclude<ProvedorIa, "anthropic" | "compativel">, string> = {
  openai: "https://api.openai.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
};

export function montarBaseOpenAi(provedor: ProvedorIa, endereco: string | null): string {
  const custom = endereco?.trim();
  if (custom) {
    return custom.replace(/\/+$/, "");
  }
  if (provedor === "compativel") {
    throw new ErroApiProvedor({
      mensagem: "Informe o endereço da API compatível nos ajustes da chave.",
      codigo: "outro",
      tentavel: false,
    });
  }
  if (provedor === "anthropic") {
    return "https://api.anthropic.com/v1";
  }
  return ENDERECOS_PADRAO[provedor];
}

export function montarEndpointChatOpenAi(provedor: ProvedorIa, endereco: string | null): string {
  const base = montarBaseOpenAi(provedor, endereco);
  if (base.endsWith("/chat/completions")) return base;
  return `${base}/chat/completions`;
}

type ParteOpenAi =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

interface MensagemOpenAi {
  role: "system" | "user" | "assistant" | "tool";
  content: string | ParteOpenAi[] | null;
  reasoning_content?: string;
  reasoning_details?: unknown[];
  reasoning?: string;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: "function";
    extra_content?: unknown;
    function: { name: string; arguments: string };
  }>;
}

function converterConteudoUsuario(partes: ParteConteudo[]): string | ParteOpenAi[] {
  const temImagem = partes.some((x) => x.tipo === "imagem");
  if (!temImagem) {
    return partes
      .map((x) => (x.tipo === "texto" ? x.texto : ""))
      .join("\n")
      .trim() || " ";
  }
  const lista: ParteOpenAi[] = [];
  for (const parte of partes) {
    if (parte.tipo === "texto") {
      if (parte.texto.length > 0) lista.push({ type: "text", text: parte.texto });
    } else {
      lista.push({
        type: "image_url",
        image_url: { url: `data:${parte.mime};base64,${parte.dadosBase64}` },
      });
    }
  }
  return lista.length > 0 ? lista : " ";
}

export function converterMensagensOpenAi(sistema: string, mensagens: MensagemConversa[], semRaciocinio = false, gemini = false): MensagemOpenAi[] {
  const saida: MensagemOpenAi[] = [];
  if (sistema.trim()) {
    saida.push({ role: "system", content: sistema });
  }

  const imagensPendentesDeFerramenta: ParteOpenAi[] = [];
  const descarregarImagensFerramenta = () => {
    if (imagensPendentesDeFerramenta.length === 0) return;
    saida.push({
      role: "user",
      content: [
        { type: "text", text: "Imagens devolvidas pelas ferramentas acima:" },
        ...imagensPendentesDeFerramenta,
      ],
    });
    imagensPendentesDeFerramenta.length = 0;
  };

  for (const msg of mensagens) {
    if (msg.papel !== "ferramenta") {
      descarregarImagensFerramenta();
    }

    if (msg.papel === "usuario") {
      saida.push({
        role: "user",
        content: converterConteudoUsuario(msg.conteudo),
      });
    } else if (msg.papel === "assistente") {
      const salvo = msg.bruto as { de?: string; mensagem?: MensagemOpenAi } | undefined;
      if (!semRaciocinio && salvo?.de === "openai-chat" && salvo.mensagem?.role === "assistant") {
        saida.push(salvo.mensagem);
        continue;
      }
      const m: MensagemOpenAi = {
        role: "assistant",
        content: msg.texto.length > 0 ? msg.texto : null,
      };
      if (msg.chamadas.length > 0) {
        m.tool_calls = msg.chamadas.map((ch, indice) => ({
          ...(gemini && indice === 0 ? { extra_content: { google: { thought_signature: "skip_thought_signature_validator" } } } : {}),
          id: ch.id,
          type: "function",
          function: {
            name: ch.nome,
            arguments: JSON.stringify(ch.argumentos),
          },
        }));
      }
      saida.push(m);
    } else {
      const textos: string[] = [];
      for (const parte of msg.conteudo) {
        if (parte.tipo === "texto") {
          textos.push(parte.texto);
        } else {
          imagensPendentesDeFerramenta.push({
            type: "image_url",
            image_url: { url: `data:${parte.mime};base64,${parte.dadosBase64}` },
          });
          textos.push("[imagem anexada logo abaixo]");
        }
      }
      saida.push({
        role: "tool",
        tool_call_id: msg.chamadaId,
        content: textos.join("\n") || "(sem saída)",
      });
    }
  }

  descarregarImagensFerramenta();
  return saida;
}

interface DeltaToolCall {
  extra_content?: unknown;
  index?: number;
  id?: string | number;
  function?: {
    name?: string;
    arguments?: string;
  };
}

interface EstadoChamadaAcumulada {
  id: string;
  nome: string;
  extra?: unknown;
  partesArgs: string[];
  escaneadoAte: number;
  profundidade: number;
  emString: boolean;
  escapado: boolean;
  iniciouObjeto: boolean;
}

/**
 * Junta pedaços de `tool_calls` vindos em fluxo. Lida com provedores que reutilizam `index: 0`
 * em chamadas paralelas (como Ollama) ou reenviam o nome da função em cada pedaço.
 */
class AcumuladorToolCalls {
  private readonly slots = new Map<number, EstadoChamadaAcumulada>();
  private readonly ultimoIdPorIndice = new Map<number, string>();
  private readonly slotAtivoPorIndice = new Map<number, number>();
  private proximoSlotLivre = 0;

  private argumentosFechados(estado: EstadoChamadaAcumulada): boolean {
    for (let i = estado.escaneadoAte; i < estado.partesArgs.length; i++) {
      const trecho = estado.partesArgs[i];
      for (let j = 0; j < trecho.length; j++) {
        const ch = trecho[j];
        if (estado.emString) {
          if (estado.escapado) {
            estado.escapado = false;
          } else if (ch === "\\") {
            estado.escapado = true;
          } else if (ch === '"') {
            estado.emString = false;
          }
        } else if (ch === '"') {
          estado.emString = true;
        } else if (ch === "{" || ch === "[") {
          estado.profundidade += 1;
          estado.iniciouObjeto = true;
        } else if (ch === "}" || ch === "]") {
          estado.profundidade -= 1;
        }
      }
    }
    estado.escaneadoAte = estado.partesArgs.length;
    return estado.iniciouObjeto && estado.profundidade === 0 && !estado.emString;
  }

  private iniciaNovaChamada(delta: DeltaToolCall, slotAtual: number): boolean {
    const nome = delta.function?.name;
    if (!nome) return false;
    const estado = this.slots.get(slotAtual);
    if (!estado) return false;
    if (nome !== estado.nome) return true;
    return this.argumentosFechados(estado);
  }

  alimentar(delta: DeltaToolCall): void {
    const indiceBruto = typeof delta.index === "number" ? delta.index : 0;
    const idBruto =
      typeof delta.id === "number" ? String(delta.id) : typeof delta.id === "string" ? delta.id : "";

    if (!this.slotAtivoPorIndice.has(indiceBruto)) {
      this.slotAtivoPorIndice.set(indiceBruto, indiceBruto);
      if (indiceBruto >= this.proximoSlotLivre) {
        this.proximoSlotLivre = indiceBruto + 1;
      }
    }

    const slotAtual = this.slotAtivoPorIndice.get(indiceBruto)!;
    const ultimoId = this.ultimoIdPorIndice.get(indiceBruto);
    if (idBruto && ultimoId && idBruto !== ultimoId && this.iniciaNovaChamada(delta, slotAtual)) {
      const novoSlot = this.proximoSlotLivre++;
      this.slotAtivoPorIndice.set(indiceBruto, novoSlot);
    }
    if (idBruto) {
      this.ultimoIdPorIndice.set(indiceBruto, idBruto);
    }

    const slot = this.slotAtivoPorIndice.get(indiceBruto)!;
    let estado = this.slots.get(slot);
    if (!estado) {
      estado = {
        id: idBruto || `call_${crypto.randomBytes(6).toString("hex")}`,
        nome: "",
        partesArgs: [],
        escaneadoAte: 0,
        profundidade: 0,
        emString: false,
        escapado: false,
        iniciouObjeto: false,
      };
      this.slots.set(slot, estado);
    }

    if (delta.extra_content != null) estado.extra = delta.extra_content;
    if (idBruto) estado.id = idBruto;
    if (delta.function?.name) {
      // Atribuição em vez de concatenação evita "lerler" em provedores que reenviam o nome.
      estado.nome = delta.function.name;
    }
    if (typeof delta.function?.arguments === "string" && delta.function.arguments.length > 0) {
      estado.partesArgs.push(delta.function.arguments);
    }
  }

  finalizar(mensagem: MensagemOpenAi, cortada: boolean): ChamadaFerramenta[] {
    const indices = [...this.slots.keys()].sort((a, b) => a - b);
    const chamadas: ChamadaFerramenta[] = [];
    for (const idx of indices) {
      const estado = this.slots.get(idx)!;
      if (!estado.nome) continue;
      const bruto = estado.partesArgs.join("");
      const { argumentos, erroParse } = parseArgumentosOpenAi(bruto, cortada);
      (mensagem.tool_calls ??= []).push({
        id: estado.id, type: "function",
        function: { name: estado.nome, arguments: bruto },
        ...(estado.extra != null ? { extra_content: estado.extra } : {}),
      });
      chamadas.push({
        id: estado.id,
        nome: estado.nome,
        argumentos,
        ...(erroParse ? { erroParse } : {}),
      });
    }
    return chamadas;
  }
}

function mapearMotivoParadaOpenAi(reason: unknown): MotivoParada {
  switch (reason) {
    case "stop":
      return "fim";
    case "tool_calls":
    case "function_call":
      return "ferramenta";
    case "max_tokens":
    case "length":
      return "tamanho";
    case "blocklist":
    case "prohibited_content":
    case "spii":
    case "safety":
    case "recitation":
    case "blocked":
    case "content_filter":
      return "filtro";
    default:
      return "outro";
  }
}

function lerUsoOpenAi(u: Record<string, unknown>): UsoChamada {
  const detalhesPrompt = u.prompt_tokens_details as Record<string, unknown> | undefined;
  const cache = typeof detalhesPrompt?.cached_tokens === "number" ? detalhesPrompt.cached_tokens
    : typeof u.prompt_cache_hit_tokens === "number" ? u.prompt_cache_hit_tokens : 0;
  const custo = typeof u.cost === "number" && Number.isFinite(u.cost) ? u.cost : 0;
  return {
    entrada: typeof u.prompt_tokens === "number" ? Math.max(0, u.prompt_tokens - cache) : 0,
    saida: typeof u.completion_tokens === "number" ? u.completion_tokens : 0,
    cacheLeitura: cache,
    cacheEscrita: 0,
    custoUsd: custo,
  };
}

export async function* chamarOpenAi(p: PedidoChamadaModelo): AsyncGenerator<EventoFluxoModelo> {
  if (p.provedor === "openai") {
    yield* chamarRespostas(p, montarBaseOpenAi(p.provedor, p.endereco));
    return;
  }
  const url = montarEndpointChatOpenAi(p.provedor, p.endereco);

  const ferramentas = p.ferramentas.map((f) => ({
    type: "function" as const,
    function: {
      name: f.nome,
      description: f.descricao,
      parameters:
        f.esquema && typeof f.esquema === "object" && "type" in f.esquema
          ? f.esquema
          : { type: "object", properties: {}, ...f.esquema },
    },
  }));

  const mensagem: MensagemOpenAi = { role: "assistant", content: null };
  const gemini = /^(google\/)?gemini-([34]|helium)/i.test(p.modelo);
  const fluxo = await enviarPedido(p, url, {
    messages: converterMensagensOpenAi(p.sistema, p.mensagens, p.semRaciocinioAntigo, gemini),
    stream_options: { include_usage: true },
    ...(p.maxTokens ? { max_tokens: p.maxTokens } : {}),
    ...(ferramentas.length ? { tools: ferramentas } : {}),
  });
  if (!fluxo) {
    yield { tipo: "parada", motivo: "filtro" };
    return;
  }
  let recusou = false;
  let modelo: string | undefined;
  const acumulador = new AcumuladorToolCalls();
  let uso: UsoChamada | null = null;
  let motivoParada: MotivoParada | null = null;
  let recebeuDone = false;

  for await (const ev of lerSse(fluxo, p.sinal)) {
    if (p.sinal.aborted) return;
    const bruto = ev.dados.trim();
    if (!bruto) continue;
    if (bruto === "[DONE]") {
      recebeuDone = true;
      break;
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(bruto) as Record<string, unknown>;
    } catch {
      continue;
    }

    if (typeof payload.model === "string") modelo = payload.model;
    if (payload.error) {
      const errObj = payload.error as Record<string, unknown>;
      if (/^(content_filter|safety_violation|content_policy_violation)$/.test(String(errObj.code))) {
        motivoParada = "filtro";
        break;
      }
      const status = typeof errObj.code === "number" ? errObj.code : 500;
      throw classificarRespostaHttp({
        status,
        corpo: JSON.stringify(payload),
        chave: p.chave,
      });
    }

    if (payload.usage && typeof payload.usage === "object") {
      uso = lerUsoOpenAi(payload.usage as Record<string, unknown>);
    }

    const choices = Array.isArray(payload.choices) ? payload.choices : [];
    const primeira = choices[0] as Record<string, unknown> | undefined;
    if (!primeira) continue;

    const delta = primeira.delta as Record<string, unknown> | undefined;
    if (delta) {
      if (delta.refusal) recusou = true;
      if (Array.isArray(delta.reasoning_details)) {
        (mensagem.reasoning_details ??= []).push(...delta.reasoning_details);
      }
      for (const campo of ["reasoning_content", "reasoning"] as const) {
        if (typeof delta[campo] === "string") mensagem[campo] = (mensagem[campo] ?? "") + delta[campo];
      }
      if (typeof delta.content === "string" && delta.content.length > 0) {
        mensagem.content = (mensagem.content ?? "") + delta.content;
        yield { tipo: "texto", acrescimo: delta.content };
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          if (tc && typeof tc === "object") {
            acumulador.alimentar(tc as DeltaToolCall);
          }
        }
      }
    }

    if (typeof primeira.finish_reason === "string" && primeira.finish_reason) {
      motivoParada = mapearMotivoParadaOpenAi(primeira.finish_reason.toLowerCase());
    }
  }

  if (p.sinal.aborted) return;

  if (!recebeuDone && motivoParada === null) {
    throw new ErroApiProvedor({
      mensagem: "A conexão caiu antes de terminar a resposta do provedor.",
      codigo: "rede",
      tentavel: true,
    });
  }

  const chamadas = recusou || motivoParada === "filtro" ? [] : acumulador.finalizar(mensagem, motivoParada === "tamanho");
  for (const chamada of chamadas) {
    yield { tipo: "chamada", chamada };
  }

  if (uso) {
    yield { tipo: "uso", uso };
  }

  if (mensagem.reasoning_details?.length) delete mensagem.reasoning;
  yield { tipo: "bruto", bruto: { de: "openai-chat", mensagem } };
  const motivo = recusou || motivoParada === "filtro" ? "filtro"
    : motivoParada === "tamanho" ? "tamanho"
    : chamadas.length ? "ferramenta" : motivoParada ?? "fim";
  yield { tipo: "parada", motivo, ...(modelo && modelo !== p.modelo ? { modelo } : {}) };
}
