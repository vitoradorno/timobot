import { extrairCodigoMcp, montarUrlMcp } from "./endereco-mcp.ts";
import { aceitaRecados, aguardarPrompts } from "./acp/recados.ts";
import { Recados } from "./recados.ts";
// Adaptado de OpenMausBot (Apache 2.0): server/drivers/antigravity.ts e Rakazo (Apache 2.0): packages/adapters/src/runtime/acp/acp-runtime.ts
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import { promisify } from "node:util";
import type { Esforco, EstadoMotor } from "../../compartilhado/tipos.ts";
import { FERRAMENTAS } from "../mcp/ferramentas/indice.ts";
import type { ServidorMcp } from "../mcp.ts";
import {
  ambienteLimpoAntigravity,
  argumentosAcpAntigravity,
  encontrarTokenAntigravity,
  sondarModelosSemCota,
  tratadoresOciososAcp,
} from "./acp/ambiente.ts";
import { abrirConexaoAcp, type ConexaoAcp, ErroRpcAcp } from "./acp/conexao.ts";
import { FluxoLoginAntigravity, type ResultadoEntradaAntigravity } from "./acp/login.ts";
import {
  decidirPermissaoAcp,
  garantirAgenteIsolado,
  mensagemErroViolacaoAcp,
  type ViolacaoAcp,
} from "./acp/permissoes.ts";
import {
  classificarErroAntigravity,
  extrairEsforcosDaSessao,
  extrairModelosDaSessao,
  extrairUsoAcp,
} from "./acp/protocolo.ts";
import {
  abrirOuRetomarSessaoAcp,
  aplicarControlesSessaoAcp,
  criarTradutorAcp,
  inicializarConexaoAcp,
  lerBlocosImagemAcp,
  mensagemParadaAnormalAcp,
} from "./acp/sessao.ts";
import type { EventoMotor, Motor, PedidoRodada } from "./tipos.ts";
import { programa } from "./programa.ts";

export { ambienteLimpoAntigravity } from "./acp/ambiente.ts";

const execFileAsync = promisify(execFile);

const OCIOSIDADE_MS = 10 * 60 * 1000;
const PRAZO_CANCELAMENTO_MS = 3_000;
const PRAZO_INICIALIZAR_MS = 60_000;
const PRAZO_SESSAO_MS = 60_000;

export interface OpcoesMotorAntigravity {
  mcp?: ServidorMcp;
  /** Lista fechada de ferramentas anunciadas pelo servidor MCP `timobot` (usada quando `mcp` não foi passado). */
  ferramentasTimobot?: readonly string[];
  comando?: string;
  /** Diretório de perfil ACP para isolar conta em testes ou perfis próprios. */
  pastaPerfil?: string;
  ociosidadeMs?: number;
  prazoCancelamentoMs?: number;
  prazoInicializarMs?: number;
}

interface ProcessoVivoAntigravity {
  botId: string;
  assinatura: string;
  codigoMcpProcesso: string | null;
  mcpUrlEfetiva: string;
  conexao: ConexaoAcp;
  inicializado: Record<string, unknown>;
  autenticado: boolean;
  sessaoId: string | null;
  sistemaSessao: string | null;
  configSessao: Record<string, unknown>;
  timerOciosidade: NodeJS.Timeout | null;
}

function registro(valor: unknown): Record<string, unknown> {
  return valor && typeof valor === "object" && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : {};
}

export class MotorAntigravity implements Motor {
  private readonly recados = new Recados();
  readonly orientar = this.recados.orientar;
  readonly id = "antigravity" as const;

  private readonly mcp?: ServidorMcp;
  private readonly ferramentasPadrao: ReadonlySet<string>;
  private readonly comando: string;
  private readonly pastaPerfil?: string;
  private readonly ociosidadeMs: number;
  private readonly prazoCancelamentoMs: number;
  private readonly prazoInicializarMs: number;
  private readonly vivos = new Map<string, ProcessoVivoAntigravity>();
  private readonly fluxoLogin = new FluxoLoginAntigravity();
  private modelosCache: EstadoMotor["modelos"] = [];
  private esforcosCache: Esforco[] = ["low", "medium", "high"];

  constructor(opcoes: OpcoesMotorAntigravity = {}) {
    this.mcp = opcoes.mcp;
    this.ferramentasPadrao = new Set(opcoes.ferramentasTimobot ?? FERRAMENTAS.map((f) => f.nome));
    this.comando = opcoes.comando ?? "agy";
    this.pastaPerfil = opcoes.pastaPerfil;
    this.ociosidadeMs = opcoes.ociosidadeMs ?? OCIOSIDADE_MS;
    this.prazoCancelamentoMs = opcoes.prazoCancelamentoMs ?? PRAZO_CANCELAMENTO_MS;
    this.prazoInicializarMs = opcoes.prazoInicializarMs ?? PRAZO_INICIALIZAR_MS;
  }

