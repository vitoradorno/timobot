import type { ModeloDeChave, ProvedorIa } from "../../../compartilhado/ia.ts";
import { criarClienteAnthropic, traduzirErroAnthropic } from "./anthropic.ts";
import { capacidadesClaude } from "./capacidades.ts";
import { classificarErroRede, classificarRespostaHttp, ErroApiProvedor, ocultarChave } from "./erros.ts";
import { montarBaseOpenAi } from "./openai.ts";
import { precoDoModelo } from "./precos.ts";
import type { ResultadoTesteChave } from "./tipos.ts";

const TIMEOUT_TESTE_MS = 15_000;

/**
 * Quanto da janela o Timobot usa, mesmo quando o modelo aceita mais. Tudo o que está na conversa é cobrado de novo a
 * cada passo, então uma janela de um milhão cheia sai cara sem a pessoa perceber.
 */
const JANELA_DE_TRABALHO = 400_000;

export interface PedidoTesteChave {
  provedor: ProvedorIa;
  chave: string;
  endereco?: string | null;
  sinal?: AbortSignal;
  buscar?: typeof fetch;
}

const JANELAS: Array<[RegExp, number]> = [
  [/gemini-(1\.5|[2-9])/i, 1_000_000],
  [/gpt-(5\.[4-9]|[6-9])/i, 1_000_000],
  [/gpt-(4\.1|5)/i, 400_000],
  [/grok-[4-9]/i, 256_000],
  [/deepseek-v[4-9]|qwen[4-9]|kimi-k[3-9]/i, 256_000],
  [/gpt-3\.5/i, 16_385],
];

export function janelaDoModelo(modeloId: string): number {
  if (/claude/i.test(modeloId)) return capacidadesClaude(modeloId).janela;
  for (const [re, limite] of JANELAS) {
    if (re.test(modeloId)) return limite;
  }
  return 128_000;
}

/** O que o motor deixa a conversa ocupar antes de encurtar o que é velho. */
export function contextoDoModelo(modeloId: string): number {
  return Math.min(janelaDoModelo(modeloId), JANELA_DE_TRABALHO);
}

/** Só vale quando a chave foi salva sem conseguir ler a lista do provedor. */
export function modeloPadraoDoProvedor(provedor: ProvedorIa): string {
  switch (provedor) {
    case "anthropic":
      return "claude-opus-5-5";
    case "openai":
      return "gpt-6.2-sol";
    case "openrouter":
      return "openrouter/auto";
    case "gemini":
      return "gemini-4-neon";
    case "compativel":
      return "default";
  }
}

/**
 * As famílias que aparecem primeiro, na ordem. De cada uma entra só a versão mais nova que a chave enxerga; a primeira
 * da lista é a sugerida. Assim um modelo novo passa a ser sugerido sem ninguém mexer aqui.
 */
const FAMILIAS_EM_DESTAQUE: Record<ProvedorIa, RegExp[]> = {
  anthropic: [/^claude-opus-/i, /^claude-sonnet-/i, /^claude-haiku-/i, /^claude-fable-/i],
  openai: [/^gpt-[\d.]+-sol$/i, /^gpt-[\d.]+-astra$/i, /^gpt-[\d.]+-terra$/i, /^gpt-[\d.]+-luna$/i, /^gpt-[\d.]+(-mini)?$/i],
  openrouter: [
    /^anthropic\/claude-opus-[\d.]+$/i,
    /^anthropic\/claude-sonnet-[\d.]+$/i,
    /^openai\/gpt-[\d.]+-astra$/i,
    /^openai\/gpt-[\d.]+-sol$/i,
    /^google\/gemini-[\d.]+-neon$/i,
    /^google\/gemini-[\d.]+-hydrogen$/i,
    /^anthropic\/claude-haiku-[\d.]+$/i,
    /^deepseek\/deepseek-v/i,
  ],
  gemini: [/^gemini-[\d.]+-neon$/i, /^gemini-[\d.]+-hydrogen$/i, /^gemini-[\d.]+-carbon$/i, /^gemini-[\d.]+-(flash|pro)$/i],
  compativel: [],
};

