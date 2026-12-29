// Adaptado de Rakazo (Apache 2.0): packages/adapters/src/runtime/acp/acp-connection.ts
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import readline from "node:readline";
import { programa } from "../programa.ts";

const LIMITE_STDERR = 4_000;
const METODO_NAO_ENCONTRADO = -32601;
const ERRO_INTERNO = -32603;

/** Erro JSON-RPC devolvido pelo agente ACP. */
export class ErroRpcAcp extends Error {
  readonly metodo: string;
  readonly codigo: number;
  readonly dados: unknown;

  constructor(metodo: string, codigo: number, mensagem: string, dados?: unknown) {
    super(mensagem);
    this.name = "ErroRpcAcp";
    this.metodo = metodo;
    this.codigo = codigo;
    this.dados = dados;
  }
}

interface MensagemRpc {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code?: unknown; message?: unknown; data?: unknown };
}

interface PedidoPendente {
  metodo: string;
  resolver: (valor: unknown) => void;
  rejeitar: (erro: Error) => void;
  timer: NodeJS.Timeout | null;
}

export interface TratadoresAcp {
  aoAviso?: (metodo: string, params: Record<string, unknown>) => void;
  aoPedido?: (metodo: string, params: Record<string, unknown>) => Promise<unknown>;
  aoStderr?: (linha: string) => void;
}

export interface OpcoesConexaoAcp {
  comando: string;
  argumentos: readonly string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  tratadores?: TratadoresAcp;
  prazoPadraoMs?: number;
}

function paraRegistro(valor: unknown): Record<string, unknown> {
  return valor && typeof valor === "object" && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : {};
}

export function matarArvoreProcesso(filho: ChildProcessWithoutNullStreams, sinal: NodeJS.Signals): void {
  if (filho.exitCode !== null || filho.signalCode !== null) return;
  const pid = filho.pid;
  if (pid && process.platform === "win32" && sinal !== "SIGINT") {
    // Lá o sinal só fecha o próprio programa, e os que ele abriu ficariam soltos.
    spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => filho.kill(sinal));
    return;
  }
  if (pid && process.platform !== "win32") {
    try {
      process.kill(-pid, sinal);
      return;
    } catch {
      // Se não for líder de grupo, tenta encerrar o processo diretamente.
    }
  }
  try {
    filho.kill(sinal);
  } catch {
    // Processo já encerrou.
  }
}

/**
 * Cliente ACP genérico sobre stdio (JSON-RPC 2.0, uma mensagem por linha).
 * Linhas estranhas na saída padrão são ignoradas sem derrubar a conexão.
 */
export class ConexaoAcp {
  readonly filho: ChildProcessWithoutNullStreams;
  readonly encerrou: Promise<Error>;

  private readonly prazoPadraoMs: number;
  private readonly pendentes = new Map<number, PedidoPendente>();
  private readonly leitorStdout: readline.Interface;
  private readonly leitorStderr: readline.Interface;
  private tratadores: TratadoresAcp;
  private proximoId = 1;
  private ultimoSinal = Date.now();
  private stderrAcumulado = "";
  private erroFinal: Error | null = null;
  private finalizarConexao!: (erro: Error) => void;

