// Adaptado de OpenMausBot (Apache-2.0): src/components/file-viewers/PdfViewer.tsx (carregamento de worker via ?url e janela de páginas visíveis).
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";
import {
  GlobalWorkerOptions,
  TextLayer,
  getDocument,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
  type PDFPageProxy,
  type RenderTask,
} from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { PreviaPdf } from "@comum/documento";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Dica } from "@/componentes/Dica";
import "./VisorPdf.css";

GlobalWorkerOptions.workerSrc = workerUrl;

interface Props {
  url: string;
  nome: string;
  previa: PreviaPdf;
  aoBaixar?: () => void;
}

const PASSOS_ZOOM = [0.5, 0.67, 0.8, 0.9, 1, 1.15, 1.25, 1.5, 1.75, 2, 2.5];
const ESPACO_PAGINA = 16;
const MARGEM_VISIVEL = 700;

export default function VisorPdf({ url, nome, previa, aoBaixar }: Props) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [paginaAtual, setPaginaAtual] = useState(1);
  const [campoPagina, setCampoPagina] = useState("1");
  const [faixaVisivel, setFaixaVisivel] = useState<[number, number]>([1, Math.min(3, previa.paginas)]);
  const [larguraArea, setLarguraArea] = useState(760);
  const areaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelado = false;
    let tarefa: PDFDocumentLoadingTask | null = null;
    setPdf(null);
    setErro(null);

    void (async () => {
      try {
        const resp = await fetch(url, { credentials: "same-origin" });
        if (!resp.ok) throw new Error("Não foi possível carregar o PDF.");
        const bytes = new Uint8Array(await resp.arrayBuffer());
        if (cancelado) return;
        tarefa = getDocument({
          data: bytes,
          enableXfa: false,
        });
        const doc = await tarefa.promise;
        if (!cancelado) setPdf(doc);
      } catch {
        if (!cancelado) setErro("Não foi possível exibir este PDF aqui. Baixe para abrir no seu computador.");
      }
    })();

    return () => {
      cancelado = true;
      void tarefa?.destroy();
    };
  }, [url]);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const medir = () => setLarguraArea(Math.max(240, el.clientWidth - 32));
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => obs.disconnect();
  }, [pdf]);

  const totalPaginas = pdf?.numPages ?? previa.paginas;
  const larguraBase = previa.largura || 595;
  const alturaBase = previa.altura || 842;
  const escalaAjuste = Math.min(1.5, Math.max(0.35, Math.min(larguraArea, 920) / larguraBase));
  const escala = escalaAjuste * zoom;
  const larguraPagPx = Math.floor(larguraBase * escala);
  const alturaPagPx = Math.floor(alturaBase * escala);
  const passoPagina = alturaPagPx + ESPACO_PAGINA;

  const atualizarVisiveis = useCallback(() => {
    const el = areaRef.current;
    if (!el || totalPaginas < 1) return;
    const topo = el.scrollTop;
    const alt = el.clientHeight || 600;
    const centro = topo + alt * 0.35;
    const atual = Math.max(1, Math.min(totalPaginas, Math.floor(centro / passoPagina) + 1));
    const primeira = Math.max(1, Math.floor((topo - MARGEM_VISIVEL) / passoPagina) + 1);
    const ultima = Math.min(totalPaginas, Math.ceil((topo + alt + MARGEM_VISIVEL) / passoPagina));
    setPaginaAtual(atual);
    setFaixaVisivel((ant) => (ant[0] === primeira && ant[1] === ultima ? ant : [primeira, ultima]));
  }, [totalPaginas, passoPagina]);

  useEffect(() => {
    atualizarVisiveis();
  }, [atualizarVisiveis, pdf]);

  useEffect(() => {
    setCampoPagina(String(paginaAtual));
  }, [paginaAtual]);

  const irParaPagina = (num: number) => {
    const destino = Math.max(1, Math.min(totalPaginas, num));
    if (areaRef.current) {
      areaRef.current.scrollTop = (destino - 1) * passoPagina;
    }
    setPaginaAtual(destino);
    setCampoPagina(String(destino));
  };

  const mudarZoom = (delta: 1 | -1) => {
    const idx = PASSOS_ZOOM.findIndex((z) => z >= zoom - 0.001);
    const baseIdx = idx === -1 ? PASSOS_ZOOM.length - 1 : idx;
    const prox = PASSOS_ZOOM[Math.max(0, Math.min(PASSOS_ZOOM.length - 1, baseIdx + delta))];
    if (prox) setZoom(prox);
  };

  const aoTeclar = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === "=" || e.key === "+")) {
      e.preventDefault();
      mudarZoom(1);
    } else if ((e.ctrlKey || e.metaKey) && e.key === "-") {
      e.preventDefault();
      mudarZoom(-1);
    }
  };

  const paginasRenderizadas = useMemo(() => {
    const lista: number[] = [];
    for (let n = faixaVisivel[0]; n <= faixaVisivel[1]; n++) {
      if (n >= 1 && n <= totalPaginas) lista.push(n);
    }
    return lista;
  }, [faixaVisivel, totalPaginas]);

  if (erro) {
    return (
      <div className="tb-pdf tb-pdf--estado" role="alert">
        <p className="tb-pdf__mensagem">{erro}</p>
        {aoBaixar && (
          <Botao variante="primario" onClick={aoBaixar}>
            Baixar arquivo
          </Botao>
        )}
      </div>
    );
  }

  return (
    <div className="tb-pdf" data-pdf-viewer aria-label={`PDF ${nome}`} onKeyDown={aoTeclar}>
      <div className="tb-pdf__barra">
        <form
          className="tb-pdf__ir"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number.parseInt(campoPagina, 10);
            irParaPagina(Number.isFinite(n) ? n : paginaAtual);
          }}
        >
          <span className="tb-pdf__rotulo">Página</span>
          <input
            aria-label="Ir para a página"
            inputMode="numeric"
            className="tb-pdf__campo"
            value={campoPagina}
            onChange={(e) => setCampoPagina(e.target.value)}
            onBlur={() => setCampoPagina(String(paginaAtual))}
          />
          <span className="tb-pdf__total">de {totalPaginas}</span>
        </form>

        <div className="tb-pdf__zoom">
          <Dica texto="Diminuir zoom">
            <BotaoIcone
              rotulo="Diminuir zoom"
              tamanho={28}
              disabled={zoom <= PASSOS_ZOOM[0]!}
              onClick={() => mudarZoom(-1)}
            >
              <Minus size={14} />
            </BotaoIcone>
          </Dica>
          <button
            type="button"
            className="tb-pdf__zoom-valor"
            title="Ajustar à largura"
            onClick={() => setZoom(1)}
          >
            {Math.round(zoom * 100)}%
          </button>
          <Dica texto="Aumentar zoom">
            <BotaoIcone
              rotulo="Aumentar zoom"
              tamanho={28}
              disabled={zoom >= PASSOS_ZOOM[PASSOS_ZOOM.length - 1]!}
              onClick={() => mudarZoom(1)}
            >
              <Plus size={14} />
            </BotaoIcone>
          </Dica>
          {zoom !== 1 && (
            <Dica texto="Ajustar à largura">
              <BotaoIcone rotulo="Ajustar à largura" tamanho={28} onClick={() => setZoom(1)}>
                <RotateCcw size={13} />
              </BotaoIcone>
            </Dica>
          )}
        </div>
      </div>

      <div ref={areaRef} className="tb-pdf__area rolavel" onScroll={atualizarVisiveis}>
        {!pdf ? (
          <div className="tb-pdf__carregando" role="status">
            <div
              className="tb-pdf__esqueleto-folha"
              style={{ width: Math.min(larguraPagPx, 680), height: Math.min(alturaPagPx, 860) }}
            />
          </div>
        ) : (
          <div
            className="tb-pdf__lista"
            style={{
              height: Math.max(alturaPagPx, totalPaginas * passoPagina - ESPACO_PAGINA),
              width: Math.max(larguraPagPx, 200),
            }}
          >
            {paginasRenderizadas.map((num) => (
              <div
                key={num}
                className="tb-pdf__slot"
                style={{ top: (num - 1) * passoPagina }}
              >
                <PaginaPdf
                  pdf={pdf}
                  numero={num}
                  escala={escala}
                  larguraFallback={larguraPagPx}
                  alturaFallback={alturaPagPx}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function PaginaPdf({
  pdf,
  numero,
  escala,
  larguraFallback,
  alturaFallback,
}: {
  pdf: PDFDocumentProxy;
  numero: number;
  escala: number;
  larguraFallback: number;
  alturaFallback: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textoRef = useRef<HTMLDivElement>(null);
  const [pagina, setPagina] = useState<PDFPageProxy | null>(null);

  useEffect(() => {
    let cancelado = false;
    void pdf
      .getPage(numero)
      .then((p) => {
        if (!cancelado) setPagina(p);
      })
      .catch(() => undefined);
    return () => {
      cancelado = true;
    };
  }, [pdf, numero]);

  const viewport = useMemo(() => pagina?.getViewport({ scale: escala }) ?? null, [pagina, escala]);

  useEffect(() => {
    if (!pagina || !viewport || !canvasRef.current || !textoRef.current) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const canvas = canvasRef.current;
    canvas.width = Math.floor(viewport.width * dpr);
    canvas.height = Math.floor(viewport.height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const render: RenderTask = pagina.render({
      canvas,
      canvasContext: ctx,
      viewport,
      transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0],
    });
    render.promise.catch(() => undefined);

    const camada = textoRef.current;
    camada.replaceChildren();
    camada.style.setProperty("--scale-factor", String(escala));
    const camadaTexto = new TextLayer({
      textContentSource: pagina.streamTextContent(),
      container: camada,
      viewport,
    });
    void camadaTexto.render().catch(() => undefined);

    return () => {
      render.cancel();
      camadaTexto.cancel();
      canvas.width = 0;
      canvas.height = 0;
      camada.replaceChildren();
    };
  }, [pagina, viewport, escala]);

  const larg = viewport ? Math.floor(viewport.width) : larguraFallback;
  const alt = viewport ? Math.floor(viewport.height) : alturaFallback;

  return (
    <div
      className="tb-pdf__pagina"
      data-pdf-page={numero}
      style={{ width: larg, height: alt }}
    >
      <canvas ref={canvasRef} aria-hidden="true" className="tb-pdf__canvas" />
      <div ref={textoRef} className="textLayer" />
    </div>
  );
}
