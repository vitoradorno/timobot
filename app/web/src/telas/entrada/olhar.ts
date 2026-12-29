export interface Ponto {
  x: number;
  y: number;
}

type CampoDeTexto = HTMLInputElement | HTMLTextAreaElement;

let regua: CanvasRenderingContext2D | null = null;

const ehCampo = (el: Element | null): el is CampoDeTexto =>
  (el instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit", "file", "range"].includes(el.type)) ||
  el instanceof HTMLTextAreaElement;

/** Onde está o cursor do texto, medindo o que já foi escrito com a mesma letra do campo. */
function pontoDoCursor(campo: CampoDeTexto): Ponto {
  const caixa = campo.getBoundingClientRect();
  const estilo = getComputedStyle(campo);
  regua ??= document.createElement("canvas").getContext("2d");
  let ate = campo.value.length;
  try {
    ate = campo.selectionEnd ?? ate;
  } catch {
    // Campo de e-mail não conta onde está o cursor: vale o fim do texto.
  }
  let largura = 0;
  if (regua) {
    regua.font = estilo.font;
    largura = regua.measureText(campo.value.slice(0, ate)).width;
  }
  const dentro = Math.min(largura - campo.scrollLeft, caixa.width);
  return { x: caixa.left + Number.parseFloat(estilo.paddingLeft || "0") + Math.max(0, dentro), y: caixa.top + caixa.height / 2 };
}

export interface Atencao {
  /** para onde a turma olha; null deixa cada um por sua conta */
  alvo: Ponto | null;
  /** senha escondida: olhos fechados. Senha à mostra: olham para o outro lado. */
  senha: "nao" | "escondida" | "a_mostra";
}

/** Acompanha a pessoa pela página inteira e chama `aoMudar` no máximo uma vez por quadro. */
export function seguirPessoa(aoMudar: (a: Atencao) => void, aoDigitarSenha: () => void): () => void {
  let mouse: Ponto | null = null;
  let quadro = 0;
  let descanso = 0;

  const calcular = () => {
    quadro = 0;
    const foco = document.activeElement;
    if (ehCampo(foco)) {
      const senha = foco instanceof HTMLInputElement && foco.type === "password" ? "escondida" : foco.hasAttribute("data-senha-visivel") ? "a_mostra" : "nao";
      aoMudar({ alvo: pontoDoCursor(foco), senha });
    } else {
      aoMudar({ alvo: mouse, senha: "nao" });
    }
  };
  const pedir = () => {
    quadro ||= requestAnimationFrame(calcular);
  };
  const aoMexer = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    mouse = { x: e.clientX, y: e.clientY };
    window.clearTimeout(descanso);
    // Mouse parado há um tempo não prende a atenção de ninguém.
    descanso = window.setTimeout(() => {
      mouse = null;
      pedir();
    }, 3500);
    pedir();
  };
  const aoEscrever = (e: Event) => {
    if (e.target instanceof HTMLInputElement && e.target.type === "password") aoDigitarSenha();
    pedir();
  };

  window.addEventListener("pointermove", aoMexer, { passive: true });
  document.addEventListener("input", aoEscrever);
  document.addEventListener("focusin", pedir);
  document.addEventListener("focusout", pedir);
  document.addEventListener("selectionchange", pedir);
  pedir();
  return () => {
    cancelAnimationFrame(quadro);
    window.clearTimeout(descanso);
    window.removeEventListener("pointermove", aoMexer);
    document.removeEventListener("input", aoEscrever);
    document.removeEventListener("focusin", pedir);
    document.removeEventListener("focusout", pedir);
    document.removeEventListener("selectionchange", pedir);
  };
}
