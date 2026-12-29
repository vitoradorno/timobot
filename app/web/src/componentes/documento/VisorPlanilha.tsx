import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Check, Copy, Info } from "lucide-react";
import { letraColuna, type AbaPlanilha, type CelulaPlanilha, type PreviaPlanilha } from "@comum/documento";
import { AvatarBot } from "@/componentes/AvatarBot";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Dica } from "@/componentes/Dica";
import "./VisorPlanilha.css";

interface Props {
  previa: PreviaPlanilha;
  nome: string;
}

interface Coord {
  linha: number;
  coluna: number;
}

interface Faixa {
  inicio: Coord;
  fim: Coord;
}

const ALTURA_LINHA = 30;
const LARGURA_NUM_LINHA = 48;
const LARGURA_COL_PADRAO = 120;
const FOLGA_LINHAS = 10;

function normalizarFaixa(faixa: Faixa) {
  return {
    l1: Math.min(faixa.inicio.linha, faixa.fim.linha),
    l2: Math.max(faixa.inicio.linha, faixa.fim.linha),
    c1: Math.min(faixa.inicio.coluna, faixa.fim.coluna),
    c2: Math.max(faixa.inicio.coluna, faixa.fim.coluna),
  };
}

function formatarNumeroBr(n: number): string {
  return new Intl.NumberFormat("pt-BR", {
    maximumFractionDigits: 2,
  }).format(n);
}

function valorNumerico(cel: CelulaPlanilha | undefined): number | null {
  if (!cel) return null;
  if (typeof cel.valor === "number" && Number.isFinite(cel.valor)) return cel.valor;
  return null;
}

function nomeRefFaixa(faixa: Faixa): string {
  const { l1, l2, c1, c2 } = normalizarFaixa(faixa);
  const a = `${letraColuna(c1)}${l1 + 1}`;
  if (l1 === l2 && c1 === c2) return a;
  return `${a}:${letraColuna(c2)}${l2 + 1}`;
}

