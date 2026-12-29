// Adaptado de OpenMausBot (Apache 2.0): server/drivers/antigravity-native-login.ts
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { matarArvoreProcesso } from "./conexao.ts";
import { extrairLinkLoginAntigravity, validarEntradaLoginAntigravity } from "./protocolo.ts";
import { programa } from "../programa.ts";

const PRAZO_INICIO_LOGIN_MS = 30_000;
const PRAZO_VALIDADE_LOGIN_MS = 10 * 60_000;
const PRAZO_ENVIO_CODIGO_MS = 60_000;
const LIMITE_SAIDA_ANTES_LINK = 64 * 1024;

export type ResultadoEntradaAntigravity = { endereco: string } | { feito: true };

interface FluxoAtivo {
  filho: ChildProcessWithoutNullStreams;
  estado: string | null;
  enviado: boolean;
  saiu: Promise<number | null>;
  timerValidade: NodeJS.Timeout;
}

export interface OpcoesLoginAntigravity {
  comando: string;
  argumentosBase: readonly string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  prazoInicioMs?: number;
  prazoValidadeMs?: number;
  prazoEnvioMs?: number;
}

/**
 * Conduz o login oficial do Antigravity via `agy acp --login`.
 * Sem DISPLAY/WAYLAND_DISPLAY o programa imprime o link do Google na saída e espera o código na entrada.
 */
export class FluxoLoginAntigravity {
  private ativo: FluxoAtivo | null = null;

  async iniciar(opcoes: OpcoesLoginAntigravity): Promise<ResultadoEntradaAntigravity> {
    this.cancelar();

    const env: NodeJS.ProcessEnv = { ...opcoes.env };
    delete env.DISPLAY;
    delete env.WAYLAND_DISPLAY;

    const [comando, argumentos] = programa(opcoes.comando, [...opcoes.argumentosBase, "--login"], env);
    const filho = spawn(comando, argumentos, {
      cwd: opcoes.cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      detached: process.platform !== "win32",
      windowsHide: true,
    });
    filho.stdin.on("error", () => {});

    const saiu = new Promise<number | null>((resolve) => {
      filho.once("close", (codigo) => resolve(codigo));
      filho.once("error", () => resolve(null));
    });

    const prazoInicioMs = opcoes.prazoInicioMs ?? PRAZO_INICIO_LOGIN_MS;
    const prazoValidadeMs = opcoes.prazoValidadeMs ?? PRAZO_VALIDADE_LOGIN_MS;

    let acumulado = "";
    let resolvido = false;

    const promessaLink = new Promise<{ endereco: string; estado: string | null }>((resolve, reject) => {
      const aoDado = (chunk: Buffer) => {
        if (resolvido) return;
        acumulado += chunk.toString("utf8");
        try {
          const link = extrairLinkLoginAntigravity(acumulado);
          if (link) {
            resolvido = true;
            acumulado = "";
            resolve(link);
            return;
          }
          if (acumulado.length > LIMITE_SAIDA_ANTES_LINK) {
            resolvido = true;
            acumulado = "";
            reject(new Error("O Antigravity não mostrou o link de login. Tente iniciar novamente."));
          }
        } catch (erro) {
          resolvido = true;
          acumulado = "";
          reject(erro instanceof Error ? erro : new Error(String(erro)));
        }
      };

      filho.stdout.on("data", aoDado);
      filho.stderr.on("data", aoDado);
    });
    promessaLink.catch(() => {});

    let timerInicio: NodeJS.Timeout | null = null;
    try {
      const resultado = await Promise.race([
        promessaLink.then((link) => ({ tipo: "link" as const, link })),
        saiu.then((codigo) => ({ tipo: "saiu" as const, codigo })),
        new Promise<never>((_resolve, reject) => {
          timerInicio = setTimeout(() => {
            reject(new Error("O Antigravity demorou demais para gerar o link de login. Tente de novo."));
          }, prazoInicioMs);
          timerInicio.unref?.();
        }),
      ]);

      if (timerInicio) clearTimeout(timerInicio);

      if (resultado.tipo === "saiu") {
        if (resultado.codigo === 0) return { feito: true };
        throw new Error("Não foi possível iniciar o login do Antigravity. Verifique se a CLI funciona neste computador.");
      }

      const timerValidade = setTimeout(() => {
        if (this.ativo?.filho === filho && !this.ativo.enviado) {
          this.cancelar();
        }
      }, prazoValidadeMs);
      timerValidade.unref?.();

      const fluxo: FluxoAtivo = {
        filho,
        estado: resultado.link.estado,
        enviado: false,
        saiu,
        timerValidade,
      };
      this.ativo = fluxo;
      void saiu.then(() => {
        clearTimeout(fluxo.timerValidade);
        if (this.ativo === fluxo) this.ativo = null;
      });

      return { endereco: resultado.link.endereco };
    } catch (erro) {
      if (timerInicio) clearTimeout(timerInicio);
      matarArvoreProcesso(filho, "SIGTERM");
      throw erro;
    }
  }

  /** Entrega o código ou endereço de retorno do Google ao processo de login aberto. */
  async concluir(codigoOuUrl: string, prazoEnvioMs = PRAZO_ENVIO_CODIGO_MS): Promise<void> {
    const fluxo = this.ativo;
    if (!fluxo) {
      throw new Error("Não há um login do Antigravity em andamento. Inicie o login novamente.");
    }
    if (fluxo.enviado) {
      throw new Error("O código de login já foi enviado. Aguarde a confirmação.");
    }

    const linha = validarEntradaLoginAntigravity(fluxo.estado, codigoOuUrl);
    fluxo.enviado = true;

    try {
      await new Promise<void>((resolve, reject) => {
        fluxo.filho.stdin.write(`${linha}\n`, (erro) => (erro ? reject(erro) : resolve()));
      });
    } catch {
      this.cancelar();
      throw new Error("O processo de login encerrou antes de receber o código. Inicie o login novamente.");
    }

    let timer: NodeJS.Timeout | null = null;
    try {
      const codigoSaida = await Promise.race([
        fluxo.saiu,
        new Promise<"prazo">((resolve) => {
          timer = setTimeout(() => resolve("prazo"), prazoEnvioMs);
          timer.unref?.();
        }),
      ]);
      if (codigoSaida === "prazo") {
        this.cancelar();
        throw new Error("A confirmação do login demorou demais. Tente entrar novamente.");
      }
      if (codigoSaida !== 0) {
        throw new Error("O login do Antigravity não foi concluído. Confira o código e tente novamente.");
      }
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  cancelar(): void {
    const fluxo = this.ativo;
    if (!fluxo) return;
    this.ativo = null;
    clearTimeout(fluxo.timerValidade);
    try {
      fluxo.filho.stdin.end();
    } catch {
      // Stdin já fechado.
    }
    matarArvoreProcesso(fluxo.filho, "SIGTERM");
  }
}
