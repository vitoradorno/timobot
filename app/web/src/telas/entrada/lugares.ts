import type { CorId, FormaId } from "@/avatar/formas";

export interface Lugar {
  /** centro, em px a partir da esquerda do palco */
  x: number;
  /** topo do corpo */
  y: number;
  tamanho: number;
  camada: number;
}

interface Marca {
  /** fração da largura */
  x: number;
  /** diâmetro em px numa janela de 1440, ou fração do palco no painel */
  tamanho: number;
  /** quanto do corpo fica abaixo da borda; negativo sobe a pessoa para a fila de trás */
  afunda: number;
  camada: number;
}

export interface FiguraDaTurma extends Marca {
  id: string;
  forma: FormaId;
  cor: CorId;
}

/** Quem espia nas telas de entrada, de ponta a ponta da janela. Timo é o do meio, na frente. */
export const TURMA: FiguraDaTurma[] = [
  { id: "t-flor", forma: "flor", cor: "ambar", x: 0.03, tamanho: 286, afunda: 0.38, camada: 2 },
  { id: "t-gota", forma: "gota", cor: "vermelho", x: 0.158, tamanho: 232, afunda: 0.2, camada: 4 },
  { id: "t-nuvem", forma: "nuvem", cor: "azul", x: 0.276, tamanho: 292, afunda: 0.44, camada: 1 },
  { id: "timo", forma: "bolinha", cor: "preto", x: 0.412, tamanho: 236, afunda: 0.26, camada: 5 },
  { id: "t-coracao", forma: "coracao", cor: "rosa", x: 0.526, tamanho: 178, afunda: 0.24, camada: 6 },
  { id: "t-favo", forma: "favo", cor: "verde", x: 0.638, tamanho: 280, afunda: 0.38, camada: 2 },
  { id: "t-palheta", forma: "palheta", cor: "roxo", x: 0.763, tamanho: 252, afunda: 0.2, camada: 4 },
  { id: "t-feijao", forma: "feijao", cor: "laranja", x: 0.89, tamanho: 226, afunda: 0.4, camada: 5 },
  { id: "t-estrela", forma: "estrela", cor: "turquesa", x: 0.985, tamanho: 300, afunda: 0.34, camada: 1 },
];

/** No celular cabem cinco, com o Timo no centro. */
const NO_CELULAR: Record<string, Marca> = {
  "t-gota": { x: 0.06, tamanho: 118, afunda: 0.24, camada: 3 },
  "t-nuvem": { x: 0.262, tamanho: 134, afunda: 0.42, camada: 1 },
  timo: { x: 0.5, tamanho: 114, afunda: 0.26, camada: 5 },
  "t-favo": { x: 0.735, tamanho: 136, afunda: 0.38, camada: 2 },
  "t-palheta": { x: 0.95, tamanho: 122, afunda: 0.22, camada: 4 },
};

/** Lugares do painel das boas-vindas, na ordem em que a turma chega. */
const NO_PAINEL: Marca[] = [
  { x: 0.5, tamanho: 0.36, afunda: 0.2, camada: 10 },
  { x: 0.235, tamanho: 0.285, afunda: 0.2, camada: 8 },
  { x: 0.765, tamanho: 0.3, afunda: 0.24, camada: 9 },
  { x: 0.055, tamanho: 0.27, afunda: 0.3, camada: 6 },
  { x: 0.945, tamanho: 0.275, afunda: 0.32, camada: 7 },
  { x: 0.375, tamanho: 0.25, afunda: -0.42, camada: 3 },
  { x: 0.635, tamanho: 0.255, afunda: -0.46, camada: 4 },
];
/** Com um só, ele ocupa a cena; com dois, dividem. */
const SOZINHO: Marca = { x: 0.5, tamanho: 0.5, afunda: 0.17, camada: 10 };
const EM_DUPLA: Marca[] = [
  { x: 0.35, tamanho: 0.4, afunda: 0.18, camada: 10 },
  { x: 0.7, tamanho: 0.35, afunda: 0.2, camada: 9 },
];

const assentar = (m: Marca, largura: number, altura: number, tamanho: number): Lugar => ({
  x: m.x * largura,
  y: altura - tamanho * (1 - m.afunda),
  tamanho,
  camada: m.camada,
});

export function lugarNaJanela(figura: FiguraDaTurma, largura: number, altura: number): Lugar | null {
  if (largura < 700) {
    const m = NO_CELULAR[figura.id];
    return m ? assentar(m, largura, altura, m.tamanho * Math.min(1.25, largura / 390)) : null;
  }
  // Em janela larga a turma cresce junto, para não abrir buraco entre um e outro.
  return assentar(figura, largura, altura, figura.tamanho * Math.min(1.5, Math.max(0.6, largura / 1440)));
}

/** `folga`: não há mais nada em cena, então a turma pode crescer. */
export function lugarNoPainel(posicao: number, total: number, largura: number, altura: number, folga: boolean): Lugar {
  const m =
    total === 1
      ? SOZINHO
      : total === 2
        ? EM_DUPLA[Math.min(posicao, EM_DUPLA.length - 1)]
        : NO_PAINEL[Math.min(posicao, NO_PAINEL.length - 1)];
  // Faixa baixa (celular): quem manda é a altura.
  const solta = folga && total > 1;
  const medida = Math.min(largura, altura * 1.25) * (solta ? 1.22 : 1);
  // Maiores, eles também se afastam: ninguém tapa o olho de ninguém.
  const x = solta && Math.abs(m.x - 0.5) < 0.35 ? 0.5 + (m.x - 0.5) * 1.17 : m.x;
  return assentar({ ...m, x }, largura, altura, m.tamanho * medida);
}