const NAO_CONVERSA_RE =
  /(embed|embedding|whisper|tts|dall-e|moderation|transcribe|realtime|audio|sora|imagen|image|banana|veo|lyria|aqa|babbage|davinci|rerank|vision-preview|speech|robotics|omni-|guard|cyber)/i;
/** Variações de cobrança e de fila do OpenRouter: a pessoa escolhe o modelo, não o encanamento. */
const VARIACAO_OPENROUTER_RE = /:(?!free$)/i;
const RETRATO_COM_DATA_RE = /-(\d{8}|\d{4}-\d{2}-\d{2})$/;

function pareceModeloDeConversaOpenAi(id: string): boolean {
  if (NAO_CONVERSA_RE.test(id)) return false;
  return /^(gpt-|o\d|chatgpt-)/i.test(id);
}

function pareceModeloDeConversaGemini(id: string): boolean {
  return !NAO_CONVERSA_RE.test(id) && /^gemini-/i.test(id);
}

function aceitaImagemPeloId(id: string): boolean {
  const m = id.toLowerCase();
  if (m.includes("claude")) return !/claude-(2|instant)/.test(m);
  return /gpt-(4o|4\.1|[5-9])|gemini|\bo[34]\b|vision|-vl\b|grok-[4-9]/.test(m);
}

interface ModeloLido extends ModeloDeChave {
  criadoEm: number;
}

/** "claude-opus-5-5" → [5, 5]; "gpt-6.2-sol" → [6, 2] */
function versao(id: string): number[] {
  return (id.replace(RETRATO_COM_DATA_RE, "").match(/\d+/g) ?? []).map(Number);
}

function maisNovo(a: ModeloLido, b: ModeloLido): number {
  const va = versao(a.id);
  const vb = versao(b.id);
  for (let i = 0; i < Math.max(va.length, vb.length); i++) {
    const dif = (vb[i] ?? 0) - (va[i] ?? 0);
    if (dif !== 0) return dif;
  }
  return b.criadoEm - a.criadoEm;
}

/** Tira retratos com data quando existe o nome sem data, marca os destaques e põe na ordem de mostrar. */
function arrumarLista(provedor: ProvedorIa, lidos: ModeloLido[]): { modelos: ModeloDeChave[]; sugerido: string | null } {
  const ids = new Set(lidos.map((m) => m.id));
  const unicos = lidos.filter(
    (m, i) =>
      lidos.findIndex((x) => x.id === m.id) === i &&
      !(RETRATO_COM_DATA_RE.test(m.id) && ids.has(m.id.replace(RETRATO_COM_DATA_RE, ""))),
  );

  const destaques: ModeloLido[] = [];
  for (const familia of FAMILIAS_EM_DESTAQUE[provedor]) {
    const [novo] = unicos.filter((m) => familia.test(m.id) && !destaques.includes(m)).sort(maisNovo);
    if (novo) destaques.push(novo);
  }
  const outros = unicos.filter((m) => !destaques.includes(m)).sort((a, b) => b.criadoEm - a.criadoEm || maisNovo(a, b));

  const limpar = ({ criadoEm: _criadoEm, ...m }: ModeloLido, recomendado: boolean): ModeloDeChave =>
    recomendado ? { ...m, recomendado: true } : m;
  const modelos = [...destaques.map((m) => limpar(m, true)), ...outros.map((m) => limpar(m, false))];
  return { modelos, sugerido: modelos[0]?.id ?? null };
}

function montarSinalComTimeout(sinalExterno?: AbortSignal): { sinal: AbortSignal; limpar: () => void } {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error("Tempo limite excedido")), TIMEOUT_TESTE_MS);
  const aoAbortarExterno = () => ctrl.abort(sinalExterno?.reason);
  if (sinalExterno) {
    if (sinalExterno.aborted) {
      ctrl.abort(sinalExterno.reason);
    } else {
      sinalExterno.addEventListener("abort", aoAbortarExterno, { once: true });
    }
  }
  return {
    sinal: ctrl.signal,
    limpar: () => {
      clearTimeout(timer);
      sinalExterno?.removeEventListener("abort", aoAbortarExterno);
    },
  };
}

