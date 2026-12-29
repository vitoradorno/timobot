import { lugarNaJanela, TURMA } from "./lugares";

const FOLGA = 22;
/** Menos que isto à mostra é só um risco na borda. */
const TESTA = 36;

/**
 * Quanto a turma desce para não cobrir o formulário. `base` é onde ele termina, em px a partir do topo da janela.
 * Só conta quem está embaixo da coluna: quem está nos cantos não atrapalha.
 */
export function quantoAfundar(base: number, largura: number, altura: number, coluna: number): number {
  const lugares = TURMA.flatMap((f) => lugarNaJanela(f, largura, altura) ?? []);
  const embaixo = lugares.filter((l) => Math.abs(l.x - largura / 2) < coluna / 2 + l.tamanho * 0.42);
  const topo = Math.min(...embaixo.map((l) => l.y));
  const desce = Math.max(0, Math.ceil(base + FOLGA - topo));
  const some = altura - topo - desce < TESTA;
  return some ? Math.ceil(altura - Math.min(...lugares.map((l) => l.y))) + FOLGA : desce;
}
