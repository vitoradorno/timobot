import { useEffect, useRef, useState } from "react";

/** O texto chega em pedaços de tamanhos desiguais; aqui ele aparece num ritmo só, sem solavanco. */
export function useTextoSuave(texto: string, chegando: boolean): string {
  const [ate, setAte] = useState(texto.length);
  const alvo = useRef(texto);
  alvo.current = texto;

  useEffect(() => {
    if (!chegando) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setAte(alvo.current.length);
      return;
    }
    let quadro = 0;
    let antes = 0;
    const andar = (agora: number) => {
      // Trinta vezes por segundo basta para o olho e poupa reler o texto a cada quadro.
      if (agora - antes >= 32) {
        antes = agora;
        setAte((n) => {
          const total = alvo.current.length;
          if (n >= total) return n;
          let proximo = Math.min(total, n + Math.max(2, Math.ceil((total - n) / 6)));
          // Não corta um emoji ao meio.
          const c = alvo.current.charCodeAt(proximo - 1);
          if (c >= 0xd800 && c <= 0xdbff) proximo += 1;
          return proximo;
        });
      }
      quadro = requestAnimationFrame(andar);
    };
    quadro = requestAnimationFrame(andar);
    return () => cancelAnimationFrame(quadro);
  }, [chegando, texto.length > 0]);

  return chegando ? texto.slice(0, ate) : texto;
}
