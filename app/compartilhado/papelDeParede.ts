/**
 * O papel de parede do computador de cada bot é o rosto dele: a cor inteira e dois olhos.
 * De longe dá para saber de quem é o computador, sem ler nada.
 */

const LARGURA = 1920;
const ALTURA = 1200;

const CORES: Record<string, string> = {
  preto: "#0a0a0a",
  marrom: "#9d6a41",
  vermelho: "#fc284a",
  laranja: "#f56a1f",
  ambar: "#ed9a00",
  verde: "#03ca71",
  turquesa: "#02c1a0",
  azul: "#1e84ff",
  roxo: "#8f5af2",
  rosa: "#f93692",
  cinza: "#959595",
};

/** Mistura com preto: no escuro a cor continua sendo a do bot, sem acender o quarto. */
function escurecer(hex: string, quanto: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const canal = (desvio: number) => Math.round(((n >> desvio) & 255) * (1 - quanto));
  return `#${((canal(16) << 16) | (canal(8) << 8) | canal(0)).toString(16).padStart(6, "0")}`;
}

export function papelDeParede(cor: string, escuro: boolean): string {
  const base = cor.startsWith("#") ? cor : (CORES[cor] ?? CORES.preto);
  const preto = base === CORES.preto;
  const fundo = escuro ? (preto ? "#141414" : escurecer(base, 0.42)) : base;
  const olho = escuro ? "rgba(255,255,255,0.86)" : "#ffffff";
  const [l, a, vao, y] = [150, 330, 190, 380];
  const olhoEm = (x: number) => `<rect x="${x}" y="${y}" width="${l}" height="${a}" rx="${l / 2}" fill="${olho}"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${LARGURA}" height="${ALTURA}" viewBox="0 0 ${LARGURA} ${ALTURA}">` +
    `<rect width="${LARGURA}" height="${ALTURA}" fill="${fundo}"/>` +
    olhoEm(LARGURA / 2 - vao / 2 - l) +
    olhoEm(LARGURA / 2 + vao / 2) +
    `</svg>`
  );
}
