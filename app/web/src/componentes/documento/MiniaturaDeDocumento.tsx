import { FileText } from "lucide-react";
import type { PreviaDeDocumento, TrechoTexto } from "@comum/documento";
import { SlideQuadro } from "./SlideQuadro";
import "./MiniaturaDeDocumento.css";

interface Props {
  previa: PreviaDeDocumento;
  largura?: number;
}

function textoDe(trechos: TrechoTexto[]): string {
  return trechos.map((t) => t.texto).join("").trim();
}

/** Miniatura fiel da primeira página do documento para cartões da conversa e biblioteca. */
export function MiniaturaDeDocumento({ previa, largura = 220 }: Props) {
  const altura = Math.round(largura * 0.62);

  if (previa.tipo === "slides") {
    const primeiro = previa.slides[0];
    if (!primeiro) {
      return (
        <div className="tb-mini-doc tb-mini-doc--vazia" style={{ width: largura, height: altura }}>
          <FileText size={20} />
        </div>
      );
    }
    return (
      <div className="tb-mini-doc tb-mini-doc--slides" style={{ width: largura, height: altura }}>
        <SlideQuadro slide={primeiro} proporcao={previa.proporcao} larguraPx={largura} />
        {previa.slides.length > 1 && (
          <span className="tb-mini-doc__selo">{previa.slides.length} slides</span>
        )}
      </div>
    );
  }

  if (previa.tipo === "planilha") {
    const aba = previa.abas[0];
    const linhas = (aba?.linhas ?? []).slice(0, Math.max(3, Math.floor((altura - 12) / 18)));
    const numCols = Math.min(4, Math.max(1, ...linhas.map((l) => l.length)));
    return (
      <div className="tb-mini-doc tb-mini-doc--planilha" style={{ width: largura, height: altura }}>
        <div className="tb-mini-doc__planilha-grade" style={{ gridTemplateColumns: `repeat(${numCols}, minmax(0, 1fr))` }}>
          {linhas.map((linha, lIdx) =>
            Array.from({ length: numCols }, (_, cIdx) => {
              const cel = linha[cIdx];
              return (
                <span
                  key={`${lIdx}-${cIdx}`}
                  className={[
                    "tb-mini-doc__cel",
                    lIdx === 0 || cel?.negrito ? "tb-mini-doc__cel--cab" : "",
                    cel?.alinhar === "direita" ? "tb-mini-doc__cel--dir" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  {cel?.texto || " "}
                </span>
              );
            }),
          )}
        </div>
        {aba && (
          <span className="tb-mini-doc__selo">
            {previa.abas.length > 1 ? `${previa.abas.length} abas` : `${aba.totalLinhas.toLocaleString("pt-BR")} linhas`}
          </span>
        )}
      </div>
    );
  }

  if (previa.tipo === "texto") {
    const cheios = previa.blocos.filter((b) =>
      b.tipo === "titulo" || b.tipo === "paragrafo" || b.tipo === "citacao" ? textoDe(b.trechos) : b.tipo === "lista" || b.tipo === "tabela",
    );
    // O que não couber é cortado embaixo, como uma folha que continua.
    const blocos = cheios.slice(0, 8);
    return (
      <div className="tb-mini-doc tb-mini-doc--texto" style={{ width: largura, height: altura }}>
        <div className="tb-mini-doc__folha">
          {blocos.map((b, idx) => {
            if (b.tipo === "titulo") {
              return (
                <div key={idx} className="tb-mini-doc__titulo">
                  {textoDe(b.trechos)}
                </div>
              );
            }
            if (b.tipo === "paragrafo" || b.tipo === "citacao") {
              return (
                <div key={idx} className="tb-mini-doc__linha">
                  {textoDe(b.trechos)}
                </div>
              );
            }
            if (b.tipo === "lista") {
              return b.itens.slice(0, 3).map((item, i) => (
                <div key={`${idx}-${i}`} className="tb-mini-doc__linha">
                  • {textoDe(item.trechos)}
                </div>
              ));
            }
            if (b.tipo === "tabela") {
              const colunas = Math.min(4, Math.max(1, b.linhas[0]?.celulas.length ?? 1));
              return (
                <div key={idx} className="tb-mini-doc__planilha-grade" style={{ gridTemplateColumns: `repeat(${colunas}, minmax(0, 1fr))` }}>
                  {b.linhas.slice(0, 4).map((linha, l) =>
                    Array.from({ length: colunas }, (_, c) => (
                      <span key={`${l}-${c}`} className={l === 0 ? "tb-mini-doc__cel tb-mini-doc__cel--cab" : "tb-mini-doc__cel"}>
                        {textoDe(linha.celulas[c]?.trechos ?? []) || " "}
                      </span>
                    )),
                  )}
                </div>
              );
            }
            return null;
          })}
        </div>
      </div>
    );
  }

  if (previa.tipo === "pdf") {
    return (
      <div className="tb-mini-doc tb-mini-doc--pdf" style={{ width: largura, height: altura }}>
        <div className="tb-mini-doc__pdf-folha">
          <span className="tb-mini-doc__pdf-barra" />
          <span className="tb-mini-doc__titulo">{previa.titulo || "Documento PDF"}</span>
          <span className="tb-mini-doc__pdf-traco" style={{ width: "86%" }} />
          <span className="tb-mini-doc__pdf-traco" style={{ width: "70%" }} />
          <span className="tb-mini-doc__pdf-traco" style={{ width: "92%" }} />
          <span className="tb-mini-doc__pdf-traco" style={{ width: "54%" }} />
        </div>
        <span className="tb-mini-doc__selo">
          {previa.paginas === 1 ? "1 pág" : `${previa.paginas} págs`}
        </span>
      </div>
    );
  }

  return (
    <div className="tb-mini-doc tb-mini-doc--vazia" style={{ width: largura, height: altura }}>
      <FileText size={22} />
    </div>
  );
}
