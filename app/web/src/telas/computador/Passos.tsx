import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight, Square, X } from "lucide-react";
import type { Bot, Rodada } from "@comum/tipos";
import { useComputador } from "@/estado/computador";
import { useLoja } from "@/estado/loja";
import { type PassoNaLista, passosNoComputador, quandoFoi, type SinalDoPasso } from "./Passos.logica";
import "./Passos.css";

const NENHUMA: Rodada[] = [];

export function usePassos(bot: Bot, emControle: boolean): PassoNaLista[] {
  const rodadas = useLoja((s) => s.rodadasPorBot[bot.id]) ?? NENHUMA;
  const travado = emControle ? "parado" : bot.estado === "esperando" ? "esperando" : null;

  useEffect(() => {
    if (!useLoja.getState().modoExemplo) void useLoja.getState().carregarAtividade(bot.id);
  }, [bot.id]);

  return useMemo(() => passosNoComputador(rodadas, travado), [rodadas, travado]);
}

/** Os últimos passos, embaixo da tela. O mais novo fica no pé; os antigos sobem e somem. */
export function Passos({ passos, completo }: { passos: PassoNaLista[]; completo: boolean }) {
  const caixa = useRef<HTMLDivElement>(null);
  const noPe = useRef(true);
  const jaRolou = useRef(false);
  const [cortado, setCortado] = useState(false);
  const ultimo = passos.at(-1);

  const medir = () => {
    const el = caixa.current;
    if (!el) return;
    noPe.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
    setCortado(el.scrollTop > 1);
  };

  useLayoutEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const irAoPe = () => {
      if (!noPe.current) return;
      const suave = jaRolou.current && !matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollTo({ top: el.scrollHeight, behavior: suave ? "smooth" : "instant" });
      setCortado(el.scrollHeight > el.clientHeight + 1);
    };
    irAoPe();
    jaRolou.current = true;
    const vigia = new ResizeObserver(irAoPe);
    vigia.observe(el);
    return () => vigia.disconnect();
  }, [passos.length, ultimo?.vezes]);

  return (
    <div
      ref={caixa}
      className={cortado ? "tb-pc-passos tb-pc-passos--cortado rolavel" : "tb-pc-passos rolavel"}
      role="log"
      aria-label="Últimos passos neste computador"
      tabIndex={cortado ? 0 : undefined}
      onScroll={medir}
    >
      <ol>
        {passos.map((p) => (
          <li key={p.id} className={`tb-pc-passos__item tb-pc-passos__item--${p.sinal}`}>
            {completo && p.leva ? (
              <button type="button" className="tb-pc-passos__linha" onClick={() => useComputador.getState().mudarAba(p.leva ?? "tela")}>
                <Miolo passo={p} />
                <ChevronRight size={14} className="tb-pc-passos__seta" aria-hidden="true" />
                <span className="sr-only">{p.leva === "terminal" ? "Ver no terminal" : "Ver nos arquivos"}</span>
              </button>
            ) : (
              <div className="tb-pc-passos__linha">
                <Miolo passo={p} />
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Miolo({ passo }: { passo: PassoNaLista }) {
  const frase = passo.vezes > 1 ? `${passo.frase}, ${passo.vezes} vezes` : passo.frase;
  return (
    <>
      <time className="tb-pc-passos__hora" dateTime={passo.em}>
        {quandoFoi(passo.em)}
      </time>
      <span className="tb-pc-passos__marca">
        <Marca sinal={passo.sinal} />
      </span>
      <span className={passo.sinal === "agora" ? "tb-pc-passos__frase texto-brilho" : "tb-pc-passos__frase"} title={frase}>
        {frase}
      </span>
    </>
  );
}

function Marca({ sinal }: { sinal: SinalDoPasso }) {
  if (sinal === "erro") return <X size={14} aria-label="Deu erro" />;
  if (sinal === "parado") return <Square size={10} fill="currentColor" aria-label="Parado" />;
  if (sinal === "ok") return <Check size={14} aria-label="Feito" />;
  return <span className="tb-pc-passos__ponto" role="img" aria-label={sinal === "agora" ? "Fazendo agora" : "Esperando você"} />;
}