function resultadoDeErro(erro: ErroApiProvedor, chave: string): ResultadoTesteChave {
  const aviso = ocultarChave(erro.message, chave);
  if (erro.codigo === "login") {
    return { estado: "recusada", aviso, modelos: [], sugerido: null };
  }
  if (erro.semCredito || erro.status === 402) {
    return { estado: "sem_credito", aviso, modelos: [], sugerido: null };
  }
  return { estado: "fora_do_ar", aviso, modelos: [], sugerido: null };
}

async function listarAnthropic(chave: string, endereco: string | null, sinal: AbortSignal): Promise<ModeloLido[]> {
  const lidos: ModeloLido[] = [];
  try {
    // O SDK vai buscando as páginas seguintes sozinho.
    for await (const m of criarClienteAnthropic(chave, endereco).models.list({ limit: 100 }, { signal: sinal })) {
      if (!m.id) continue;
      const preco = precoDoModelo("anthropic", m.id);
      lidos.push({
        id: m.id,
        nome: m.display_name?.trim() || m.id,
        contexto: m.max_input_tokens ?? janelaDoModelo(m.id),
        imagem: aceitaImagemPeloId(m.id),
        ...(preco ? { preco } : {}),
        criadoEm: Date.parse(m.created_at ?? "") || 0,
      });
    }
  } catch (erro) {
    throw traduzirErroAnthropic(erro, chave);
  }
  return lidos;
}

/** "0.000004" por token → 4 por milhão */
function porMilhao(valor: unknown): number | null {
  const n = typeof valor === "string" || typeof valor === "number" ? Number(valor) : Number.NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1e9) / 1e3 : null;
}

