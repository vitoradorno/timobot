import { classificarRespostaHttp, ErroApiProvedor } from "./erros.ts";
import { enviarPedido, parseArgumentosOpenAi } from "./openai-pedido.ts";
import { lerSse } from "./sse.ts";
import type { EventoFluxoModelo, ParteConteudo, PedidoChamadaModelo } from "./tipos.ts";

function converterParte(parte: ParteConteudo) {
  return parte.tipo === "texto"
    ? { type: "input_text", text: parte.texto }
    : { type: "input_image", image_url: `data:${parte.mime};base64,${parte.dadosBase64}` };
}

function montarEntrada(p: PedidoChamadaModelo) {
  const entrada: unknown[] = [];
  for (const msg of p.mensagens) {
    if (msg.papel === "usuario") {
      entrada.push({ role: "user", content: msg.conteudo.map(converterParte) });
    } else if (msg.papel === "ferramenta") {
      entrada.push({
        type: "function_call_output", call_id: msg.chamadaId,
        output: msg.conteudo.length ? msg.conteudo.map(converterParte) : "(sem saída)",
      });
    } else {
      const salvo = msg.bruto as { de?: string; itens?: unknown[] } | undefined;
      if (!p.semRaciocinioAntigo && salvo?.de === "openai-respostas" && Array.isArray(salvo.itens)) {
        entrada.push(...salvo.itens);
        continue;
      }
      if (msg.texto) entrada.push({ role: "assistant", content: msg.texto });
      for (const ch of msg.chamadas) {
        entrada.push({ type: "function_call", call_id: ch.id, name: ch.nome, arguments: JSON.stringify(ch.argumentos) });
      }
    }
  }
  return entrada;
}

interface Item {
  type: string;
  phase?: string;
  status?: string;
  name?: string;
  arguments?: string;
  call_id?: string;
  content?: { type: string; text?: string }[];
}

interface Evento {
  type: string;
  output_index: number;
  item?: Item;
  delta?: string;
  arguments?: string;
  code?: string;
  response?: {
    output?: Item[];
    model?: string;
    error?: { code?: string };
    incomplete_details?: { reason?: string };
    usage?: { input_tokens: number; output_tokens: number; input_tokens_details?: { cached_tokens?: number } };
  };
}

export async function* chamarRespostas(p: PedidoChamadaModelo, base: string): AsyncGenerator<EventoFluxoModelo> {
  const url = base.replace(/\/(chat\/completions|responses)$/, "") + "/responses";
  const tools = p.ferramentas.map(f => ({
    type: "function", name: f.nome, description: f.descricao,
    parameters: { type: "object", properties: {}, ...f.esquema }, strict: false,
  }));
  const fluxo = await enviarPedido(p, url, {
    input: montarEntrada(p), store: false, include: ["reasoning.encrypted_content"],
    ...(p.sistema ? { instructions: p.sistema } : {}),
    ...(p.maxTokens ? { max_output_tokens: p.maxTokens } : {}),
    ...(tools.length ? { tools } : {}),
  });
  if (!fluxo) {
    yield { tipo: "parada", motivo: "filtro" };
    return;
  }
  const itens = new Map<number, Item>();
  const textos = new Map<number, string>();
  const notas = new Set<number>();
  let recusou = false;
  for await (const evento of lerSse(fluxo, p.sinal)) {
    if (p.sinal.aborted) return;
    if (!evento.dados || evento.dados === "[DONE]") continue;
    const ev = JSON.parse(evento.dados) as Evento;
    const indice = ev.output_index;
    const atual = itens.get(indice);
    const resposta = ev.response;
    switch (ev.type || evento.evento) {
      case "response.output_item.added":
      case "response.output_item.done":
        if (ev.item) {
          itens.set(indice, ev.item);
          if (ev.item.phase === "commentary" && ev.type === "response.output_item.done") {
            const texto = ev.item.content?.map(c => c.text).join("") || textos.get(indice);
            if (texto) {
              yield { tipo: "nota", texto };
              notas.add(indice);
            }
          }
        }
        break;
      case "response.output_text.delta":
        if (ev.delta) {
          textos.set(indice, (textos.get(indice) ?? "") + ev.delta);
          if (atual?.phase !== "commentary") yield { tipo: "texto", acrescimo: ev.delta };
        }
        break;
      case "response.function_call_arguments.delta":
        if (atual && ev.delta) atual.arguments = (atual.arguments ?? "") + ev.delta;
        break;
      case "response.function_call_arguments.done":
        if (atual && ev.arguments !== undefined) atual.arguments = ev.arguments;
        break;
      case "response.refusal.delta":
      case "response.refusal.done":
        recusou = true;
        break;
      case "error":
      case "response.failed": {
        const codigo = resposta?.error?.code ?? ev.code;
        if (codigo === "content_filter" || codigo === "safety_violation") {
          yield { tipo: "parada", motivo: "filtro" };
          return;
        }
        const status = codigo === "rate_limit_exceeded" ? 429 : codigo === "server_error" ? 500 : 400;
        throw classificarRespostaHttp({ status, corpo: evento.dados, chave: p.chave });
      }
      case "response.completed":
      case "response.incomplete": {
        if (!resposta) break;
        const causa = resposta.incomplete_details?.reason;
        const cortada = causa === "max_output_tokens";
        resposta.output?.forEach((item, i) => itens.set(i, item));
        const saida = [...itens.keys()].sort((a, b) => a - b).map(i => itens.get(i)!);
        recusou ||= causa === "content_filter" || saida.some(item => item.content?.some(c => c.type === "refusal"));
        let chamadas = 0;
        for (const [i, item] of saida.entries()) {
          if (item.type === "message" && !notas.has(i)) {
            const texto = item.content?.map(c => c.text).join("") || textos.get(i);
            if (texto && item.phase === "commentary") yield { tipo: "nota", texto };
            else if (texto && !textos.has(i)) yield { tipo: "texto", acrescimo: texto };
          }
          if (recusou || item.type !== "function_call" || !item.call_id || !item.name) continue;
          chamadas++;
          const args = item.status === "incomplete" || (cortada && item.status !== "completed")
            ? { argumentos: {}, erroParse: "O modelo não terminou os argumentos da ferramenta." }
            : parseArgumentosOpenAi(item.arguments ?? "", cortada);
          yield { tipo: "chamada", chamada: { id: item.call_id, nome: item.name, ...args } };
        }
        const uso = resposta.usage;
        if (uso) {
          const cache = uso.input_tokens_details?.cached_tokens ?? 0;
          yield { tipo: "uso", uso: {
            entrada: Math.max(0, uso.input_tokens - cache), saida: uso.output_tokens,
            cacheLeitura: cache, cacheEscrita: 0, custoUsd: 0,
          } };
        }
        yield { tipo: "bruto", bruto: { de: "openai-respostas", itens: saida } };
        const motivo = recusou ? "filtro" : cortada ? "tamanho" : chamadas ? "ferramenta" : "fim";
        const modelo = resposta.model;
        yield { tipo: "parada", motivo, ...(modelo && modelo !== p.modelo ? { modelo } : {}) };
        return;
      }
    }
  }
  if (!p.sinal.aborted) throw new ErroApiProvedor({
    mensagem: "A conexão caiu antes de terminar a resposta. Tente de novo.", codigo: "rede", tentavel: true,
  });
}
