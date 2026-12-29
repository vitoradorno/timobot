import type { FerramentaDoMotor } from "../tipos.ts";
import type { MensagemConversa, ParteConteudo } from "./tipos.ts";

const CARACTERES_POR_TOKEN = 3.5;
const TOKENS_POR_IMAGEM = 1_000;
const LIMITE_ENCURTAMENTO_ANTIGO_CHARS = 240;
const PREFIXO_ENCURTAMENTO_CHARS = 160;

const AVISO_CORTE =
  "[Aviso de contexto: partes mais antigas desta conversa ou resultados grandes de ferramentas foram encurtados para caber na janela do modelo. Se precisar de algum detalhe anterior, consulte os arquivos ou peça de novo.]";

export function estimarTokensTexto(texto: string): number {
  if (!texto) return 0;
  return Math.ceil(texto.length / CARACTERES_POR_TOKEN);
}

function estimarTokensPartes(partes: ParteConteudo[]): number {
  let total = 0;
  for (const parte of partes) {
    if (parte.tipo === "texto") {
      total += estimarTokensTexto(parte.texto);
    } else {
      total += TOKENS_POR_IMAGEM;
    }
  }
  return total;
}

export function estimarTokensMensagem(msg: MensagemConversa): number {
  if (msg.papel === "usuario") {
    return 6 + estimarTokensPartes(msg.conteudo);
  }
  if (msg.papel === "assistente") {
    let total = 6 + estimarTokensTexto(msg.texto);
    for (const ch of msg.chamadas) {
      total += 16 + estimarTokensTexto(ch.nome) + estimarTokensTexto(JSON.stringify(ch.argumentos));
    }
    return total;
  }
  return 10 + estimarTokensTexto(msg.nome) + estimarTokensPartes(msg.conteudo);
}

export function estimarTokensFerramentas(ferramentas: FerramentaDoMotor[]): number {
  let total = 0;
  for (const f of ferramentas) {
    total += 20 + estimarTokensTexto(f.nome) + estimarTokensTexto(f.descricao) + estimarTokensTexto(JSON.stringify(f.esquema));
  }
  return total;
}

function clonarMensagem(msg: MensagemConversa): MensagemConversa {
  if (msg.papel === "usuario") {
    return {
      papel: "usuario",
      conteudo: msg.conteudo.map((p) => ({ ...p })),
    };
  }
  if (msg.papel === "assistente") {
    return {
      papel: "assistente",
      texto: msg.texto,
      chamadas: msg.chamadas.map((c) => ({ ...c, argumentos: { ...c.argumentos } })),
      ...(msg.bruto === undefined ? {} : { bruto: msg.bruto }),
    };
  }
  return {
    papel: "ferramenta",
    chamadaId: msg.chamadaId,
    nome: msg.nome,
    erro: msg.erro,
    conteudo: msg.conteudo.map((p) => ({ ...p })),
  };
}

/**
 * Agrupa mensagens em unidades atômicas para nunca separar um pedido de ferramenta
 * (mensagem do assistente com `chamadas`) das respostas (`ferramenta`) ligadas a ele.
 */
function agruparEmUnidades(mensagens: MensagemConversa[]): MensagemConversa[][] {
  const unidades: MensagemConversa[][] = [];
  let i = 0;

  while (i < mensagens.length) {
    const atual = mensagens[i];
    if (atual.papel === "assistente" && atual.chamadas.length > 0) {
      const ids = new Set(atual.chamadas.map((c) => c.id));
      const grupo: MensagemConversa[] = [atual];
      i += 1;
      while (i < mensagens.length && mensagens[i].papel === "ferramenta") {
        const res = mensagens[i];
        if (res.papel === "ferramenta" && (ids.has(res.chamadaId) || grupo.length <= ids.size)) {
          grupo.push(res);
          i += 1;
        } else {
          break;
        }
      }
      unidades.push(grupo);
    } else {
      unidades.push([atual]);
      i += 1;
    }
  }

  return unidades;
}

function tokensDasUnidades(unidades: MensagemConversa[][]): number {
  let total = 0;
  for (const u of unidades) {
    for (const m of u) {
      total += estimarTokensMensagem(m);
    }
  }
  return total;
}

