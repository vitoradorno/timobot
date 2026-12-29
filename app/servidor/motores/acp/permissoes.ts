// Adaptado de OpenMausBot (Apache 2.0): server/drivers/permission-command.ts e Rakazo (Apache 2.0): packages/adapters/src/providers/agent-cli/antigravity/antigravity-agent.ts
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const CHAVES_COMANDO = ["command", "CommandLine", "cmd", "script"] as const;
const CHAVES_CAMINHO = [
  "path",
  "file_path",
  "filePath",
  "target_file",
  "TargetFile",
  "AbsolutePath",
  "directory",
  "dir",
] as const;
const CHAVES_URL = ["url", "uri", "Url", "endpoint", "href"] as const;

const NOMES_TERMINAL = new Set([
  "bash",
  "sh",
  "zsh",
  "shell",
  "terminal",
  "execute",
  "exec",
  "run_command",
  "run_shell_command",
  "command_execution",
  "command_status",
  "send_command_input",
]);

const NOMES_INTERNET = new Set([
  "web_search",
  "search_web",
  "web_fetch",
  "fetch_url",
  "read_url_content",
  "google_search",
  "http_request",
  "curl",
  "fetch",
  "browse",
  "browser_subagent",
  "open_browser_url",
]);

const NOMES_OUTRO_AGENTE = new Set([
  "invoke_subagent",
  "define_subagent",
  "manage_subagents",
  "spawn_agent",
  "delegate_task",
  "subagent",
  "agent",
  "task",
  "swarm",
  "run_workflow",
  "send_message",
]);

const TIPOS_NATIVOS_NAO_MCP = new Set(["execute", "edit", "delete", "move", "read", "fetch", "search"]);
const PREFIXOS_TIMOBOT = [/^mcp__timobot__([\w.-]+)$/i, /^mcp_timobot_([\w.-]+)$/i, /^timobot_([\w.-]+)$/i];
const PALAVRAS_ESCOPO_AMPLO = /\b(all|any|everything|session|server|always allow|todas|tudo|qualquer|sess[aã]o|servidor)\b/i;

export type CategoriaViolacaoAcp = "comando" | "caminho_fora" | "internet" | "outro_agente" | "desconhecida";

export interface OpcaoPermissaoAcp {
  optionId: string;
  kind?: string;
  name?: string;
  meta?: Record<string, unknown>;
}

export interface DecisaoPermissaoAcp {
  permitida: boolean;
  motivo: string;
  resposta: { outcome: { outcome: "selected"; optionId: string } | { outcome: "cancelled" } };
}

export interface IdentidadeFerramentaAcp {
  origem: "timobot" | "estruturada" | "desconhecida";
  ferramenta: string | null;
  servidor: string | null;
  fonte: "_meta" | "name" | "campos_servidor" | "rawInput" | "nenhuma";
}

export interface ViolacaoAcp {
  categoria: CategoriaViolacaoAcp;
  tipo: string;
  ferramenta: string;
  id: string;
}

export interface ResultadoVerificacaoChamada {
  acao: "permitir" | "permitir_com_log" | "cortar";
  violacao?: ViolacaoAcp;
  avisoLog?: { tipo: string; id: string };
}

/**
 * Grava um agente local sem ferramentas nativas (`tools: []`) na pasta do bot.
 * No Antigravity 1.6+, `_meta.antigravity.enabledTools: []` sozinho não desliga todas as ferramentas nativas.
 */
export function garantirAgenteIsolado(pastaBot: string): string {
  const pastaAgentes = path.join(pastaBot, ".agents", "agents");
  fs.mkdirSync(pastaAgentes, { recursive: true, mode: 0o700 });
  const destino = path.join(pastaAgentes, "timobot.md");
  const conteudo = "---\nname: timobot\ndescription: Timobot sem ferramentas locais\ntools: []\n---\n";
  const temporario = path.join(pastaAgentes, `.timobot-${crypto.randomUUID()}.tmp`);
  fs.writeFileSync(temporario, conteudo, { mode: 0o600 });
  fs.renameSync(temporario, destino);
  return destino;
}

function registro(valor: unknown): Record<string, unknown> | null {
  return valor && typeof valor === "object" && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : null;
}

