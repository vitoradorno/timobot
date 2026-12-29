import { ajustarEsforco } from "./esforco.ts";
import { custoDaChamada } from "./api/precos.ts";
import { ambienteDaChave, ambienteIsolado } from "../ia/ambiente.ts";
import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import readline from "node:readline";
import { promisify } from "node:util";
import type { Esforco, EstadoMotor } from "../../compartilhado/tipos.ts";
import { type EventoMotor, LIMITE_DA_FERRAMENTA_MS, type Motor, type PedidoRodada, type Recado } from "./tipos.ts";
import { programa } from "./programa.ts";

const execFileAsync = promisify(execFile);

/** Quanto o Codex tem para sair depois de mandado parar. Passou disso, é morto. */
const PRAZO_DA_PARADA_MS = 3_000;

// O Codex 0.180 ainda mostra unified_exec ativo. shell_tool desliga a oferta de comandos ao modelo.
const DESLIGAR = [
  "shell_tool", "unified_exec", "view_image", "multi_agent", "multi_agent_v2", "image_generation",
  "browser_use", "browser_use_external", "browser_use_full_cdp_access", "in_app_browser",
  "computer_use", "code_mode", "hooks", "apps", "plugins",
];

const ESFORCOS_VALIDOS = new Set<Esforco>(["low", "medium", "high", "xhigh", "max"]);

export function ambienteLimpoCodex(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    // Remove OPENAI_API_KEY para manter o uso na assinatura ChatGPT.
    if (k === "OPENAI_API_KEY" || k === "CODEX_API_KEY") continue;
    env[k] = v;
  }
  return env;
}

/** O Codex descreve os modelos dele em inglês, e a lista muda sozinha: vale o sentido, não a frase. */
export function descreverModelo(original = ""): string {
  if (/most capable/i.test(original)) return "O mais capaz do ChatGPT.";
  if (/legacy|previous/i.test(original)) return "Geração anterior.";
  if (/efficient|economical|low.cost/i.test(original)) return "Econômico.";
  if (/fast|everyday/i.test(original)) return "Rápido, para o dia a dia.";
  return "";
}

export class MotorCodex implements Motor {
  readonly id = "codex" as const;
  private readonly niveis = new Map<string, Esforco[]>();

  async orientar(_rodadaId: string, _recado: Recado) {
    return false;
  }
  /** usado quando nem o bot nem as preferências escolheram: o mais leve que a conta oferece */
  private modeloLeve: string | null = null;

  async detectar(pastaIsolada?: string): Promise<EstadoMotor> {
    let versao: string | null = null;
    try {
      const { stdout } = await execFileAsync(...programa("codex", ["--version"]), {
        windowsHide: true,
        env: pastaIsolada ? ambienteIsolado(pastaIsolada) : ambienteLimpoCodex(),
        timeout: 5_000,
      });
      const partes = stdout.trim().split(/\s+/);
      versao = partes[partes.length - 1] || stdout.trim();
    } catch {
      return {
        id: "codex",
        nome: "Codex",
        instalado: false,
        conectado: false,
        versao: null,
        fonte: null,
        ajuda: "Instale o Codex nesta máquina e rode `codex login` no terminal.",
        modelos: [],
        esforcos: ["low", "medium", "high", "xhigh"],
        limites: [],
      };
    }

    let conectado = false;
    if (!pastaIsolada) try {
      const { stdout, stderr } = await execFileAsync(...programa("codex", ["login", "status"]), {
        windowsHide: true,
        env: ambienteLimpoCodex(),
        timeout: 8_000,
      });
      const status = `${stdout}\n${stderr}`;
      conectado = /logged in/i.test(status) && !/api key/i.test(status);
    } catch {
      conectado = false;
    }

    let modelos: EstadoMotor["modelos"] = [];
    let esforcos: Esforco[] = ["low", "medium", "high", "xhigh"];
    if (!pastaIsolada && conectado) try {
      const { stdout } = await execFileAsync(...programa("codex", ["debug", "models"]), {
        windowsHide: true,
        env: ambienteLimpoCodex(),
        timeout: 10_000,
        maxBuffer: 15 * 1024 * 1024,
      });
      const parsed = JSON.parse(stdout) as {
        models?: Array<{
          slug?: string;
          display_name?: string;
          description?: string;
          visibility?: string;
          supported_reasoning_levels?: Array<{ effort?: string }>;
        }>;
      };
      const visiveis = (parsed.models ?? []).filter((m) => m.visibility === "list" && m.slug);
      modelos = visiveis.map((m) => ({
        id: m.slug!,
        nome: m.display_name || m.slug!,
        descricao: descreverModelo(m.description),
      }));
      this.modeloLeve = modelos.find((m) => /luna|mini/i.test(m.id))?.id ?? null;
      const encontrados = new Set<Esforco>();
      this.niveis.clear();
      for (const m of visiveis) {
        const niveis: Esforco[] = [];
        for (const r of m.supported_reasoning_levels ?? []) {
          if (r.effort && ESFORCOS_VALIDOS.has(r.effort as Esforco)) {
            niveis.push(r.effort as Esforco);
            encontrados.add(r.effort as Esforco);
          }
        }
        this.niveis.set(m.slug!, niveis);
      }
      if (encontrados.size > 0) {
        esforcos = [...encontrados];
      }
    } catch {
      // Sem a lista, o bot usa o modelo que o Codex escolher.
      modelos = [];
    }

    if (!conectado) this.modeloLeve = null;
    return {
      id: "codex",
      nome: "Codex",
      instalado: true,
      conectado,
      versao,
      fonte: conectado ? "conta" : null,
      ajuda: conectado ? null : "Rode `codex login` no terminal desta máquina para entrar com a conta do ChatGPT.",
      modelos,
      esforcos,
      limites: [],
    };
  }

