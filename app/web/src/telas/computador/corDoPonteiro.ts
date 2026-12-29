import { corHexBot } from "@/estado/util";

const canais = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const emHex = (rgb: number[]) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

function brilho(hex: string): number {
  const [r, g, b] = canais(hex).map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contraste(a: string, b: string): number {
  const [claro, escuro] = [brilho(a), brilho(b)].sort((x, y) => y - x);
  return (claro + 0.05) / (escuro + 0.05);
}

const TINTA = "#101010";
/** O preto do personagem sumiria num fundo escuro: vira grafite, e o contorno claro faz o resto. */
const GRAFITE = "#3b3b3b";

/** Seta na cor do bot e etiqueta que dá para ler: letra escura nas cores claras, fundo um pouco mais fechado nas outras. */
export function corDoPonteiro(cor: string): { seta: string; etiqueta: string; letra: string } {
  const hex = corHexBot(cor);
  if (hex === corHexBot("preto")) return { seta: GRAFITE, etiqueta: GRAFITE, letra: "#ffffff" };
  if (contraste(hex, TINTA) >= 6.4) return { seta: hex, etiqueta: hex, letra: TINTA };
  let fundo = hex;
  for (let escuro = 0; contraste(fundo, "#ffffff") < 4.5 && escuro < 1; escuro += 0.02) {
    fundo = emHex(canais(hex).map((c) => c * (1 - escuro)));
  }
  return { seta: hex, etiqueta: fundo, letra: "#ffffff" };
}
