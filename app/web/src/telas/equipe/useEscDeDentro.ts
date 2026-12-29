import { type RefObject, useEffect, useRef } from "react";

/**
 * Esc dentro de `caixa` faz só o que `fazer` manda. A janela de ajustes escuta no documento antes de todos, então é na
 * janela do navegador, em captura, que se segura. `fazer` devolve `false` quando não tem o que desfazer: aí a janela fecha.
 */
export function useEscDeDentro(caixa: RefObject<HTMLElement | null>, fazer: () => boolean | void) {
  const agora = useRef(fazer);
  agora.current = fazer;
  useEffect(() => {
    const aoTeclar = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || !caixa.current?.contains(ev.target as Node)) return;
      if (agora.current() !== false) ev.stopPropagation();
    };
    window.addEventListener("keydown", aoTeclar, true);
    return () => window.removeEventListener("keydown", aoTeclar, true);
  }, [caixa]);
}
