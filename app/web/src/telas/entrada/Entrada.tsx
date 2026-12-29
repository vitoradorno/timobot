import { createContext, use, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { quantoAfundar } from "./afundar";
import { Palco, type PalcoRef } from "./Palco";
import "./Entrada.css";

const PalcoDaEntrada = createContext<RefObject<PalcoRef | null>>({ current: null });

/** A turma que espia embaixo do formulário: balança a cabeça no erro, pula quando dá certo. */
export const usePalco = () => use(PalcoDaEntrada);

/** Entrar, convite e nova senha dividem a mesma coluna e o mesmo palco: a turma não sai de cena entre elas. */
export function Entrada({ children }: { children: ReactNode }) {
  const palco = useRef<PalcoRef>(null);
  const coluna = useRef<HTMLElement>(null);
  const [desce, setDesce] = useState(0);

  // Janela baixa ou formulário comprido: a turma se abaixa em vez de ficar por cima do que se lê.
  useLayoutEffect(() => {
    const el = coluna.current;
    const janela = el?.parentElement;
    if (!el || !janela) return;
    const medir = () => {
      const base = el.offsetTop + el.offsetHeight - parseFloat(getComputedStyle(el).paddingBottom);
      setDesce(quantoAfundar(base, janela.clientWidth, janela.clientHeight, el.offsetWidth));
    };
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    obs.observe(janela);
    return () => obs.disconnect();
  }, []);

  return (
    <PalcoDaEntrada value={palco}>
      <div className="tb-ent">
        <div className="tb-ent__turma" style={{ transform: `translateY(${desce}px)` }}>
          <Palco modo="janela" ref={palco} />
        </div>
        <div className="tb-ent__rolagem">
          <main ref={coluna} className="tb-ent__coluna">
            {children}
          </main>
        </div>
      </div>
    </PalcoDaEntrada>
  );
}

interface PropsCabeca {
  rosto: ReactNode;
  titulo: string;
  children?: ReactNode;
}

export function CabecaDaEntrada({ rosto, titulo, children }: PropsCabeca) {
  useEffect(() => {
    const antes = document.title;
    document.title = `${titulo} · Timobot`;
    return () => {
      document.title = antes;
    };
  }, [titulo]);
  return (
    <header className="tb-ent__cabeca">
      {rosto}
      <h1>{titulo}</h1>
      {children && <p>{children}</p>}
    </header>
  );
}

/** No celular, focar sozinho abriria o teclado antes de a pessoa ver a tela. */
export const focarSozinho = () => typeof matchMedia !== "undefined" && !matchMedia("(pointer: coarse)").matches;

/** Tempo da turma pular antes de a tela mudar. */
export function festejar(palco: RefObject<PalcoRef | null>): Promise<void> {
  palco.current?.comemorar();
  const parado = matchMedia("(prefers-reduced-motion: reduce)").matches;
  return new Promise((pronto) => window.setTimeout(pronto, parado ? 0 : 750));
}

/** Segundos que faltam para poder tentar de novo; 0 quando já pode. */
export function useEspera(voltaEm: string | null): number {
  const [faltam, setFaltam] = useState(0);
  useEffect(() => {
    if (!voltaEm) return setFaltam(0);
    const fim = new Date(voltaEm).getTime();
    const contar = () => setFaltam(Math.max(0, Math.ceil((fim - Date.now()) / 1000)));
    contar();
    const relogio = window.setInterval(contar, 1000);
    return () => window.clearInterval(relogio);
  }, [voltaEm]);
  return faltam;
}