  constructor(opcoes: OpcoesConexaoAcp) {
    this.prazoPadraoMs = opcoes.prazoPadraoMs ?? 30_000;
    this.tratadores = opcoes.tratadores ?? {};

    const [comando, argumentos] = programa(opcoes.comando, opcoes.argumentos, opcoes.env);
    this.filho = spawn(comando, argumentos, {
      cwd: opcoes.cwd,
      env: opcoes.env,
      stdio: ["pipe", "pipe", "pipe"],
      detached: process.platform !== "win32",
      windowsHide: true,
    });

    this.encerrou = new Promise<Error>((resolve) => {
      this.finalizarConexao = (erro: Error) => {
        if (this.erroFinal) return;
        this.erroFinal = erro;
        for (const pendente of this.pendentes.values()) {
          if (pendente.timer) clearTimeout(pendente.timer);
          pendente.rejeitar(erro);
        }
        this.pendentes.clear();
        resolve(erro);
      };
    });

    // Impede exceção não tratada caso o outro lado morra durante uma escrita.
    const entradaFechada = (erro?: Error) => {
      setImmediate(() => {
        this.finalizarConexao(
          new Error(
            erro?.message
              ? `O processo ACP parou de ler a entrada (${erro.message}).`
              : "O processo ACP parou de ler a entrada.",
          ),
        );
      });
    };
    this.filho.stdin.on("error", entradaFechada);
    this.filho.stdin.once("close", () => entradaFechada());

    this.filho.once("error", (erro) => {
      this.finalizarConexao(erro);
    });

    this.filho.once("exit", (codigo, sinal) => {
      const detalhe = sinal ? `sinal ${sinal}` : `código ${codigo ?? "desconhecido"}`;
      this.finalizarConexao(new Error(`O processo ACP encerrou (${detalhe}).`));
    });

    this.leitorStderr = readline.createInterface({
      input: this.filho.stderr,
      crlfDelay: Infinity,
    });
    this.leitorStderr.on("line", (linha) => {
      this.stderrAcumulado = `${this.stderrAcumulado}${linha}\n`.slice(-LIMITE_STDERR);
      try {
        this.tratadores.aoStderr?.(linha);
      } catch {
        // Falha no observador de stderr não derruba a conexão.
      }
    });

    this.leitorStdout = readline.createInterface({
      input: this.filho.stdout,
      crlfDelay: Infinity,
    });
    this.leitorStdout.on("line", (linha) => {
      this.processarLinha(linha);
    });
    this.leitorStdout.once("close", () => {
      setImmediate(() => {
        this.finalizarConexao(new Error("O processo ACP fechou a saída."));
      });
    });
  }

  get ativa(): boolean {
    return this.erroFinal === null && this.filho.exitCode === null && this.filho.signalCode === null;
  }

  definirTratadores(tratadores: TratadoresAcp): void {
    this.tratadores = tratadores;
  }

  ultimoSinalEm(): number {
    return this.ultimoSinal;
  }

  ultimosErros(): string {
    return this.stderrAcumulado.trim();
  }

  /** Envia um pedido JSON-RPC com número e aguarda a resposta (prazoMs = 0 desativa o prazo). */
  pedir<T = Record<string, unknown>>(metodo: string, params: unknown, prazoMs?: number): Promise<T> {
    if (this.erroFinal) {
      return Promise.reject(this.erroFinal);
    }
    if (this.filho.stdin.destroyed || !this.filho.stdin.writable) {
      return Promise.reject(new Error("Não foi possível enviar o pedido porque a conexão ACP já fechou."));
    }

    const id = this.proximoId++;
    const limite = prazoMs === undefined ? this.prazoPadraoMs : prazoMs;

    return new Promise<T>((resolver, rejeitar) => {
      let timer: NodeJS.Timeout | null = null;
      if (limite > 0 && Number.isFinite(limite)) {
        timer = setTimeout(() => {
          const pendente = this.pendentes.get(id);
          if (!pendente) return;
          this.pendentes.delete(id);
          pendente.rejeitar(new Error(`O pedido ACP '${metodo}' excedeu o tempo limite.`));
        }, limite);
        timer.unref?.();
      }

      this.pendentes.set(id, {
        metodo,
        resolver: resolver as (valor: unknown) => void,
        rejeitar,
        timer,
      });

      const ok = this.escrever({ id, method: metodo, params }, (erroEscrita) => {
        const pendente = this.pendentes.get(id);
        if (!pendente) return;
        this.pendentes.delete(id);
        if (pendente.timer) clearTimeout(pendente.timer);
        pendente.rejeitar(
          new Error(`Falha ao escrever pedido ACP '${metodo}': ${erroEscrita.message}`),
        );
      });

      if (!ok) {
        const pendente = this.pendentes.get(id);
        if (pendente) {
          this.pendentes.delete(id);
          if (pendente.timer) clearTimeout(pendente.timer);
          pendente.rejeitar(new Error(`Falha ao enviar pedido ACP '${metodo}': entrada fechada.`));
        }
      }
    });
  }

  /** Envia uma notificação JSON-RPC sem esperar resposta. */
  avisar(metodo: string, params: unknown): boolean {
    return this.escrever({ method: metodo, params });
  }

  /** Fecha stdin, espera o processo sair sozinho e envia SIGTERM/SIGKILL se precisar. */
  async fechar(esperarMs = 1_500): Promise<void> {
    this.finalizarConexao(new Error("Conexão ACP fechada."));
    this.encerrarLeitores();
    try {
      this.filho.stdin.end();
    } catch {
      // Stdin já fechado.
    }

    if (this.filho.exitCode !== null || this.filho.signalCode !== null) return;

    const saiu = await this.esperarSaida(esperarMs);
    if (saiu) return;

    matarArvoreProcesso(this.filho, "SIGTERM");
    const saiuTerm = await this.esperarSaida(1_000);
    if (!saiuTerm) {
      matarArvoreProcesso(this.filho, "SIGKILL");
    }
  }

