import { LARGURA_PADRAO_DA_CONVERSA } from "@/estado/computador";

/** Tela de todo computador de bot. */
export const REMOTA = { largura: 1280, altura: 800 };

export const ALTURA_DA_BARRA = 44;
/** Respiro entre o quadro e a borda da janela; na esquerda, é onde se pega para mudar a largura. */
export const RESPIRO = 12;

const MENOR_CONVERSA = 320;
const MENOR_COMPUTADOR = 520;

/** Quanto a conversa pode ocupar com o computador ao lado. `null`: não cabem os dois, o computador vai em tela cheia. */
export function larguraDaConversa(disponivel: number, pedida: number): number | null {
  const maior = disponivel - MENOR_COMPUTADOR;
  if (maior < MENOR_CONVERSA) return null;
  return Math.round(Math.min(maior, Math.max(MENOR_CONVERSA, pedida || LARGURA_PADRAO_DA_CONVERSA)));
}

/** Quanto mais apertada a barra, menos texto nos botões; no fim, eles vão para o menu. Nunca quebra em duas linhas. */
export type FolgaDaBarra = "larga" | "media" | "curta" | "minima";

export function folgaDaBarra(largura: number): FolgaDaBarra {
  if (largura >= 1000) return "larga";
  if (largura >= 700) return "media";
  if (largura >= 520) return "curta";
  return "minima";
}

export interface Caixa {
  largura: number;
  altura: number;
}

/** Encaixa a tela sem cortar e sem ampliar: ampliar borra, e 1 para 1 é o mais nítido que há. */
export function encaixar(espaco: Caixa, tela: Caixa = REMOTA): Caixa {
  const escala = Math.min(1, espaco.largura / tela.largura, espaco.altura / tela.altura);
  return { largura: Math.floor(tela.largura * escala), altura: Math.floor(tela.altura * escala) };
}

/** Quem acompanha a tela em pé precisa de lugar embaixo dela; com pouco, não aparece. */
export function tamanhoDoVigia(sobraEmbaixo: number): number {
  if (sobraEmbaixo < 150) return 0;
  return Math.round(Math.min(136, sobraEmbaixo * 0.62));
}
