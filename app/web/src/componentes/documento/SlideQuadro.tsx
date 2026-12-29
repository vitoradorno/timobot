import type { CaixaSlide, SlidePrevia } from "@comum/documento";

interface Props {
  slide: SlidePrevia;
  proporcao: number;
  larguraPx: number;
}

const LARGURA_BASE = 960;

function corTextoPadrao(fundoSlide: string | undefined): string {
  if (!fundoSlide) return "#1c1c1c";
  const hex = fundoSlide.replace(/^#/, "");
  if (hex.length !== 6) return "#1c1c1c";
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.45 ? "#f5f5f5" : "#1c1c1c";
}

function renderCaixa(caixa: CaixaSlide, idx: number, corPadrao: string) {
  const estiloPos: React.CSSProperties = {
    position: "absolute",
    left: `${caixa.x * 100}%`,
    top: `${caixa.y * 100}%`,
    width: `${caixa.largura * 100}%`,
    height: `${caixa.altura * 100}%`,
    overflow: "hidden",
  };

  if (caixa.tipo === "imagem") {
    return (
      <div key={idx} style={estiloPos}>
        <img
          src={caixa.dadosUri}
          alt={caixa.alt || ""}
          style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }}
        />
      </div>
    );
  }

  if (caixa.tipo === "tabela") {
    return (
      <div
        key={idx}
        style={{
          ...estiloPos,
          height: undefined,
          minHeight: `${caixa.altura * 100}%`,
          overflow: "visible",
        }}
      >
        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
            fontSize: "15px",
            lineHeight: 1.35,
            color: corPadrao,
            tableLayout: "fixed",
          }}
        >
          <tbody>
            {caixa.linhas.map((linha, lIdx) => (
              <tr key={lIdx}>
                {linha.celulas.map((cel, cIdx) => (
                  <td
                    key={cIdx}
                    style={{
                      padding: "10px 12px",
                      border: "1px solid #e2e2e2",
                      background: cel.fundo || "#ffffff",
                      color: cel.cor || corTextoPadrao(cel.fundo),
                      fontWeight: cel.negrito ? 600 : 400,
                      textAlign:
                        cel.alinhar === "centro" ? "center" : cel.alinhar === "direita" ? "right" : "left",
                      verticalAlign: "middle",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {cel.texto}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const justifyContent =
    caixa.alinharVertical === "meio"
      ? "center"
      : caixa.alinharVertical === "base"
        ? "flex-end"
        : "flex-start";

  const corBaseCaixa = caixa.fundo ? corTextoPadrao(caixa.fundo) : corPadrao;

  return (
    <div
      key={idx}
      style={{
        ...estiloPos,
        display: "flex",
        flexDirection: "column",
        justifyContent,
        background: caixa.fundo || "transparent",
        border: caixa.borda ? `1px solid ${caixa.borda}` : undefined,
        borderRadius: caixa.fundo ? "8px" : undefined,
        padding: caixa.fundo && caixa.paragrafos.length > 0 ? "8px 12px" : "0",
        color: corBaseCaixa,
      }}
    >
      {caixa.paragrafos.map((p, pIdx) => (
        <div
          key={pIdx}
          style={{
            textAlign: p.alinhar === "centro" ? "center" : p.alinhar === "direita" ? "right" : "left",
            lineHeight: 1.32,
            marginBottom: "6px",
            display: p.marcador ? "flex" : "block",
            gap: p.marcador ? "8px" : undefined,
          }}
        >
          {p.marcador && <span aria-hidden="true">•</span>}
          <span style={{ flex: 1, minWidth: 0, overflowWrap: "break-word" }}>
            {p.trechos.map((t, tIdx) => (
              <span
                key={tIdx}
                style={{
                  fontSize: t.tamanhoPt ? `${Math.round(t.tamanhoPt * 1.15)}px` : "18px",
                  fontWeight: t.negrito ? 600 : 400,
                  fontStyle: t.italico ? "italic" : "normal",
                  color: t.cor || corBaseCaixa,
                }}
              >
                {t.texto}
              </span>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Desenha um slide com coordenadas proporcionais e cores fiéis ao arquivo (não inverte no modo escuro). */
export function SlideQuadro({ slide, proporcao, larguraPx }: Props) {
  const propSegura = Number.isFinite(proporcao) && proporcao > 0.4 ? proporcao : 16 / 9;
  const alturaBase = LARGURA_BASE / propSegura;
  const escala = Math.max(0.08, larguraPx / LARGURA_BASE);
  const alturaFinal = Math.round(alturaBase * escala);
  const fundo = slide.fundo || "#ffffff";
  const corPadrao = corTextoPadrao(fundo);

  return (
    <div
      style={{
        position: "relative",
        width: larguraPx,
        height: alturaFinal,
        overflow: "hidden",
        background: fundo,
        flexShrink: 0,
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: LARGURA_BASE,
          height: alturaBase,
          transform: `scale(${escala})`,
          transformOrigin: "top left",
          fontFamily: "var(--fonte)",
          color: corPadrao,
        }}
      >
        {slide.caixas.map((c, idx) => renderCaixa(c, idx, corPadrao))}
      </div>
    </div>
  );
}