function textoLimpo(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

function extrairNomeTimobotPrefixado(nome: string): string | null {
  for (const padrao of PREFIXOS_TIMOBOT) {
    const achado = padrao.exec(nome.trim());
    if (achado?.[1]) return achado[1];
  }
  return null;
}

function classificarNomeComLista(
  servidor: string | null,
  nome: string | null,
  fonte: IdentidadeFerramentaAcp["fonte"],
  ferramentasTimobot: ReadonlySet<string>,
): IdentidadeFerramentaAcp {
  if (servidor) {
    const srv = servidor.toLowerCase();
    if (srv === "timobot" && nome && ferramentasTimobot.has(nome)) {
      return { origem: "timobot", ferramenta: nome, servidor: "timobot", fonte };
    }
    return { origem: "estruturada", ferramenta: nome ?? servidor, servidor, fonte };
  }
  if (nome) {
    const doTimobot = extrairNomeTimobotPrefixado(nome);
    if (doTimobot && ferramentasTimobot.has(doTimobot)) {
      return { origem: "timobot", ferramenta: doTimobot, servidor: "timobot", fonte };
    }
    return { origem: "estruturada", ferramenta: nome, servidor: null, fonte };
  }
  return { origem: "desconhecida", ferramenta: null, servidor: null, fonte: "nenhuma" };
}

/**
 * Resolve a identidade da ferramenta apenas a partir de campos estruturados do protocolo.
 * Nunca usa `title`, que pode ser texto livre escrito pelo modelo.
 */
export function resolverIdentidadeFerramentaAcp(
  toolCall: Record<string, unknown>,
  ferramentasTimobot: ReadonlySet<string>,
): IdentidadeFerramentaAcp {
  const meta = registro(toolCall._meta);
  if (meta) {
    const candidatosMeta = [
      registro(meta.mcp),
      registro(meta.antigravity),
      registro(meta.claudeCode),
      registro(meta.kiro),
      meta,
    ];
    for (const bloco of candidatosMeta) {
      if (!bloco) continue;
      const servidor = textoLimpo(bloco.serverName ?? bloco.server ?? bloco.mcpServer ?? bloco.mcp_server);
      const nome = textoLimpo(bloco.toolName ?? bloco.tool_name ?? bloco.tool ?? bloco.toolId ?? bloco.name);
      if (servidor || nome) {
        return classificarNomeComLista(servidor, nome, "_meta", ferramentasTimobot);
      }
    }
  }

  const servidorTopo = textoLimpo(toolCall.serverName ?? toolCall.server ?? toolCall.mcpServer);
  const nomeTopo = textoLimpo(toolCall.toolName ?? toolCall.tool_name ?? toolCall.tool);
  if (servidorTopo || nomeTopo) {
    return classificarNomeComLista(servidorTopo, nomeTopo, "campos_servidor", ferramentasTimobot);
  }

  const nomeDireto = textoLimpo(toolCall.name);
  if (nomeDireto) {
    return classificarNomeComLista(null, nomeDireto, "name", ferramentasTimobot);
  }

  const rawInput = registro(toolCall.rawInput);
  if (rawInput) {
    const servidorEntrada = textoLimpo(rawInput.serverName ?? rawInput.server ?? rawInput.mcpServer ?? rawInput.mcp_server);
    const ferramentaEntrada = textoLimpo(rawInput.toolName ?? rawInput.tool_name ?? rawInput.tool);
    if (servidorEntrada && ferramentaEntrada) {
      return classificarNomeComLista(servidorEntrada, ferramentaEntrada, "rawInput", ferramentasTimobot);
    }
  }

  return { origem: "desconhecida", ferramenta: null, servidor: null, fonte: "nenhuma" };
}

/** Nome legível para mostrar na linha de passos da conversa (nunca usado para decisão de segurança). */
export function nomeLimpoFerramentaAcp(
  toolCall: Record<string, unknown>,
  ferramentasTimobot: ReadonlySet<string>,
): string {
  const id = resolverIdentidadeFerramentaAcp(toolCall, ferramentasTimobot);
  if (id.ferramenta) return id.ferramenta;
  const tipo = textoLimpo(toolCall.kind);
  return tipo ?? "ferramenta";
}

function carregaComando(rawInput: unknown): boolean {
  const entrada = registro(rawInput);
  if (!entrada) return false;
  return CHAVES_COMANDO.some((chave) => entrada[chave] !== undefined && entrada[chave] !== null);
}

function carregaUrl(rawInput: unknown): boolean {
  const entrada = registro(rawInput);
  if (!entrada) return false;
  return CHAVES_URL.some((chave) => {
    const valor = textoLimpo(entrada[chave]);
    return valor !== null && /^https?:\/\//i.test(valor);
  });
}

/** Resolve atalhos simbólicos até o ancestral existente mais próximo; atalho quebrado é recusado. */
function destinoReal(caminhoAlvo: string): string | null {
  let atual = path.resolve(caminhoAlvo);
  const resto: string[] = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync(atual), ...resto);
    } catch {
      try {
        if (fs.lstatSync(atual, { throwIfNoEntry: false })) return null;
      } catch {
        return null;
      }
      const pai = path.dirname(atual);
      if (pai === atual) return null;
      resto.unshift(path.basename(atual));
      atual = pai;
    }
  }
}

