import { capacidadesClaude, esforcoAceito } from "./capacidades.ts";
import { classificarRespostaHttp, ErroApiProvedor } from "./erros.ts";
import type { PedidoChamadaModelo } from "./tipos.ts";

export function parseArgumentosOpenAi(bruto: string, cortada = false): {
  argumentos: Record<string, unknown>;
  erroParse?: string;
} {
  const aparado = bruto.trim();
  if (!aparado && !cortada) return { argumentos: {} };

  const tentar = (texto: string): Record<string, unknown> | null => {
    try {
      const parsed: unknown = JSON.parse(texto);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return null;
    } catch {
      return null;
    }
  };

  const direto = tentar(aparado);
  if (direto) return { argumentos: direto };

  // Reparo leve para vírgula sobrando antes de fechar chave/colchete.
  const semVirgulaFinal = aparado.replace(/,\s*([}\]])/g, "$1");
  const reparado = !cortada && tentar(semVirgulaFinal);
  if (reparado) return { argumentos: reparado };

  return {
    argumentos: {},
    erroParse: `Argumentos em JSON inválido recebidos do modelo: ${aparado.slice(0, 180)}`,
  };
}

const recusados = new Set<string>();

function esforcoDoModelo(p: PedidoChamadaModelo) {
  const nivel = p.esforco;
  if (!nivel) return;
  const id = p.modelo.toLowerCase().split("/").at(-1) ?? "";
  const alto = nivel === "max" || nivel === "xhigh";
  if (/^gemini-(4|3|2\.5|helium)/.test(id) && !/image|live|tts/.test(id)) {
    if (alto) return /^gemini-(4-neon|helium|4-hydrogen)/.test(id) ? "xhigh" : "high";
    return nivel === "medium" && /^gemini-3(\.1)?-pro/.test(id) ? "low" : nivel;
  }
  if (/^deepseek-v4/.test(id)) return esforcoAceito(nivel, ["low", "high", "max"]);
  if (/^gpt-6/.test(id)) return nivel;
  if (/^gpt-5/.test(id) && !/chat|^gpt-5-pro/.test(id)) {
    return alto ? (/^gpt-5\.[2-9]|codex-max/.test(id) ? "xhigh" : "high") : nivel;
  }
  if (/^o(1|3|4)(-|$)/.test(id) && !/^o1-(mini|preview)/.test(id)) return alto ? "high" : nivel;
  if (p.provedor === "openrouter" && /^claude-/.test(id)) return esforcoAceito(nivel, capacidadesClaude(id).esforcos);
}

export async function enviarPedido(p: PedidoChamadaModelo, url: string, campos: Record<string, unknown>) {
  const headers: Record<string, string> = { "content-type": "application/json", accept: "text/event-stream" };
  if (p.chave.trim()) headers.authorization = `Bearer ${p.chave}`;
  if (p.provedor === "openrouter") headers["X-Title"] = "Timobot";
  const corpo: Record<string, unknown> = { model: p.modelo, stream: true, ...campos };
  if (campos.tools && p.semUsarFerramentas) corpo.tool_choice = "none";
  const modelo = JSON.stringify([p.provedor, url, p.modelo]);
  const nivel = esforcoDoModelo(p);
  const chat = p.provedor === "gemini" || p.provedor === "compativel";
  const campo = chat ? "reasoning_effort" : "reasoning";
  if (nivel && !recusados.has(modelo)) corpo[campo] = chat ? nivel : { effort: nivel };

  while (true) {
    const res = await (p.buscar ?? fetch)(url, { method: "POST", headers, redirect: "error", body: JSON.stringify(corpo), signal: p.sinal });
    if (res.ok) {
      if (res.body) return res.body;
      throw new ErroApiProvedor({ mensagem: "O provedor não enviou a resposta. Tente de novo.", codigo: "rede", tentavel: true });
    }
    const erro = await res.text();
    if ([400, 422].includes(res.status)) {
      if (/content_filter|safety_violation|content_policy_violation/i.test(erro)) return null;
      if (corpo.stream_options && /stream_options|include_usage/i.test(erro)) {
        delete corpo.stream_options;
        continue;
      }
      if (corpo[campo] && /reasoning[._ ]?effort|\beffort\b|\breasoning\b/i.test(erro)) {
        delete corpo[campo];
        recusados.add(modelo);
        continue;
      }
      if (p.provedor === "compativel" && corpo.tool_choice && /tool_choice|\btools\b/i.test(erro)) {
        delete corpo.tool_choice;
        delete corpo.tools;
        continue;
      }
    }
    throw classificarRespostaHttp({ status: res.status, corpo: erro, headers: res.headers, chave: p.chave });
  }
}