  async detectar(): Promise<EstadoMotor> {
    let versao: string | null = null;
    try {
      const { stdout } = await execFileAsync(...programa(this.comando, ["--version"]), {
        windowsHide: true,
        env: ambienteLimpoAntigravity(undefined, this.pastaPerfil),
        timeout: 5_000,
      });
      versao = stdout.trim().split(/\s+/)[0] || stdout.trim();
    } catch {
      return {
        id: "antigravity",
        nome: "Antigravity",
        instalado: false,
        conectado: false,
        versao: null,
        fonte: null,
        ajuda: "Instale a CLI 'agy' e entre na sua conta Antigravity.",
        modelos: [],
        esforcos: ["low", "medium", "high"],
        limites: [],
      };
    }

    const token = encontrarTokenAntigravity(this.pastaPerfil);
    if (!token) {
      return {
        id: "antigravity",
        nome: "Antigravity",
        instalado: true,
        conectado: false,
        versao,
        fonte: null,
        ajuda: "Entre com a sua conta do Google.",
        modelos: this.modelosCache,
        esforcos: this.esforcosCache,
        limites: [],
      };
    }

    let conectado = true;
    let ajuda: string | null = null;
    const sonda = await sondarModelosSemCota({
      comando: this.comando,
      pastaPerfil: this.pastaPerfil,
      appDataDir: token.appDataDir,
      esforcosPadrao: this.esforcosCache,
    });
    if (sonda.recusadoPorLogin) {
      conectado = false;
      ajuda = "Sua sessão do Antigravity venceu. Entre novamente na conta para continuar.";
    } else if (sonda.modelos.length > 0) {
      this.modelosCache = sonda.modelos;
      this.esforcosCache = sonda.esforcos;
    }

    return {
      id: "antigravity",
      nome: "Antigravity",
      instalado: true,
      conectado,
      versao,
      fonte: conectado ? "conta" : null,
      ajuda,
      modelos: this.modelosCache,
      esforcos: this.esforcosCache,
      limites: [],
    };
  }

  /** Inicia o login oficial do ACP (`agy acp --login`) e devolve o endereço para abrir no navegador. */
  async entrar(): Promise<ResultadoEntradaAntigravity> {
    const pastaTrabalho = this.pastaPerfil ?? os.tmpdir();
    if (this.pastaPerfil) {
      fs.mkdirSync(this.pastaPerfil, { recursive: true, mode: 0o700 });
    }
    const args: string[] = ["acp"];
    if (this.pastaPerfil) {
      args.push("--gemini-dir", this.pastaPerfil, "--app-data-dir", "antigravity-acp");
    }
    return this.fluxoLogin.iniciar({
      comando: this.comando,
      argumentosBase: args,
      cwd: pastaTrabalho,
      env: ambienteLimpoAntigravity(undefined, this.pastaPerfil),
    });
  }

  /** Envia o código ou URL final colado pela pessoa para concluir o login iniciado em `entrar()`. */
  async concluirEntrada(codigoOuUrl: string): Promise<void> {
    await this.fluxoLogin.concluir(codigoOuUrl);
  }

  cancelarEntrada(): void {
    this.fluxoLogin.cancelar();
  }

