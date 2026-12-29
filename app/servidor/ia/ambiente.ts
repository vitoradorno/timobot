import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Credencial } from "../motores/tipos.ts";

/** Sem estas, quase nenhum programa abre no Windows. */
export const DO_WINDOWS = process.platform === "win32"
  ? ["SystemRoot", "SystemDrive", "windir", "ComSpec", "PATHEXT", "TEMP", "TMP", "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE"]
  : [];

export function ambienteIsolado(pasta: string): NodeJS.ProcessEnv {
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const env: NodeJS.ProcessEnv = { HOME: pasta };
  if (process.platform === "win32") {
    env.USERPROFILE = pasta;
    env.APPDATA = path.join(pasta, "AppData", "Roaming");
    env.LOCALAPPDATA = path.join(pasta, "AppData", "Local");
  }
  for (const nome of [...DO_WINDOWS, "PATH", "LANG", "LC_ALL", "TZ", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy"]) {
    if (process.env[nome] !== undefined) env[nome] = process.env[nome];
  }
  return env;
}

export function ambienteDaChave(motor: "claude" | "codex", c: Extract<Credencial, { tipo: "chave" }>): NodeJS.ProcessEnv {
  const env = ambienteIsolado(c.pasta);
  if (motor === "claude" && c.provedor === "anthropic") {
    return { ...env, CLAUDE_CONFIG_DIR: c.pasta, ANTHROPIC_API_KEY: c.chave };
  }
  if (motor === "codex" && c.provedor === "openai") {
    return { ...env, CODEX_HOME: c.pasta, CODEX_API_KEY: c.chave };
  }
  throw new Error("A chave é de outro serviço. Confira a IA deste bot.");
}

export function ambienteLimpoClaude(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    // Remove CLAUDE* (pode ter sido aberto de dentro do Claude Code) e chaves de API para manter cobrança na assinatura.
    if (k.startsWith("CLAUDE")) continue;
    if (k.startsWith("ANTHROPIC_") || k === "CODEX_API_KEY" || k === "OPENAI_API_KEY") continue;
    env[k] = v;
  }
  return env;
}
