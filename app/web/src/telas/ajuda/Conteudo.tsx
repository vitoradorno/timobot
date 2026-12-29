import { isValidElement, useEffect, useRef, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components, defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUpRight, Check, Copy, Lightbulb, TriangleAlert } from "lucide-react";
import { copiar } from "@/estado/copiar";
import { useLoja } from "@/estado/loja";
import { fotoDoManual } from "./artigos";
import { appAberto, fazerNoApp, ROTULO_DA_ACAO } from "./acoes";
import { rotuloDaTecla } from "./atalhos";
import { ancora, lerBlocos, type Secao, textoSimples } from "./manual";
import { abrirAjuda } from "./rota";
import "./Conteudo.css";

/** `{{Ctrl}}` no texto vira uma tecla desenhada. */
const comTeclas = (md: string) => md.replace(/\{\{([^}]+|\})\}\}/g, (_, t: string) => `\`kbd:${t}\``);

const textoDe = (no: ReactNode): string => {
  if (typeof no === "string" || typeof no === "number") return String(no);
  if (Array.isArray(no)) return no.map(textoDe).join("");
  return isValidElement<{ children?: ReactNode }>(no) ? textoDe(no.props.children) : "";
};

function Pedido({ texto }: { texto: string }) {
  const [copiou, setCopiou] = useState(false);
  useEffect(() => {
    if (!copiou) return;
    const t = setTimeout(() => setCopiou(false), 1800);
    return () => clearTimeout(t);
  }, [copiou]);
  return (
    <figure className="tb-manual__pedido">
      <p>{texto}</p>
      <button type="button" onClick={() => void copiar(texto).then((deu) => setCopiou(deu))}>
        {copiou ? <Check size={14} /> : <Copy size={14} />}
        <span aria-live="polite">{copiou ? "Copiado" : "Copiar"}</span>
      </button>
    </figure>
  );
}

function Foto({ nome, alt }: { nome: string; alt: string }) {
  const tema = useLoja((s) => s.preferencias.tema);
  const [doDocumento, setDoDocumento] = useState(() => document.documentElement.dataset.tema);
  useEffect(() => {
    const olho = new MutationObserver(() => setDoDocumento(document.documentElement.dataset.tema));
    olho.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
    return () => olho.disconnect();
  }, []);
  const escuro = tema === "escuro" || doDocumento === "escuro";
  const foto = fotoDoManual(nome);
  const src = (escuro ? foto.escuro : foto.claro) ?? foto.claro;
  // No celular a foto fica pequena: tocar abre em tamanho cheio.
  return src ? (
    <a className="tb-manual__foto" href={src} target="_blank" rel="noreferrer" title="Abrir a foto maior">
      <img src={src} alt={alt} loading="lazy" />
    </a>
  ) : null;
}

/** Os componentes do Markdown. Os ids de seção vêm prontos, na mesma ordem em que aparecem. */
function componentes(proximoId: (texto: string) => string): Components {
  const titulo =
    (Marca: "h2" | "h3") =>
    ({ children }: { children?: ReactNode }) => (
      <Marca id={proximoId(textoDe(children))} tabIndex={-1}>
        {children}
      </Marca>
    );
  return {
    h2: titulo("h2"),
    h3: titulo("h3"),
    a: ({ href = "", children }) => {
      const interno = /^\/ajuda(?:\/([a-z0-9-]+))?(?:#([a-z0-9-]+))?$/.exec(href);
      if (!interno) {
        return (
          <a href={href} target="_blank" rel="noreferrer">
            {children}
          </a>
        );
      }
      return (
        <a
          href={href}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            abrirAjuda(interno[1] ?? null, interno[2] ?? null);
          }}
        >
          {children}
        </a>
      );
    },
    img: ({ src, alt }) => (typeof src === "string" && src.startsWith("fotos/") ? <Foto nome={src.slice(6)} alt={alt ?? ""} /> : null),
    code: ({ className, children }) => {
      const texto = textoDe(children);
      if (texto.startsWith("kbd:")) return <kbd className="tb-tecla">{rotuloDaTecla(texto.slice(4) === "Ctrl" ? "Mod" : texto.slice(4))}</kbd>;
      return <code className={className}>{children}</code>;
    },
    pre: ({ children }) => {
      const filho = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children : null;
      if (filho?.props.className === "language-pedido") return <Pedido texto={textoDe(filho.props.children).trimEnd()} />;
      return <pre>{children}</pre>;
    },
    table: ({ children }) => (
      <div className="tb-manual__tabela">
        <table>{children}</table>
      </div>
    ),
  };
}

const Markdown = ({ md, mapa }: { md: string; mapa: Components }) => (
  <ReactMarkdown remarkPlugins={[remarkGfm]} components={mapa} urlTransform={(u) => (u.startsWith("fotos/") ? u : defaultUrlTransform(u))}>
    {comTeclas(md)}
  </ReactMarkdown>
);

/** O corpo de um artigo: texto, dicas, cuidados e os "experimente". */
export function Conteudo({ corpo, secoes }: { corpo: string; secoes: Secao[] }) {
  const raiz = useRef<HTMLDivElement>(null);
  // No celular a tabela vira uma ficha por linha, e cada célula precisa saber o nome da coluna.
  useEffect(() => {
    for (const tabela of raiz.current?.querySelectorAll("table") ?? []) {
      const nomes = [...tabela.querySelectorAll("thead th")].map((th) => th.textContent ?? "");
      for (const linha of tabela.querySelectorAll("tbody tr")) {
        [...linha.children].forEach((celula, i) => celula.setAttribute("data-coluna", nomes[i] ?? ""));
      }
    }
  }, [corpo]);

  const vistos = new Set<string>();
  const proximoId = (texto: string) => {
    const secao = secoes.find((s) => !vistos.has(s.id) && s.texto === textoSimples(texto));
    const id = secao?.id ?? ancora(texto);
    vistos.add(id);
    return id;
  };
  const mapa = componentes(proximoId);
  const noApp = appAberto();

  return (
    <div className="tb-manual" ref={raiz}>
      {lerBlocos(corpo).map((bloco, i) => {
        if (bloco.tipo === "texto") return <Markdown key={i} md={bloco.md} mapa={mapa} />;
        if (bloco.tipo === "experimente") {
          return (
            <aside key={i} className="tb-manual__experimente" aria-label="Experimente">
              <p className="tb-manual__rotulo">Experimente</p>
              <Markdown md={bloco.md} mapa={mapa} />
              {noApp && (
                <button type="button" className="tb-manual__fazer" onClick={() => void fazerNoApp(bloco.acao, bloco.pedido)}>
                  {ROTULO_DA_ACAO[bloco.acao]}
                  <ArrowUpRight size={15} />
                </button>
              )}
            </aside>
          );
        }
        const cuidado = bloco.tipo === "cuidado";
        return (
          <aside key={i} className={`tb-manual__aviso ${cuidado ? "tb-manual__aviso--cuidado" : ""}`} aria-label={cuidado ? "Cuidado" : "Dica"}>
            {cuidado ? <TriangleAlert size={16} /> : <Lightbulb size={16} />}
            <div>
              <Markdown md={bloco.md} mapa={mapa} />
            </div>
          </aside>
        );
      })}
    </div>
  );
}
