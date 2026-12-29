import { useState } from "react";
import type { Aprovacao } from "@comum/tipos";
import { useLoja } from "@/estado/loja";
import { base } from "@/estado/rota";
import "./FotoDaPagina.css";

interface Props {
  mensagemId: string;
  alvo: NonNullable<Aprovacao["foto"]>["alvo"];
  site: string;
  aoAbrir: () => void;
}

/** Com o botão marcado, a foto chega mais perto dele: na página inteira o texto do botão ficaria pequeno demais. */
const MENOR_RECORTE = 0.6;
/** O quadro é mais baixo que a página: a mesma largura mostra menos altura. */
const ALTURA_DO_QUADRO = (1280 / 800) * (9 / 16);

const entre = (valor: number, min: number, max: number) => Math.min(max, Math.max(min, valor));

/** Onde o recorte começa: o mais perto do meio da página que ainda deixa o alvo longe da borda da foto. */
function inicioDoRecorte(centroDoAlvo: number, recorte: number): number {
  const folga = recorte * 0.28;
  return entre(entre(0.5, centroDoAlvo - folga, centroDoAlvo + folga) - recorte / 2, 0, 1 - recorte);
}

/** A página no momento do pedido, com o que o bot quer usar em destaque. Some se o servidor já jogou a foto fora. */
export function FotoDaPagina({ mensagemId, alvo, site, aoAbrir }: Props) {
  const modoExemplo = useLoja((s) => s.modoExemplo);
  const [situacao, setSituacao] = useState<"carregando" | "pronta" | "sumiu">("carregando");
  if (situacao === "sumiu") return null;

  const largura = alvo ? entre(Math.max(alvo.largura, alvo.altura) * 1.3, MENOR_RECORTE, 1) : 1;
  const altura = largura * ALTURA_DO_QUADRO;
  const x = alvo ? inicioDoRecorte(alvo.x + alvo.largura / 2, largura) : 0;
  const y = alvo ? inicioDoRecorte(alvo.y + alvo.altura / 2, altura) : 0;
  const emX = (valor: number) => `${((valor / largura) * 100).toFixed(3)}%`;
  const emY = (valor: number) => `${((valor / altura) * 100).toFixed(3)}%`;

  return (
    <button
      type="button"
      className={["tb-foto-pagina", alvo ? "" : "tb-foto-pagina--baixa"].filter(Boolean).join(" ")}
      aria-label={`Abrir ${site} no computador do bot`}
      onClick={aoAbrir}
    >
      <img
        src={modoExemplo ? `/exemplo/${alvo ? "contato" : "entrar"}.jpg` : `${base()}/api/mensagens/${encodeURIComponent(mensagemId)}/foto`}
        alt=""
        draggable={false}
        className={situacao === "pronta" ? "tb-foto-pagina__img tb-foto-pagina__img--pronta" : "tb-foto-pagina__img"}
        style={{ width: emX(1), left: emX(-x), top: emY(-y) }}
        onLoad={() => setSituacao("pronta")}
        onError={() => setSituacao("sumiu")}
      />
      {alvo && situacao === "pronta" && (
        <span
          className="tb-foto-pagina__alvo"
          style={{
            left: emX(alvo.x - x),
            top: emY(alvo.y - y),
            width: emX(alvo.largura),
            height: emY(alvo.altura),
          }}
        />
      )}
    </button>
  );
}
