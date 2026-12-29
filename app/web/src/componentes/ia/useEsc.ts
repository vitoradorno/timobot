import { useEffect, useRef, type RefObject } from "react";

/**
 * Esc fecha só este pedaço, e a janela de ajustes continua aberta.
 * A janela escuta no documento antes do React: só dá para chegar primeiro escutando em `window`.
 */
export function useEsc(dentro: RefObject<HTMLElement | null>, ativo: boolean, aoFechar: () => void) {
  const fechar = useRef(aoFechar);
  useEffect(() => {
    fechar.current = aoFechar;
  });
  useEffect(() => {
    if (!ativo) return;
    const ouvir = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !dentro.current?.contains(e.target as Node)) return;
      e.preventDefault();
      e.stopPropagation();
      fechar.current();
    };
    window.addEventListener("keydown", ouvir, true);
    return () => window.removeEventListener("keydown", ouvir, true);
  }, [dentro, ativo]);
}
