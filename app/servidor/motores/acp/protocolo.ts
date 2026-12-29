// Adaptado de OpenMausBot (Apache 2.0): server/drivers/acp/config-options.ts, server/drivers/acp/prompt-usage.ts, server/drivers/antigravity-native-login.ts
import type { Esforco, EstadoMotor, UsoRodada } from "../../../compartilhado/tipos.ts";
import { ErroRpcAcp } from "./conexao.ts";

const ESFORCOS_VALIDOS = new Set<Esforco>(["low", "medium", "high", "xhigh", "max"]);
const REDIRECIONAMENTO_LOGIN = "https://antigravity.google/oauth-callback";
const PREFIXO_AUTH_CLASSICO = "Open the following link to authenticate the ACP server: ";
const LIMITE_LINK_LOGIN = 16_384;
const LIMITE_CODIGO_LOGIN = 2_048;

export interface OpcaoSelecaoAcp {
  configId: string;
  valorAtual: string | null;
  opcoes: Array<{ id: string; nome: string; descricao: string }>;
}

export interface LinkLoginAntigravity {
  endereco: string;
  estado: string | null;
}

export interface ErroClassificado {
  texto: string;
  codigo: "limite" | "login" | "rede" | "outro";
}

function registro(valor: unknown): Record<string, unknown> | null {
  return valor && typeof valor === "object" && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : null;
}

