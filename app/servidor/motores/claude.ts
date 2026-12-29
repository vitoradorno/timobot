import { ouvirClaude } from "./claude-recados.ts";
import { extrairCodigoMcp, montarUrlMcp } from "./endereco-mcp.ts";
import { capacidadesClaude, esforcoAceito } from "./api/capacidades.ts";
import { Recados } from "./recados.ts";
import { ambienteDaChave, ambienteLimpoClaude, ambienteIsolado } from "../ia/ambiente.ts";
export { ambienteLimpoClaude } from "../ia/ambiente.ts";
import { type ChildProcessWithoutNullStreams, execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import readline from "node:readline";
import { promisify } from "node:util";
import type { Conector, EstadoMotor } from "../../compartilhado/tipos.ts";
import { lerListaDoClaude, prefixoDasFerramentas } from "../aplicativos.ts";
import type { ServidorMcp } from "../mcp.ts";
import { type EventoMotor, LIMITE_DA_FERRAMENTA_MS, type Motor, type PedidoRodada } from "./tipos.ts";
import { programa } from "./programa.ts";

const execFileAsync = promisify(execFile);

const OCIOSIDADE_MS = 10 * 60 * 1000;

/** Quanto o Claude Code tem para encerrar a vez depois de interrompido. Passou disso, o processo é fechado. */
const PRAZO_DA_INTERRUPCAO_MS = 3_000;

const MODELOS_CLAUDE = [
  { id: "haiku", nome: "Claude Haiku", descricao: "Rápido e econômico para tarefas do dia a dia." },
  { id: "sonnet", nome: "Claude Sonnet", descricao: "Equilíbrio entre qualidade e velocidade." },
  { id: "opus", nome: "Claude Opus", descricao: "Mais capaz para raciocínio complexo." },
];

interface ProcessoVivoClaude {
  assinatura: string;
  sessao: string | null;
  codigoMcpProcesso: string;
  filho: ChildProcessWithoutNullStreams;
  custoAcumulado: number;
  timerOciosidade: NodeJS.Timeout | null;
  morto: boolean;
  aoLinha: ((linha: string) => void) | null;
  aoFechar: ((codigo: number | null) => void) | null;
}

export class MotorClaude implements Motor {
  private readonly recados = new Recados();
  readonly orientar = this.recados.orientar;
  readonly id = "claude" as const;
  private readonly vivos = new Map<string, ProcessoVivoClaude>();
  private conectoresCache: Conector[] = [];
  private conectoresLidos = false;
  private lendoConectores: Promise<void> | null = null;

  constructor(private readonly mcp: Pick<ServidorMcp, "vincularApelido" | "desvincularApelido">) {}

  listarConectoresEmCache(): Conector[] {
    return this.conectoresCache;
  }

  /** Pergunta ao Claude Code quais aplicativos a conta tem. Leva uns cinco segundos; se falhar, vale a lista anterior. */
  atualizarConectores(): Promise<void> {
    this.lendoConectores ??= execFileAsync(...programa("claude", ["mcp", "list"]), {
      windowsHide: true,
      env: ambienteLimpoClaude(),
      timeout: 20_000,
    })
      .then(({ stdout }) => {
        this.conectoresCache = lerListaDoClaude(stdout);
        this.conectoresLidos = true;
      })
      .catch(() => {})
      .finally(() => {
        this.lendoConectores = null;
      });
    return this.lendoConectores;
  }

  async detectar(pastaIsolada?: string): Promise<EstadoMotor> {
    let versao: string | null = null;
    try {
      const { stdout } = await execFileAsync(...programa("claude", ["--version"]), {
        windowsHide: true,
        env: pastaIsolada ? ambienteIsolado(pastaIsolada) : ambienteLimpoClaude(),
        timeout: 5_000,
      });
      versao = stdout.trim().split(/\s+/)[0] || stdout.trim();
    } catch {
      return {
        id: "claude",
        nome: "Claude Code",
        instalado: false,
        conectado: false,
        versao: null,
        fonte: null,
        ajuda: "Instale o Claude Code CLI e faça login com 'claude login'.",
        modelos: MODELOS_CLAUDE,
        esforcos: ["low", "medium", "high", "max"],
        limites: [],
      };
    }

    let conectado = false;
    if (!pastaIsolada) try {
      const { stdout } = await execFileAsync(...programa("claude", ["auth", "status", "--json"]), {
        windowsHide: true,
        env: ambienteLimpoClaude(),
        timeout: 8_000,
      });
      const parsed = JSON.parse(stdout) as { loggedIn?: boolean; authMethod?: string };
      conectado = parsed.loggedIn === true && !/api.key/i.test(parsed.authMethod ?? "");
    } catch {
      conectado = false;
    }

    if (conectado) {
      void this.atualizarConectores();
    }

    return {
      id: "claude",
      nome: "Claude Code",
      instalado: true,
      conectado,
      versao,
      fonte: conectado ? "conta" : null,
      ajuda: conectado ? null : "Rode `claude auth login` no terminal desta máquina para entrar com a conta do Claude.",
      modelos: MODELOS_CLAUDE,
      esforcos: ["low", "medium", "high", "max"],
      limites: [],
    };
  }

  async *rodar(p: PedidoRodada): AsyncIterable<EventoMotor> {
    const manterVivo = Boolean(p.botId) && p.manterVivo !== false;
    const codigoRodada = extrairCodigoMcp(p.mcpUrl);
    const chave = p.credencial?.tipo === "chave" ? p.credencial : null;
    const indice = JSON.stringify([p.botId, p.conversaId ?? p.botId, chave?.id ?? "conta"]);
    const daConta = chave ? null : await this.escolherDaConta(p.conectores);
    if (p.sinal.aborted) return;

    const assinatura = crypto
      .createHash("sha256")
      .update(
        JSON.stringify({
          pasta: p.pasta,
          chave: chave?.chave,
          sistema: p.sistema,
          modelo: p.modelo,
          esforco: p.esforco,
          conectores: [...p.conectores].sort(),
          daConta,
        }),
      )
      .digest("hex");

    let proc: ProcessoVivoClaude;
    const existente = manterVivo ? this.vivos.get(indice) : undefined;

    if (existente?.aoLinha) {
      yield { tipo: "erro", codigo: "outro", texto: "Esta conversa ainda está ocupada. Tente de novo em instantes." };
      return;
    }
    if (existente && !existente.morto && existente.sessao === p.sessao && existente.assinatura === assinatura) {
      proc = existente;
      if (proc.timerOciosidade) {
        clearTimeout(proc.timerOciosidade);
        proc.timerOciosidade = null;
      }
      this.mcp.vincularApelido(proc.codigoMcpProcesso, codigoRodada);
    } else {
      if (existente) {
        this.matarProcesso(existente);
        this.vivos.delete(indice);
      }

      const codigoProcesso = manterVivo ? `proc_${crypto.randomBytes(20).toString("hex")}` : codigoRodada;
      if (manterVivo) {
        this.mcp.vincularApelido(codigoProcesso, codigoRodada);
      }
      const mcpUrlEfetiva = manterVivo ? montarUrlMcp(p.mcpUrl, codigoProcesso) : p.mcpUrl;
      proc = this.criarProcesso(p, daConta, assinatura, codigoProcesso, mcpUrlEfetiva);
      if (manterVivo) {
        this.vivos.set(indice, proc);
      }
    }

    const filaEventos: Array<EventoMotor | null> = [];
    let acordar: (() => void) | null = null;
    const empurrar = (ev: EventoMotor | null) => {
      filaEventos.push(ev);
      if (acordar) {
        const fn = acordar;
        acordar = null;
        fn();
      }
    };
    /** O próximo acontecimento da vez, ou `null` quando ela acaba. */
    const proximo = async (): Promise<EventoMotor | null> => {
      while (filaEventos.length === 0) {
        await new Promise<void>((resolve) => {
          acordar = resolve;
        });
      }
      return filaEventos.shift() ?? null;
    };

    let stderrTexto = "";
    const onStderr = (chunk: Buffer) => {
      stderrTexto = (stderrTexto + chunk.toString("utf8")).slice(-2000);
    };
    proc.filho.stderr.on("data", onStderr);

    let recebeuResultado = false;
    let dentroBlocoTexto = false;
    let houveDeltaNoBloco = false;
    let timerSigterm: NodeJS.Timeout | null = null;

    const interromper = () => {
      if (proc.morto || recebeuResultado || timerSigterm) return;
      try {
        const ctrl = JSON.stringify({
          type: "control_request",
          request_id: crypto.randomUUID(),
          request: { subtype: "interrupt" },
        });
        proc.filho.stdin.write(`${ctrl}\n`);
      } catch {
        // Ignora erro de escrita se processo já fechou.
      }
      timerSigterm = setTimeout(() => {
        if (!recebeuResultado && !proc.morto) {
          this.matarProcesso(proc);
          if (this.vivos.get(indice) === proc) {
            this.vivos.delete(indice);
          }
          empurrar(null);
        }
      }, PRAZO_DA_INTERRUPCAO_MS);
    };
    p.sinal.addEventListener("abort", interromper, { once: true });

    const controle = ouvirClaude(p, this.recados, proc.filho.stdin, empurrar, descartar => {
      recebeuResultado = true;
      if (descartar) this.matarProcesso(proc);
      empurrar(null);
    });
    proc.aoLinha = (linha: string) => {
      if (recebeuResultado) return;
      const aparada = linha.trim();
      if (!aparada) return;
      let obj: Record<string, unknown>;
      try {
        obj = JSON.parse(aparada) as Record<string, unknown>;
      } catch {
        return;
      }

      const tipo = obj.type;

      if (tipo === "system" && obj.subtype === "init") {
        if (typeof obj.session_id === "string" && obj.session_id) {
          proc.sessao = obj.session_id;
          empurrar({ tipo: "sessao", id: obj.session_id });
        }
        return;
      }

      if (tipo === "stream_event") {
        // Ignora texto de subagentes internos se houver parent_tool_use_id.
        if (obj.parent_tool_use_id) return;
        const event = obj.event as Record<string, unknown> | undefined;
        if (!event) return;
        if (event.type === "content_block_start") {
          const cb = event.content_block as Record<string, unknown> | undefined;
          if (cb?.type === "text") {
            dentroBlocoTexto = true;
            houveDeltaNoBloco = false;
          }
        } else if (event.type === "content_block_delta") {
          const delta = event.delta as Record<string, unknown> | undefined;
          if (delta?.type === "text_delta" && typeof delta.text === "string" && delta.text) {
            dentroBlocoTexto = true;
            houveDeltaNoBloco = true;
            empurrar({ tipo: "texto", acrescimo: delta.text });
          }
        } else if (event.type === "content_block_stop") {
          if (dentroBlocoTexto) {
            dentroBlocoTexto = false;
            empurrar({ tipo: "texto.fim" });
          }
        }
        return;
      }

      if (tipo === "assistant") {
        // A CLI também envia a mensagem de erro como se fosse uma resposta.
        if (obj.error) return;
        if (obj.parent_tool_use_id) return;
        const msg = obj.message as { content?: Array<Record<string, unknown>> } | undefined;
        const blocos = Array.isArray(msg?.content) ? msg.content : [];
        for (const bloco of blocos) {
          if (bloco.type === "text" && typeof bloco.text === "string" && bloco.text && !houveDeltaNoBloco) {
            empurrar({ tipo: "texto", acrescimo: bloco.text });
            empurrar({ tipo: "texto.fim" });
          } else if (bloco.type === "tool_use") {
            empurrar({
              tipo: "passo",
              id: typeof bloco.id === "string" ? bloco.id : crypto.randomUUID(),
              ferramenta: typeof bloco.name === "string" ? bloco.name : "ferramenta",
              entrada: bloco.input ?? {},
            });
          }
        }
        houveDeltaNoBloco = false;
        return;
      }

      if (tipo === "user") {
        controle.eco(obj.uuid);
        const msg = obj.message as { content?: Array<Record<string, unknown>> } | undefined;
        const blocos = Array.isArray(msg?.content) ? msg.content : [];
        for (const bloco of blocos) {
          if (bloco.type === "tool_result" && typeof bloco.tool_use_id === "string") {
            const resumo =
              typeof bloco.content === "string"
                ? bloco.content.slice(0, 140)
                : Array.isArray(bloco.content)
                  ? bloco.content
                      .map((c: unknown) =>
                        c && typeof c === "object" && typeof (c as Record<string, unknown>).text === "string"
                          ? String((c as Record<string, unknown>).text)
                          : "",
                      )
                      .join(" ")
                      .slice(0, 140)
                  : undefined;
            empurrar({
              tipo: "passo.fim",
              id: bloco.tool_use_id,
              ok: bloco.is_error !== true,
              resumo,
            });
          }
        }
        return;
      }

      if (tipo === "rate_limit_event") {
        const info = obj.rate_limit_info as Record<string, unknown> | undefined;
        const unified = info?.unifiedWindows as Record<string, unknown> | undefined;
        const fiveHour = unified?.five_hour as { utilization?: number; resetsAt?: number } | undefined;
        const limites: EstadoMotor["limites"] = [];
        if (fiveHour && typeof fiveHour.utilization === "number") {
          limites.push({
            nome: "Janela de 5 horas",
            usado: Math.max(0, Math.min(1, fiveHour.utilization)),
            zeraEm:
              typeof fiveHour.resetsAt === "number"
                ? new Date(fiveHour.resetsAt * 1000).toISOString()
                : null,
          });
        }
        if (limites.length > 0) {
          empurrar({ tipo: "limites", limites });
        }
        return;
      }

      if (tipo === "result") {
        if (typeof obj.session_id === "string" && obj.session_id) {
          proc.sessao = obj.session_id;
          empurrar({ tipo: "sessao", id: obj.session_id });
        }

        const totalCost = typeof obj.total_cost_usd === "number" ? obj.total_cost_usd : proc.custoAcumulado;
        const deltaCusto = Math.max(0, totalCost - proc.custoAcumulado);
        proc.custoAcumulado = Math.max(proc.custoAcumulado, totalCost);

        if (obj.is_error === true) {
          const textoErro = typeof obj.result === "string" && obj.result.trim() ? obj.result.trim() : "Erro ao rodar Claude Code.";
          const codigo = classificarErroClaude(textoErro);
          empurrar({ tipo: "erro", texto: textoErro, codigo });
        }

        controle.resultado(obj, deltaCusto);
      }
    };

    proc.aoFechar = (codigo) => {
      controle.limpar();
      if (!recebeuResultado && !p.sinal.aborted) {
        const detalhe = stderrTexto.trim() || `Processo do Claude Code encerrou (código ${codigo ?? "?"}).`;
        empurrar({ tipo: "erro", texto: detalhe, codigo: classificarErroClaude(detalhe) });
      }
      empurrar(null);
    };

    // Envia a mensagem do usuário no protocolo stream-json.
    const entrada = JSON.stringify({
      type: "user",
      message: {
        role: "user",
        content: [{ type: "text", text: p.mensagem }],
      },
    });
    try {
      proc.filho.stdin.write(`${entrada}\n`);
    } catch (erro) {
      empurrar({
        tipo: "erro",
        texto: erro instanceof Error ? erro.message : "Falha ao enviar mensagem ao Claude Code.",
        codigo: "outro",
      });
      empurrar(null);
    }

    try {
      for (let ev = await proximo(); ev !== null; ev = await proximo()) yield ev;
    } finally {
      controle.limpar();
      // Quem ouvia foi embora no meio da vez. O processo é o mesmo da próxima mensagem: sem esperar esta acabar,
      // o fim dela chegaria como se fosse a resposta da seguinte.
      if (manterVivo) {
        interromper();
        while (!recebeuResultado && !proc.morto) await proximo();
      }
      if (timerSigterm) clearTimeout(timerSigterm);
      p.sinal.removeEventListener("abort", interromper);
      proc.filho.stderr.off("data", onStderr);
      proc.aoLinha = null;
      proc.aoFechar = null;
      if (manterVivo) {
        this.mcp.desvincularApelido(proc.codigoMcpProcesso);
        if (!proc.morto) {
          proc.timerOciosidade = setTimeout(() => {
            this.matarProcesso(proc);
            if (this.vivos.get(indice) === proc) {
              this.vivos.delete(indice);
            }
          }, OCIOSIDADE_MS);
          proc.timerOciosidade.unref?.();
        } else if (this.vivos.get(indice) === proc) {
          this.vivos.delete(indice);
        }
      } else {
        this.matarProcesso(proc);
      }
    }
  }

  encerrar(): void {
    for (const proc of this.vivos.values()) {
      this.matarProcesso(proc);
    }
    this.vivos.clear();
  }

  /**
   * Os aplicativos da conta entram todos juntos ou não entram. Para o bot ficar só com os que a pessoa ligou nele,
   * os outros vão bloqueados por nome. `null` quer dizer nenhum: o Claude Code nem procura os da conta.
   */
  private async escolherDaConta(conectores: string[]): Promise<{ bloqueados: string[] } | null> {
    const pedidos = conectores.filter((id) => id.startsWith("claude:"));
    if (pedidos.length === 0) return null;
    if (!this.conectoresLidos) await this.atualizarConectores();
    if (!this.conectoresCache.some((c) => c.estado === "conectado" && pedidos.includes(c.id))) return null;
    return {
      bloqueados: this.conectoresCache
        .filter((c) => !pedidos.includes(c.id))
        .map((c) => `${prefixoDasFerramentas(c)}*`)
        .sort(),
    };
  }

  private criarProcesso(
    p: PedidoRodada,
    daConta: { bloqueados: string[] } | null,
    assinatura: string,
    codigoMcpProcesso: string,
    mcpUrl: string,
  ): ProcessoVivoClaude {
    // `alwaysLoad`: as ferramentas do Timobot vêm prontas no primeiro turno, mesmo quando as dos aplicativos ficam para busca.
    // `timeout`: sem ele o Claude Code desiste de uma ferramenta calada por cinco minutos.
    const mcpServers: Record<string, { type: "http"; url: string; alwaysLoad?: boolean; timeout?: number }> = {
      timobot: { type: "http", url: mcpUrl, alwaysLoad: true, timeout: LIMITE_DA_FERRAMENTA_MS },
    };

    const args: string[] = [
      "-p",
      "--output-format",
      "stream-json",
      "--input-format",
      "stream-json",
      "--verbose",
      "--include-partial-messages", "--replay-user-messages",
      "--restricted",
      "--tools",
      // Um aplicativo pode trazer centenas de ferramentas. Com ToolSearch o bot busca só as que precisa.
      `Read,Write,Edit,Glob,Grep,WebSearch,WebFetch${daConta ? ",ToolSearch" : ""}`,
      "--setting-sources",
      "",
    ];

    if (!daConta) {
      args.push("--strict-mcp-config");
    } else if (daConta.bloqueados.length > 0) {
      args.push("--disallowedTools", daConta.bloqueados.join(","));
    }

    args.push(
      "--mcp-config",
      JSON.stringify({ mcpServers }),
      "--permission-prompt-tool",
      "mcp__timobot__pedir_permissao",
      "--allowedTools",
      "mcp__timobot,Read,Glob,Grep,ToolSearch",
      "--system-prompt",
      p.sistema,
      "--system-prompt-snapshot",
      "off",
    );

    if (p.modelo) args.push("--model", p.modelo);
    const niveis = p.modelo?.startsWith("claude-") ? capacidadesClaude(p.modelo).esforcos
      : p.modelo === "opus" ? ["low", "medium", "high", "max"] : ["low", "medium", "high"];
    const nivel = esforcoAceito(p.esforco, niveis);
    if (nivel) args.push("--effort", nivel);
    args.push(...(p.sessao ? ["--resume", p.sessao] : ["--session-id", crypto.randomUUID()]));

    const [comando, argumentos] = programa("claude", args);
    const filho = spawn(comando, argumentos, {
      windowsHide: true,
      cwd: p.pasta,
      env: p.credencial?.tipo === "chave" ? ambienteDaChave("claude", p.credencial)
        : daConta ? { ...ambienteLimpoClaude(), ENABLE_TOOL_SEARCH: "true" } : ambienteLimpoClaude(),
      stdio: ["pipe", "pipe", "pipe"],
    });

    const leitor = readline.createInterface({ input: filho.stdout, crlfDelay: Infinity });
    const registro: ProcessoVivoClaude = {
      assinatura,
      sessao: p.sessao,
      codigoMcpProcesso,
      filho,
      custoAcumulado: 0,
      timerOciosidade: null,
      morto: false,
      aoLinha: null,
      aoFechar: null,
    };

    leitor.on("line", (linha) => registro.aoLinha?.(linha));

    // Escrever num processo que está saindo dá `error` no canal de entrada, depois do `write`. Sem ouvinte, o
    // servidor inteiro cai.
    filho.stdin.on("error", () => {
      if (registro.morto) return;
      this.matarProcesso(registro);
      registro.aoFechar?.(null);
    });

    filho.on("error", () => {
      registro.morto = true;
      registro.aoFechar?.(1);
    });

    filho.on("close", (code) => {
      registro.morto = true;
      if (registro.timerOciosidade) {
        clearTimeout(registro.timerOciosidade);
        registro.timerOciosidade = null;
      }
      leitor.close();
      registro.aoFechar?.(code);
    });

    return registro;
  }

  private matarProcesso(proc: ProcessoVivoClaude): void {
    if (proc.timerOciosidade) {
      clearTimeout(proc.timerOciosidade);
      proc.timerOciosidade = null;
    }
    this.mcp.desvincularApelido(proc.codigoMcpProcesso);
    if (proc.morto) return;
    proc.morto = true;
    try {
      proc.filho.stdin.end();
    } catch {
      // Ignora erro ao fechar stdin.
    }
    try {
      proc.filho.kill("SIGTERM");
    } catch {
      // Processo já encerrado.
    }
  }
}

function classificarErroClaude(texto: string): "limite" | "login" | "rede" | "outro" {
  const m = texto.toLowerCase();
  if (/rate.limit|usage limit|hit your limit|quota|credit balance|429/.test(m) || m.includes("usage_limit") || m.includes("overloaded")) return "limite";
  if (/log.?in|logged in|api.key|401|403/.test(m) || m.includes("auth") || m.includes("unauthorized")) return "login";
  if (/econn|network|timeout|fetch failed/.test(m)) return "rede";
  return "outro";
}
