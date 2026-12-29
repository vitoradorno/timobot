import { useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, ZoomIn, ZoomOut } from "lucide-react";
import { Botao } from "@/componentes/Botao";
import { apiComputador } from "./api";
import { Mesa } from "./Mesa";
import { doBot } from "./nomes";
import { Ponteiro } from "./Ponteiro";
import { ultimoQuadro } from "./quadros";
import { useTelaRemota } from "./remota";
import { Teclado, type TecladoRef, TeclasExtras, useControlPreso } from "./Teclado";
import type { PropsTela } from "./Tela";
import { colarNaTela } from "./Transferencia";
import "./Tela.css";

/** O computador completo, ao vivo. */
export function TelaRemota({ bot, assentado, emControle, celular }: PropsTela) {
  const alvo = useRef<HTMLDivElement>(null);
  const teclado = useRef<TecladoRef>(null);
  const [tecladoAberto, setTecladoAberto] = useState(false);
  const [ampliada, setAmpliada] = useState(false);
  const preso = apiComputador().estadoDaTela();
  const imagem = apiComputador().imagemDaTela(bot.id);
  const parada = preso ? null : imagem;
  const { estado: aoVivo, motivo, digitar, tentarDeNovo } = useTelaRemota(bot.id, alvo, { ligada: assentado && !imagem, emControle, ampliada });
  const estado = preso ?? aoVivo;
  const { preso: controlPreso, comControl, tocarExtra } = useControlPreso(digitar);
  const fundo = useMemo(() => ultimoQuadro(bot.id) ?? imagem, [bot.id, imagem]);
  const pronta = !!parada || estado === "pronta";

  // Quem assume o controle já pode digitar. No celular o teclado cobriria metade da tela: abre pelo botão.
  useEffect(() => {
    if (emControle && !celular) teclado.current?.focar();
    if (!emControle) setAmpliada(false);
  }, [celular, emControle]);

  // Voltar e avançar do mouse tirariam a pessoa do aplicativo, e o noVNC os manda num formato que o computador recusa.
  useEffect(() => {
    const el = alvo.current;
    if (!el) return;
    const barrar = (e: MouseEvent) => {
      if (e.button <= 2 && !(e.buttons & 0x18)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const tipos = ["mousedown", "mouseup", "mousemove"] as const;
    for (const t of tipos) el.addEventListener(t, barrar, true);
    return () => {
      for (const t of tipos) el.removeEventListener(t, barrar, true);
    };
  }, []);

  return (
    <div className="tb-pc-tela">
      <div className="tb-pc-tela__mesa">
        <Mesa bot={bot} emControle={emControle} ampliada={ampliada}>
          {fundo && !pronta && <img src={fundo} alt="" draggable={false} className="tb-pc-tela__fundo" />}
          {!pronta && estado !== "caiu" && <span className="tb-pc-tela__esqueleto" />}
          {parada && <img src={parada} alt="" draggable={false} className="tb-pc-tela__parada" />}
          <div
            ref={alvo}
            className={pronta ? "tb-pc-tela__alvo tb-pc-tela__alvo--pronta" : "tb-pc-tela__alvo"}
            role="img"
            aria-label={`Tela do computador ${doBot(bot.nome)}`}
            onPointerDown={() => emControle && !celular && teclado.current?.focar()}
          />
          {!ampliada && !emControle && <Ponteiro bot={bot} />}
          {(estado === "voltando" || (estado === "conectando" && !parada)) && (
            <span className="tb-pc-tela__aviso" role="status">
              {estado === "voltando" ? "Voltando a conectar" : "Conectando"}
            </span>
          )}
          {estado === "caiu" && (
            <div className="tb-pc-tela__caiu" role="alert">
              <p>{motivo || `A imagem parou de chegar. O computador ${doBot(bot.nome)} pode continuar trabalhando.`}</p>
              <Botao variante="primario" onClick={tentarDeNovo}>
                Tentar de novo
              </Botao>
            </div>
          )}
          <Teclado
            ref={teclado}
            ativo={emControle}
            rotulo={`Digitar no computador ${doBot(bot.nome)}`}
            aoDigitar={comControl}
            aoColar={(texto, comShift) => void colarNaTela(bot.id, texto, comShift)}
            aoAbrir={setTecladoAberto}
          />
        </Mesa>
        {celular && emControle && (
          <div className="tb-pc-tela__flutuantes">
            <button type="button" className="tb-pc-tela__redondo" aria-label={ampliada ? "Ver a tela inteira" : "Ver de perto"} onClick={() => setAmpliada((v) => !v)}>
              {ampliada ? <ZoomOut size={20} /> : <ZoomIn size={20} />}
            </button>
            <button
              type="button"
              className="tb-pc-tela__redondo"
              aria-label={tecladoAberto ? "Esconder o teclado" : "Abrir o teclado"}
              aria-pressed={tecladoAberto}
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => teclado.current?.alternar()}
            >
              <Keyboard size={20} />
            </button>
          </div>
        )}
      </div>
      {celular && emControle && tecladoAberto && <TeclasExtras controlPreso={controlPreso} aoTocar={tocarExtra} />}
    </div>
  );
}