function encurtarResultadoFerramenta(msg: Extract<MensagemConversa, { papel: "ferramenta" }>, limiteChars: number): boolean {
  const temImagem = msg.conteudo.some((p) => p.tipo === "imagem");
  const textoCompleto = msg.conteudo
    .map((p) => (p.tipo === "texto" ? p.texto : "[imagem]"))
    .join("\n");

  if (!temImagem && textoCompleto.length <= limiteChars) {
    return false;
  }

  const trecho = textoCompleto.slice(0, Math.max(40, Math.min(PREFIXO_ENCURTAMENTO_CHARS, limiteChars))).trim();
  const resumo = trecho
    ? `[Resultado antigo de ${msg.nome} encurtado para caber na conversa: ${trecho}...]`
    : `[Resultado antigo de ${msg.nome} removido para liberar espaço na conversa.]`;
  msg.conteudo = [{ tipo: "texto", texto: resumo }];
  return true;
}

export interface ResultadoAjusteContexto {
  sistema: string;
  mensagens: MensagemConversa[];
  cortado: boolean;
  tokensEstimados: number;
}

/**
 * Garante que sistema, ferramentas e mensagens caibam na janela do modelo:
 * 1. Encurta primeiro resultados velhos de ferramentas.
 * 2. Depois remove as falas mais antigas em unidades atômicas (sem separar chamada e resposta).
 * 3. Avisa o modelo quando houve corte.
 */
export function ajustarContexto(dados: {
  sistema: string;
  mensagens: MensagemConversa[];
  ferramentas: FerramentaDoMotor[];
  limiteTokens: number;
}): ResultadoAjusteContexto {
  const limite = Math.max(512, Math.floor(dados.limiteTokens));
  const reservaSaida = Math.min(8_192, Math.max(128, Math.floor(limite * 0.2)));
  const orcamentoEntrada = Math.max(256, limite - reservaSaida);

  const tokensSistemaBase = estimarTokensTexto(dados.sistema);
  const tokensFerramentas = estimarTokensFerramentas(dados.ferramentas);
  const tokensAviso = estimarTokensTexto(AVISO_CORTE) + 4;

  const clonadas = dados.mensagens.map(clonarMensagem);
  const unidades = agruparEmUnidades(clonadas);

  const totalAtual = (comAviso: boolean) =>
    tokensSistemaBase + (comAviso ? tokensAviso : 0) + tokensFerramentas + tokensDasUnidades(unidades);

  if (totalAtual(false) <= orcamentoEntrada) {
    return {
      sistema: dados.sistema,
      mensagens: unidades.flat(),
      cortado: false,
      tokensEstimados: totalAtual(false),
    };
  }

  let cortado = false;

  // Passo 1: encurtar resultados antigos de ferramentas, preservando a última unidade.
  for (let u = 0; u < unidades.length - 1; u++) {
    if (totalAtual(true) <= orcamentoEntrada) break;
    for (const msg of unidades[u]) {
      if (msg.papel === "ferramenta") {
        if (encurtarResultadoFerramenta(msg, LIMITE_ENCURTAMENTO_ANTIGO_CHARS)) {
          cortado = true;
        }
      }
    }
  }

  // Passo 2: descartar as unidades mais antigas, mantendo sempre a unidade mais recente
  // (e, quando possível, a fala de usuário logo antes da última rodada de ferramentas).
  while (totalAtual(true) > orcamentoEntrada && unidades.length > 1) {
    // Se restam apenas [usuario, grupo_ferramentas], prefere encurtar a ferramenta antes de perder o pedido do usuário.
    if (
      unidades.length === 2 &&
      unidades[0].length === 1 &&
      unidades[0][0].papel === "usuario" &&
      unidades[1][0].papel === "assistente"
    ) {
      break;
    }
    unidades.shift();
    cortado = true;
  }

  // Passo 3: se ainda apertar, encurta também resultados de ferramenta na última unidade.
  if (totalAtual(true) > orcamentoEntrada && unidades.length > 0) {
    const ultima = unidades[unidades.length - 1];
    for (const msg of ultima) {
      if (msg.papel === "ferramenta") {
        if (encurtarResultadoFerramenta(msg, 120)) {
          cortado = true;
        }
      }
    }
  }

  // Passo 4: último recurso se mesmo com 2 unidades continuar acima do limite.
  while (totalAtual(true) > orcamentoEntrada && unidades.length > 1) {
    unidades.shift();
    cortado = true;
  }

  // Garante que a primeira mensagem restante nunca seja uma resposta de ferramenta solta.
  while (unidades.length > 1 && unidades[0][0]?.papel === "ferramenta") {
    unidades.shift();
    cortado = true;
  }

  const sistemaFinal = cortado
    ? dados.sistema.trim()
      ? `${dados.sistema}\n\n${AVISO_CORTE}`
      : AVISO_CORTE
    : dados.sistema;

  return {
    sistema: sistemaFinal,
    mensagens: unidades.flat(),
    cortado,
    tokensEstimados: totalAtual(cortado),
  };
}