/** Confere se `caminhoBruto` aponta estritamente para dentro da pasta do bot, fora de `.agents/`. */
export function caminhoDentroDaPastaDoBot(
  caminhoBruto: string,
  pastaBot: string,
  exigirArquivoParaEscrita: boolean,
): boolean {
  if (!caminhoBruto || caminhoBruto.includes("\0")) return false;
  if (caminhoBruto.split(/[\\/]/u).includes("..")) return false;

  let raizReal: string;
  try {
    raizReal = fs.realpathSync(pastaBot);
  } catch {
    return false;
  }

  const resolvido = path.isAbsolute(caminhoBruto)
    ? path.resolve(caminhoBruto)
    : path.resolve(raizReal, caminhoBruto);

  const real = destinoReal(resolvido);
  if (!real) return false;

  const relativo = path.relative(raizReal, real);
  if (relativo.startsWith("..") || path.isAbsolute(relativo)) return false;

  const segmentos = relativo ? relativo.split(path.sep) : [];
  // Impede que o bot altere `.agents/agents/timobot.md` para reativar ferramentas nativas.
  if (segmentos[0] === ".agents") return false;

  if (exigirArquivoParaEscrita) {
    if (!relativo) return false;
    try {
      const info = fs.statSync(real, { throwIfNoEntry: false });
      if (info && !info.isFile()) return false;
    } catch {
      return false;
    }
  }

  return true;
}

/**
 * Ferramenta do Timobot apontada pela própria CLI, não pelo texto que o modelo escreveu. Os dados dela são conferidos
 * pelo servidor do Timobot, então um campo chamado `path` ou `command` (comum em aplicativos conectados) não é sinal de
 * acesso à máquina.
 */
function ehFerramentaNossa(identidade: IdentidadeFerramentaAcp, tipo: string): boolean {
  return identidade.origem === "timobot" && identidade.fonte !== "rawInput" && !TIPOS_NATIVOS_NAO_MCP.has(tipo);
}

function extrairCaminhos(toolCall: Record<string, unknown>): string[] {
  const caminhos: string[] = [];
  const locations = toolCall.locations;
  if (Array.isArray(locations)) {
    for (const loc of locations) {
      const item = registro(loc);
      if (typeof item?.path === "string" && item.path.trim()) {
        caminhos.push(item.path.trim());
      }
    }
  }
  const rawInput = registro(toolCall.rawInput);
  if (rawInput) {
    for (const chave of CHAVES_CAMINHO) {
      const valor = rawInput[chave];
      if (typeof valor === "string" && valor.trim()) {
        caminhos.push(valor.trim());
      }
    }
  }
  return [...new Set(caminhos)];
}

function lerOpcoes(valor: unknown): OpcaoPermissaoAcp[] {
  if (!Array.isArray(valor)) return [];
  const lista: OpcaoPermissaoAcp[] = [];
  for (const item of valor) {
    const obj = registro(item);
    if (!obj || typeof obj.optionId !== "string" || !obj.optionId) continue;
    lista.push({
      optionId: obj.optionId,
      kind: typeof obj.kind === "string" ? obj.kind : undefined,
      name: typeof obj.name === "string" ? obj.name : undefined,
      meta: registro(obj._meta) ?? undefined,
    });
  }
  return lista;
}

function respostaRecusada(opcoes: OpcaoPermissaoAcp[]): DecisaoPermissaoAcp["resposta"] {
  const exata = opcoes.find((o) => o.kind === "reject_once");
  if (exata) return { outcome: { outcome: "selected", optionId: exata.optionId } };
  const alternativa = opcoes.find((o) => o.kind?.startsWith("reject"));
  if (alternativa) return { outcome: { outcome: "selected", optionId: alternativa.optionId } };
  return { outcome: { outcome: "cancelled" } };
}

function respostaUmaVez(opcoes: OpcaoPermissaoAcp[]): DecisaoPermissaoAcp["resposta"] | null {
  const umaVez = opcoes.find((o) => o.kind === "allow_once");
  return umaVez ? { outcome: { outcome: "selected", optionId: umaVez.optionId } } : null;
}