function lerListaOpenAiCompat(provedor: ProvedorIa, json: Record<string, unknown>): ModeloLido[] {
  const data = Array.isArray(json.data) ? json.data : Array.isArray(json.models) ? json.models : [];
  const modelos: ModeloLido[] = [];

  for (const item of data) {
    if (!item || typeof item !== "object") continue;
    const m = item as Record<string, unknown>;
    const idBruto = typeof m.id === "string" ? m.id.trim() : typeof m.name === "string" ? m.name.trim() : "";
    if (!idBruto) continue;
    const id = provedor === "gemini" ? idBruto.replace(/^models\//, "") : idBruto;

    // Quando o provedor informa parâmetros suportados (como OpenRouter), exige suporte a ferramentas.
    if (Array.isArray(m.supported_parameters)) {
      const params = m.supported_parameters.map((x) => String(x).toLowerCase());
      if (!params.includes("tools") && !params.includes("tool_choice")) continue;
    }

    // Quando o provedor informa capacidades explícitas (ex.: servidores compatíveis), respeita.
    const cap = m.capabilities as Record<string, unknown> | undefined;
    if (cap && typeof cap === "object" && "tools" in cap && cap.tools === false) {
      continue;
    }

    if (provedor === "openai" && !pareceModeloDeConversaOpenAi(id)) continue;
    if (provedor === "gemini" && !pareceModeloDeConversaGemini(id)) continue;
    if (provedor === "compativel" && NAO_CONVERSA_RE.test(id)) continue;
    if (provedor === "openrouter" && VARIACAO_OPENROUTER_RE.test(id)) continue;

    const arq = m.architecture as Record<string, unknown> | undefined;
    const modalidades = Array.isArray(arq?.input_modalities)
      ? arq.input_modalities.map((x) => String(x).toLowerCase())
      : null;
    const imagem = modalidades ? modalidades.includes("image") : aceitaImagemPeloId(id);

    const contexto =
      typeof m.context_length === "number"
        ? m.context_length
        : typeof m.input_token_limit === "number"
          ? m.input_token_limit
          : provedor === "compativel"
            ? null
            : janelaDoModelo(id);

    const nome =
      typeof m.name === "string" && m.name.trim() && m.name.trim() !== idBruto
        ? m.name.trim()
        : typeof m.display_name === "string" && m.display_name.trim()
          ? m.display_name.trim()
          : id;

    const tabela = m.pricing as Record<string, unknown> | undefined;
    const entrada = porMilhao(tabela?.prompt);
    const saida = porMilhao(tabela?.completion);
    const cacheLido = porMilhao(tabela?.input_cache_read);
    const preco =
      entrada !== null && saida !== null
        ? { entrada, saida, ...(cacheLido === null ? {} : { cacheLido }) }
        : precoDoModelo(provedor, id);

    modelos.push({
      id,
      nome,
      contexto,
      imagem,
      ...(preco ? { preco } : {}),
      criadoEm: typeof m.created === "number" ? m.created * 1000 : 0,
    });
  }

  return modelos;
}

export async function testarChave(pedido: PedidoTesteChave): Promise<ResultadoTesteChave> {
  const { provedor, chave, endereco } = pedido;
  const chaveLimpa = chave.trim();

  if (provedor !== "compativel" && !chaveLimpa) {
    return {
      estado: "recusada",
      aviso: "Cole uma chave de API antes de testar.",
      modelos: [],
      sugerido: null,
    };
  }

  if (provedor === "compativel") {
    const end = endereco?.trim() ?? "";
    if (!end) {
      return {
        estado: "fora_do_ar",
        aviso: "Informe o endereço da API compatível antes de testar.",
        modelos: [],
        sugerido: null,
      };
    }
    try {
      const u = new URL(end);
      if (u.protocol !== "http:" && u.protocol !== "https:") {
        throw new Error("protocolo inválido");
      }
    } catch {
      return {
        estado: "fora_do_ar",
        aviso: "O endereço da API precisa começar com http:// ou https://.",
        modelos: [],
        sugerido: null,
      };
    }
  }

  const { sinal, limpar } = montarSinalComTimeout(pedido.sinal);

  try {
    if (provedor === "anthropic") {
      const lidos = await listarAnthropic(chaveLimpa, endereco ?? null, sinal);
      return { estado: "ok", aviso: null, ...arrumarLista("anthropic", lidos) };
    }

    const base = montarBaseOpenAi(provedor, endereco ?? null);
    const cabecalhos: Record<string, string> = { accept: "application/json" };
    if (chaveLimpa) {
      cabecalhos.authorization = `Bearer ${chaveLimpa}`;
    }

    // No OpenRouter o endpoint /models é público; valida a chave antes em /key quando existir.
    if (provedor === "openrouter") {
      const urlChave = `${base}/key`;
      const resChave = await fetch(urlChave, { method: "GET", headers: cabecalhos, signal: sinal });
      if (resChave.status === 401 || resChave.status === 402 || resChave.status === 403) {
        const corpo = await resChave.text().catch(() => "");
        return resultadoDeErro(
          classificarRespostaHttp({ status: resChave.status, corpo, headers: resChave.headers, chave: chaveLimpa }),
          chaveLimpa,
        );
      }
      if (resChave.ok) {
        const info = (await resChave.json().catch(() => null)) as { data?: { limit_remaining?: number | null } } | null;
        if (typeof info?.data?.limit_remaining === "number" && info.data.limit_remaining <= 0) {
          return {
            estado: "sem_credito",
            aviso: "Os créditos desta chave no OpenRouter acabaram. Adicione saldo ou troque a chave nos ajustes.",
            modelos: [],
            sugerido: null,
          };
        }
      }
    }

    const urlModelos = base.endsWith("/models") ? base : `${base}/models`;
    const res = await (pedido.buscar ?? fetch)(urlModelos, { method: "GET", headers: cabecalhos, signal: sinal });
    if (!res.ok) {
      const corpo = await res.text().catch(() => "");
      return resultadoDeErro(
        classificarRespostaHttp({ status: res.status, corpo, headers: res.headers, chave: chaveLimpa }),
        chaveLimpa,
      );
    }

    const json = (await res.json()) as Record<string, unknown>;
    return { estado: "ok", aviso: null, ...arrumarLista(provedor, lerListaOpenAiCompat(provedor, json)) };
  } catch (erro) {
    if (erro instanceof ErroApiProvedor) {
      return resultadoDeErro(erro, chaveLimpa);
    }
    const classificado = classificarErroRede(erro, chaveLimpa, false);
    return resultadoDeErro(classificado, chaveLimpa);
  } finally {
    limpar();
  }
}