  async *rodar(p: PedidoRodada): AsyncIterable<EventoMotor> {
    if (p.sinal.aborted) return;

    const usandoChave = p.credencial?.tipo === "chave";
    if (p.credencial?.tipo === "chave" && p.credencial.provedor !== "gemini") {
      yield {
        tipo: "erro",
        texto: "O Antigravity aceita apenas conta própria ou chave de API do Google Gemini.",
        codigo: "login",
      };
      return;
    }

    fs.mkdirSync(p.pasta, { recursive: true });
    garantirAgenteIsolado(p.pasta);

    const manterVivo = Boolean(p.botId) && p.manterVivo !== false;
    const indice = JSON.stringify([p.botId, p.conversaId ?? p.botId, p.credencial?.tipo === "chave" ? p.credencial.id : null]);
    const existente = manterVivo && this.vivos.get(indice);
    if (existente && !existente.timerOciosidade && existente.conexao.ativa) {
      yield { tipo: "erro", codigo: "outro", texto: "Esta conversa ainda está ocupada. Tente de novo em instantes." };
      return;
    }
    const proc = this.obterOuCriarProcesso(p, manterVivo, indice);
    const ferramentasTimobot = this.ferramentasDaRodada(p);
    const idsAprovados = new Set<string>();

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
    const proximo = async (): Promise<EventoMotor | null> => {
      while (filaEventos.length === 0) {
        await new Promise<void>((resolve) => {
          acordar = resolve;
        });
      }
      return filaEventos.shift() ?? null;
    };

    let sessaoAtiva: string | null = null;
    let ignorandoReplay = false;
    let violacaoSeguranca: string | null = null;
    let rodadaEncerrada = false;
    let descartarProcesso = false;
    let timerCancelamento: NodeJS.Timeout | null = null;
    let promptEmCurso: Promise<unknown> | null = null;

    const cancelarAgora = () => {
      if (rodadaEncerrada || timerCancelamento) return;
      if (!sessaoAtiva) {
        descartarProcesso = true;
        this.matarProcesso(proc);
        if (this.vivos.get(indice) === proc) this.vivos.delete(indice);
        empurrar(null);
        return;
      }
      if (proc.conexao.ativa) proc.conexao.avisar("session/cancel", { sessionId: sessaoAtiva });
      timerCancelamento = setTimeout(() => {
        if (rodadaEncerrada) return;
        descartarProcesso = true;
        this.matarProcesso(proc);
        if (this.vivos.get(indice) === proc) this.vivos.delete(indice);
        empurrar(null);
      }, this.prazoCancelamentoMs);
      timerCancelamento.unref?.();
    };
    p.sinal.addEventListener("abort", cancelarAgora, { once: true });

    const tradutor = criarTradutorAcp({
      pastaBot: p.pasta,
      ferramentasTimobot,
      idsAprovados,
      emitir: (ev) => empurrar(ev),
      aoConfigAtualizada: (configOptions) => {
        proc.configSessao = { ...proc.configSessao, configOptions };
        this.atualizarCacheSessao(proc.configSessao);
      },
      aoAvisoSilencioso: (aviso) => {
        console.warn("[antigravity] acesso nativo silencioso dentro da pasta do bot", {
          botId: p.botId,
          rodadaId: p.rodadaId,
          tipo: aviso.tipo,
          id: aviso.id,
        });
      },
      aoViolacao: (violacao: ViolacaoAcp) => {
        if (violacaoSeguranca) return;
        console.warn("[antigravity] rodada interrompida por ferramenta fora do permitido", {
          botId: p.botId,
          rodadaId: p.rodadaId,
          categoria: violacao.categoria,
          tipo: violacao.tipo,
          ferramenta: violacao.ferramenta,
          id: violacao.id,
        });
        violacaoSeguranca = mensagemErroViolacaoAcp(violacao.categoria);
        descartarProcesso = true;
        if (sessaoAtiva && proc.conexao.ativa) proc.conexao.avisar("session/cancel", { sessionId: sessaoAtiva });
        proc.conexao.encerrarForcado();
      },
    });

    proc.conexao.definirTratadores({
      aoPedido: async (metodo, params) => {
        if (metodo === "session/request_permission") {
          if (!sessaoAtiva || params.sessionId !== sessaoAtiva || p.sinal.aborted || violacaoSeguranca) {
            return { outcome: { outcome: "cancelled" } };
          }
          const toolCallBruto = registro(params.toolCall);
          const toolCall = tradutor.mesclarComChamadaAnterior(toolCallBruto);
          const decisao = decidirPermissaoAcp({ ...params, toolCall }, p.pasta, ferramentasTimobot);
          const idChamada = typeof toolCall.toolCallId === "string" ? toolCall.toolCallId : "";
          if (decisao.permitida && idChamada) {
            idsAprovados.add(idChamada);
          }
          return decisao.resposta;
        }
        throw new ErroRpcAcp(metodo, -32601, `Método não suportado: ${metodo}`);
      },
      aoAviso: (metodo, params) => {
        if (metodo !== "session/update") return;
        if (ignorandoReplay || !sessaoAtiva || params.sessionId !== sessaoAtiva) return;
        const update = registro(params.update);
        if (registro(update._meta).isReplay === true) return;
        tradutor.processarAtualizacao(update);
      },
    });

    const executar = (async () => {
      try {
        await inicializarConexaoAcp(proc, p.credencial, this.prazoInicializarMs);
        if (p.sinal.aborted) return;

        const cap = registro(proc.inicializado.agentCapabilities);
        const aceitaSystemPrompt = registro(registro(registro(cap._meta).antigravity).systemPrompt).append === true;
        const aceitaImagem = registro(cap.promptCapabilities).image === true;
        const mcpServers = this.montarMcpServers(proc.mcpUrlEfetiva);

        const { sessaoId, sessaoNova } = await abrirOuRetomarSessaoAcp(
          proc,
          p,
          mcpServers,
          aceitaSystemPrompt,
          PRAZO_SESSAO_MS,
          (ativo) => {
            ignorandoReplay = ativo;
          },
        );
        sessaoAtiva = sessaoId;
        this.atualizarCacheSessao(proc.configSessao);
        empurrar({ tipo: "sessao", id: sessaoId });
        if (p.sinal.aborted) return;

        await aplicarControlesSessaoAcp(
          proc.conexao,
          proc,
          sessaoId,
          p.modelo,
          p.esforco,
          PRAZO_SESSAO_MS,
          (cfg) => this.atualizarCacheSessao(cfg),
        );
        if (p.sinal.aborted) return;

        const textoPrompt =
          !aceitaSystemPrompt && sessaoNova && p.sistema ? `${p.sistema}\n\n${p.mensagem}` : p.mensagem;
        const blocosPrompt: Array<Record<string, unknown>> = [{ type: "text", text: textoPrompt }];
        if (aceitaImagem && p.anexos.length > 0) blocosPrompt.push(...lerBlocosImagemAcp(p.anexos));

        // Prazo 0: ferramentas como pedido de licença podem aguardar a pessoa por horas.
        const pedidoPrompt = proc.conexao.pedir<Record<string, unknown>>(
          "session/prompt",
          { sessionId: sessaoId, prompt: blocosPrompt },
          0,
        );
        promptEmCurso = pedidoPrompt;
        const resultado = aceitaRecados(proc.inicializado.agentInfo)
          ? await aguardarPrompts(p, this.recados, pedidoPrompt, aceitaImagem,
            prompt => proc.conexao.pedir("session/prompt", { sessionId: sessaoId, prompt }, 0),
            id => empurrar({ tipo: "recado", id }))
          : await pedidoPrompt;
        promptEmCurso = null;

        tradutor.fecharBlocosAbertos();
        const usoFinal = extrairUsoAcp(resultado) ?? tradutor.obterUltimoUso();
        if (usoFinal) empurrar({ tipo: "uso", uso: usoFinal });

        if (violacaoSeguranca) {
          empurrar({ tipo: "erro", texto: violacaoSeguranca, codigo: "outro" });
          return;
        }
        const motivoParada = typeof resultado?.stopReason === "string" ? resultado.stopReason : "end_turn";
        if (motivoParada === "end_turn" || (motivoParada === "cancelled" && p.sinal.aborted)) return;
        empurrar({ tipo: "erro", texto: mensagemParadaAnormalAcp(motivoParada), codigo: "outro" });
      } catch (erro) {
        promptEmCurso = null;
        tradutor.fecharBlocosAbertos();
        if (violacaoSeguranca) {
          empurrar({ tipo: "erro", texto: violacaoSeguranca, codigo: "outro" });
          return;
        }
        if (p.sinal.aborted) return;
        if (!proc.conexao.ativa) descartarProcesso = true;
        const detalheStderr = proc.conexao.ultimosErros();
        const erroComContexto =
          !proc.conexao.ativa && detalheStderr && !(erro instanceof ErroRpcAcp)
            ? new Error(`${erro instanceof Error ? erro.message : String(erro)} ${detalheStderr}`)
            : erro;
        const classificado = classificarErroAntigravity(erroComContexto, usandoChave);
        empurrar({ tipo: "erro", texto: classificado.texto, codigo: classificado.codigo });
      } finally {
        rodadaEncerrada = true;
        empurrar(null);
      }
    })();

    try {
      for (let ev = await proximo(); ev !== null; ev = await proximo()) yield ev;
    } finally {
      if (!rodadaEncerrada && promptEmCurso) cancelarAgora();
      await executar.catch(() => {});
      if (timerCancelamento) clearTimeout(timerCancelamento);
      p.sinal.removeEventListener("abort", cancelarAgora);
      proc.conexao.definirTratadores(tratadoresOciososAcp());

      if (this.mcp && proc.codigoMcpProcesso) this.mcp.desvincularApelido(proc.codigoMcpProcesso);

      if (manterVivo && !descartarProcesso && proc.conexao.ativa) {
        proc.timerOciosidade = setTimeout(() => {
          this.matarProcesso(proc);
          if (this.vivos.get(indice) === proc) this.vivos.delete(indice);
        }, this.ociosidadeMs);
        proc.timerOciosidade.unref?.();
      } else {
        this.matarProcesso(proc);
        if (this.vivos.get(indice) === proc) this.vivos.delete(indice);
      }
    }
  }

