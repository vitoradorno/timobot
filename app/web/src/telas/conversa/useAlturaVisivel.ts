import { useEffect } from "react";

/**
 * No celular, o teclado cobre a parte de baixo sem encolher a página. Aqui o app passa a medir só o que se vê,
 * para o campo e a última mensagem ficarem em cima do teclado.
 */
export function useAlturaVisivel() {
  useEffect(() => {
    const janela = window.visualViewport;
    if (!janela || !window.matchMedia("(pointer: coarse)").matches) return;
    const raiz = document.documentElement;
    const medir = () => {
      // Com zoom de pinça a janela visível é menor de propósito: o app não encolhe por isso.
      const teclado = janela.scale <= 1.01 && window.innerHeight - janela.height > 80;
      if (teclado) {
        raiz.style.setProperty("--altura-visivel", `${Math.round(janela.height)}px`);
        window.scrollTo(0, 0);
      } else raiz.style.removeProperty("--altura-visivel");
    };
    janela.addEventListener("resize", medir);
    medir();
    return () => {
      janela.removeEventListener("resize", medir);
      raiz.style.removeProperty("--altura-visivel");
    };
  }, []);
}
