/**
 * Entre dois cliques a IA costuma soltar uma frase ("Menu aberto, agora escolho Negrito"). Em balão, a conversa
 * vira um diário de cliques; por isso ela aparece como legenda da tela, no cartão vivo do computador.
 * Pergunta, valor, link, lista e texto comprido são para a pessoa ler, e continuam virando mensagem.
 */
export function soNarra(texto: string): boolean {
  const t = texto.trim();
  return t.length <= 240 && !/\?|R\$|%|\d{3}|https?:|```|\n\s*\n|^\s*(?:[-*#|>]|\d+[.)])\s/m.test(t);
}

/** Ação que mexe na tela. O terminal tem cartão próprio, e o pedido de ajuda fala com a pessoa. */
export const mexeNaTela = (ferramenta: string): boolean => /(^|__)computador_(?!terminal|ajuda)/.test(ferramenta);
