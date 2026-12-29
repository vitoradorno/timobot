import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import type { ChaveIa, ProvedorIa } from "../../../compartilhado/ia.ts";
import type { Bot, EstadoMotor, MotorId, UsoRodada } from "../../../compartilhado/tipos.ts";
import { apagarPasta } from "../../apagar.ts";
import type { ConfigServidor } from "../../config.ts";
import { agoraIso } from "../../dados/banco.ts";
import type { RepoBots } from "../../dados/bots.ts";
import type { RepoRodadas } from "../../dados/rodadas.ts";
import { chavePara } from "../../ia/acesso.ts";
import { buscarCompativel } from "../../ia/rede.ts";
import { chamarAnthropic } from "../../motores/api/anthropic.ts";
import { modeloPadraoDoProvedor } from "../../motores/api/modelos.ts";
import { chamarOpenAi } from "../../motores/api/openai.ts";
import { custoDaChamada, precoDoModelo } from "../../motores/api/precos.ts";
import type { RegistroMotores } from "../../motores/detectar.ts";
import type { Credencial } from "../../motores/tipos.ts";
import { maisBarato } from "../aprendizado.ts";
import { indiceDaIa, type Pausas } from "../reservas.ts";
import { type Revisora, SISTEMA } from "./juiz.ts";

export interface ServicosRevisora {
  config: ConfigServidor;
  repoBots: RepoBots;
  repoRodadas: RepoRodadas;
  motores: RegistroMotores;
  pausas?: Pausas;
  obterPorta: () => number;
}

export interface CandidatoRevisora {
  fabricante: string;
  motor: MotorId;
  modelo: string | null;
  nomeIa: string;
  fonte: "conta" | "chave";
  credencial: Credencial;
  chavePausa: string;
  viaApi: boolean;
}

function fabricanteDeProvedor(provedor: ProvedorIa, modelo: string | null): string {
  if (provedor === "anthropic") return "anthropic";
  if (provedor === "openai") return "openai";
  if (provedor === "gemini") return "google";
  if (provedor === "openrouter" && modelo) {
    const prefixo = modelo.split("/")[0]?.toLowerCase();
    if (prefixo === "anthropic") return "anthropic";
    if (prefixo === "openai") return "openai";
    if (prefixo === "google") return "google";
  }
  return provedor;
}

export function fabricanteDoBot(bot: Pick<Bot, "motor" | "modelo">, chaves: ChaveIa[]): string {
  if (bot.motor === "claude") return "anthropic";
  if (bot.motor === "codex") return "openai";
  if (bot.motor === "antigravity") return "google";
  if (bot.motor === "api") {
    const chave = chavePara("api", bot.modelo, chaves);
    if (chave) {
      const modelo = bot.modelo?.startsWith(`${chave.id}/`) ? bot.modelo.slice(chave.id.length + 1) : chave.modeloPadrao;
      return fabricanteDeProvedor(chave.provedor, modelo);
    }
    return "api";
  }
  return "simulado";
}

function nomeLegivel(motor: MotorId, modelo: string | null, catalogo: Array<{ id: string; nome: string }>): string {
  if (modelo) {
    const encontrado = catalogo.find((m) => m.id === modelo);
    if (encontrado?.nome) return encontrado.nome;
    if (motor === "claude" && modelo === "haiku") return "Claude Haiku";
    if (motor === "claude" && modelo === "sonnet") return "Claude Sonnet";
    return modelo;
  }
  if (motor === "claude") return "Claude";
  if (motor === "codex") return "Codex";
  if (motor === "antigravity") return "Antigravity";
  return "Segunda IA";
}

function limiteEsgotado(limites: EstadoMotor["limites"]): boolean {
  const agora = Date.now();
  return limites.some((l) => l.usado >= 0.95 && (!l.zeraEm || Date.parse(l.zeraEm) > agora));
}

/**
 * Escolhe o candidato de segunda IA: um modelo leve de outro fabricante quando houver um ligado
 * (quem revisa não é quem age), senão um leve do mesmo fabricante. O Antigravity é experimental e nunca entra
 * sozinho: só confere os bots que a própria pessoa pôs nele.
 */
