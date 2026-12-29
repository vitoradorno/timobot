import { memo, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, type CSSProperties, type Ref } from "react";
import { Boneco, type Humor } from "./boneco";
import { contorno, hexDaCor, raiosDaForma, type CorId, type FormaId } from "./formas";

export interface AvatarRef {
  nascer(): void;
  som(volume: number): void;
  /** vira para um ponto da janela, em px; null volta ao normal */
  olharPara(ponto: { x: number; y: number } | null): void;
  tampar(sim: boolean): void;
  negar(): void;
}

interface Props {
  forma: FormaId;
  cor: CorId | string;
  humor?: Humor;
  /** diâmetro do corpo; pulos, pontos e anel passam um pouco para fora da caixa */
  tamanho: number;
  /** olha para o mouse quando ele passa por cima */
  reage?: boolean;
  /** anel em volta da silhueta: seleção ou foco */
  anel?: "nenhum" | "leve" | "forte";
  /** cor do olho; muda no tema escuro para o personagem preto */
  corOlho?: string;
  aoNascer?: boolean;
  className?: string;
  style?: CSSProperties;
  ref?: Ref<AvatarRef>;
}

/* Um relógio só para todos os bonecos da tela. */
type Tique = (dt: number) => void;
const vivos = new Set<Tique>();
let quadro = 0;
let ultimo = 0;

function rodar(agora: number) {
  const dt = ultimo ? (agora - ultimo) / 1000 : 1 / 60;
  ultimo = agora;
  for (const f of vivos) f(dt);
  if (vivos.size) quadro = requestAnimationFrame(rodar);
  else {
    quadro = 0;
    ultimo = 0;
  }
}

function ligar(f: Tique) {
  vivos.add(f);
  if (!quadro) {
    ultimo = 0;
    quadro = requestAnimationFrame(rodar);
  }
}

const menosMovimento = () =>
  typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function AvatarCru({
  forma,
  cor,
  humor = "atento",
  tamanho,
  reage = true,
  anel = "nenhum",
  corOlho = "var(--olho, #fff)",
  aoNascer = false,
  className,
  style,
  ref,
}: Props) {
  const id = useId();
  const svg = useRef<SVGSVGElement>(null);
  const grupo = useRef<SVGGElement>(null);
  const corpo = useRef<SVGPathElement>(null);
  const recorte = useRef<SVGPathElement>(null);
  const olhos = useRef<SVGPathElement>(null);
  const pontos = useRef<SVGGElement>(null);
  const boneco = useRef<Boneco | null>(null);
  boneco.current ??= new Boneco(forma, humor);
  boneco.current.fino = tamanho > 100;
  const acordar = useRef<() => void>(() => {});

  useImperativeHandle(ref, () => ({
    nascer() {
      boneco.current?.nascer();
      acordar.current();
    },
    som(volume) {
      boneco.current?.som(volume);
      acordar.current();
    },
    olharPara(ponto) {
      const caixa = ponto && svg.current?.getBoundingClientRect();
      if (!ponto || !caixa) boneco.current?.olhar(null);
      else {
        // Perto vira pouco, longe vira tudo: a divisão pelo tamanho deixa o grande e o pequeno olhando para o mesmo lugar.
        const alcance = Math.max(160, caixa.width * 1.1);
        const x = (ponto.x - (caixa.left + caixa.width / 2)) / alcance;
        const y = (ponto.y - (caixa.top + caixa.height / 2)) / alcance;
        const longe = Math.max(1, Math.hypot(x, y));
        boneco.current?.olhar({ x: x / longe, y: y / longe });
      }
      acordar.current();
    },
    tampar(sim) {
      boneco.current?.tampar(sim);
      acordar.current();
    },
    negar() {
      boneco.current?.negar();
      acordar.current();
    },
  }));

  useLayoutEffect(() => {
    const b = boneco.current!;
    const pintar = () => {
      const d = b.desenhar();
      if (d.corpo) {
        corpo.current?.setAttribute("d", d.corpo);
        recorte.current?.setAttribute("d", d.corpo);
      }
      grupo.current?.setAttribute("transform", d.transformacao);
      corpo.current?.setAttribute("transform", d.corpoTransformacao);
      corpo.current?.setAttribute("opacity", d.corpoOpacidade.toFixed(3));
      recorte.current?.setAttribute("transform", d.corpoTransformacao);
      olhos.current?.setAttribute("d", d.olhos);
      const g = pontos.current;
      if (g) {
        g.style.display = d.pontos ? "" : "none";
        d.pontos?.forEach((p, i) => {
          const c = g.children[i] as SVGCircleElement;
          c.setAttribute("cx", p.x.toFixed(3));
          c.setAttribute("cy", p.y.toFixed(3));
          c.setAttribute("r", p.r.toFixed(3));
          c.setAttribute("opacity", p.o.toFixed(3));
        });
      }
    };

    let visivel = true;
    const tique: Tique = (dt) => {
      if (!visivel) {
        vivos.delete(tique);
        return;
      }
      b.passo(dt);
      pintar();
      if (b.parado) vivos.delete(tique);
    };
    acordar.current = () => {
      if (!visivel) return;
      if (menosMovimento()) {
        for (let i = 0; i < 60; i++) b.passo(1 / 30);
        pintar();
        return;
      }
      ligar(tique);
    };

    if (aoNascer) b.nascer();
    pintar();
    acordar.current();

    const olheiro = new IntersectionObserver(([e]) => {
      visivel = e.isIntersecting;
      if (visivel) acordar.current();
    });
    if (svg.current) olheiro.observe(svg.current);
    return () => {
      vivos.delete(tique);
      olheiro.disconnect();
    };
    // o boneco vive enquanto o componente viver; forma e humor entram pelos efeitos abaixo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    boneco.current?.mudarForma(forma);
    acordar.current();
  }, [forma]);

  useEffect(() => {
    boneco.current?.mudarHumor(humor);
    acordar.current();
  }, [humor]);

  const mover = reage
    ? (e: React.PointerEvent) => {
        const r = e.currentTarget.getBoundingClientRect();
        boneco.current?.olhar({
          x: Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1)),
          y: Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1)),
        });
        acordar.current();
      }
    : undefined;
  const sair = reage
    ? () => {
        boneco.current?.olhar(null);
        acordar.current();
      }
    : undefined;

  return (
    <svg
      ref={svg}
      className={className}
      style={{ display: "block", overflow: "visible", flex: "none", ...style }}
      width={tamanho}
      height={tamanho}
      viewBox="-1 -1 2 2"
      onPointerMove={mover}
      onPointerLeave={sair}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={id}>
          <path ref={recorte} />
        </clipPath>
      </defs>
      <g ref={grupo}>
        {anel !== "nenhum" && (
          <path
            d={contorno(raiosDaForma(forma), 0.24)}
            fill="none"
            stroke="currentColor"
            strokeOpacity={anel === "forte" ? 0.22 : 0.1}
            strokeWidth={0.055}
            style={{ color: "var(--texto)" }}
          />
        )}
        <path ref={corpo} fill={cor.startsWith("#") ? cor : hexDaCor(cor)} />
        <g clipPath={`url(#${id})`}>
          <path ref={olhos} fill={corOlho} />
        </g>
      </g>
      <g ref={pontos} fill={cor.startsWith("#") ? cor : hexDaCor(cor)} style={{ display: "none" }}>
        <circle />
        <circle />
      </g>
    </svg>
  );
}

export const Avatar = memo(AvatarCru);