  async *rodar(p: PedidoRodada): AsyncIterable<EventoMotor> {
    if (p.sinal.aborted) return;
    const prompt = p.sessao ? p.mensagem : `${p.sistema}\n\n${p.mensagem}`;

    // Mesma regra do Claude: o bot não herda os ajustes pessoais do Codex nem recebe terminal.
    const comuns = [
      "--json",
      "--skip-git-repo-check",
      "--ignore-user-config",
      "--ignore-rules",
      ...DESLIGAR.flatMap((nome) => ["--disable", nome]),
      "--web-search", "disabled",
      // O resume não aceita --no-subagents e pode herdar a permissão de uma sessão antiga.
      "-c", "agents.max_depth=0",
      "-c",
      'sandbox_mode="workspace-write"',
      "-c",
      `mcp_servers.timobot.url="${p.mcpUrl}"`,
      "-c",
      // O padrão é um minuto, e um pedido de licença espera a pessoa por muito mais.
      `mcp_servers.timobot.tool_timeout_sec=${LIMITE_DA_FERRAMENTA_MS / 1000}`,
      "-c",
      'mcp_servers.timobot.default_tools_approval_mode="approve"',
    ];
    const args: string[] = p.sessao
      ? ["exec", "resume", p.sessao, ...comuns]
      : ["exec", "-C", p.pasta, "--no-subagents", ...comuns];

    const modelo = p.modelo ?? (p.credencial?.tipo === "chave" ? null : this.modeloLeve);
    if (modelo) args.push("-m", modelo);
    const padrao = /^gpt-6/.test(modelo ?? "") ? [...ESFORCOS_VALIDOS]
      : /^gpt-5([.][01])?(-|$)/.test(modelo ?? "") ? ["low", "medium", "high"] : ["low", "medium", "high", "xhigh"];
    const nivel = ajustarEsforco(p.esforco ?? "low", this.niveis.get(modelo ?? "") ?? padrao);
    if (nivel) args.push("--effort", nivel);
    args.push(prompt);

    const [comando, argumentos] = programa("codex", args);
    const filho = spawn(comando, argumentos, {
      windowsHide: true,
      cwd: p.pasta,
      env: p.credencial?.tipo === "chave" ? ambienteDaChave("codex", p.credencial) : ambienteLimpoCodex(),
      stdio: ["ignore", "pipe", "pipe"],
    });

    const fila: Array<EventoMotor | null> = [];
    let acordar: (() => void) | null = null;
    const empurrar = (ev: EventoMotor | null) => {
      fila.push(ev);
      if (acordar) {
        const fn = acordar;
        acordar = null;
        fn();
      }
    };

    let stderrTexto = "";
    filho.stderr.on("data", (chunk: Buffer) => {
      stderrTexto = (stderrTexto + chunk.toString("utf8")).slice(-2000);
    });

    let forcar: NodeJS.Timeout | null = null;
    const aoAbortar = () => {
      try {
        filho.kill("SIGTERM");
      } catch {
        // Processo já encerrado.
      }
      // Não obedeceu: o processo é morto e a vez acaba, para a fila do bot andar.
      forcar ??= setTimeout(() => {
        filho.kill("SIGKILL");
        // Um filho dele pode ficar segurando os canais abertos, e aí o `close` não chega.
        filho.stdout.destroy();
        filho.stderr.destroy();
        empurrar(null);
      }, PRAZO_DA_PARADA_MS);
    };
    if (p.sinal.aborted) {
      aoAbortar();
    } else {
      p.sinal.addEventListener("abort", aoAbortar, { once: true });
    }

    const textoPorItem = new Map<string, string>();
    let terminouNormal = false;

    const leitor = readline.createInterface({ input: filho.stdout, crlfDelay: Infinity });
    leitor.on("line", (linha) => {
      const aparada = linha.trim();
      if (!aparada) return;
      let ev: Record<string, unknown>;
      try {
        ev = JSON.parse(aparada) as Record<string, unknown>;
      } catch {
        return;
      }

      const tipo = ev.type;
      if (tipo === "thread.started" && typeof ev.thread_id === "string") {
        empurrar({ tipo: "sessao", id: ev.thread_id });
        return;
      }

      if (tipo === "item.started" || tipo === "item.updated" || tipo === "item.completed") {
        const item = ev.item as Record<string, unknown> | undefined;
        if (!item) return;
        const itemId = typeof item.id === "string" ? item.id : crypto.randomUUID();
        const itemTipo = item.type;

        if (itemTipo === "agent_message") {
          const texto = typeof item.text === "string" ? item.text : "";
          const anterior = textoPorItem.get(itemId) ?? "";
          if (texto.length > anterior.length) {
            empurrar({ tipo: "texto", acrescimo: texto.slice(anterior.length) });
            textoPorItem.set(itemId, texto);
          }
          if (tipo === "item.completed") {
            empurrar({ tipo: "texto.fim" });
          }
          return;
        }

        if (
          itemTipo === "mcp_tool_call" ||
          itemTipo === "file_change" ||
          itemTipo === "web_search" ||
          itemTipo === "command_execution"
        ) {
          const nome =
            typeof item.tool === "string"
              ? item.tool
              : typeof item.name === "string"
                ? item.name
                : String(itemTipo);
          if (tipo === "item.started") {
            empurrar({
              tipo: "passo",
              id: itemId,
              ferramenta: nome,
              entrada: item.arguments ?? item.input ?? item.query ?? {},
            });
          } else if (tipo === "item.completed") {
            const ok = item.status !== "failed" && !item.error;
            empurrar({
              tipo: "passo.fim",
              id: itemId,
              ok,
              resumo: typeof item.error === "string" ? item.error : undefined,
            });
          }
        }
        return;
      }

      if (tipo === "turn.completed") {
        terminouNormal = true;
        const usage = ev.usage as Record<string, number> | undefined;
        if (usage) {
          const cache = usage.cached_input_tokens ?? 0;
          const entrada = Math.max(0, (usage.input_tokens ?? 0) - cache);
          const saida = usage.output_tokens ?? 0;
          const custoUsd = custoDaChamada("openai", modelo ?? "", {
            entrada, saida, cacheLeitura: cache, cacheEscrita: 0, custoUsd: usage.cost_usd ?? 0,
          });
          empurrar({
            tipo: "uso",
            uso: { entrada, saida, cache, custoUsd },
          });
        }
        return;
      }

      if (tipo === "turn.failed" || tipo === "error") {
        terminouNormal = true;
        const erroObj = ev.error as { message?: string } | string | undefined;
        const msg =
          typeof erroObj === "string"
            ? erroObj
            : typeof erroObj?.message === "string"
              ? erroObj.message
              : typeof ev.message === "string"
                ? ev.message
                : "Falha ao executar o Codex.";
        empurrar({ tipo: "erro", texto: msg, codigo: classificarErroCodex(msg) });
      }
    });

    filho.on("error", (erro) => {
      empurrar({ tipo: "erro", texto: erro.message, codigo: "outro" });
      empurrar(null);
    });

    filho.on("close", (code) => {
      if (forcar) clearTimeout(forcar);
      leitor.close();
      if (!terminouNormal && !p.sinal.aborted) {
        const msg = stderrTexto.trim() || `Codex encerrou com código ${code ?? "?"}.`;
        empurrar({ tipo: "erro", texto: msg, codigo: classificarErroCodex(msg) });
      }
      empurrar(null);
    });

    try {
      while (true) {
        if (fila.length === 0) {
          await new Promise<void>((resolve) => {
            acordar = resolve;
          });
        }
        const ev = fila.shift();
        if (ev === undefined) continue;
        if (ev === null) break;
        yield ev;
      }
    } finally {
      p.sinal.removeEventListener("abort", aoAbortar);
      // Quem ouvia foi embora no meio: o processo não tem mais para quem trabalhar.
      if (filho.exitCode === null && filho.signalCode === null) aoAbortar();
    }
  }
}

function classificarErroCodex(texto: string): "limite" | "login" | "rede" | "outro" {
  const m = texto.toLowerCase();
  if (/rate.limit|usage.limit|hit your limit|429/.test(m) || m.includes("quota")) return "limite";
  if (/log.?in|logged in|api.key|401|403/.test(m) || m.includes("auth") || m.includes("unauthorized")) return "login";
  if (m.includes("network") || m.includes("timeout") || m.includes("econn")) return "rede";
  return "outro";
}