function textoNaoVazio(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

export function anunciado(valor: unknown): boolean {
  return valor === true || (typeof valor === "object" && valor !== null && !Array.isArray(valor));
}

function listarOpcoesConfig(resultado: unknown): Record<string, unknown>[] {
  const bruto = registro(resultado)?.configOptions;
  if (!Array.isArray(bruto)) return [];
  const saida: Record<string, unknown>[] = [];
  for (const item of bruto) {
    const obj = registro(item);
    if (obj) saida.push(obj);
  }
  return saida;
}

function achatarValores(entrada: unknown, profundidade = 0): Array<{ id: string; nome: string; descricao: string }> {
  if (!Array.isArray(entrada) || profundidade > 8) return [];
  const vistos = new Set<string>();
  const lista: Array<{ id: string; nome: string; descricao: string }> = [];

  const visitar = (itens: unknown[], nivel: number) => {
    if (nivel > 8) return;
    for (const item of itens) {
      const obj = registro(item);
      if (!obj) continue;
      if (Array.isArray(obj.options)) {
        visitar(obj.options, nivel + 1);
        continue;
      }
      const id = textoNaoVazio(obj.value);
      if (!id || vistos.has(id)) continue;
      vistos.add(id);
      const nome = textoNaoVazio(obj.name) ?? textoNaoVazio(obj.label) ?? id;
      const descricao = textoNaoVazio(obj.description) ?? "";
      lista.push({ id, nome, descricao });
    }
  };

  visitar(entrada, profundidade);
  return lista;
}

export function extrairOpcaoModelo(resultado: unknown): OpcaoSelecaoAcp | null {
  const configs = listarOpcoesConfig(resultado);
  const opcao =
    configs.find((c) => c.type === "select" && c.id === "model") ??
    configs.find((c) => c.type === "select" && c.category === "model" && textoNaoVazio(c.id));
  if (opcao) {
    const configId = textoNaoVazio(opcao.id);
    if (configId) {
      return {
        configId,
        valorAtual: textoNaoVazio(opcao.currentValue),
        opcoes: achatarValores(opcao.options),
      };
    }
  }
  return null;
}

export function extrairModelosLegados(resultado: unknown): {
  atual: string | null;
  opcoes: EstadoMotor["modelos"];
} | null {
  const modelos = registro(registro(resultado)?.models);
  if (!modelos || !Array.isArray(modelos.availableModels)) return null;
  const vistos = new Set<string>();
  const opcoes: EstadoMotor["modelos"] = [];
  for (const bruto of modelos.availableModels) {
    const m = registro(bruto);
    const id = textoNaoVazio(m?.modelId);
    if (!m || !id || vistos.has(id)) continue;
    vistos.add(id);
    opcoes.push({
      id,
      nome: textoNaoVazio(m.name) ?? id,
      descricao: textoNaoVazio(m.description) ?? "",
    });
  }
  return { atual: textoNaoVazio(modelos.currentModelId), opcoes };
}

export function extrairModelosDaSessao(resultado: unknown): EstadoMotor["modelos"] {
  const porConfig = extrairOpcaoModelo(resultado);
  if (porConfig && porConfig.opcoes.length > 0) return porConfig.opcoes;
  const legado = extrairModelosLegados(resultado);
  if (legado && legado.opcoes.length > 0) return legado.opcoes;
  if (porConfig?.valorAtual) {
    return [{ id: porConfig.valorAtual, nome: porConfig.valorAtual, descricao: "" }];
  }
  return [];
}

export function extrairOpcaoEsforco(resultado: unknown): OpcaoSelecaoAcp | null {
  const configs = listarOpcoesConfig(resultado);
  const opcao = configs.find(
    (c) =>
      c.type === "select" &&
      textoNaoVazio(c.id) !== null &&
      (c.id === "thought_level" ||
        c.id === "effort" ||
        c.id === "reasoning_effort" ||
        c.id === "thinking" ||
        c.category === "thought_level" ||
        c.category === "thinking"),
  );
  if (!opcao) return null;
  const configId = textoNaoVazio(opcao.id);
  if (!configId) return null;
  return {
    configId,
    valorAtual: textoNaoVazio(opcao.currentValue),
    opcoes: achatarValores(opcao.options),
  };
}

export function extrairEsforcosDaSessao(resultado: unknown): Esforco[] {
  const opcao = extrairOpcaoEsforco(resultado);
  if (!opcao) return ["low", "medium", "high"];
  const validos = opcao.opcoes
    .map((o) => o.id)
    .filter((id): id is Esforco => ESFORCOS_VALIDOS.has(id as Esforco));
  return validos.length > 0 ? validos : ["low", "medium", "high"];
}

export function extrairOpcaoModo(resultado: unknown): { configId: string; valorAtual: string | null } | null {
  const configs = listarOpcoesConfig(resultado);
  const opcao = configs.find((c) => c.id === "mode" || c.category === "mode");
  if (!opcao) return null;
  const configId = textoNaoVazio(opcao.id);
  if (!configId) return null;
  return { configId, valorAtual: textoNaoVazio(opcao.currentValue) };
}

/** O servidor ACP do Antigravity às vezes abre um bloco de texto após ferramenta com `&_a_m_p_;_`. */
export function limparInicioTextoAntigravity(texto: string): string {
  return texto.replace(/^(?:&_a_m_p_;_\s*)+/u, "");
}

export function extrairUsoAcp(origem: unknown): UsoRodada | null {
  const obj = registro(origem);
  if (!obj) return null;
  const uso = registro(obj.usage) ?? registro(obj._meta) ?? obj;
  const entradaBruta = lerNumero(uso.inputTokens ?? uso.input_tokens);
  const saida = lerNumero(uso.outputTokens ?? uso.output_tokens);
  const cacheBruto = lerNumero(
    uso.cachedReadTokens ?? uso.cache_read_input_tokens ?? uso.cached_input_tokens,
  );
  const total = lerNumero(uso.totalTokens ?? uso.total_tokens);
  const custoObj = registro(obj.cost ?? uso.cost);
  const custoUsd =
    lerNumero(custoObj?.amount ?? uso.totalCostUsd ?? uso.total_cost_usd) ?? 0;

  if (entradaBruta === null && saida === null && custoUsd === 0) return null;

  const entrada = entradaBruta ?? 0;
  const cache = cacheBruto ?? 0;
  const exclusivo = cache > 0 && (total === null || total >= entrada + (saida ?? 0) + cache);

  return {
    entrada: exclusivo ? entrada + cache : entrada,
    saida: saida ?? 0,
    cache: exclusivo ? cache : Math.min(cache, entrada),
    custoUsd,
  };
}

function lerNumero(valor: unknown): number | null {
  return typeof valor === "number" && Number.isFinite(valor) && valor >= 0 ? valor : null;
}

export function ehSessaoInexistenteAcp(erro: unknown, sessaoId: string): boolean {
  if (erro instanceof ErroRpcAcp) {
    const dados = registro(erro.dados);
    if (dados?.sessionId === sessaoId) return true;
    const msg = erro.message.toLowerCase();
    if (
      (erro.codigo === -32602 || erro.codigo === -32002 || erro.codigo === -32603) &&
      (msg.includes("not found") || msg.includes("não encontrada") || msg.includes("unknown session"))
    ) {
      return true;
    }
  }
  const msg = erro instanceof Error ? erro.message.toLowerCase() : String(erro).toLowerCase();
  return msg.includes("session") && (msg.includes("not found") || msg.includes("unknown"));
}

export function extrairTextoErro(erro: unknown): string {
  if (erro instanceof ErroRpcAcp) {
    const dados = registro(erro.dados);
    const detalhe =
      typeof erro.dados === "string"
        ? erro.dados
        : textoNaoVazio(dados?.details) ??
          textoNaoVazio(dados?.message) ??
          textoNaoVazio(registro(dados?.error)?.message);
    return detalhe && detalhe !== erro.message ? `${erro.message}: ${detalhe}` : erro.message;
  }
  if (erro instanceof Error) return erro.message;
  return String(erro);
}

/** Classifica falhas do Antigravity em português claro com o código esperado pelo Timobot. */
export function classificarErroAntigravity(erro: unknown, usandoChave = false): ErroClassificado {
  const bruto = extrairTextoErro(erro);
  const texto = bruto.toLowerCase();
  const codigoRpc = erro instanceof ErroRpcAcp ? erro.codigo : null;
  const codigoSistema =
    erro && typeof erro === "object" && "code" in erro
      ? String((erro as { code?: unknown }).code ?? "")
      : "";

  if (codigoSistema === "ENOENT") {
    return {
      codigo: "outro",
      texto: "O programa 'agy' não foi encontrado nesta máquina. Instale a CLI do Antigravity e tente de novo.",
    };
  }

  const pareceRede =
    /\b(econnrefused|econnreset|enotfound|etimedout|eai_again|network|offline|unreachable|fetch failed|socket hang up|dns|timed out|tempo limite)\b/i.test(
      texto,
    );

  const pareceLogin =
    (codigoRpc === -32000 && !pareceRede) ||
    (codigoRpc === -32603 && texto.includes("no browser is available")) ||
    /\b(authentication required|unauthenticated|unauthorized|not logged in|not signed in|login expired|invalid_grant|revoked|re-?authenticate|api key not valid|invalid api key|401)\b/i.test(
      texto,
    );

  if (pareceLogin) {
    return {
      codigo: "login",
      texto: usandoChave
        ? "A chave do Gemini foi recusada pelo Antigravity. Confira a chave nas configurações."
        : "Sua conta Antigravity não está conectada ou a sessão venceu. Entre na conta para continuar.",
    };
  }

  const pareceLimite =
    /\b(quota|rate limit|resource_exhausted|too many requests|overloaded|usage limit|limit reached|capacity|429)\b/i.test(
      texto,
    );

  if (pareceLimite) {
    return {
      codigo: "limite",
      texto: "O limite de uso do Antigravity foi atingido agora. Aguarde a cota renovar ou troque de IA.",
    };
  }

  if (pareceRede) {
    return {
      codigo: "rede",
      texto: "Não foi possível conectar ao Antigravity. Verifique a internet e tente de novo.",
    };
  }

  const limpo = sanitizarMensagem(bruto);
  return {
    codigo: "outro",
    texto: limpo || "O Antigravity falhou ao responder. Tente enviar a mensagem novamente.",
  };
}

function sanitizarMensagem(texto: string): string {
  const semLinksOAuth = texto.replace(/https:\/\/accounts\.google\.com\/\S+/gi, "[link oculto]");
  return semLinksOAuth.trim().slice(0, 400);
}

/** Extrai e valida o link oficial de login com Google emitido por `agy acp --login` ou stderr. */
export function extrairLinkLoginAntigravity(saida: string): LinkLoginAntigravity | null {
  let candidato: string | null = null;
  for (const linha of saida.split(/\r?\n/u)) {
    if (linha.startsWith(PREFIXO_AUTH_CLASSICO)) {
      candidato = linha.slice(PREFIXO_AUTH_CLASSICO.length).trim();
      break;
    }
  }
  if (!candidato) {
    const achado = /https?:\/\/\S+(?=\s)/u.exec(saida);
    if (!achado) return null;
    candidato = achado[0];
  }

  if (candidato.length > LIMITE_LINK_LOGIN) {
    throw new Error("O Antigravity retornou um endereço de login inválido. Tente iniciar o login novamente.");
  }

  let url: URL;
  try {
    url = new URL(candidato);
  } catch {
    throw new Error("O Antigravity retornou um endereço de login inválido. Tente iniciar o login novamente.");
  }

  const state = url.searchParams.get("state");
  const redirect = url.searchParams.get("redirect_uri");
  const redirectValido =
    redirect === REDIRECIONAMENTO_LOGIN ||
    (redirect !== null && /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/$/u.test(redirect));

  if (
    url.origin !== "https://accounts.google.com" ||
    !url.pathname.startsWith("/o/oauth2/") ||
    url.username ||
    url.password ||
    url.hash ||
    url.searchParams.getAll("response_type").length !== 1 ||
    url.searchParams.get("response_type") !== "code" ||
    url.searchParams.getAll("redirect_uri").length !== 1 ||
    !redirectValido ||
    (state !== null && (state.length > 512 || /\s/u.test(state)))
  ) {
    throw new Error("O Antigravity retornou um endereço de login fora do esperado. Tente novamente.");
  }

  return { endereco: candidato, estado: state };
}

/** Valida o código ou endereço colado pela pessoa para concluir `agy acp --login`. */
export function validarEntradaLoginAntigravity(estadoEsperado: string | null, colado: string): string {
  const texto = colado.trim();
  if (!texto || /[\r\n\0]/u.test(texto)) {
    throw new Error("Cole o código de autorização ou o endereço completo da página final do Google.");
  }

  if (!/^https?:\/\//iu.test(texto)) {
    if (texto.length > LIMITE_CODIGO_LOGIN || !/^[\w./~+=%-]+$/u.test(texto)) {
      throw new Error("O texto colado não parece um código de autorização válido.");
    }
    return texto;
  }

  if (texto.length > LIMITE_LINK_LOGIN) {
    throw new Error("O endereço colado é longo demais.");
  }

  let url: URL;
  try {
    url = new URL(texto);
  } catch {
    throw new Error("Cole o endereço completo da página final do Google.");
  }

  const esperado = new URL(REDIRECIONAMENTO_LOGIN);
  if (url.origin !== esperado.origin || url.pathname !== esperado.pathname || url.username || url.password) {
    throw new Error("Esse endereço não é o retorno oficial do login do Antigravity.");
  }
  if (url.searchParams.has("error")) {
    throw new Error("O login com Google não foi aprovado. Inicie o login novamente.");
  }
  const codigos = url.searchParams.getAll("code");
  if (codigos.length !== 1 || !codigos[0]) {
    throw new Error("Esse endereço não tem o código de autorização. Copie o endereço completo após concluir no Google.");
  }
  const estados = url.searchParams.getAll("state");
  if (estados.length > 1 || (estados.length === 1 && estadoEsperado !== null && estados[0] !== estadoEsperado)) {
    throw new Error("Esse endereço pertence a outra tentativa de login. Inicie novamente.");
  }
  return texto;
}