export function escolherCandidato(
  bot: Pick<Bot, "motor" | "modelo">,
  servicos: Pick<ServicosRevisora, "config" | "motores" | "pausas">,
): CandidatoRevisora | null {
  return candidatosEmOrdem(bot, servicos)[0] ?? null;
}

function candidatosEmOrdem(
  bot: Pick<Bot, "motor" | "modelo">,
  servicos: Pick<ServicosRevisora, "config" | "motores" | "pausas">,
): CandidatoRevisora[] {
  const chaves = servicos.motores.chaves.repo.listar();
  const estados = servicos.motores.estadosAtuais();
  const fabricanteAtual = fabricanteDoBot(bot, chaves);
  const candidatos: CandidatoRevisora[] = [];

  // 1) Chaves de API ativas (rápidas e sem precisar abrir CLI).
  for (const chave of chaves) {
    if (chave.estado !== "ok") continue;
    const padrao = chave.modeloPadrao || modeloPadraoDoProvedor(chave.provedor);
    const modelo = maisBarato(chave.modelos, padrao);
    if (!modelo) continue;
    const acesso = servicos.motores.acessoPara("api", `${chave.id}/${modelo}`);
    if ("falta" in acesso || acesso.credencial.tipo !== "chave") continue;
    const chavePausa = indiceDaIa("api", acesso);
    if (servicos.pausas?.atual(chavePausa)) continue;
    candidatos.push({
      fabricante: fabricanteDeProvedor(chave.provedor, modelo),
      motor: "api",
      modelo,
      nomeIa: nomeLegivel("api", modelo, chave.modelos),
      fonte: "chave",
      credencial: acesso.credencial,
      chavePausa,
      viaApi: true,
    });
  }

  // 2) Motores CLI conectados. Nunca usa `simulado`.
  for (const id of ["claude", "codex", "antigravity"] as const) {
    if (id === "antigravity" && bot.motor !== "antigravity") continue;
    const estado = estados.find((e) => e.id === id);
    const motor = servicos.motores.obter(id);
    if (!motor || !estado?.conectado || limiteEsgotado(estado.limites)) continue;
    const provedorPreco: ProvedorIa = id === "claude" ? "anthropic" : id === "codex" ? "openai" : "gemini";
    const modelos = estado.modelos.map((m) => ({ id: m.id, preco: precoDoModelo(provedorPreco, m.id) }));
    const modelo = maisBarato(modelos, estado.modelos[0]?.id ?? null);
    const acesso = servicos.motores.acessoPara(id, modelo);
    if ("falta" in acesso) continue;
    const chavePausa = indiceDaIa(id, acesso);
    if (servicos.pausas?.atual(chavePausa)) continue;
    candidatos.push({
      fabricante: id === "claude" ? "anthropic" : id === "codex" ? "openai" : "google",
      motor: id,
      modelo: acesso.modelo,
      nomeIa: nomeLegivel(id, acesso.modelo, estado.modelos),
      fonte: acesso.fonte,
      credencial: acesso.credencial,
      chavePausa,
      viaApi: false,
    });
  }

  // Prefere outro fabricante; dentro do mesmo grupo, prefere chave de API direta por latência.
  const pontos = (c: CandidatoRevisora) => (c.fabricante !== fabricanteAtual ? 2 : 0) + (c.viaApi ? 1 : 0);
  return candidatos.sort((a, b) => pontos(b) - pontos(a));
}

/** Quantas IAs diferentes ela tenta antes de desistir: a primeira pode estar sem cota ou sem entrada. */
const TENTATIVAS = 2;

/** Cria uma Revisora ligada às IAs do espaço, contando no uso e nos limites dele. */
export function criarRevisoraParaBot(
  servicos: ServicosRevisora,
  bot: Pick<Bot, "id" | "motor" | "modelo">,
  conversaId: string,
  rodadaId?: string,
): Revisora | null {
  const candidatos = candidatosEmOrdem(bot, servicos).slice(0, TENTATIVAS);
  if (candidatos.length === 0) return null;
  // Conta para quem pediu a tarefa que está sendo conferida.
  const pessoaId = (rodadaId && servicos.repoRodadas.buscar(rodadaId)?.pessoaId) || null;

  const revisora: Revisora = {
    ia: candidatos[0]!.nomeIa,
    async consultar(mensagem, sinal) {
      while (candidatos.length > 0 && !sinal.aborted) {
        const candidato = candidatos[0]!;
        const texto = await perguntarA(servicos, candidato, { botId: bot.id, conversaId, pessoaId, mensagem, sinal });
        if (texto !== null) {
          revisora.ia = candidato.nomeIa;
          return texto;
        }
        candidatos.shift();
      }
      return "";
    },
  };
  return revisora;
}

