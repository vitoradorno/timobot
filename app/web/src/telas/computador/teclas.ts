// `mudancaNoTexto` adaptada de Rakazo (Apache 2.0): infra/sandboxes/computer/mobile-keyboard.js

/** Teclas com nome, do jeito que o navegador chama, no código X11 que a tela remota entende. */
const COM_NOME: Record<string, number> = {
  Backspace: 0xff08,
  Tab: 0xff09,
  Enter: 0xff0d,
  Pause: 0xff13,
  ScrollLock: 0xff14,
  Escape: 0xff1b,
  Home: 0xff50,
  ArrowLeft: 0xff51,
  ArrowUp: 0xff52,
  ArrowRight: 0xff53,
  ArrowDown: 0xff54,
  PageUp: 0xff55,
  PageDown: 0xff56,
  End: 0xff57,
  PrintScreen: 0xff61,
  Insert: 0xff63,
  ContextMenu: 0xff67,
  Shift: 0xffe1,
  Control: 0xffe3,
  Alt: 0xffe9,
  Meta: 0xffeb,
  Delete: 0xffff,
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, 0xffbe + i])),
};

const NO_TERMINAL: Record<string, string> = {
  Escape: "\x1b",
  Tab: "\t",
  Enter: "\r",
  Backspace: "\x7f",
  ArrowUp: "\x1b[A",
  ArrowDown: "\x1b[B",
  ArrowRight: "\x1b[C",
  ArrowLeft: "\x1b[D",
};
export const teclaNoTerminal = (nome: string): string => NO_TERMINAL[nome] ?? "";

/** Tecla com nome ou letra em código X11: latim até ÿ é o próprio número; o resto do Unicode vem com uma marca na frente. */
export function keysymDe(tecla: string): number {
  if (tecla.length > 1 && COM_NOME[tecla]) return COM_NOME[tecla];
  const ponto = tecla.codePointAt(0) ?? 0x20;
  if (ponto === 0x0a || ponto === 0x0d) return COM_NOME.Enter;
  return (ponto >= 0x20 && ponto <= 0x7e) || (ponto >= 0xa0 && ponto <= 0xff) ? ponto : 0x01000000 | ponto;
}

/** Tecla que a tela remota sabe apertar; fora daqui ficam volume, brilho e outras que são desta máquina. */
export const temKeysym = (tecla: string) => tecla.length === 1 || tecla in COM_NOME;

/** Ctrl + letra como o terminal entende: Ctrl+C é 3. */
export function controleNoTerminal(letra: string): string {
  const codigo = letra.toUpperCase().charCodeAt(0);
  return codigo >= 0x40 && codigo <= 0x5f ? String.fromCharCode(codigo - 0x40) : letra;
}

const primeiraMetade = (c: number) => c >= 0xd800 && c <= 0xdbff;
const segundaMetade = (c: number) => c >= 0xdc00 && c <= 0xdfff;

/**
 * O teclado do celular corrige e completa palavras inteiras: compara o campo antes e depois e devolve quantas letras
 * apagar e o que escrever do outro lado. Um emoji conta como uma letra só.
 */
export function mudancaNoTexto(antes: string, depois: string, cursor = depois.length): { apagar: number; escrever: string } {
  let fim = 0;
  while (
    depois.length - fim > cursor &&
    fim < antes.length &&
    antes.charCodeAt(antes.length - fim - 1) === depois.charCodeAt(depois.length - fim - 1)
  ) {
    fim += 1;
  }
  if (fim > 0 && segundaMetade(depois.charCodeAt(depois.length - fim))) fim -= 1;
  const ateDepois = depois.length - fim;
  const ateAntes = antes.length - fim;
  let igual = 0;
  while (igual < Math.min(ateAntes, ateDepois) && antes.charCodeAt(igual) === depois.charCodeAt(igual)) igual += 1;
  if (
    igual > 0 &&
    primeiraMetade(antes.charCodeAt(igual - 1)) &&
    (segundaMetade(antes.charCodeAt(igual)) || segundaMetade(depois.charCodeAt(igual)))
  ) {
    igual -= 1;
  }
  return { apagar: Array.from(antes.slice(igual, ateAntes)).length, escrever: depois.slice(igual, ateDepois) };
}
