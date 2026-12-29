import net from "node:net";
import path from "node:path";
import type { RegraPermissao } from "../../compartilhado/tipos.ts";
import { descreverAplicativo, ehFerramentaDeLeitura } from "../aplicativos.ts";
import { semAtalhos } from "../gatilhos/arquivo.ts";

export type ResultadoAvaliacao = "permitir" | "negar" | "perguntar";

const FERRAMENTAS_SO_LEITURA = new Set(["Read", "Glob", "Grep", "WebSearch", "LS"]);

/**
 * Lista fechada das ferramentas internas do próprio servidor MCP do Timobot que já aplicam
 * suas próprias barreiras (trava de dados, conferência de gravação, cofre, navegador/terminal).
 * Aplicativos conectados (`mcp__timobot__app_*` e `mcp__timobot__app_usar`) ficam de fora
 * para passarem pela conferência de conector abaixo.
 */
export const FERRAMENTAS_INTERNAS_TIMOBOT = new Set([
  "perguntar",
  "notificar",
  "ficar_quieto",
  "pedir_permissao",
  "listar_bots",
  "criar_bot",
  "passar_a_vez",
  "falar_com_bot",
  "lembrar",
  "esquecer",
  "procurar_memoria",
  "listar_memorias",
  "adicionar_regra",
  "remover_regra",
  "criar_habilidade",
  "ler_habilidade",
  "criar_rotina",
  "editar_rotina",
  "excluir_rotina",
  "listar_rotinas",
  "listar_contas_email",
  "testar_conferencia",
  "criar_pagina",
  "atualizar_pagina",
  "pagina_dados",
  "guardar_arquivo",
  "documento_ler",
  "documento_criar",
  "app_procurar",
  "computador_abrir",
  "computador_ler",
  "computador_clicar",
  "computador_digitar",
  "computador_entrar",
  "computador_escolher",
  "computador_rolar",
  "computador_voltar",
  "computador_foto",
  "computador_terminal",
  "computador_tela",
  "computador_mouse",
  "computador_teclado",
  "computador_ajuda",
]);

/** Começo das ações de aplicativo que só consultam: "search threads", "get profile", "list files". */
const VERBO_DE_CONSULTA = /^(get|list|search|read|fetch|find|query|view|describe|lookup|count|check)( |$)/;

export function consultaDoConector(acao: string): boolean {
  return VERBO_DE_CONSULTA.test(acao) && ehFerramentaDeLeitura({ nome: acao, descricao: "", esquema: {} });
}

/** Endereço desta máquina ou da rede interna: o bot não abre sozinho. */
export function ehEnderecoInterno(endereco: string): boolean {
  let host: string;
  try {
    const u = new URL(endereco);
    if (u.protocol !== "http:" && u.protocol !== "https:") return true;
    host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return true;
  }
  if (!host.includes(".") && !net.isIPv6(host)) return true;
  if (/\.(local|localhost|internal|lan|home|corp|ts\.net)$/.test(host)) return true;
  if (net.isIPv4(host)) {
    const [a, b] = host.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    );
  }
  // IPv6 público é raro em link de página; qualquer IPv6 direto pede confirmação.
  return net.isIPv6(host);
}

/**
 * Uma página mal-intencionada pode convencer o bot a abrir um endereço com dados da pessoa
 * escondidos nele. Endereço comum é curto; o que leva muita coisa junto pede confirmação.
 */
export function enderecoLevaDados(endereco: string): boolean {
  try {
    const u = new URL(endereco);
    const extra = decodeURIComponent(u.search + u.hash);
    return (
      extra.length > 200 ||
      /[^\s@/=&?]+@[^\s@/=&?]+\.[a-z]{2,}/i.test(extra) ||
      /[A-Za-z0-9+/_=-]{120,}/.test(u.pathname)
    );
  } catch {
    return true;
  }
}

/** Alguma parte do pedido é um endereço interno ou que carrega dados junto? */
function temEnderecoSuspeito(valor: unknown): boolean {
  if (typeof valor === "string") {
    return /^https?:\/\//i.test(valor) && (ehEnderecoInterno(valor) || enderecoLevaDados(valor));
  }
  if (!valor || typeof valor !== "object") return false;
  return Object.values(valor).some(temEnderecoSuspeito);
}