export function VisorPlanilha({ previa, nome }: Props) {
  const [abaIdx, setAbaIdx] = useState(0);
  const [faixa, setFaixa] = useState<Faixa>({ inicio: { linha: 0, coluna: 0 }, fim: { linha: 0, coluna: 0 } });
  const [arrastando, setArrastando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [rolagemTopo, setRolagemTopo] = useState(0);
  const [alturaVisivel, setAlturaVisivel] = useState(520);
  const [larguraVisivel, setLarguraVisivel] = useState(960);
  const gradeRef = useRef<HTMLDivElement>(null);

  const aba: AbaPlanilha | undefined = previa.abas[Math.min(abaIdx, Math.max(0, previa.abas.length - 1))];
  const numLinhasDados = aba?.linhas.length ?? 0;
  const numColsDados = useMemo(() => {
    if (!aba) return 0;
    return Math.max(aba.larguras.length, ...aba.linhas.slice(0, 50).map((l) => l.length));
  }, [aba]);

  // Preenche a tela com células vazias (como Google Sheets e Excel) até um limite razoável.
  const numLinhas = useMemo(() => {
    if (numLinhasDados === 0) return 0;
    const minTela = Math.min(80, Math.ceil(alturaVisivel / ALTURA_LINHA) + 2);
    return Math.max(numLinhasDados, minTela);
  }, [numLinhasDados, alturaVisivel]);

  const numCols = useMemo(() => {
    if (numLinhasDados === 0) return 0;
    const somaDados = (aba?.larguras ?? []).reduce((a, b) => a + b, 0);
    const faltamPx = Math.max(0, larguraVisivel - LARGURA_NUM_LINHA - somaDados);
    const extras = Math.ceil(faltamPx / LARGURA_COL_PADRAO);
    const limiteExtras = Math.max(numColsDados, Math.min(26, numColsDados + extras));
    return Math.max(numColsDados, limiteExtras);
  }, [aba, numLinhasDados, numColsDados, larguraVisivel]);

  useEffect(() => {
    setAbaIdx(0);
    setFaixa({ inicio: { linha: 0, coluna: 0 }, fim: { linha: 0, coluna: 0 } });
    if (gradeRef.current) {
      gradeRef.current.scrollTop = 0;
      gradeRef.current.scrollLeft = 0;
    }
  }, [previa]);

  useEffect(() => {
    setFaixa({ inicio: { linha: 0, coluna: 0 }, fim: { linha: 0, coluna: 0 } });
    setRolagemTopo(0);
    if (gradeRef.current) {
      gradeRef.current.scrollTop = 0;
      gradeRef.current.scrollLeft = 0;
    }
  }, [abaIdx]);

  useEffect(() => {
    const el = gradeRef.current;
    if (!el) return;
    const medir = () => {
      setAlturaVisivel(el.clientHeight || 520);
      setLarguraVisivel(el.clientWidth || 960);
    };
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => obs.disconnect();
  }, [aba]);

  useEffect(() => {
    if (!arrastando) return;
    const soltar = () => setArrastando(false);
    window.addEventListener("pointerup", soltar);
    return () => window.removeEventListener("pointerup", soltar);
  }, [arrastando]);

  // Mapa rápido de junções (células mescladas)
  const mapaJuncoes = useMemo(() => {
    const inicio = new Map<string, { colSpan: number; rowSpan: number }>();
    const cobertas = new Set<string>();
    if (!aba) return { inicio, cobertas };
    for (const j of aba.juncoes) {
      inicio.set(`${j.linhaInicio}:${j.colunaInicio}`, {
        colSpan: j.colunaFim - j.colunaInicio + 1,
        rowSpan: j.linhaFim - j.linhaInicio + 1,
      });
      for (let l = j.linhaInicio; l <= j.linhaFim; l++) {
        for (let c = j.colunaInicio; c <= j.colunaFim; c++) {
          if (l !== j.linhaInicio || c !== j.colunaInicio) {
            cobertas.add(`${l}:${c}`);
          }
        }
      }
    }
    return { inicio, cobertas };
  }, [aba]);

  const larguras = useMemo(() => {
    if (!aba) return [];
    return Array.from({ length: numCols }, (_, i) => aba.larguras[i] ?? LARGURA_COL_PADRAO);
  }, [aba, numCols]);

  const posColunas = useMemo(() => {
    const pos: number[] = [];
    let x = LARGURA_NUM_LINHA;
    for (let c = 0; c < larguras.length; c++) {
      pos.push(x);
      x += larguras[c]!;
    }
    return { pos, larguraTotal: x };
  }, [larguras]);

  const congeladasLinha = Math.min(aba?.linhasCongeladas ?? 0, Math.min(5, numLinhas));
  const congeladasCol = Math.min(aba?.colunasCongeladas ?? 0, Math.min(4, numCols));

  // Janela virtual para as linhas abaixo das congeladas
  const { inicioVisivel, fimVisivel } = useMemo(() => {
    const linhasCorpo = Math.max(0, numLinhas - congeladasLinha);
    const visiveis = Math.ceil(alturaVisivel / ALTURA_LINHA);
    const primeira = Math.max(0, Math.floor(rolagemTopo / ALTURA_LINHA) - FOLGA_LINHAS);
    const ultima = Math.min(linhasCorpo, primeira + visiveis + FOLGA_LINHAS * 2);
    return {
      inicioVisivel: congeladasLinha + primeira,
      fimVisivel: congeladasLinha + ultima,
    };
  }, [numLinhas, congeladasLinha, alturaVisivel, rolagemTopo]);

  const copiarFaixa = useCallback(async () => {
    if (!aba || numLinhas === 0) return;
    const { l1, l2, c1, c2 } = normalizarFaixa(faixa);
    const linhasTexto: string[] = [];
    for (let l = l1; l <= l2; l++) {
      const linha = aba.linhas[l] ?? [];
      const cols: string[] = [];
      for (let c = c1; c <= c2; c++) {
        const bruto = linha[c]?.texto ?? "";
        cols.push(bruto.includes("\t") || bruto.includes("\n") ? `"${bruto.replace(/"/g, '""')}"` : bruto);
      }
      linhasTexto.push(cols.join("\t"));
    }
    try {
      await navigator.clipboard.writeText(linhasTexto.join("\n"));
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 1600);
    } catch {
      // Clipboard indisponível em contexto restrito.
    }
  }, [aba, faixa, numLinhas]);

  const resumoSelecao = useMemo(() => {
    if (!aba || numLinhas === 0) return null;
    const { l1, l2, c1, c2 } = normalizarFaixa(faixa);
    let contagem = 0;
    let numericos = 0;
    let soma = 0;
    const limiteCelulas = 50_000;
    let percorridas = 0;

    for (let l = l1; l <= l2 && percorridas < limiteCelulas; l++) {
      const linha = aba.linhas[l];
      if (!linha) continue;
      for (let c = c1; c <= c2 && percorridas < limiteCelulas; c++) {
        percorridas++;
        const cel = linha[c];
        if (!cel || (!cel.texto && cel.valor === undefined)) continue;
        contagem++;
        const num = valorNumerico(cel);
        if (num !== null) {
          numericos++;
          soma += num;
        }
      }
    }

    const celulaAtiva = aba.linhas[faixa.inicio.linha]?.[faixa.inicio.coluna];
    return {
      contagem,
      numericos,
      soma,
      media: numericos > 0 ? soma / numericos : 0,
      celulaAtiva,
      varias: l1 !== l2 || c1 !== c2,
    };
  }, [aba, faixa, numLinhas]);

  const aoTeclar = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!aba || numLinhas === 0 || numCols === 0) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
      e.preventDefault();
      void copiarFaixa();
      return;
    }

    let dl = 0;
    let dc = 0;
    if (e.key === "ArrowDown") dl = 1;
    else if (e.key === "ArrowUp") dl = -1;
    else if (e.key === "ArrowRight" || e.key === "Tab") dc = e.shiftKey && e.key === "Tab" ? -1 : 1;
    else if (e.key === "ArrowLeft") dc = -1;
    else if (e.key === "Home") {
      e.preventDefault();
      const prox = { linha: faixa.fim.linha, coluna: 0 };
      setFaixa(e.shiftKey ? { inicio: faixa.inicio, fim: prox } : { inicio: prox, fim: prox });
      return;
    } else if (e.key === "End") {
      e.preventDefault();
      const prox = { linha: faixa.fim.linha, coluna: numCols - 1 };
      setFaixa(e.shiftKey ? { inicio: faixa.inicio, fim: prox } : { inicio: prox, fim: prox });
      return;
    } else {
      return;
    }

    e.preventDefault();
    const baseCoord = e.shiftKey && e.key !== "Tab" ? faixa.fim : faixa.inicio;
    const nova: Coord = {
      linha: Math.max(0, Math.min(numLinhas - 1, baseCoord.linha + dl)),
      coluna: Math.max(0, Math.min(numCols - 1, baseCoord.coluna + dc)),
    };
    setFaixa(e.shiftKey && e.key !== "Tab" ? { inicio: faixa.inicio, fim: nova } : { inicio: nova, fim: nova });

    const el = gradeRef.current;
    if (el && nova.linha >= congeladasLinha) {
      const topoAlvo = (nova.linha - congeladasLinha) * ALTURA_LINHA;
      if (topoAlvo < el.scrollTop) el.scrollTop = topoAlvo;
      else if (topoAlvo + ALTURA_LINHA > el.scrollTop + el.clientHeight - ALTURA_LINHA * (congeladasLinha + 1)) {
        el.scrollTop = Math.max(0, topoAlvo - el.clientHeight + ALTURA_LINHA * (congeladasLinha + 2));
      }
    }
  };

  if (!aba || previa.abas.length === 0) {
    return (
      <div className="tb-planilha tb-planilha--vazia" role="status">
        <AvatarBot forma="bola" cor="cinza" tamanho={48} humor="descanso" reage={false} />
        <p className="tb-planilha__vazio-titulo">Planilha sem abas</p>
        <p className="tb-planilha__vazio-texto">Não há dados para mostrar neste arquivo.</p>
      </div>
    );
  }

  const norm = normalizarFaixa(faixa);
  const celulaAtiva = resumoSelecao?.celulaAtiva;
  const textoBarra = celulaAtiva?.formula
    ? `${celulaAtiva.formula}  →  ${celulaAtiva.texto}`
    : (celulaAtiva?.texto ?? "");

  const renderLinha = (l: number, fixa: boolean) => {
    const linha = aba.linhas[l] ?? [];
    const topFixo = fixa ? ALTURA_LINHA + l * ALTURA_LINHA : undefined;
    const topAbs = !fixa ? ALTURA_LINHA + l * ALTURA_LINHA : undefined;

    return (
      <div
        key={l}
        role="row"
        aria-rowindex={l + 1}
        className={[
          "tb-planilha__linha",
          fixa ? "tb-planilha__linha--fixa" : "",
          fixa && l === congeladasLinha - 1 ? "tb-planilha__linha--borda-fixa" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        style={{
          height: ALTURA_LINHA,
          top: fixa ? topFixo : topAbs,
          width: posColunas.larguraTotal,
        }}
      >
        <div
          role="rowheader"
          className={[
            "tb-planilha__num-linha",
            l >= norm.l1 && l <= norm.l2 ? "tb-planilha__num-linha--ativo" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          style={{ width: LARGURA_NUM_LINHA }}
          onClick={() => setFaixa({ inicio: { linha: l, coluna: 0 }, fim: { linha: l, coluna: Math.max(0, numCols - 1) } })}
        >
          {l + 1}
        </div>

        {larguras.map((larg, c) => {
          const chave = `${l}:${c}`;
          if (mapaJuncoes.cobertas.has(chave)) return null;
          const juncao = mapaJuncoes.inicio.get(chave);
          const colSpan = juncao?.colSpan ?? 1;
          const rowSpan = juncao?.rowSpan ?? 1;
          let larguraCel = larg;
          for (let k = 1; k < colSpan; k++) {
            larguraCel += larguras[c + k] ?? LARGURA_COL_PADRAO;
          }
          const cel = linha[c];
          const selecionada = l >= norm.l1 && l <= norm.l2 && c >= norm.c1 && c <= norm.c2;
          const ativa = l === faixa.inicio.linha && c === faixa.inicio.coluna;
          const colFixa = c < congeladasCol;

          return (
            <div
              key={c}
              role="gridcell"
              aria-colindex={c + 1}
              aria-selected={selecionada}
              className={[
                "tb-planilha__celula",
                cel?.negrito ? "tb-planilha__celula--negrito" : "",
                cel?.alinhar ? `tb-planilha__celula--${cel.alinhar}` : "",
                cel?.tipo === "erro" ? "tb-planilha__celula--erro" : "",
                cel?.fundo ? "tb-planilha__celula--com-fundo" : "",
                selecionada ? "tb-planilha__celula--sel" : "",
                ativa ? "tb-planilha__celula--ativa" : "",
                colFixa ? "tb-planilha__celula--col-fixa" : "",
                colFixa && c === congeladasCol - 1 ? "tb-planilha__celula--borda-col-fixa" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              style={{
                left: colFixa ? posColunas.pos[c] : posColunas.pos[c],
                width: larguraCel,
                height: rowSpan > 1 ? rowSpan * ALTURA_LINHA : ALTURA_LINHA,
                ...(cel?.fundo ? { "--fundo-celula-arquivo": cel.fundo } as React.CSSProperties : {}),
              }}
              onPointerDown={(ev) => {
                if (ev.button !== 0) return;
                gradeRef.current?.focus();
                if (ev.shiftKey) {
                  setFaixa((f) => ({ inicio: f.inicio, fim: { linha: l, coluna: c } }));
                } else {
                  setFaixa({ inicio: { linha: l, coluna: c }, fim: { linha: l, coluna: c } });
                  setArrastando(true);
                }
              }}
              onPointerEnter={() => {
                if (arrastando) {
                  setFaixa((f) => ({ inicio: f.inicio, fim: { linha: l, coluna: c } }));
                }
              }}
              title={cel?.formula ? `${cel.formula} = ${cel.texto}` : cel?.texto}
            >
              <span className="tb-planilha__texto">{cel?.texto ?? ""}</span>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="tb-planilha" aria-label={`Planilha ${nome}`}>
      <div className="tb-planilha__barra-formula">
        <span className="tb-planilha__ref" aria-label="Célula selecionada">
          {numLinhas > 0 ? nomeRefFaixa(faixa) : "A1"}
        </span>
        <div className="tb-planilha__formula-valor" title={textoBarra}>
          {celulaAtiva?.formula ? (
            <>
              <span className="tb-planilha__formula-codigo">{celulaAtiva.formula}</span>
              <span className="tb-planilha__formula-res">{celulaAtiva.texto}</span>
            </>
          ) : (
            <span>{celulaAtiva?.texto || " "}</span>
          )}
        </div>
        <Dica texto={copiado ? "Copiado" : "Copiar seleção"} teclas={["Ctrl", "C"]}>
          <BotaoIcone rotulo="Copiar seleção" tamanho={28} onClick={() => void copiarFaixa()} disabled={numLinhas === 0}>
            {copiado ? <Check size={14} /> : <Copy size={14} />}
          </BotaoIcone>
        </Dica>
      </div>

      {numLinhas === 0 ? (
        <div className="tb-planilha__corpo-vazio" role="status">
          <AvatarBot forma="bola" cor="cinza" tamanho={48} humor="descanso" reage={false} />
          <p className="tb-planilha__vazio-titulo">Esta aba está vazia</p>
          <p className="tb-planilha__vazio-texto">Não há linhas preenchidas em “{aba.nome}”.</p>
        </div>
      ) : (
        <div
          ref={gradeRef}
          role="grid"
          aria-label={`Aba ${aba.nome}`}
          aria-rowcount={numLinhas}
          aria-colcount={numCols}
          tabIndex={0}
          className="tb-planilha__grade rolavel"
          onKeyDown={aoTeclar}
          onScroll={(e) => setRolagemTopo(e.currentTarget.scrollTop)}
        >
          <div
            className="tb-planilha__palco"
            style={{
              height: ALTURA_LINHA + numLinhas * ALTURA_LINHA,
              width: posColunas.larguraTotal,
            }}
          >
            {/* Cabeçalho de letras das colunas */}
            <div role="row" className="tb-planilha__cabecalho" style={{ height: ALTURA_LINHA, width: posColunas.larguraTotal }}>
              <div
                className="tb-planilha__canto"
                style={{ width: LARGURA_NUM_LINHA }}
                onClick={() =>
                  setFaixa({
                    inicio: { linha: 0, coluna: 0 },
                    fim: { linha: Math.max(0, numLinhasDados - 1), coluna: Math.max(0, numColsDados - 1) },
                  })
                }
                title="Selecionar dados"
              />
              {larguras.map((larg, c) => (
                <div
                  key={c}
                  role="columnheader"
                  className={[
                    "tb-planilha__col-letra",
                    c >= norm.c1 && c <= norm.c2 ? "tb-planilha__col-letra--ativa" : "",
                    c < congeladasCol ? "tb-planilha__col-letra--fixa" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  style={{ left: posColunas.pos[c], width: larg }}
                  onClick={() => setFaixa({ inicio: { linha: 0, coluna: c }, fim: { linha: numLinhas - 1, coluna: c } })}
                >
                  {letraColuna(c)}
                </div>
              ))}
            </div>

            {/* Linhas congeladas */}
            {Array.from({ length: congeladasLinha }, (_, l) => renderLinha(l, true))}

            {/* Linhas virtualizadas */}
            {Array.from({ length: Math.max(0, fimVisivel - inicioVisivel) }, (_, idx) =>
              renderLinha(inicioVisivel + idx, false),
            )}
          </div>
        </div>
      )}

      <footer className="tb-planilha__rodape">
        <div role="tablist" aria-label="Abas da planilha" className="tb-planilha__abas rolavel">
          {previa.abas.map((item, idx) => (
            <button
              key={`${item.nome}-${idx}`}
              type="button"
              role="tab"
              aria-selected={idx === abaIdx}
              className={["tb-planilha__aba", idx === abaIdx ? "tb-planilha__aba--ativa" : ""].filter(Boolean).join(" ")}
              onClick={() => setAbaIdx(idx)}
            >
              {item.nome}
            </button>
          ))}
        </div>

        <div className="tb-planilha__metricas" aria-live="polite">
          {aba.cortada && (
            <span className="tb-planilha__aviso-corte">
              <Info size={13} />
              Mostrando {aba.linhas.length.toLocaleString("pt-BR")} de {aba.totalLinhas.toLocaleString("pt-BR")} linhas
            </span>
          )}
          {/* Como nas planilhas de sempre: soma e contagem só dizem algo com mais de uma célula. */}
          {resumoSelecao?.varias && resumoSelecao.contagem > 0 && (
            <>
              {resumoSelecao.numericos > 0 && (
                <>
                  <span className="tb-planilha__metrica">
                    Soma <strong>{formatarNumeroBr(resumoSelecao.soma)}</strong>
                  </span>
                  <span className="tb-planilha__metrica">
                    Média <strong>{formatarNumeroBr(resumoSelecao.media)}</strong>
                  </span>
                </>
              )}
              <span className="tb-planilha__metrica">
                Contagem <strong>{resumoSelecao.contagem.toLocaleString("pt-BR")}</strong>
              </span>
            </>
          )}
        </div>
      </footer>
    </div>
  );
}