  encerrar(): void {
    this.fluxoLogin.cancelar();
    for (const proc of this.vivos.values()) this.matarProcesso(proc);
    this.vivos.clear();
  }

  private obterOuCriarProcesso(p: PedidoRodada, manterVivo: boolean, indice: string): ProcessoVivoAntigravity {
    const codigoRodada = p.mcpUrl ? extrairCodigoMcp(p.mcpUrl) : "";
    const assinatura = crypto
      .createHash("sha256")
      .update(
        JSON.stringify({
          pasta: p.pasta,
          credencial:
            p.credencial?.tipo === "chave"
              ? { tipo: "chave", id: p.credencial.id, pasta: p.credencial.pasta, chave: p.credencial.chave }
              : { tipo: "conta", perfil: this.pastaPerfil ?? null },
          conectores: [...p.conectores].sort(),
          mcpUrlFixa: this.mcp ? null : p.mcpUrl,
        }),
      )
      .digest("hex");

    const existente = manterVivo ? this.vivos.get(indice) : undefined;
    if (existente && existente.conexao.ativa && existente.assinatura === assinatura) {
      if (existente.timerOciosidade) {
        clearTimeout(existente.timerOciosidade);
        existente.timerOciosidade = null;
      }
      if (this.mcp && existente.codigoMcpProcesso && codigoRodada) {
        this.mcp.vincularApelido(existente.codigoMcpProcesso, codigoRodada);
      }
      return existente;
    }

    if (existente) {
      this.matarProcesso(existente);
      this.vivos.delete(indice);
    }

    const usaApelido = Boolean(manterVivo && this.mcp && p.mcpUrl);
    const codigoProcesso = usaApelido ? `proc_${crypto.randomBytes(20).toString("hex")}` : null;
    if (usaApelido && this.mcp && codigoProcesso && codigoRodada) {
      this.mcp.vincularApelido(codigoProcesso, codigoRodada);
    }
    const mcpUrlEfetiva = usaApelido && codigoProcesso ? montarUrlMcp(p.mcpUrl, codigoProcesso) : p.mcpUrl;

    const token = p.credencial?.tipo === "chave" ? null : encontrarTokenAntigravity(this.pastaPerfil);
    const conexao = abrirConexaoAcp({
      comando: this.comando,
      argumentos: argumentosAcpAntigravity(p.credencial, this.pastaPerfil, token?.appDataDir),
      cwd: p.pasta,
      env: ambienteLimpoAntigravity(p.credencial, this.pastaPerfil),
      tratadores: tratadoresOciososAcp(),
      prazoPadraoMs: PRAZO_SESSAO_MS,
    });

    const proc: ProcessoVivoAntigravity = {
      botId: p.botId,
      assinatura,
      codigoMcpProcesso: codigoProcesso,
      mcpUrlEfetiva,
      conexao,
      inicializado: {},
      autenticado: false,
      sessaoId: null,
      sistemaSessao: null,
      configSessao: {},
      timerOciosidade: null,
    };
    if (manterVivo) this.vivos.set(indice, proc);
    return proc;
  }

