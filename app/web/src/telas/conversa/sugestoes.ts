import type { Bot, Grupo } from "@comum/tipos";

/** Começos que qualquer bot sabe cumprir; o principal também monta o time. */
export function sugestoesPara(bot: Pick<Bot, "principal"> | null, grupo: Grupo | null): string[] {
  if (grupo) {
    return [
      "Cada um diga em uma frase no que pode ajudar.",
      "Quero planejar a semana. Dividam o trabalho entre vocês.",
      "Revisem juntos o texto que vou mandar.",
    ];
  }
  if (bot?.principal) {
    return [
      "Me ajude a organizar o que preciso fazer esta semana.",
      "Crie um bot para cuidar de um assunto meu.",
      "Todo dia útil às 8h, me mande um resumo do que importa.",
    ];
  }
  return [
    "O que você consegue fazer por mim?",
    "Resuma o arquivo que vou mandar.",
    "Toda segunda às 9h, faça um resumo para mim.",
  ];
}
