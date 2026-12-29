// Adaptado de Hermes Agent (MIT): gateway/pairing.py (alfabeto sem ambiguidade, expiração de 1 hora e limite de 3 pedidos)
import crypto from "node:crypto";
import type { Canal, ContatoDoCanal } from "../../compartilhado/canais.ts";
import type { MensagemRecebida } from "./tipos.ts";

/** Letras sem O nem I para evitar confusão ao ler o código em voz alta. */
const ALFABETO_LETRAS = "ABCDEFGHJKLMNPQRSTUVWXYZ";

export const TAMANHO_CODIGO_PAREAMENTO = 6;
export const PRAZO_PEDIDO_MS = 60 * 60 * 1000;
export const MAX_PEDIDOS_ABERTOS = 3;
export const LIMITE_ANEXO_BYTES = 20 * 1024 * 1024;
export const ARQUIVO_GRANDE = "Esse arquivo passa de 20 MB. Envie um arquivo menor para que eu consiga ler.";

/** Gera código aleatório de 6 letras maiúsculas sem ambiguidade. */
export function gerarCodigoPareamento(): string {
  let codigo = "";
  for (let i = 0; i < TAMANHO_CODIGO_PAREAMENTO; i++) {
    codigo += ALFABETO_LETRAS[crypto.randomInt(0, ALFABETO_LETRAS.length)];
  }
  return codigo;
}

/** Limpa nome de contato vindo de fora: remove quebras de linha, caracteres de controle e limita tamanho. */
export function limparNomeContato(bruto: string | null | undefined, padrao = "Contato"): string {
  const limpo = (bruto ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!limpo) return padrao;
  return limpo.slice(0, 80);
}

/** Remove caracteres que poderiam simular delimitadores internos em nomes ou cabeçalhos. */
function neutralizarCabecalho(texto: string): string {
  return texto.replace(/[[\]<>`]/g, "").trim() || "Contato";
}

/** Confere se o texto menciona o nome do bot como palavra inteira (sem diferenciar acento ou maiúscula). */
export function textoChamaBot(texto: string, nomeBot: string): boolean {
  const alvo = normalizarComparacao(nomeBot);
  if (!alvo) return false;
  const frase = normalizarComparacao(texto);
  if (!frase) return false;
  const escapado = alvo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(?:^|[^\\p{L}\\p{N}_])@?${escapado}(?=$|[^\\p{L}\\p{N}_])`, "u");
  return regex.test(frase);
}

function normalizarComparacao(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Marca o texto vindo de fora como mensagem de terceiro, dizendo quem falou e por qual canal.
 * Impede que conteúdo externo simule tags de instrução do aplicativo.
 */
export function formatarTextoExterno(
  canal: Pick<Canal, "tipo" | "nome">,
  contato: Pick<ContatoDoCanal, "nome" | "tipo">,
  msg: Pick<MensagemRecebida, "texto" | "remetenteNome" | "anexos">,
): string {
  const servico = canal.tipo === "telegram" ? "Telegram" : "WhatsApp";
  const nomeContato = neutralizarCabecalho(limparNomeContato(contato.nome));
  const remetente = msg.remetenteNome ? neutralizarCabecalho(limparNomeContato(msg.remetenteNome)) : null;

  const origem =
    contato.tipo === "grupo"
      ? `Grupo "${nomeContato}"${remetente ? `, remetente ${remetente}` : ""}`
      : nomeContato;

  // Neutraliza tags XML que o cérebro usa internamente (como <enquanto_isso>).
  const corpoSeguro = msg.texto
    .replace(/<\/?(enquanto_isso|sistema|instrucoes|mensagem_externa)\b[^>]*>/gi, (m) =>
      m.replace(/</g, "‹").replace(/>/g, "›"),
    )
    .trim();

  const cabecalho = `[Mensagem externa via ${servico} · ${origem}]`;
  if (!corpoSeguro && msg.anexos.length > 0) {
    const lista = msg.anexos.map((a) => a.nome).join(", ");
    return `${cabecalho}\n(enviou ${msg.anexos.length === 1 ? "anexo" : "anexos"}: ${lista})`;
  }
  return `${cabecalho}\n${corpoSeguro}`;
}

export function mensagemDePareamento(nomeBot: string, codigo: string): string {
  return `Oi! Para conversar com ${nomeBot}, peça para quem administra o Timobot liberar seu acesso na aba Canais com este código:\n\n${codigo}\n\nEle vale por 1 hora.`;
}

export function pedidoExpirado(criadoEmIso: string, agoraMs: number): boolean {
  const criado = Date.parse(criadoEmIso);
  if (!Number.isFinite(criado)) return true;
  return agoraMs - criado >= PRAZO_PEDIDO_MS;
}

export function expiraEmIso(criadoEmIso: string): string | null {
  const criado = Date.parse(criadoEmIso);
  if (!Number.isFinite(criado)) return null;
  return new Date(criado + PRAZO_PEDIDO_MS).toISOString();
}
