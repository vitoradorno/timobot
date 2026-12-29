import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, StickyNote } from "lucide-react";
import type { PreviaSlides } from "@comum/documento";
import { AvatarBot } from "@/componentes/AvatarBot";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Dica } from "@/componentes/Dica";
import { SlideQuadro } from "./SlideQuadro";
import "./VisorSlides.css";

interface Props {
  previa: PreviaSlides;
  nome: string;
}

export function VisorSlides({ previa, nome }: Props) {
  const [ativo, setAtivo] = useState(0);
  const [mostrarNotas, setMostrarNotas] = useState(true);
  const [telaCheia, setTelaCheia] = useState(false);
  const [larguraPalco, setLarguraPalco] = useState(720);
  const raizRef = useRef<HTMLDivElement>(null);
  const palcoRef = useRef<HTMLDivElement>(null);

  const total = previa.slides.length;
  const indice = Math.min(ativo, Math.max(0, total - 1));
  const slideAtual = previa.slides[indice];

  useEffect(() => {
    setAtivo(0);
  }, [previa]);

  useEffect(() => {
    const el = palcoRef.current;
    if (!el) return;
    const medir = () => {
      const dispLarg = Math.max(200, el.clientWidth - 40);
      const dispAlt = Math.max(160, el.clientHeight - 40);
      const porAltura = dispAlt * (previa.proporcao || 16 / 9);
      setLarguraPalco(Math.floor(Math.min(dispLarg, porAltura, 1120)));
    };
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => obs.disconnect();
  }, [previa.proporcao, mostrarNotas, telaCheia]);

  useEffect(() => {
    const aoMudarTelaCheia = () => {
      setTelaCheia(document.fullscreenElement === raizRef.current);
    };
    document.addEventListener("fullscreenchange", aoMudarTelaCheia);
    return () => document.removeEventListener("fullscreenchange", aoMudarTelaCheia);
  }, []);

  const alternarTelaCheia = async () => {
    try {
      if (document.fullscreenElement === raizRef.current) {
        await document.exitFullscreen();
        setTelaCheia(false);
      } else if (raizRef.current?.requestFullscreen) {
        await raizRef.current.requestFullscreen();
        setTelaCheia(true);
      } else {
        setTelaCheia((v) => !v);
      }
    } catch {
      setTelaCheia((v) => !v);
    }
  };

  const ir = (delta: number) => {
    setAtivo((atual) => Math.max(0, Math.min(total - 1, atual + delta)));
  };

  const aoTeclar = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
      e.preventDefault();
      ir(1);
    } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault();
      ir(-1);
    } else if (e.key === "Home") {
      e.preventDefault();
      setAtivo(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setAtivo(total - 1);
    } else if (e.key === "Escape" && telaCheia) {
      e.preventDefault();
      void alternarTelaCheia();
    }
  };

  if (!slideAtual || total === 0) {
    return (
      <div className="tb-slides tb-slides--vazio" role="status">
        <AvatarBot forma="bola" cor="cinza" tamanho={48} humor="descanso" reage={false} />
        <p className="tb-slides__vazio-titulo">Apresentação sem slides</p>
        <p className="tb-slides__vazio-sub">Não há slides para exibir em “{nome}”.</p>
      </div>
    );
  }

  const temNotas = previa.slides.some((s) => Boolean(s.notas));

  return (
    <div
      ref={raizRef}
      tabIndex={0}
      aria-label={`Apresentação ${nome}, slide ${indice + 1} de ${total}`}
      className={["tb-slides", telaCheia ? "tb-slides--cheia" : ""].filter(Boolean).join(" ")}
      onKeyDown={aoTeclar}
    >
      <div className="tb-slides__corpo">
        <aside className="tb-slides__tira rolavel" aria-label="Miniaturas dos slides">
          {previa.slides.map((s, idx) => (
            <button
              key={s.numero}
              type="button"
              aria-current={idx === indice ? "true" : undefined}
              aria-label={`Slide ${idx + 1}`}
              className={["tb-slides__mini", idx === indice ? "tb-slides__mini--ativa" : ""].filter(Boolean).join(" ")}
              onClick={() => setAtivo(idx)}
            >
              <span className="tb-slides__mini-num">{idx + 1}</span>
              <span className="tb-slides__mini-quadro">
                <SlideQuadro slide={s} proporcao={previa.proporcao} larguraPx={136} />
              </span>
            </button>
          ))}
        </aside>

        <div className="tb-slides__principal">
          <div ref={palcoRef} className="tb-slides__palco">
            <div className="tb-slides__moldura">
              <SlideQuadro slide={slideAtual} proporcao={previa.proporcao} larguraPx={larguraPalco} />
            </div>
          </div>

          <div className="tb-slides__controles">
            <div className="tb-slides__nav">
              <Dica texto="Slide anterior" teclas={["←"]}>
                <BotaoIcone rotulo="Slide anterior" tamanho={30} disabled={indice <= 0} onClick={() => ir(-1)}>
                  <ChevronLeft size={16} />
                </BotaoIcone>
              </Dica>
              <span className="tb-slides__contador">
                {indice + 1} / {total}
              </span>
              <Dica texto="Próximo slide" teclas={["→"]}>
                <BotaoIcone rotulo="Próximo slide" tamanho={30} disabled={indice >= total - 1} onClick={() => ir(1)}>
                  <ChevronRight size={16} />
                </BotaoIcone>
              </Dica>
            </div>

            <div className="tb-slides__acoes">
              {temNotas && (
                <Dica texto={mostrarNotas ? "Esconder notas" : "Mostrar notas"}>
                  <BotaoIcone
                    rotulo={mostrarNotas ? "Esconder notas" : "Mostrar notas"}
                    tamanho={30}
                    ativo={mostrarNotas}
                    onClick={() => setMostrarNotas((v) => !v)}
                  >
                    <StickyNote size={15} />
                  </BotaoIcone>
                </Dica>
              )}
              <Dica texto={telaCheia ? "Sair da tela cheia" : "Tela cheia"}>
                <BotaoIcone
                  rotulo={telaCheia ? "Sair da tela cheia" : "Tela cheia"}
                  tamanho={30}
                  onClick={() => void alternarTelaCheia()}
                >
                  {telaCheia ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                </BotaoIcone>
              </Dica>
            </div>
          </div>

          {temNotas && mostrarNotas && (
            <div className="tb-slides__notas rolavel" aria-label="Notas do apresentador">
              <span className="tb-slides__notas-rotulo">Notas</span>
              <p className="tb-slides__notas-texto">
                {slideAtual.notas || "Sem notas neste slide."}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
