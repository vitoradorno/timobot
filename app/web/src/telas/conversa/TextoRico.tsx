/** O texto de uma mensagem com acabamento: código com nome e copiar, tabela que rola, links que dizem aonde vão. */
import { isValidElement, memo, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactMarkdown, { type Components, defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowRight, Check, Copy, Globe } from "lucide-react";
import { IconeItem } from "@/componentes/IconeItem";
import { copiar as copiarParaAreaDeTransferencia } from "@/estado/copiar";
import { useLoja } from "@/estado/loja";
import { pedacosComSkill } from "@/telas/CampoMensagem.logica";
import { nomeDaLinguagem, realcar } from "./realce";
import { dominioDe } from "./textoLimpo";
import "./TextoRico.css";

interface NoDoTexto {
  type: string;
  value?: string;
  children?: NoDoTexto[];
  data?: { hName: string; hProperties: { className: string[] } };
}

/** "/apelido" de uma skill ligada vira um trecho marcado. Código fica de fora porque não tem texto como filho. */
const comSkills = (apelidos: ReadonlySet<string>) => () =>
  function andar(no: NoDoTexto) {
    no.children = no.children?.flatMap((filho): NoDoTexto[] => {
      const pedacos = filho.type === "text" && filho.value ? pedacosComSkill(filho.value, apelidos) : null;
      if (!pedacos) {
        andar(filho);
        return [filho];
      }
      return pedacos.map((p) =>
        p.skill
          ? { type: "emphasis", data: { hName: "span", hProperties: { className: ["tb-skill-chamada"] } }, children: [{ type: "text", value: p.texto }] }
          : { type: "text", value: p.texto },
      );
    });
  };

/** "R$ 84,00" não quebra entre o cifrão e o número. Código fica como veio. */
const precoInteiro = () =>
  function andar(no: NoDoTexto) {
    if (no.type === "text" && no.value) no.value = no.value.replace(/R\$ (?=\d)/g, "R$\u00a0");
    no.children?.forEach((filho) => andar(filho));
  };

/** Numa conversa, Enter quer dizer outra linha. O Markdown puro juntaria "**Título**" com a frase de baixo. */
const linhaPorLinha = () =>
  function andar(no: NoDoTexto) {
    no.children = no.children?.flatMap((filho) => {
      if (filho.type !== "text" || !filho.value?.includes("\n")) {
        andar(filho);
        return [filho];
      }
      const linhas = filho.value.split(/\r?\n/);
      return linhas.flatMap((value, i): NoDoTexto[] => [...(i ? [{ type: "break" }] : []), ...(value ? [{ type: "text", value }] : [])]);
    });
  };

export function BlocoDeCodigo({ codigo, linguagem }: { codigo: string; linguagem: string }) {
  const [copiado, setCopiado] = useState(false);
  const volta = useRef<number | null>(null);
  useEffect(() => () => window.clearTimeout(volta.current ?? undefined), []);

  const copiar = async () => {
    if (!(await copiarParaAreaDeTransferencia(codigo))) return;
    setCopiado(true);
    window.clearTimeout(volta.current ?? undefined);
    volta.current = window.setTimeout(() => setCopiado(false), 1600);
  };

  return (
    <div className="tb-codigo">
      <div className="tb-codigo__topo">
        <span>{nomeDaLinguagem(linguagem)}</span>
        <button type="button" className="tb-codigo__copiar" onClick={() => void copiar()}>
          {copiado ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
          {/* As duas palavras ocupam o mesmo lugar: o botão não muda de largura ao copiar. */}
          <span className="tb-codigo__rotulo" aria-live="polite">
            <span data-oculto={copiado}>Copiar</span>
            <span data-oculto={!copiado}>Copiado</span>
          </span>
        </button>
      </div>
      <pre tabIndex={0} aria-label={`Código em ${nomeDaLinguagem(linguagem)}`}>
        <code>
          {realcar(codigo, linguagem).map((t, i) =>
            t.tipo === "normal" ? t.valor : (
              <span key={i} className={`tb-cor-${t.tipo}`}>
                {t.valor}
              </span>
            ),
          )}
        </code>
      </pre>
    </div>
  );
}

/** Tabela larga rola de lado, com sombra na borda que ainda esconde coluna; o cabeçalho fica no alto. */
function Tabela({ children }: { children: ReactNode }) {
  const caixa = useRef<HTMLDivElement>(null);
  const [sobra, setSobra] = useState({ esquerda: false, direita: false });

  const medir = () => {
    const el = caixa.current;
    if (!el) return;
    const esquerda = el.scrollLeft > 1;
    const direita = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setSobra((s) => (s.esquerda === esquerda && s.direita === direita ? s : { esquerda, direita }));
  };

  useLayoutEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const olho = new ResizeObserver(medir);
    olho.observe(el);
    if (el.firstElementChild) olho.observe(el.firstElementChild);
    return () => olho.disconnect();
  }, []);

  return (
    <div className="tb-tabela" data-esquerda={sobra.esquerda || undefined} data-direita={sobra.direita || undefined}>
      <div
        ref={caixa}
        className="tb-tabela__rolagem rolavel"
        onScroll={medir}
        tabIndex={sobra.esquerda || sobra.direita ? 0 : undefined}
        role={sobra.esquerda || sobra.direita ? "region" : undefined}
        aria-label={sobra.esquerda || sobra.direita ? "Tabela, role para ver o resto" : undefined}
      >
        <table>{children}</table>
      </div>
    </div>
  );
}

