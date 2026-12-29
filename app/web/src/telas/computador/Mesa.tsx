import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Bot } from "@comum/tipos";
import { Avatar, type AvatarRef } from "@/avatar/Avatar";
import type { Humor } from "@/avatar/boneco";
import { coresDoPersonagem, usarEscuro } from "@/avatar/tema";
import { useComputador } from "@/estado/computador";
import { estadoParaHumor, formaSegura } from "@/estado/util";
import { type Caixa, encaixar, REMOTA, tamanhoDoVigia } from "./medidas";
import { Passos, usePassos } from "./Passos";
import "./Mesa.css";

/** Menos que isto embaixo da tela, o personagem e três passos não cabem juntos. */
const SOBRA_DOS_PASSOS = 230;

interface Props {
  bot: Bot;
  emControle: boolean;
  /** 1 para 1: a tela ocupa o espaço todo, e o que não cabe se alcança arrastando */
  ampliada?: boolean;
  proporcao?: Caixa;
  /** desenhado em cima da tela, no tamanho dela */
  children: ReactNode;
  /** uma linha embaixo da tela, quando há lugar */
  nota?: ReactNode;
}

/** Onde a tela do bot fica apoiada: no tamanho certo, sem cortar, com quem trabalha nela espiando por baixo. */
export function Mesa({ bot, emControle, ampliada = false, proporcao = REMOTA, children, nota }: Props) {
  const mesa = useRef<HTMLDivElement>(null);
  const tela = useRef<HTMLDivElement>(null);
  const [espaco, setEspaco] = useState<Caixa>({ largura: 0, altura: 0 });

  useLayoutEffect(() => {
    const el = mesa.current;
    if (!el) return;
    const medir = () => setEspaco({ largura: el.clientWidth, altura: el.clientHeight });
    medir();
    const vigia = new ResizeObserver(medir);
    vigia.observe(el);
    return () => vigia.disconnect();
  }, []);

  const caixa = ampliada ? espaco : encaixar(espaco, proporcao);
  const encostada = ampliada || caixa.largura >= espaco.largura - 2;
  const sobra = espaco.altura - caixa.altura;
  // Encostada nos lados, a tela sobe até a barra e o que sobra fica todo embaixo, para o personagem.
  const vigia = encostada ? tamanhoDoVigia(sobra) : 0;
  const passos = usePassos(bot, emControle);
  const completo = useComputador((s) => s.resumos[bot.id]?.tipo === "completo");
  const comPassos = encostada && !ampliada && passos.length > 0 && sobra >= SOBRA_DOS_PASSOS;

  const classes = ["tb-pc-mesa", vigia ? "tb-pc-mesa--no-alto" : "", encostada ? "" : "tb-pc-mesa--solta", comPassos ? "tb-pc-mesa--com-passos" : ""];

  return (
    <div ref={mesa} className={classes.filter(Boolean).join(" ")} style={{ "--vigia": `${vigia}px` } as CSSProperties}>
      <div
        ref={tela}
        data-tela
        className={emControle ? "tb-pc-mesa__tela tb-pc-mesa__tela--controle" : "tb-pc-mesa__tela"}
        style={{ width: caixa.largura, height: caixa.altura }}
      >
        {children}
      </div>
      {vigia > 0 && <Vigia bot={bot} tamanho={vigia} tela={tela} emControle={emControle} />}
      {nota && sobra >= 44 && <p className="tb-pc-mesa__nota">{nota}</p>}
      {comPassos && <Passos passos={passos} completo={completo} />}
    </div>
  );
}

interface PropsVigia {
  bot: Bot;
  tamanho: number;
  tela: React.RefObject<HTMLDivElement | null>;
  emControle: boolean;
}

/** O bot embaixo da própria tela, olhando para onde mexe; com a pessoa no controle, olha para o mouse dela. */
function Vigia({ bot, tamanho, tela, emControle }: PropsVigia) {
  const avatar = useRef<AvatarRef>(null);
  const escuro = usarEscuro();
  const ponteiro = useComputador((s) => s.ponteiros[bot.id]);
  const { corpo, olho } = coresDoPersonagem(bot.cor, escuro);
  const humor: Humor = emControle ? "atento" : bot.estado === "parado" ? "descanso" : estadoParaHumor(bot.estado, true, 0);

  useEffect(() => {
    if (emControle || !ponteiro || !tela.current) return;
    const r = tela.current.getBoundingClientRect();
    avatar.current?.olharPara({ x: r.left + r.width * ponteiro.x, y: r.top + r.height * ponteiro.y });
    const descansar = window.setTimeout(() => avatar.current?.olharPara(null), 3000);
    return () => window.clearTimeout(descansar);
  }, [emControle, ponteiro, tela]);

  useEffect(() => {
    if (!emControle) return;
    const olhar = (e: PointerEvent) => avatar.current?.olharPara({ x: e.clientX, y: e.clientY });
    window.addEventListener("pointermove", olhar, { capture: true, passive: true });
    return () => {
      window.removeEventListener("pointermove", olhar, true);
      avatar.current?.olharPara(null);
    };
  }, [emControle]);

  return (
    <div className="tb-pc-mesa__vigia" style={{ width: tamanho, height: tamanho * 0.74 }} aria-hidden="true">
      <Avatar ref={avatar} forma={formaSegura(bot.forma)} cor={corpo} corOlho={olho} humor={humor} tamanho={tamanho} reage={false} />
    </div>
  );
}
