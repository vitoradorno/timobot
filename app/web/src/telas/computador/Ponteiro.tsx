import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { Bot } from "@comum/tipos";
import { useComputador } from "@/estado/computador";
import { corDoPonteiro } from "./corDoPonteiro";
import "./Ponteiro.css";

const SOME_DEPOIS_DE_MS = 3000;

/** Seta com o nome do bot, que desliza até onde ele mexeu na tela. */
export function Ponteiro({ bot }: { bot: Bot }) {
  const ponteiro = useComputador((s) => s.ponteiros[bot.id]);
  const [visivel, setVisivel] = useState(false);
  const [toques, setToques] = useState<number[]>([]);
  // O que aconteceu antes de a tela abrir já passou.
  const vista = useRef(ponteiro?.vez ?? 0);

  useEffect(() => {
    if (!ponteiro || ponteiro.vez === vista.current) return;
    vista.current = ponteiro.vez;
    setVisivel(true);
    const toque = ponteiro.vez;
    // O toque espera a seta chegar.
    const abrir = ponteiro.acao === "clicar" ? window.setTimeout(() => setToques((t) => [...t.slice(-2), toque]), 260) : 0;
    const sumir = window.setTimeout(() => setVisivel(false), SOME_DEPOIS_DE_MS);
    return () => {
      window.clearTimeout(abrir);
      window.clearTimeout(sumir);
    };
  }, [ponteiro]);

  if (!ponteiro) return null;
  const { seta, etiqueta, letra } = corDoPonteiro(bot.cor);
  const classes = [
    "tb-pc-ponteiro",
    visivel ? "tb-pc-ponteiro--visivel" : "",
    ponteiro.x > 0.82 ? "tb-pc-ponteiro--a-esquerda" : "",
    ponteiro.y > 0.92 ? "tb-pc-ponteiro--acima" : "",
  ];

  return (
    <div className="tb-pc-ponteiros" aria-hidden="true">
      <div
        className={classes.filter(Boolean).join(" ")}
        style={{ "--x": `${ponteiro.x * 100}%`, "--y": `${ponteiro.y * 100}%`, "--seta": seta, "--etiqueta": etiqueta, "--letra": letra } as CSSProperties}
      >
        {toques.map((t) => (
          <span key={t} className="tb-pc-ponteiro__toque" onAnimationEnd={() => setToques((todos) => todos.filter((x) => x !== t))} />
        ))}
        <svg className="tb-pc-ponteiro__seta" width="22" height="24" viewBox="0 0 22 24">
          <path d="M3.2 2.6 18.4 9.7c1.3.6 1.2 2.4-.1 2.9l-5.7 2-2.7 5.5c-.6 1.3-2.5 1.1-2.9-.2L1.7 4.4C1.4 3.1 2.2 2.1 3.2 2.6Z" />
        </svg>
        <span className="tb-pc-ponteiro__nome">
          <span>{bot.nome}</span>
          {ponteiro.acao === "digitar" && (
            <span className="tb-pc-ponteiro__pontos">
              <i />
              <i />
              <i />
            </span>
          )}
        </span>
      </div>
    </div>
  );
}
