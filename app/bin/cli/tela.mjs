// Como o `timobot` fala: frases curtas, um sinal por linha, cor só em terminal de verdade.
import { createInterface } from "node:readline";

const comCor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR && process.env.TERM !== "dumb";
const pintar = (codigo) => (texto) => (comCor ? `\x1b[${codigo}m${texto}\x1b[0m` : texto);

export const negrito = pintar("1");
export const apagado = pintar("2");
export const verde = pintar("32");
export const amarelo = pintar("33");
export const vermelho = pintar("31");

export const escrever = (texto = "") => console.log(texto);
export const titulo = (texto) => escrever(`\n${negrito(texto)}`);
export const certo = (texto) => escrever(`  ${verde("✓")} ${texto}`);
export const atencao = (texto) => escrever(`  ${amarelo("!")} ${texto}`);
export const erro = (texto) => escrever(`  ${vermelho("✗")} ${texto}`);
export const andando = (texto) => escrever(`  ${apagado("·")} ${texto}`);
export const nota = (texto) => escrever(`    ${apagado(texto)}`);

/** Um erro que já vem com a frase para a pessoa: sai sem rastro de pilha. */
export class Recado extends Error {}

export function tamanho(bytes) {
  if (bytes < 1024 ** 2) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1).replace(".", ",")} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1).replace(".", ",")} GB`;
}

export function quando(iso, agora = new Date()) {
  const data = new Date(iso);
  const hora = data.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const dias = Math.round((new Date(agora.toDateString()) - new Date(data.toDateString())) / 86_400_000);
  if (dias === 0) return `hoje, ${hora}`;
  if (dias === 1) return `ontem, ${hora}`;
  return `${data.toLocaleDateString("pt-BR")}, ${hora}`;
}

export const interativo = () => Boolean(process.stdin.isTTY);

export function perguntar(frase, { segredo = false } = {}) {
  return new Promise((ok, falha) => {
    if (!interativo()) return falha(new Recado("Este passo pede uma resposta. Rode o comando num terminal."));
    const leitor = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (segredo) {
      // O que é digitado não aparece na tela nem fica no histórico do terminal.
      leitor._writeToOutput = (texto) => {
        if (texto.includes(frase)) process.stdout.write(texto);
      };
    }
    leitor.question(`  ${frase} `, (resposta) => {
      leitor.close();
      if (segredo) process.stdout.write("\n");
      ok(resposta.trim());
    });
  });
}

/** Pergunta de sim ou não. Sem terminal, só `--sim` vale como sim. */
export async function confirmar(frase, opcoes) {
  if (opcoes.sim) return true;
  if (!interativo()) return false;
  return /^s(im)?$/i.test(await perguntar(`${frase} (s/N)`));
}