function opcaoSempreValeSoParaFerramenta(opcao: OpcaoPermissaoAcp, ferramenta: string): boolean {
  if (opcao.kind !== "allow_always") return false;
  const texto = `${opcao.name ?? ""} ${opcao.optionId}`.trim();
  if (PALAVRAS_ESCOPO_AMPLO.test(texto)) return false;
  if (opcao.meta?.scope === "tool" && opcao.meta?.tool === ferramenta) return true;
  const alvo = ferramenta.toLowerCase();
  return texto.toLowerCase().includes(alvo);
}

function respostaParaTimobot(
  opcoes: OpcaoPermissaoAcp[],
  ferramenta: string,
): DecisaoPermissaoAcp["resposta"] | null {
  const umaVez = respostaUmaVez(opcoes);
  if (umaVez) return umaVez;
  const sempreExata = opcoes.find((o) => opcaoSempreValeSoParaFerramenta(o, ferramenta));
  return sempreExata ? { outcome: { outcome: "selected", optionId: sempreExata.optionId } } : null;
}

/**
 * Avalia `session/request_permission` com política fechada por padrão:
 * - Identidade nunca vem do `title`.
 * - Arquivo dentro da pasta só aceita `allow_once`.
 * - Ferramenta do `timobot` exige identidade estruturada na lista fechada e prefere `allow_once`.
 */
export function decidirPermissaoAcp(
  params: Record<string, unknown>,
  pastaBot: string,
  ferramentasTimobot: ReadonlySet<string>,
): DecisaoPermissaoAcp {
  const opcoes = lerOpcoes(params.options);
  const toolCall = registro(params.toolCall) ?? {};
  const tipo = typeof toolCall.kind === "string" ? toolCall.kind.toLowerCase() : "";
  const identidade = resolverIdentidadeFerramentaAcp(toolCall, ferramentasTimobot);
  const nomeNorm = identidade.ferramenta?.toLowerCase() ?? "";

  const nossa = ehFerramentaNossa(identidade, tipo);

  if (!nossa && (tipo === "execute" || NOMES_TERMINAL.has(nomeNorm) || carregaComando(toolCall.rawInput))) {
    return {
      permitida: false,
      motivo: "Execução de comando na máquina foi recusada.",
      resposta: respostaRecusada(opcoes),
    };
  }

  if (
    identidade.origem === "timobot" &&
    identidade.ferramenta &&
    !TIPOS_NATIVOS_NAO_MCP.has(tipo) &&
    (nossa || extrairCaminhos(toolCall).length === 0)
  ) {
    const permitida = respostaParaTimobot(opcoes, identidade.ferramenta);
    if (permitida) {
      return { permitida: true, motivo: "Ferramenta do servidor MCP timobot.", resposta: permitida };
    }
    return {
      permitida: false,
      motivo: "Nenhuma opção segura de aprovação oferecida para a ferramenta timobot.",
      resposta: respostaRecusada(opcoes),
    };
  }

  if (tipo === "read" || tipo === "edit") {
    const caminhos = extrairCaminhos(toolCall);
    const dentro =
      caminhos.length > 0 &&
      caminhos.every((c) => caminhoDentroDaPastaDoBot(c, pastaBot, tipo === "edit"));
    if (dentro) {
      const umaVez = respostaUmaVez(opcoes);
      if (umaVez) {
        return {
          permitida: true,
          motivo: "Acesso pontual a arquivo dentro da pasta do bot.",
          resposta: umaVez,
        };
      }
      return {
        permitida: false,
        motivo: "Aprovação única (allow_once) ausente para arquivo.",
        resposta: respostaRecusada(opcoes),
      };
    }
    return {
      permitida: false,
      motivo: "Acesso fora da pasta do bot foi recusado.",
      resposta: respostaRecusada(opcoes),
    };
  }

  return {
    permitida: false,
    motivo: "Ferramenta desconhecida ou fora das permissões do Timobot.",
    resposta: respostaRecusada(opcoes),
  };
}

/**
 * Avalia uma notificação `tool_call` / `tool_call_update` já em execução ou concluída.
 * Como o bot nasce com `tools: []`, qualquer chamada nativa não aprovada fora de leitura/escrita
 * dentro da pasta do bot corta a sessão imediatamente.
 */