/** "mcp__claude_ai_Google_Calendar__create_event" vira { app: "Google Agenda", acao: "create event" }. */
export function partesDoConector(ferramenta: string, omitirRepeticao = true): { app: string; acao: string } | null {
  // `mcp__` são os da conta Claude; `app_` são os do espaço, que também chegam como `mcp__timobot__app_`.
  const m = ferramenta.match(/^(?:mcp__(?:timobot__app_)?|app_)(.+?)__(.+)$/);
  if (!m) return null;
  const limpar = (t: string) => t.replace(/[_-]+/g, " ").trim();
  const nome = limpar(m[1].replace(/^claude_ai_/, ""));
  const acao = limpar(m[2].replace(/([a-z])([A-Z])/g, "$1 $2")).toLowerCase();
  // Alguns aplicativos repetem o próprio nome na ação: "notion search" vira "search".
  const repetido = `${nome.split(" ").at(-1)!.toLowerCase()} `;
  return {
    app: descreverAplicativo(nome).nome,
    acao: omitirRepeticao && acao.startsWith(repetido) ? acao.slice(repetido.length) : acao,
  };
}

/**
 * Revisão automática: o que é rotineiro passa sozinho (ler, pesquisar, abrir página pública,
 * mexer em arquivo da própria pasta). O que sai da máquina ou muda algo fora dela pergunta.
 */
export function revisarAutomaticamente(
  ferramenta: string,
  entrada: unknown,
  pastaBot: string | null,
): ResultadoAvaliacao {
  if (FERRAMENTAS_SO_LEITURA.has(ferramenta)) return "permitir";
  if (ferramenta.startsWith("mcp__timobot__")) {
    const interna = ferramenta.slice("mcp__timobot__".length);
    if (FERRAMENTAS_INTERNAS_TIMOBOT.has(interna)) return "permitir";
  }
  const obj = entrada && typeof entrada === "object" ? (entrada as Record<string, unknown>) : {};

  if (ferramenta === "Write" || ferramenta === "Edit") {
    if (!pastaBot || typeof obj.file_path !== "string") return "perguntar";
    const raiz = path.resolve(pastaBot);
    const alvo = path.resolve(raiz, obj.file_path);
    if (!alvo.startsWith(raiz + path.sep) || obj.file_path.split(/[\\/]/).includes("..")) return "negar";
    return semAtalhos(raiz, path.relative(raiz, alvo)) ? "permitir" : "negar";
  }
  if (ferramenta === "WebFetch") {
    return typeof obj.url === "string" && !ehEnderecoInterno(obj.url) && !enderecoLevaDados(obj.url)
      ? "permitir"
      : "perguntar";
  }
  const conector = partesDoConector(ferramenta);
  if (conector && consultaDoConector(conector.acao) && !temEnderecoSuspeito(entrada)) return "permitir";
  return "perguntar";
}

export function casaPadraoPermissao(padrao: string, ferramenta: string): boolean {
  const p = padrao.trim();
  if (!p) return false;
  if (p === "*") return true;
  if (p.endsWith("*")) {
    return ferramenta.startsWith(p.slice(0, -1));
  }
  return p === ferramenta;
}

/**
 * Avalia regras de permissão:
 * 1. Regras específicas do bot têm prioridade sobre regras globais.
 * 2. Entre regras no mesmo escopo, correspondência exata vence prefixo com *,
 *    e prefixos mais longos vencem mais curtos.
 * 3. Se nenhuma regra casar: com autoRevisao ligada vale `revisarAutomaticamente`;
 *    com autoRevisao desligada, tudo pergunta.
 */
export function avaliarRegraPermissao(
  regras: RegraPermissao[],
  botId: string,
  ferramenta: string,
  autoRevisao: boolean,
  entrada: unknown = {},
  pastaBot: string | null = null,
): ResultadoAvaliacao {
  const especificas = regras.filter((r) => r.botId === botId && casaPadraoPermissao(r.padrao, ferramenta));
  const globais = regras.filter((r) => r.botId === null && casaPadraoPermissao(r.padrao, ferramenta));

  const escolherMelhor = (lista: RegraPermissao[]): RegraPermissao | null => {
    if (lista.length === 0) return null;
    const ordenadas = [...lista].sort((a, b) => {
      const exataA = !a.padrao.endsWith("*") ? 1 : 0;
      const exataB = !b.padrao.endsWith("*") ? 1 : 0;
      if (exataA !== exataB) return exataB - exataA;
      return b.padrao.length - a.padrao.length;
    });
    return ordenadas[0];
  };

  const vencedora = escolherMelhor(especificas) ?? escolherMelhor(globais);
  if (vencedora) {
    if (vencedora.acao === "nunca_perguntar") return "permitir";
    if (vencedora.acao === "negar") return "negar";
    return "perguntar";
  }

  return autoRevisao ? revisarAutomaticamente(ferramenta, entrada, pastaBot) : "perguntar";
}
