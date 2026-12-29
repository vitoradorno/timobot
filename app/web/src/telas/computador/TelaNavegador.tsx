import { type FormEvent, type MouseEvent, useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Keyboard, RotateCw } from "lucide-react";
import { AvatarBot } from "@/componentes/AvatarBot";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Dica } from "@/componentes/Dica";
import { useComputador } from "@/estado/computador";
import { base } from "@/estado/rota";
import { apiComputador } from "./api";
import { REMOTA } from "./medidas";
import { Mesa } from "./Mesa";
import { doBot } from "./nomes";
import { Ponteiro } from "./Ponteiro";
import { ultimoQuadro } from "./quadros";
import { type Digitado, Teclado, type TecladoRef, TeclasExtras, useControlPreso } from "./Teclado";
import type { PropsTela } from "./Tela";
import "./Tela.css";
import "./TelaNavegador.css";

const MAIOR_TEXTO = 5000;
const BOTOES = ["left", "middle", "right"] as const;

/** Sem Docker na máquina, o computador do bot é só um navegador: a imagem vem em vídeo e o mouse vai por pedido. */
export function TelaNavegador({ bot, resumo, assentado, emControle, celular }: PropsTela) {
  const enviarEntrada = useComputador((s) => s.enviarEntrada);
  const semDocker = useComputador((s) => s.caixa?.situacao === "sem_docker");
  const area = useRef<HTMLDivElement>(null);
  const teclado = useRef<TecladoRef>(null);
  const [tecladoAberto, setTecladoAberto] = useState(false);
  const [pronta, setPronta] = useState(false);
  const [rodada, setRodada] = useState(0);
  const parada = apiComputador().imagemDaTela(bot.id);
  const vazia = !parada && (!resumo.endereco || resumo.endereco === "about:blank");

  // Tirar a imagem da página não basta: o vídeo continuaria chegando e o computador nunca descansaria.
  const video = useRef<HTMLImageElement | null>(null);
  const prenderVideo = useCallback((el: HTMLImageElement | null) => {
    if (!el) video.current?.removeAttribute("src");
    video.current = el;
  }, []);

  const espera = useRef(0);
  useEffect(() => () => window.clearTimeout(espera.current), []);
  const reconectar = () => {
    setPronta(false);
    window.clearTimeout(espera.current);
    espera.current = window.setTimeout(() => setRodada((n) => n + 1), 1000);
  };

  const digitar = (ev: Digitado) => {
    if (ev.tipo === "texto") enviarEntrada(bot.id, { tipo: "texto", texto: ev.texto });
    else enviarEntrada(bot.id, { tipo: "tecla", acao: ev.baixo ? "apertar" : "soltar", tecla: ev.tecla === " " ? "Space" : ev.tecla });
  };
  const { preso, comControl, tocarExtra } = useControlPreso(digitar);

  useEffect(() => {
    if (emControle && !celular) teclado.current?.focar();
  }, [celular, emControle]);

  const ponto = (x: number, y: number) => {
    const r = area.current?.getBoundingClientRect();
    if (!r?.width) return { x: 0, y: 0 };
    const entre = (v: number, max: number) => Math.round(Math.min(max, Math.max(0, v * max)));
    return { x: entre((x - r.left) / r.width, REMOTA.largura), y: entre((y - r.top) / r.height, REMOTA.altura) };
  };

  useEffect(() => {
    const el = area.current;
    if (!el || !emControle) return;
    // Só um ouvinte assim consegue impedir a página daqui de rolar junto.
    const rolar = (e: WheelEvent) => {
      e.preventDefault();
      enviarEntrada(bot.id, { tipo: "rolagem", ...ponto(e.clientX, e.clientY), dx: Math.round(e.deltaX), dy: Math.round(e.deltaY) });
    };
    el.addEventListener("wheel", rolar, { passive: false });
    return () => el.removeEventListener("wheel", rolar);
  }, [bot.id, emControle, enviarEntrada]);

  const mouse = (acao: "mover" | "apertar" | "soltar") => (e: MouseEvent) => {
    if (e.button > 2) {
      // Voltar e avançar do mouse valem para o site do bot, e não para o Timobot.
      e.preventDefault();
      if (emControle && acao === "soltar") enviarEntrada(bot.id, { tipo: e.button === 3 ? "voltar" : "avancar" });
      return;
    }
    if (!emControle) return;
    const onde = ponto(e.clientX, e.clientY);
    if (acao === "mover") return enviarEntrada(bot.id, { tipo: "mouse", acao, ...onde });
    e.preventDefault();
    if (acao === "apertar" && !celular) teclado.current?.focar();
    enviarEntrada(bot.id, { tipo: "mouse", acao, ...onde, botao: BOTOES[e.button], cliques: Math.min(3, Math.max(1, e.detail || 1)) });
  };

  return (
    <div className="tb-pc-tela">
      <Endereco botId={bot.id} endereco={resumo.endereco} emControle={emControle} aoIr={() => teclado.current?.focar()} />
      <div className="tb-pc-tela__mesa">
        <Mesa
          bot={bot}
          emControle={emControle}
          nota={semDocker ? "Por enquanto, só o navegador. Com o Docker instalado nesta máquina, o computador vem completo, com terminal e arquivos." : undefined}
        >
          <div
            ref={area}
            className="tb-pc-tela__alvo tb-pc-tela__alvo--pronta"
            onMouseMove={mouse("mover")}
            onMouseDown={mouse("apertar")}
            onMouseUp={mouse("soltar")}
            onContextMenu={(e) => emControle && e.preventDefault()}
          >
            {!pronta && !vazia && ultimoQuadro(bot.id) && <img src={ultimoQuadro(bot.id) ?? ""} alt="" className="tb-pc-tela__fundo" />}
            {!pronta && !vazia && <span className="tb-pc-tela__esqueleto" />}
            {(assentado || parada) && (
              <img
                key={rodada}
                ref={prenderVideo}
                src={parada ?? `${base()}/api/bots/${encodeURIComponent(bot.id)}/computador/video${rodada ? `?r=${rodada}` : ""}`}
                alt={`Tela do computador ${doBot(bot.nome)}`}
                className="tb-pc-tela__parada"
                style={{ opacity: pronta && !vazia ? 1 : 0 }}
                draggable={false}
                onLoad={() => setPronta(true)}
                onError={reconectar}
              />
            )}
            {vazia && (
              <div className="tb-pc-navegador__vazio">
                <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={72} humor="descanso" reage={false} />
                <p>Nenhum site aberto. Quando {bot.nome} abrir um, você acompanha por aqui.</p>
              </div>
            )}
          </div>
          {!emControle && <Ponteiro bot={bot} />}
          <Teclado
            ref={teclado}
            ativo={emControle}
            rotulo={`Digitar no computador ${doBot(bot.nome)}`}
            aoDigitar={comControl}
            aoColar={(texto) => enviarEntrada(bot.id, { tipo: "texto", texto: texto.slice(0, MAIOR_TEXTO) })}
            aoAbrir={setTecladoAberto}
          />
        </Mesa>
        {celular && emControle && (
          <div className="tb-pc-tela__flutuantes">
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
      {celular && emControle && tecladoAberto && <TeclasExtras controlPreso={preso} aoTocar={tocarExtra} />}
    </div>
  );
}

function Endereco({ botId, endereco: aberto, emControle, aoIr }: { botId: string; endereco: string; emControle: boolean; aoIr: () => void }) {
  const enviarEntrada = useComputador((s) => s.enviarEntrada);
  const [texto, setTexto] = useState<string | null>(null);
  // Página de erro e aba nova têm endereço só do Chrome, que não diz nada para ninguém.
  const endereco = /^(chrome|chrome-error|about):/.test(aberto) ? "" : aberto;
  const ir = (e: FormEvent) => {
    e.preventDefault();
    const destino = texto?.trim();
    if (!emControle || !destino) return;
    enviarEntrada(botId, { tipo: "ir", endereco: destino });
    setTexto(null);
    aoIr();
  };

  return (
    <form className="tb-pc-navegador__barra" onSubmit={ir}>
      <Dica texto="Voltar" lado="bottom">
        <BotaoIcone rotulo="Voltar página" tamanho={28} disabled={!emControle} onClick={() => enviarEntrada(botId, { tipo: "voltar" })}>
          <ArrowLeft size={15} />
        </BotaoIcone>
      </Dica>
      <Dica texto="Avançar" lado="bottom">
        <BotaoIcone rotulo="Avançar página" tamanho={28} disabled={!emControle} onClick={() => enviarEntrada(botId, { tipo: "avancar" })}>
          <ArrowRight size={15} />
        </BotaoIcone>
      </Dica>
      <Dica texto="Recarregar" lado="bottom">
        <BotaoIcone rotulo="Recarregar página" tamanho={28} disabled={!emControle} onClick={() => enviarEntrada(botId, { tipo: "recarregar" })}>
          <RotateCw size={14} />
        </BotaoIcone>
      </Dica>
      <input
        aria-label="Endereço da página"
        placeholder={emControle ? "Endereço ou busca" : "Nova aba"}
        readOnly={!emControle}
        value={texto ?? endereco}
        onFocus={(e) => {
          if (!emControle) return;
          setTexto(endereco);
          const campo = e.currentTarget;
          requestAnimationFrame(() => campo.select());
        }}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={() => setTexto(null)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          setTexto(null);
          aoIr();
        }}
      />
    </form>
  );
}