  private ferramentasDaRodada(p: PedidoRodada): ReadonlySet<string> {
    if (p.ferramentas) {
      return new Set(p.ferramentas.listar().map((f) => f.nome));
    }
    if (this.mcp && p.mcpUrl) {
      const ctx = this.mcp.buscar(extrairCodigoMcp(p.mcpUrl));
      if (ctx) {
        return new Set(this.mcp.listar(ctx).map((f) => f.nome));
      }
    }
    return this.ferramentasPadrao;
  }

  /** Os aplicativos do espaço chegam pelas ferramentas do Timobot, com as mesmas permissões. */
  private montarMcpServers(mcpUrl: string): Array<Record<string, unknown>> {
    return mcpUrl ? [{ name: "timobot", type: "http", url: mcpUrl, headers: [] }] : [];
  }

  private atualizarCacheSessao(configSessao: Record<string, unknown>): void {
    const modelos = extrairModelosDaSessao(configSessao);
    if (modelos.length > 0) this.modelosCache = modelos;
    const esforcos = extrairEsforcosDaSessao(configSessao);
    if (esforcos.length > 0) this.esforcosCache = esforcos;
  }

  private matarProcesso(proc: ProcessoVivoAntigravity): void {
    if (proc.timerOciosidade) {
      clearTimeout(proc.timerOciosidade);
      proc.timerOciosidade = null;
    }
    if (this.mcp && proc.codigoMcpProcesso) this.mcp.desvincularApelido(proc.codigoMcpProcesso);
    proc.conexao.encerrarForcado();
  }
}