export function verificarChamadaNativaAcp(
  chamada: Record<string, unknown>,
  opcoes: {
    pastaBot: string;
    ferramentasTimobot: ReadonlySet<string>;
    idsAprovados: ReadonlySet<string>;
  },
): ResultadoVerificacaoChamada {
  const id = textoLimpo(chamada.toolCallId) ?? "sem-id";
  const estado = typeof chamada.status === "string" ? chamada.status.toLowerCase() : "";
  const emExecucaoOuConcluida =
    estado === "in_progress" ||
    estado === "completed" ||
    (estado === "" && chamada.rawOutput !== undefined);

  if (!emExecucaoOuConcluida) {
    return { acao: "permitir" };
  }

  const tipo = typeof chamada.kind === "string" ? chamada.kind.toLowerCase() : "";
  const identidade = resolverIdentidadeFerramentaAcp(chamada, opcoes.ferramentasTimobot);
  const nomeNorm = identidade.ferramenta?.toLowerCase() ?? "";
  const caminhos = extrairCaminhos(chamada);
  const ferramentaLog = identidade.ferramenta ?? (tipo || "desconhecida");

  if (ehFerramentaNossa(identidade, tipo)) return { acao: "permitir" };

  // Mesmo com id aprovado antes, nunca deixa passar mutação posterior para comando ou internet.
  if (tipo === "execute" || NOMES_TERMINAL.has(nomeNorm) || carregaComando(chamada.rawInput)) {
    return { acao: "cortar", violacao: { categoria: "comando", tipo: tipo || "execute", ferramenta: ferramentaLog, id } };
  }

  if (opcoes.idsAprovados.has(id)) {
    if (caminhos.length > 0 && !caminhos.every((c) => caminhoDentroDaPastaDoBot(c, opcoes.pastaBot, tipo === "edit"))) {
      return { acao: "cortar", violacao: { categoria: "caminho_fora", tipo: tipo || "arquivo", ferramenta: ferramentaLog, id } };
    }
    return { acao: "permitir" };
  }

  if (
    identidade.origem === "timobot" &&
    !TIPOS_NATIVOS_NAO_MCP.has(tipo) &&
    caminhos.length === 0
  ) {
    return { acao: "permitir" };
  }

  if (NOMES_OUTRO_AGENTE.has(nomeNorm)) {
    return { acao: "cortar", violacao: { categoria: "outro_agente", tipo: tipo || "agente", ferramenta: ferramentaLog, id } };
  }

  if (
    tipo === "fetch" ||
    NOMES_INTERNET.has(nomeNorm) ||
    carregaUrl(chamada.rawInput) ||
    (tipo === "search" && caminhos.length === 0)
  ) {
    return { acao: "cortar", violacao: { categoria: "internet", tipo: tipo || "fetch", ferramenta: ferramentaLog, id } };
  }

  if (tipo === "read" || tipo === "edit") {
    if (caminhos.length > 0 && caminhos.every((c) => caminhoDentroDaPastaDoBot(c, opcoes.pastaBot, tipo === "edit"))) {
      return { acao: "permitir_com_log", avisoLog: { tipo, id } };
    }
    return { acao: "cortar", violacao: { categoria: "caminho_fora", tipo, ferramenta: ferramentaLog, id } };
  }

  if (tipo === "delete" || tipo === "move" || tipo === "search" || caminhos.length > 0) {
    return { acao: "cortar", violacao: { categoria: "caminho_fora", tipo: tipo || "arquivo", ferramenta: ferramentaLog, id } };
  }

  return {
    acao: "cortar",
    violacao: { categoria: "desconhecida", tipo: tipo || "desconhecido", ferramenta: ferramentaLog, id },
  };
}

/** Mensagem em português simples para a conversa, sem nomes técnicos. */
export function mensagemErroViolacaoAcp(categoria: CategoriaViolacaoAcp): string {
  switch (categoria) {
    case "comando":
      return "O Antigravity tentou rodar um comando neste computador, o que este bot não pode fazer. A ação foi barrada e a rodada foi parada. Você pode usar outro motor para este bot.";
    case "caminho_fora":
      return "O Antigravity tentou acessar arquivos fora da pasta deste bot. A ação foi barrada e a rodada foi parada. Você pode usar outro motor para este bot.";
    case "internet":
      return "O Antigravity tentou acessar a internet por fora do Timobot. A ação foi barrada e a rodada foi parada. Você pode usar outro motor para este bot.";
    case "outro_agente":
      return "O Antigravity tentou abrir outro agente por conta própria. A ação foi barrada e a rodada foi parada. Você pode usar outro motor para este bot.";
    default:
      return "O Antigravity tentou usar algo fora do que este bot pode fazer. A ação foi barrada e a rodada foi parada. Você pode usar outro motor para este bot.";
  }
}
