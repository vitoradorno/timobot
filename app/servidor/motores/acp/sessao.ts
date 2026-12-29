// Adaptado de OpenMausBot (Apache 2.0): server/drivers/acp/core.ts e server/drivers/antigravity.ts
import { ajustarEsforco } from "../esforco.ts";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Esforco, UsoRodada } from "../../../compartilhado/tipos.ts";
import type { Credencial, EventoMotor, PedidoRodada } from "../tipos.ts";
import type { ConexaoAcp } from "./conexao.ts";
import {
  nomeLimpoFerramentaAcp,
  verificarChamadaNativaAcp,
  type ViolacaoAcp,
} from "./permissoes.ts";
import {
  anunciado,
  ehSessaoInexistenteAcp,
  extrairModelosLegados,
  extrairOpcaoEsforco,
  extrairOpcaoModelo,
  extrairOpcaoModo,
  extrairUsoAcp,
  limparInicioTextoAntigravity,
} from "./protocolo.ts";

const PROTOCOLO_ACP = 1;
const LIMITE_IMAGEM_BYTES = 10 * 1024 * 1024;
const CAMPOS_CHAMADA = [
  "name",
  "title",
  "kind",
  "status",
  "rawInput",
  "rawOutput",
  "locations",
  "content",
  "_meta",
  "server",
  "serverName",
  "mcpServer",
  "tool",
  "toolName",
  "tool_name",
] as const;

const MIME_IMAGEM: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

function registro(valor: unknown): Record<string, unknown> {
  return valor && typeof valor === "object" && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : {};
}

function lerResumoSaida(update: Record<string, unknown>): string | undefined {
  if (typeof update.rawOutput === "string" && update.rawOutput.trim()) {
    return update.rawOutput.trim().slice(0, 140);
  }
  const rawObj = registro(update.rawOutput);
  if (typeof rawObj.text === "string" && rawObj.text.trim()) {
    return rawObj.text.trim().slice(0, 140);
  }
  if (Array.isArray(update.content)) {
    const partes: string[] = [];
    for (const bloco of update.content) {
      const obj = registro(bloco);
      const interno = registro(obj.content);
      if (typeof obj.text === "string") partes.push(obj.text);
      else if (typeof interno.text === "string") partes.push(interno.text);
    }
    const unido = partes.join(" ").trim();
    if (unido) return unido.slice(0, 140);
  }
  return undefined;
}

export function lerBlocosImagemAcp(
  anexos: string[],
): Array<{ type: "image"; mimeType: string; data: string }> {
  const blocos: Array<{ type: "image"; mimeType: string; data: string }> = [];
  for (const caminho of anexos) {
    const mime = MIME_IMAGEM[path.extname(caminho).toLowerCase()];
    if (!mime) continue;
    try {
      const info = fs.statSync(caminho);
      if (!info.isFile() || info.size <= 0 || info.size > LIMITE_IMAGEM_BYTES) continue;
      blocos.push({
        type: "image",
        mimeType: mime,
        data: fs.readFileSync(caminho).toString("base64"),
      });
    } catch {
      // Anexo ilegível não impede o envio do texto.
    }
  }
  return blocos;
}

export interface EstadoSessaoConfig {
  configSessao: Record<string, unknown>;
}

