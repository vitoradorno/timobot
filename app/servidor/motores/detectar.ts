import { buscarCompativel } from "../ia/rede.ts";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { RepoChaves } from "../dados/chaves.ts";
import { acessoPara, estadoDoEspaco, type EstadoComEntrada } from "../ia/acesso.ts";
import { Chaves } from "../ia/chaves.ts";
import { MotorApi } from "./api/motor.ts";
import type { Bot, Conector, EstadoMotor, MotorId } from "../../compartilhado/tipos.ts";
import { obterGerenciadorAplicativos } from "../aplicativos.ts";
import type { Barramento } from "../barramento.ts";
import type { ConfigServidor } from "../config.ts";
import type { RepoConhecimento } from "../dados/conhecimento.ts";
import type { ServidorMcp } from "../mcp.ts";
import { MotorAntigravity } from "./antigravity.ts";
import { MotorClaude } from "./claude.ts";
import { MotorCodex } from "./codex.ts";
import { MotorSimulado } from "./simulado.ts";
import type { Motor } from "./tipos.ts";

export class RegistroMotores {
  readonly claude: MotorClaude;
  readonly codex: MotorCodex;
  readonly antigravity: MotorAntigravity;
  readonly simulado: MotorSimulado;
  readonly api = new MotorApi({
    buscar: (entrada, opcoes) => {
      const url = new URL(entrada instanceof Request ? entrada.url : entrada);
      if (["https://api.anthropic.com", "https://api.openai.com", "https://openrouter.ai", "https://generativelanguage.googleapis.com"].includes(url.origin)) {
        return fetch(entrada, { ...opcoes, redirect: "error" });
      }
      return buscarCompativel(entrada, opcoes);
    },
  });
  readonly chaves: Chaves;
  private encerrado = false;
  private geracao = 0;
  private verificando?: Promise<EstadoComEntrada[]>;
  private estados: EstadoComEntrada[] = [];
  private limitesPorMotor = new Map<MotorId, EstadoMotor["limites"]>();

  constructor(
    private readonly config: ConfigServidor,
    mcp: ServidorMcp,
    _repoConhecimento: RepoConhecimento,
    private readonly barramento: Barramento,
    db: DatabaseSync,
  ) {
    this.chaves = new Chaves(new RepoChaves(db, config.caminhoChaveCofre));
    this.claude = new MotorClaude(mcp);
    this.codex = new MotorCodex();
    this.antigravity = new MotorAntigravity({ mcp });
    this.simulado = new MotorSimulado();
  }

  obter(id: MotorId): Motor | null {
    if (id === "claude") return this.claude;
    if (id === "codex") return this.codex;
    if (id === "api") return this.api;
    if (id === "antigravity" && this.config.contaDaMaquina) return this.antigravity;
    if (id === "simulado" && this.config.simuladoHabilitado) return this.simulado;
    return null;
  }

  acessoPara(id: MotorId, modelo: string | null) {
    return acessoPara(id, modelo, this.config, this.chaves.repo, this.estados.find((e) => e.id === id));
  }

  estadosAtuais(): EstadoComEntrada[] {
    return this.estados.map((e) => ({
      ...e,
      limites: this.limitesPorMotor.get(e.id) ?? e.limites,
    }));
  }

  atualizarLimites(id: MotorId, limites: EstadoMotor["limites"]): void {
    this.limitesPorMotor.set(id, limites);
    this.barramento.emitir({ tipo: "motores", motores: this.estadosAtuais() });
  }

  detectarTodos(): Promise<EstadoComEntrada[]> {
    this.verificando = this.detectarEspaco();
    return this.verificando;
  }

  primeiraDeteccao(): Promise<EstadoComEntrada[]> | undefined {
    return this.estados.length === 0 ? this.verificando : undefined;
  }

  private async detectarEspaco(): Promise<EstadoComEntrada[]> {
    const geracao = ++this.geracao;
    const listaMotores: Motor[] = [this.claude, this.codex, this.api];
    if (this.config.contaDaMaquina) listaMotores.push(this.antigravity);
    if (this.config.simuladoHabilitado) {
      listaMotores.push(this.simulado);
    }

    const resultados = await Promise.all(
      listaMotores.map(async (m) => {
        try {
          if (!this.config.contaDaMaquina && (m === this.claude || m === this.codex)) {
            const pasta = path.join(this.config.pastaDados, "ia", "detectar-" + m.id);
            return m === this.claude ? await this.claude.detectar(pasta) : await this.codex.detectar(pasta);
          }
          return await m.detectar();
        } catch {
          return {
            id: m.id,
            nome: m.id,
            instalado: false,
            conectado: false,
            versao: null,
            fonte: null,
            ajuda: "Não foi possível verificar este motor.",
            modelos: [],
            esforcos: [],
            limites: [],
          } satisfies EstadoMotor;
        }
      }),
    );

    if (this.encerrado || geracao !== this.geracao) return this.estadosAtuais();
    const chaves = this.chaves.repo.listar();
    const novos = resultados.map((e) => estadoDoEspaco(e, this.config.contaDaMaquina, chaves));
    for (const n of novos) {
      if (this.estados.find((e) => e.id === n.id)?.fonte !== n.fonte) this.limitesPorMotor.delete(n.id);
    }
    this.estados = novos;
    this.barramento.emitir({ tipo: "motores", motores: this.estadosAtuais() });
    return this.estadosAtuais();
  }

  listarConectores(): Conector[] {
    const contaDaMaquina = this.config.contaDaMaquina && this.estados.some((m) => m.id === "claude" && m.fonte === "conta");
    return obterGerenciadorAplicativos(this.config).listar({
      claudeConectores: this.claude.listarConectoresEmCache(),
      contaDaMaquina,
    });
  }

  /** Os do espaço valem para qualquer IA. Os da conta Claude, só para bots com Claude usando a assinatura. */
  aplicativosDoBot(bot: Bot): string[] {
    if (bot.conectores.length === 0) return [];
    return this.listarConectores()
      .filter((c) => c.estado === "conectado" && bot.conectores.includes(c.id))
      .filter((c) => c.origem === "mcp" || bot.motor === "claude")
      .map((c) => c.nome);
  }

  encerrar(): void {
    this.encerrado = true;
    this.claude.encerrar();
    this.antigravity.encerrar();
  }
}