/** Uma pergunta a uma IA. `null`: não respondeu, e vale tentar outra. */
async function perguntarA(
  servicos: ServicosRevisora,
  candidato: CandidatoRevisora,
  { botId, conversaId, pessoaId, mensagem, sinal }: { botId: string; conversaId: string; pessoaId: string | null; mensagem: string; sinal: AbortSignal },
): Promise<string | null> {
  const rodada = servicos.repoRodadas.criar({
    conversaId,
    botId,
    origem: "segunda_ia",
    estado: "rodando",
    motor: candidato.motor,
    modelo: candidato.modelo,
    fonte: candidato.fonte,
    pessoaId,
  });
  let texto = "";
  let uso: UsoRodada | null = null;
  let erro: string | null = null;

  try {
    if (candidato.credencial.tipo === "chave" && candidato.viaApi) {
      const c = candidato.credencial;
      const modelo = candidato.modelo ?? modeloPadraoDoProvedor(c.provedor);
      const chamar = c.provedor === "anthropic" ? chamarAnthropic : chamarOpenAi;
      for await (const evento of chamar({
        ...c,
        modelo,
        sistema: SISTEMA,
        sinal,
        esforco: null,
        ferramentas: [],
        semUsarFerramentas: true,
        mensagens: [{ papel: "usuario", conteudo: [{ tipo: "texto", texto: mensagem }] }],
        buscar: c.provedor === "compativel" ? buscarCompativel : undefined,
      })) {
        if (evento.tipo === "texto") texto += evento.acrescimo;
        else if (evento.tipo === "uso") {
          const u = evento.uso;
          uso = {
            entrada: u.entrada,
            saida: u.saida,
            cache: u.cacheLeitura + u.cacheEscrita,
            custoUsd: custoDaChamada(c.provedor, modelo, u),
          };
        }
      }
      return texto;
    }

    const motor = servicos.motores.obter(candidato.motor);
    if (!motor) throw new Error("Motor indisponível para revisão.");
    // Pasta vazia, sem histórico, sem conectores nem ferramentas.
    const pasta = mkdtempSync(join(servicos.config.pastaDados, "revisao-"));
    try {
      for await (const evento of motor.rodar({
        rodadaId: randomUUID(),
        botId,
        pasta,
        manterVivo: false,
        sessao: null,
        modelo: candidato.modelo,
        credencial: candidato.credencial,
        sistema: SISTEMA,
        mensagem,
        anexos: [],
        conectores: [],
        esforco: "low",
        sinal,
        mcpUrl: `http://127.0.0.1:${servicos.obterPorta()}${servicos.config.base}/mcp/sem-ferramentas`,
      })) {
        if (evento.tipo === "texto") texto += evento.acrescimo;
        else if (evento.tipo === "uso") uso = evento.uso;
        else if (evento.tipo === "limites") servicos.motores.atualizarLimites(candidato.motor, evento.limites);
        else if (evento.tipo === "passo") {
          erro = "A segunda IA tentou usar ferramenta.";
          return null;
        } else if (evento.tipo === "erro") {
          if (evento.codigo === "limite" || evento.codigo === "login") {
            servicos.pausas?.parar(candidato.chavePausa, evento, null);
          }
          erro = evento.texto;
          return null;
        }
      }
    } finally {
      apagarPasta(pasta);
    }
    return texto;
  } catch (e) {
    erro = e instanceof Error ? e.message : "Falha na consulta da segunda IA.";
    return null;
  } finally {
    servicos.repoRodadas.atualizar(rodada.id, {
      estado: sinal.aborted ? "interrompida" : erro ? "erro" : "concluida",
      uso,
      erro,
      terminadaEm: agoraIso(),
    });
  }
}