/** Garante modo seguro `default` e aplica modelo e esforço pelos controles anunciados pela sessão. */
export async function aplicarControlesSessaoAcp(
  conexao: ConexaoAcp,
  estado: EstadoSessaoConfig,
  sessaoId: string,
  modelo: string | null,
  esforco: Esforco | null,
  prazoMs: number,
  aoAtualizarConfig: (config: Record<string, unknown>) => void,
): Promise<void> {
  const modo = extrairOpcaoModo(estado.configSessao);
  if (modo && modo.valorAtual !== "default") {
    const res = await conexao.pedir<Record<string, unknown>>(
      "session/set_config_option",
      { sessionId: sessaoId, configId: modo.configId, value: "default" },
      prazoMs,
    );
    if (Array.isArray(res?.configOptions)) {
      estado.configSessao = { ...estado.configSessao, configOptions: res.configOptions };
    }
    const modoConfirmado = extrairOpcaoModo(estado.configSessao);
    if (modoConfirmado && modoConfirmado.valorAtual !== "default") {
      throw new Error("O Antigravity não confirmou o modo seguro de permissões.");
    }
  }

  if (modelo) {
    const opcaoModelo = extrairOpcaoModelo(estado.configSessao);
    if (opcaoModelo && opcaoModelo.valorAtual !== modelo) {
      const res = await conexao.pedir<Record<string, unknown>>(
        "session/set_config_option",
        { sessionId: sessaoId, configId: opcaoModelo.configId, value: modelo },
        prazoMs,
      );
      if (Array.isArray(res?.configOptions)) {
        estado.configSessao = { ...estado.configSessao, configOptions: res.configOptions };
        aoAtualizarConfig(estado.configSessao);
      }
    } else if (!opcaoModelo) {
      const legado = extrairModelosLegados(estado.configSessao);
      if (legado && legado.atual !== modelo) {
        await conexao.pedir("session/set_model", { sessionId: sessaoId, modelId: modelo }, prazoMs);
      }
    }
  }

  if (esforco) {
    const opcaoEsforco = extrairOpcaoEsforco(estado.configSessao);
    const nivel = ajustarEsforco(esforco, opcaoEsforco?.opcoes.map(o => o.id) ?? []);
    if (opcaoEsforco && nivel && opcaoEsforco.valorAtual !== nivel) {
      const res = await conexao.pedir<Record<string, unknown>>(
        "session/set_config_option",
        { sessionId: sessaoId, configId: opcaoEsforco.configId, value: nivel },
        prazoMs,
      );
      if (Array.isArray(res?.configOptions)) {
        estado.configSessao = { ...estado.configSessao, configOptions: res.configOptions };
      }
    }
  }
}

export interface TradutorAcp {
  processarAtualizacao(update: Record<string, unknown>): void;
  mesclarComChamadaAnterior(toolCall: Record<string, unknown>): Record<string, unknown>;
  fecharBlocosAbertos(): void;
  obterUltimoUso(): UsoRodada | null;
}

