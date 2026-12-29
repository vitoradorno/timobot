import type { Origem } from "@/estado/computador";

const CURVA = "cubic-bezier(0.2, 0.9, 0.25, 1)";
const CURVA_DE_VOLTA = "cubic-bezier(0.4, 0, 0.2, 1)";
const TEMPO_DE_IDA_MS = 340;
const TEMPO_DE_VOLTA_MS = 260;
const TEMPO_DO_LADO_MS = 230;
const CANTO = 14;
const CANTO_DO_CARTAO = 17;

export const menosMovimento = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Onde o quadro precisa estar para a tela dele cobrir o cartão: encolhido, e com só a tela aparecendo. */
function dentroDoCartao(quadro: DOMRect, tela: DOMRect, cartao: Origem, canto: number): Keyframe {
  const escala = Math.max(0.02, cartao.width / tela.width);
  const [dx, dy] = [tela.left - quadro.left, tela.top - quadro.top];
  const direita = Math.max(0, quadro.width - dx - tela.width);
  const embaixo = Math.max(0, quadro.height - dy - cartao.height / escala);
  return {
    transform: `translate(${cartao.left - quadro.left - dx * escala}px, ${cartao.top - quadro.top - dy * escala}px) scale(${escala})`,
    clipPath: `inset(${dy}px ${direita}px ${embaixo}px ${dx}px round ${canto / escala}px)`,
  };
}

interface Pecas {
  quadro: HTMLElement;
  /** onde a imagem do computador aparece dentro do quadro */
  tela: HTMLElement | null;
  sombra: HTMLElement;
  /** 0 na tela cheia, que encosta nas bordas */
  canto?: number;
}

/** Abre crescendo de dentro do cartão; sem cartão, entra pelo lado direito. */
export async function abrirDe({ quadro, tela, sombra, canto = CANTO }: Pecas, cartao: Origem | null): Promise<void> {
  if (menosMovimento()) return;
  const animacoes: Animation[] = [];
  if (cartao && tela && cartao.width > 0) {
    const inicio = dentroDoCartao(quadro.getBoundingClientRect(), tela.getBoundingClientRect(), cartao, CANTO_DO_CARTAO);
    const fim = { transform: "translate(0px, 0px) scale(1)", clipPath: `inset(0px 0px 0px 0px round ${canto}px)` };
    quadro.style.transformOrigin = "0 0";
    animacoes.push(quadro.animate([inicio, fim], { duration: TEMPO_DE_IDA_MS, easing: CURVA }));
    animacoes.push(sombra.animate([{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1 }], { duration: TEMPO_DE_IDA_MS + 120 }));
  } else {
    const entrada = [{ transform: "translateX(48px)", opacity: 0 }, { transform: "none", opacity: 1 }];
    animacoes.push(quadro.animate(entrada, { duration: TEMPO_DO_LADO_MS, easing: CURVA }));
    animacoes.push(sombra.animate([{ opacity: 0 }, { opacity: 1 }], { duration: TEMPO_DO_LADO_MS + 120 }));
  }
  await Promise.all(animacoes.map((a) => a.finished)).catch(() => {});
}

/** Volta para o cartão de onde saiu, se ele ainda estiver à vista. */
export async function fecharPara({ quadro, tela, sombra, canto = CANTO }: Pecas, cartao: Origem | null): Promise<void> {
  if (menosMovimento()) return;
  let volta: Animation;
  if (cartao && tela) {
    quadro.style.transformOrigin = "0 0";
    const fim = dentroDoCartao(quadro.getBoundingClientRect(), tela.getBoundingClientRect(), cartao, CANTO_DO_CARTAO);
    const inicio = { transform: "translate(0px, 0px) scale(1)", clipPath: `inset(0px 0px 0px 0px round ${canto}px)` };
    volta = quadro.animate([inicio, fim], { duration: TEMPO_DE_VOLTA_MS, easing: CURVA_DE_VOLTA, fill: "forwards" });
  } else {
    volta = quadro.animate([{ transform: "none", opacity: 1 }, { transform: "translateX(48px)", opacity: 0 }], {
      duration: 180,
      easing: CURVA_DE_VOLTA,
      fill: "forwards",
    });
  }
  sombra.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: "forwards" });
  await volta.finished.catch(() => {});
}

/** O texto da conversa troca de largura de uma vez e desliza até o lugar novo, em vez de pular. */
export function deslizar(el: HTMLElement | null, desvio: number): void {
  if (!el || Math.abs(desvio) < 8 || menosMovimento()) return;
  el.animate([{ transform: `translateX(${desvio}px)` }, { transform: "none" }], { duration: TEMPO_DE_IDA_MS, easing: CURVA });
}

/** Pedaço da janela onde está a imagem do computador deste bot, num cartão que a pessoa está vendo. */
export function cartaoNaTela(botId: string): Origem | null {
  for (const el of document.querySelectorAll<HTMLElement>("[data-computador-de]")) {
    if (el.dataset.computadorDe !== botId) continue;
    const r = el.getBoundingClientRect();
    const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
    if (r.width > 20 && r.height > 12 && x > 0 && x < innerWidth && y > 60 && y < innerHeight - 40) return r;
  }
  return null;
}

/** Posição da imagem do cartão tocado, para o computador nascer dela. */
export function origemDe(el: Element | null): Origem | null {
  const imagem = el?.closest("[data-computador-de]") ?? el?.querySelector("[data-computador-de]") ?? null;
  const r = imagem?.getBoundingClientRect();
  return r && r.width > 20 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
}
