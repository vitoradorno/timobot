import { useEffect, type RefObject } from "react";

/**
 * No iPhone o teclado passa por cima da página. Se o campo focado ficar atrás dele, sobe o que falta.
 * Mede a sobra de verdade: onde a tela já encolhe sozinha, não acrescenta nada.
 */
export function useCampoAcimaDoTeclado(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const visivel = window.visualViewport;
    const el = ref.current;
    if (!visivel || !el) return;
    let quadro = 0;
    let subido = 0;
    const acertar = () => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(() => {
        const comFoco = el.contains(document.activeElement);
        const sobra = comFoco ? el.getBoundingClientRect().bottom + subido - (visivel.offsetTop + visivel.height) : 0;
        // Abaixo disto é barra do navegador e arredondamento, não teclado.
        const novo = sobra > 24 && window.matchMedia("(pointer: coarse)").matches ? Math.round(sobra) : 0;
        if (novo === subido) return;
        subido = novo;
        el.style.transform = novo ? `translateY(-${novo}px)` : "";
      });
    };
    visivel.addEventListener("resize", acertar);
    visivel.addEventListener("scroll", acertar);
    el.addEventListener("focusin", acertar);
    el.addEventListener("focusout", acertar);
    return () => {
      cancelAnimationFrame(quadro);
      visivel.removeEventListener("resize", acertar);
      visivel.removeEventListener("scroll", acertar);
      el.removeEventListener("focusin", acertar);
      el.removeEventListener("focusout", acertar);
      el.style.transform = "";
    };
  }, [ref]);
}