/** Traduz avisos `session/update` do ACP em eventos `EventoMotor` e vigia chamadas nativas silenciosas. */
export function criarTradutorAcp(opcoes: {
  pastaBot: string;
  ferramentasTimobot: ReadonlySet<string>;
  idsAprovados: ReadonlySet<string>;
  emitir: (ev: EventoMotor) => void;
  aoConfigAtualizada: (configOptions: unknown[]) => void;
  aoViolacao: (violacao: ViolacaoAcp) => void;
  aoAvisoSilencioso?: (aviso: { tipo: string; id: string }) => void;
}): TradutorAcp {
  let emTexto = false;
  let inicioBlocoTexto = true;
  let planoAberto = false;
  let ultimoUso: UsoRodada | null = null;
  const passosAbertos = new Set<string>();
  const passosFechados = new Set<string>();
  const chamadasVistas = new Map<string, Record<string, unknown>>();

  const registrarChamada = (
    update: Record<string, unknown>,
    nova: boolean,
  ): Record<string, unknown> => {
    const id = typeof update.toolCallId === "string" && update.toolCallId ? update.toolCallId : null;
    if (!id) return update;
    const base: Record<string, unknown> = nova
      ? { toolCallId: id }
      : { ...(chamadasVistas.get(id) ?? { toolCallId: id }) };
    for (const campo of CAMPOS_CHAMADA) {
      if (update[campo] !== undefined && update[campo] !== null) {
        base[campo] = update[campo];
      }
    }
    chamadasVistas.set(id, base);
    return base;
  };

  const fecharTexto = () => {
    if (emTexto) {
      emTexto = false;
      opcoes.emitir({ tipo: "texto.fim" });
    }
    inicioBlocoTexto = true;
  };

  const fecharPlano = (resumo?: string) => {
    if (!planoAberto) return;
    planoAberto = false;
    opcoes.emitir({ tipo: "passo.fim", id: "plano", ok: true, resumo });
  };

  return {
    obterUltimoUso: () => ultimoUso,
    mesclarComChamadaAnterior(toolCall: Record<string, unknown>) {
      const id = typeof toolCall.toolCallId === "string" && toolCall.toolCallId ? toolCall.toolCallId : null;
      const anterior = id ? chamadasVistas.get(id) : undefined;
      if (!anterior) return toolCall;
      const mesclada: Record<string, unknown> = { ...anterior };
      for (const campo of CAMPOS_CHAMADA) {
        if (toolCall[campo] !== undefined && toolCall[campo] !== null) {
          mesclada[campo] = toolCall[campo];
        }
      }
      return mesclada;
    },
    fecharBlocosAbertos() {
      fecharTexto();
      fecharPlano();
    },
    processarAtualizacao(update: Record<string, unknown>) {
      const tipo = update.sessionUpdate;
      if (tipo === "config_option_update") {
        if (Array.isArray(update.configOptions)) {
          opcoes.aoConfigAtualizada(update.configOptions);
        }
        return;
      }

      if (tipo === "usage_update") {
        const uso = extrairUsoAcp(update);
        if (uso) ultimoUso = uso;
        return;
      }

      if (tipo === "agent_thought_chunk") return;

      if (tipo === "agent_message_chunk") {
        const bloco = registro(update.content);
        const textoBruto =
          typeof update.content === "string"
            ? update.content
            : bloco.type === "text" && typeof bloco.text === "string"
              ? bloco.text
              : "";
        if (!textoBruto) return;
        const texto = inicioBlocoTexto ? limparInicioTextoAntigravity(textoBruto) : textoBruto;
        if (!texto) return;
        inicioBlocoTexto = false;
        emTexto = true;
        opcoes.emitir({ tipo: "texto", acrescimo: texto });
        return;
      }

      if (tipo === "plan") {
        fecharTexto();
        const entradas = Array.isArray(update.entries) ? update.entries : [];
        const etapas = entradas
          .map((e) => registro(e))
          .filter((e) => typeof e.content === "string")
          .map((e) => ({
            texto: String(e.content),
            estado: typeof e.status === "string" ? e.status : "pending",
          }));
        if (!planoAberto && etapas.length > 0) {
          planoAberto = true;
          opcoes.emitir({ tipo: "passo", id: "plano", ferramenta: "plano", entrada: { etapas } });
        }
        if (planoAberto && etapas.length > 0 && etapas.every((e) => e.estado === "completed")) {
          fecharPlano(`${etapas.length} etapa(s) concluída(s)`);
        }
        return;
      }

      if (tipo === "tool_call" || tipo === "tool_call_update") {
        const chamada = registrarChamada(update, tipo === "tool_call");
        const verif = verificarChamadaNativaAcp(chamada, {
          pastaBot: opcoes.pastaBot,
          ferramentasTimobot: opcoes.ferramentasTimobot,
          idsAprovados: opcoes.idsAprovados,
        });
        if (verif.acao === "cortar" && verif.violacao) {
          opcoes.aoViolacao(verif.violacao);
          return;
        }
        if (verif.acao === "permitir_com_log" && verif.avisoLog) {
          opcoes.aoAvisoSilencioso?.(verif.avisoLog);
        }

        const id =
          typeof chamada.toolCallId === "string" && chamada.toolCallId
            ? chamada.toolCallId
            : crypto.randomUUID();
        const nome = nomeLimpoFerramentaAcp(chamada, opcoes.ferramentasTimobot);
        const estado = typeof chamada.status === "string" ? chamada.status : "";

        if ((tipo === "tool_call" || !passosAbertos.has(id)) && !passosFechados.has(id)) {
          fecharTexto();
          passosAbertos.add(id);
          opcoes.emitir({
            tipo: "passo",
            id,
            ferramenta: nome,
            entrada: chamada.rawInput ?? chamada.input ?? {},
          });
        }

        if (
          (estado === "completed" || estado === "failed" || estado === "cancelled") &&
          !passosFechados.has(id)
        ) {
          passosAbertos.delete(id);
          passosFechados.add(id);
          opcoes.emitir({
            tipo: "passo.fim",
            id,
            ok: estado === "completed",
            resumo: lerResumoSaida(chamada),
          });
        }
      }
    },
  };
}

export function mensagemParadaAnormalAcp(motivo: string): string {
  if (motivo === "refusal") return "O Antigravity recusou responder a este pedido.";
  if (motivo === "max_tokens") return "O Antigravity atingiu o limite de saída antes de terminar a resposta.";
  if (motivo === "max_turn_requests") return "O Antigravity atingiu o limite de passos desta rodada.";
  return "O Antigravity interrompeu a resposta antes de concluir.";
}

export interface EstadoInicializacaoAcp {
  conexao: ConexaoAcp;
  inicializado: Record<string, unknown>;
  autenticado: boolean;
  sessaoId: string | null;
  sistemaSessao: string | null;
  configSessao: Record<string, unknown>;
}

