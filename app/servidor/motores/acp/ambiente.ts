// Adaptado de OpenMausBot (Apache 2.0): server/drivers/antigravity-acp.ts e server/drivers/antigravity-native-status.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { apagarPasta } from "../../apagar.ts";
import type { Esforco, EstadoMotor } from "../../../compartilhado/tipos.ts";
import type { Credencial } from "../tipos.ts";
import { abrirConexaoAcp, ErroRpcAcp } from "./conexao.ts";
import { garantirAgenteIsolado } from "./permissoes.ts";
import {
  anunciado,
  classificarErroAntigravity,
  extrairEsforcosDaSessao,
  extrairModelosDaSessao,
} from "./protocolo.ts";

const PRAZO_SONDA_MS = 20_000;
const PROTOCOLO_ACP = 1;

const VARIAVEIS_REMOVIDAS = new Set([
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "GOOGLE_CLOUD_PROJECT",
  "GOOGLE_CLOUD_LOCATION",
  "GOOGLE_CLOUD_QUOTA_PROJECT",
  "GOOGLE_GENAI_USE_VERTEXAI",
  "GCLOUD_PROJECT",
  "CLOUDSDK_CORE_PROJECT",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "OPENAI_API_KEY",
  "OPENROUTER_API_KEY",
  "AGY_ACP_CCPA_PROJECT",
  "AGY_ACP_ENABLE_OAUTH",
  "AGY_ACP_DEFAULT_MODEL",
  "AGY_ACP_FORCE_FILE_STORAGE",
  "AGY_CLI_FORCE_FILE_TOKEN_STORAGE",
  "GEMINI_HOME",
  "ANTIGRAVITY_HARNESS_PATH",
  "ELECTRON_RUN_AS_NODE",
  "CHROME_CRASHPAD_PIPE_NAME",
]);

function registro(valor: unknown): Record<string, unknown> {
  return valor && typeof valor === "object" && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : {};
}

function arquivoNaoVazio(caminho: string): boolean {
  try {
    const info = fs.statSync(caminho);
    return info.isFile() && info.size > 0;
  } catch {
    return false;
  }
}

/**
 * Monta o ambiente limpo para o processo filho do Antigravity.
 * Remove chaves de API para manter a cobrança na conta, deixando passar apenas `GEMINI_API_KEY`
 * quando a rodada usa explicitamente uma credencial de chave Gemini.
 */
export function ambienteLimpoAntigravity(
  credencial?: Credencial,
  pastaPerfil?: string,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (k.startsWith("CLAUDE")) continue;
    if (VARIAVEIS_REMOVIDAS.has(k.toUpperCase())) continue;
    env[k] = v;
  }
  env.AGY_CLI_DISABLE_AUTO_UPDATE = "true";
  env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE = "1";
  env.AGY_ACP_FORCE_FILE_STORAGE = "1";

  if (credencial?.tipo === "chave" && credencial.provedor === "gemini") {
    env.GEMINI_API_KEY = credencial.chave;
    env.GEMINI_HOME = credencial.pasta;
  } else if (pastaPerfil) {
    env.GEMINI_HOME = pastaPerfil;
  }
  return env;
}

/** Confere a existência do arquivo de token oficial do ACP sem abrir nem ler seu conteúdo. */
export function encontrarTokenAntigravity(
  pastaPerfil?: string,
): { caminho: string; appDataDir: string } | null {
  const base = pastaPerfil ?? path.join(os.homedir(), ".gemini");
  const candidatos = [
    { caminho: path.join(base, "antigravity-acp", "antigravity-oauth-token"), appDataDir: "antigravity-acp" },
    { caminho: path.join(base, "antigravity-cli", "antigravity-oauth-token"), appDataDir: "antigravity-cli" },
    { caminho: path.join(base, "antigravity-acp", "acp_token.json"), appDataDir: "antigravity-acp" },
  ];
  for (const item of candidatos) {
    if (arquivoNaoVazio(item.caminho)) return item;
  }
  return null;
}

export function argumentosAcpAntigravity(
  credencial: Credencial | undefined,
  pastaPerfil: string | undefined,
  appDataDir?: string,
): string[] {
  const args = [
    "acp",
    "--sandbox",
    "--include-default-customizations=false",
    "--process-per-session",
    "--agent",
    "timobot",
  ];
  if (credencial?.tipo === "chave" && credencial.provedor === "gemini") {
    args.push("--gemini-dir", credencial.pasta, "--app-data-dir", "antigravity-acp");
  } else if (pastaPerfil) {
    args.push("--gemini-dir", pastaPerfil, "--app-data-dir", appDataDir ?? "antigravity-acp");
  } else if (appDataDir) {
    args.push("--app-data-dir", appDataDir);
  }
  return args;
}

export function tratadoresOciososAcp() {
  return {
    aoPedido: async (metodo: string) => {
      if (metodo === "session/request_permission") return { outcome: { outcome: "cancelled" } };
      throw new ErroRpcAcp(metodo, -32601, `Método não suportado: ${metodo}`);
    },
  };
}

/** Consulta modelos e esforços anunciados pelo ACP via `session/new` (sem enviar prompt nem gastar cota). */
export async function sondarModelosSemCota(opcoes: {
  comando: string;
  pastaPerfil?: string;
  appDataDir: string;
  esforcosPadrao: Esforco[];
}): Promise<{
  modelos: EstadoMotor["modelos"];
  esforcos: Esforco[];
  recusadoPorLogin: boolean;
}> {
  const pastaTemp = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-agy-sonda-"));
  garantirAgenteIsolado(pastaTemp);
  const conexao = abrirConexaoAcp({
    comando: opcoes.comando,
    argumentos: argumentosAcpAntigravity(undefined, opcoes.pastaPerfil, opcoes.appDataDir),
    cwd: pastaTemp,
    env: ambienteLimpoAntigravity(undefined, opcoes.pastaPerfil),
    tratadores: tratadoresOciososAcp(),
    prazoPadraoMs: PRAZO_SONDA_MS,
  });
  try {
    const init = await conexao.pedir<Record<string, unknown>>(
      "initialize",
      {
        protocolVersion: PROTOCOLO_ACP,
        clientInfo: { name: "timobot", version: "1.0.0" },
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      },
      PRAZO_SONDA_MS,
    );
    const aberta = await conexao.pedir<Record<string, unknown>>(
      "session/new",
      { cwd: pastaTemp, mcpServers: [], _meta: { antigravity: { enabledTools: [] } } },
      PRAZO_SONDA_MS,
    );
    const sessaoId = typeof aberta.sessionId === "string" ? aberta.sessionId : null;
    const capSessao = registro(registro(init.agentCapabilities).sessionCapabilities);
    if (sessaoId && anunciado(capSessao.close)) {
      await conexao.pedir("session/close", { sessionId: sessaoId }, 3_000).catch(() => {});
    }
    return {
      modelos: extrairModelosDaSessao(aberta),
      esforcos: extrairEsforcosDaSessao(aberta),
      recusadoPorLogin: false,
    };
  } catch (erro) {
    const classificado = classificarErroAntigravity(erro, false);
    return {
      modelos: [],
      esforcos: opcoes.esforcosPadrao,
      recusadoPorLogin: classificado.codigo === "login",
    };
  } finally {
    await conexao.fechar(500).catch(() => {});
    apagarPasta(pastaTemp);
  }
}