function ChipBiblioteca({ rotulo }: { rotulo: string }) {
  const abrir = () => useLoja.getState().definirPainelDireito(true, "biblioteca");
  return (
    <button type="button" className="tb-chip" onClick={abrir} title="Mostrar no painel direito">
      <Globe size={13} className="tb-chip__icone" aria-hidden="true" />
      <span>{rotulo}</span>
      <ArrowRight size={12} className="tb-chip__icone" aria-hidden="true" />
    </button>
  );
}

const LOCAL = /^(\/e\/[^/]+)?\/(arquivos|anexos)\//;

const COMPONENTES: Components = {
  a: ({ href, children }) => {
    if (href === "timobot://biblioteca") return <ChipBiblioteca rotulo={String(children)} />;
    if (href?.startsWith("timobot://item/")) {
      const id = href.slice("timobot://item/".length);
      return (
        <button type="button" className="tb-chip" onClick={() => useLoja.getState().abrirVisorItem(id)}>
          <IconeItem tipo="pagina" tamanho={14} />
          <span>{children}</span>
        </button>
      );
    }
    const dominio = href ? dominioDe(href) : null;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" title={dominio ? `Abre em ${dominio}` : undefined}>
        {children}
      </a>
    );
  },
  // Imagem de fora vira link: carregar sozinha entregaria o que estiver escrito no endereço dela.
  img: ({ src, alt }) => {
    const endereco = typeof src === "string" ? src : "";
    if (LOCAL.test(endereco)) return <img src={endereco} alt={alt ?? ""} loading="lazy" />;
    const dominio = dominioDe(endereco);
    if (!dominio) return <>{alt}</>;
    return (
      <a href={endereco} target="_blank" rel="noopener noreferrer" title={`Abre em ${dominio}`}>
        {alt || "Abrir imagem"}
      </a>
    );
  },
  pre: ({ children }) => {
    const filho = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children : null;
    const linguagem = /language-([\w+-]+)/.exec(filho?.props.className ?? "")?.[1] ?? "";
    const codigo = String(filho?.props.children ?? "").replace(/\n$/, "");
    return <BlocoDeCodigo codigo={codigo} linguagem={linguagem} />;
  },
  table: ({ children }) => <Tabela>{children}</Tabela>,
};

/** Marcações internas [[biblioteca|Rótulo]] e [[item:id|Rótulo]] viram links que o app entende. */
const preparar = (texto: string) =>
  texto
    .replace(/\[\[biblioteca\|([^\]]+)\]\]/g, "[$1](timobot://biblioteca)")
    .replace(/\[\[item:([^|\]]+)\|([^\]]+)\]\]/g, "[$2](timobot://item/$1)");

/** Memorizado pelo texto: numa conversa longa, só a resposta que está chegando é lida de novo. */
export const TextoRico = memo(function TextoRico({
  texto,
  chegando = false,
  apelidos,
}: {
  texto: string;
  chegando?: boolean;
  apelidos?: ReadonlySet<string>;
}) {
  return (
    <div className={chegando ? "tb-markdown tb-markdown--chegando" : "tb-markdown"}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, precoInteiro, ...(apelidos ? [comSkills(apelidos)] : []), linhaPorLinha]}
        urlTransform={(url) => (url.startsWith("timobot://") ? url : defaultUrlTransform(url))}
        components={COMPONENTES}
      >
        {preparar(texto)}
      </ReactMarkdown>
    </div>
  );
});