/** Executa `initialize` e, quando usa chave Gemini, `authenticate` uma única vez por processo. */
export async function inicializarConexaoAcp(
  proc: EstadoInicializacaoAcp,
  credencial: Credencial | undefined,
  prazoMs: number,
): Promise<void> {
  if (!proc.inicializado.protocolVersion) {
    const init = await proc.conexao.pedir<Record<string, unknown>>(
      "initialize",
      {
        protocolVersion: PROTOCOLO_ACP,
        clientInfo: { name: "timobot", version: "1.0.0" },
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      },
      prazoMs,
    );
    if (init.protocolVersion !== PROTOCOLO_ACP) {
      throw new Error(`Versão do protocolo ACP incompatível (${String(init.protocolVersion)}). Atualize o 'agy'.`);
    }
    proc.inicializado = init;
  }

  if (credencial?.tipo === "chave" && credencial.provedor === "gemini" && !proc.autenticado) {
    const metodos = Array.isArray(proc.inicializado.authMethods)
      ? (proc.inicializado.authMethods as Array<{ id?: unknown }>)
      : [];
    if (metodos.some((m) => m?.id === "gemini-api-key")) {
      await proc.conexao.pedir("authenticate", { methodId: "gemini-api-key" }, prazoMs);
    }
    proc.autenticado = true;
  }
}

/** Reutiliza, retoma (`session/resume` ou `session/load`) ou cria uma nova sessão ACP. */
export async function abrirOuRetomarSessaoAcp(
  proc: EstadoInicializacaoAcp,
  p: PedidoRodada,
  mcpServers: Array<Record<string, unknown>>,
  aceitaSystemPrompt: boolean,
  prazoMs: number,
  definirIgnorarReplay: (ativo: boolean) => void,
): Promise<{ sessaoId: string; sessaoNova: boolean }> {
  const podeReusar =
    proc.sessaoId !== null &&
    p.sessao === proc.sessaoId &&
    (!aceitaSystemPrompt || proc.sistemaSessao === p.sistema);
  if (podeReusar && proc.sessaoId) {
    return { sessaoId: proc.sessaoId, sessaoNova: false };
  }

  const cap = registro(proc.inicializado.agentCapabilities);
  const capSessao = registro(cap.sessionCapabilities ?? cap.session_capabilities);
  const podeResume = anunciado(capSessao.resume);
  const podeLoad = cap.loadSession === true || cap.load_session === true || anunciado(capSessao.load);
  const metaSessao = {
    _meta: {
      antigravity: {
        enabledTools: [],
        disabledTools: ["run_workflow"],
        eagerMcpServers: mcpServers.map((s) => String(s.name)),
        ...(aceitaSystemPrompt && p.sistema ? { systemPrompt: { append: p.sistema } } : {}),
      },
    },
  };

  if (p.sessao && (podeResume || podeLoad)) {
    try {
      const paramsRetomar = { sessionId: p.sessao, cwd: p.pasta, mcpServers, ...metaSessao };
      let retomada: Record<string, unknown>;
      if (podeResume) {
        retomada = await proc.conexao.pedir<Record<string, unknown>>("session/resume", paramsRetomar, prazoMs);
      } else {
        definirIgnorarReplay(true);
        try {
          retomada = await proc.conexao.pedir<Record<string, unknown>>("session/load", paramsRetomar, prazoMs);
        } finally {
          definirIgnorarReplay(false);
        }
      }
      proc.sessaoId = p.sessao;
      proc.sistemaSessao = p.sistema;
      proc.configSessao = retomada ?? {};
      return { sessaoId: p.sessao, sessaoNova: false };
    } catch (erro) {
      if (!ehSessaoInexistenteAcp(erro, p.sessao)) throw erro;
    }
  }

  const aberta = await proc.conexao.pedir<Record<string, unknown>>(
    "session/new",
    { cwd: p.pasta, mcpServers, ...metaSessao },
    prazoMs,
  );
  const idNovo = typeof aberta.sessionId === "string" ? aberta.sessionId.trim() : "";
  if (!idNovo) throw new Error("O Antigravity não devolveu um identificador de sessão.");
  proc.sessaoId = idNovo;
  proc.sistemaSessao = p.sistema;
  proc.configSessao = aberta;
  return { sessaoId: idNovo, sessaoNova: true };
}
