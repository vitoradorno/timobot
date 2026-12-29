import { useMemo, useRef, useState } from "react";
import { ListTree, X } from "lucide-react";
import type { BlocoDocumento, PreviaTexto, TrechoTexto } from "@comum/documento";
import { AvatarBot } from "@/componentes/AvatarBot";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Dica } from "@/componentes/Dica";
import "./VisorTexto.css";

interface Props {
  previa: PreviaTexto;
  nome: string;
}

function renderTrechos(trechos: TrechoTexto[]) {
  return trechos.map((t, idx) => {
    let no: React.ReactNode = t.texto;
    if (t.codigo) {
      no = <code className="tb-doc-texto__codigo-inline">{no}</code>;
    } else {
      if (t.negrito) no = <strong>{no}</strong>;
      if (t.italico) no = <em>{no}</em>;
      if (t.sublinhado) no = <u>{no}</u>;
    }
    if (t.link) {
      no = (
        <a key={idx} href={t.link} target="_blank" rel="noopener noreferrer" className="tb-doc-texto__link">
          {no}
        </a>
      );
      return no;
    }
    return <span key={idx}>{no}</span>;
  });
}

function renderBloco(bloco: BlocoDocumento, idx: number) {
  switch (bloco.tipo) {
    case "titulo": {
      const Tag = `h${bloco.nivel}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
      return (
        <Tag key={idx} id={bloco.id} className={`tb-doc-texto__h tb-doc-texto__h${bloco.nivel}`}>
          {renderTrechos(bloco.trechos)}
        </Tag>
      );
    }
    case "paragrafo":
      return (
        <p
          key={idx}
          className={[
            "tb-doc-texto__p",
            bloco.alinhar ? `tb-doc-texto__alinhar-${bloco.alinhar}` : "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {renderTrechos(bloco.trechos)}
        </p>
      );
    case "lista": {
      const Tag = bloco.ordenada ? "ol" : "ul";
      return (
        <Tag key={idx} className="tb-doc-texto__lista">
          {bloco.itens.map((item, i) => (
            <li
              key={i}
              className="tb-doc-texto__lista-item"
              style={{ marginLeft: item.nivel * 20 }}
            >
              {renderTrechos(item.trechos)}
            </li>
          ))}
        </Tag>
      );
    }
    case "citacao":
      return (
        <blockquote key={idx} className="tb-doc-texto__citacao">
          {renderTrechos(bloco.trechos)}
        </blockquote>
      );
    case "codigo":
      return (
        <pre key={idx} className="tb-doc-texto__pre rolavel">
          <code>{bloco.texto}</code>
        </pre>
      );
    case "tabela":
      return (
        <div key={idx} className="tb-doc-texto__tabela-wrap rolavel">
          <table className="tb-doc-texto__tabela">
            <tbody>
              {bloco.linhas.map((linha, lIdx) => {
                const ehCab = Boolean(bloco.cabecalho && lIdx === 0);
                return (
                  <tr key={lIdx}>
                    {linha.celulas.map((cel, cIdx) => {
                      const Tag = ehCab ? "th" : "td";
                      return (
                        <Tag
                          key={cIdx}
                          colSpan={cel.colSpan}
                          rowSpan={cel.rowSpan}
                          className={[
                            cel.negrito ? "tb-doc-texto__cel-negrito" : "",
                            cel.alinhar ? `tb-doc-texto__alinhar-${cel.alinhar}` : "",
                          ]
                            .filter(Boolean)
                            .join(" ")}
                        >
                          {renderTrechos(cel.trechos)}
                        </Tag>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    case "imagem":
      return (
        <figure key={idx} className="tb-doc-texto__figura">
          <img src={bloco.dadosUri} alt={bloco.alt || "Imagem do documento"} loading="lazy" />
          {bloco.alt && <figcaption>{bloco.alt}</figcaption>}
        </figure>
      );
    case "quebra_pagina":
      return <hr key={idx} className="tb-doc-texto__quebra" aria-label="Quebra de página" />;
  }
}

export function VisorTexto({ previa, nome }: Props) {
  const areaRef = useRef<HTMLDivElement>(null);
  const [tituloAtivo, setTituloAtivo] = useState<string | null>(null);
  const [sumarioMovelAberto, setSumarioMovelAberto] = useState(false);

  const titulos = useMemo(
    () =>
      previa.blocos
        .filter((b): b is Extract<BlocoDocumento, { tipo: "titulo" }> => b.tipo === "titulo")
        .map((b) => ({
          id: b.id,
          nivel: b.nivel,
          texto: b.trechos.map((t) => t.texto).join("").trim(),
        }))
        .filter((t) => t.texto.length > 0),
    [previa],
  );

  const mostrarSumario = titulos.length >= 4;

  const irParaTitulo = (id: string) => {
    setTituloAtivo(id);
    setSumarioMovelAberto(false);
    const el = areaRef.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if (previa.blocos.length === 0) {
    return (
      <div className="tb-doc-texto tb-doc-texto--vazio" role="status">
        <AvatarBot forma="bola" cor="cinza" tamanho={48} humor="descanso" reage={false} />
        <p className="tb-doc-texto__vazio-titulo">Este documento está vazio</p>
        <p className="tb-doc-texto__vazio-sub">Não há texto para mostrar em “{nome}”.</p>
      </div>
    );
  }

  return (
    <div className="tb-doc-texto" aria-label={`Documento ${nome}`}>
      {mostrarSumario && (
        <aside
          aria-label="Sumário"
          className={[
            "tb-doc-texto__sumario rolavel",
            sumarioMovelAberto ? "tb-doc-texto__sumario--aberto" : "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <div className="tb-doc-texto__sumario-topo">
            <span>Sumário</span>
            <BotaoIcone
              rotulo="Fechar sumário"
              tamanho={28}
              className="tb-doc-texto__sumario-fechar"
              onClick={() => setSumarioMovelAberto(false)}
            >
              <X size={15} />
            </BotaoIcone>
          </div>
          <nav className="tb-doc-texto__sumario-lista">
            {titulos.map((t) => (
              <button
                key={t.id}
                type="button"
                className={[
                  "tb-doc-texto__sumario-item",
                  `tb-doc-texto__sumario-nivel-${Math.min(3, t.nivel)}`,
                  tituloAtivo === t.id ? "tb-doc-texto__sumario-item--ativo" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={() => irParaTitulo(t.id)}
              >
                {t.texto}
              </button>
            ))}
          </nav>
        </aside>
      )}

      <div ref={areaRef} className="tb-doc-texto__area rolavel">
        {mostrarSumario && (
          <div className="tb-doc-texto__barra-movel">
            <Dica texto="Abrir sumário">
              <button
                type="button"
                className="tb-doc-texto__btn-sumario"
                onClick={() => setSumarioMovelAberto((v) => !v)}
              >
                <ListTree size={15} />
                <span>Sumário ({titulos.length})</span>
              </button>
            </Dica>
          </div>
        )}

        <article className="tb-doc-texto__folha">
          {previa.blocos.map((b, idx) => renderBloco(b, idx))}
          {previa.imagensOmitidas && previa.imagensOmitidas > 0 && (
            <p className="tb-doc-texto__nota-rodape">
              {previa.imagensOmitidas === 1
                ? "1 imagem grande foi omitida na prévia. Baixe o arquivo para ver em tamanho original."
                : `${previa.imagensOmitidas} imagens grandes foram omitidas na prévia. Baixe o arquivo para ver tudo.`}
            </p>
          )}
        </article>
      </div>
    </div>
  );
}