  /** Encerramento imediato e síncrono (para `encerrar()` e falhas de segurança). */
  encerrarForcado(): void {
    this.finalizarConexao(new Error("Conexão ACP encerrada."));
    this.encerrarLeitores();
    try {
      this.filho.stdin.end();
    } catch {
      // Ignora erro de fechamento.
    }
    matarArvoreProcesso(this.filho, "SIGTERM");
  }

  private encerrarLeitores(): void {
    try {
      this.leitorStdout.close();
    } catch {
      // Já fechado.
    }
    try {
      this.leitorStderr.close();
    } catch {
      // Já fechado.
    }
  }

  private esperarSaida(ms: number): Promise<boolean> {
    if (this.filho.exitCode !== null || this.filho.signalCode !== null) {
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      const aoSair = () => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(() => {
        this.filho.off("exit", aoSair);
        resolve(false);
      }, ms);
      timer.unref?.();
      this.filho.once("exit", aoSair);
    });
  }

  private escrever(mensagem: MensagemRpc, aoErro?: (erro: Error) => void): boolean {
    if (this.erroFinal || this.filho.stdin.destroyed || !this.filho.stdin.writable) {
      return false;
    }
    try {
      const texto = `${JSON.stringify({ jsonrpc: "2.0", ...mensagem })}\n`;
      this.filho.stdin.write(texto, (erro) => {
        if (erro) aoErro?.(erro);
      });
      return true;
    } catch (erro) {
      aoErro?.(erro instanceof Error ? erro : new Error(String(erro)));
      return false;
    }
  }

  private processarLinha(linha: string): void {
    const aparada = linha.trim();
    if (!aparada) return;
    let mensagem: MensagemRpc;
    try {
      const lido: unknown = JSON.parse(aparada);
      if (!lido || typeof lido !== "object" || Array.isArray(lido)) return;
      mensagem = lido as MensagemRpc;
    } catch {
      // Linhas de log soltas na saída padrão nunca derrubam a conexão.
      return;
    }

    this.ultimoSinal = Date.now();

    if (typeof mensagem.method === "string") {
      if (mensagem.id === undefined || mensagem.id === null) {
        try {
          this.tratadores.aoAviso?.(mensagem.method, paraRegistro(mensagem.params));
        } catch {
          // Aviso malformado não interrompe o restante da leitura.
        }
      } else {
        void this.responderPedidoDoAgente(mensagem.id, mensagem.method, paraRegistro(mensagem.params));
      }
      return;
    }

    if (typeof mensagem.id !== "number") return;
    const pendente = this.pendentes.get(mensagem.id);
    if (!pendente) return;
    this.pendentes.delete(mensagem.id);
    if (pendente.timer) clearTimeout(pendente.timer);

    if (mensagem.error) {
      const codigo = typeof mensagem.error.code === "number" ? mensagem.error.code : ERRO_INTERNO;
      const texto =
        typeof mensagem.error.message === "string" && mensagem.error.message.trim()
          ? mensagem.error.message
          : "Erro no protocolo ACP.";
      pendente.rejeitar(new ErroRpcAcp(pendente.metodo, codigo, texto, mensagem.error.data));
    } else {
      pendente.resolver(mensagem.result);
    }
  }

  private async responderPedidoDoAgente(
    id: number | string,
    metodo: string,
    params: Record<string, unknown>,
  ): Promise<void> {
    if (!this.tratadores.aoPedido) {
      this.escrever({
        id,
        error: { code: METODO_NAO_ENCONTRADO, message: `Método não suportado: ${metodo}` },
      });
      return;
    }
    try {
      const resultado = await this.tratadores.aoPedido(metodo, params);
      this.escrever({ id, result: resultado ?? null });
    } catch (erro) {
      const codigo = erro instanceof ErroRpcAcp ? erro.codigo : METODO_NAO_ENCONTRADO;
      const mensagem = erro instanceof Error ? erro.message : "Erro ao atender pedido do agente.";
      this.escrever({ id, error: { code: codigo, message: mensagem } });
    }
  }
}

export function abrirConexaoAcp(opcoes: OpcoesConexaoAcp): ConexaoAcp {
  return new ConexaoAcp(opcoes);
}
