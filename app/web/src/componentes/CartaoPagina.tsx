import { useEffect, useState } from "react";
import { Database, Pin } from "lucide-react";
import type { ItemBiblioteca } from "@comum/tipos";
import { PreviaDoArquivo } from "@/componentes/documento/PreviaDoArquivo";
import { IconeItem } from "@/componentes/IconeItem";
import { formatoDoNome, nomeDoDocumento, ROTULO_DO_FORMATO } from "@/estado/documento";
import { formatarTamanho } from "@/estado/util";
import { aplicarTemaNoHtml, temaEfetivoAtual, urlMiniaturaItem, urlPaginaComOpcoes } from "@/telas/VisorPagina.ponte";
import "./CartaoPagina.css";

interface Props {
  item: ItemBiblioteca;
  htmlLocal?: string;
  aoAbrir: () => void;
}

export function CartaoPagina({ item, htmlLocal, aoAbrir }: Props) {
  const ehPagina = item.tipo === "pagina";
  const ehImagem = item.tipo === "imagem";
  const [tema, setTema] = useState<"claro" | "escuro">(temaEfetivoAtual);
  const [semMiniatura, setSemMiniatura] = useState(false);

  useEffect(() => {
    const obs = new MutationObserver(() => {
      const novo = temaEfetivoAtual();
      setTema(novo);
      setSemMiniatura(false);
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
    return () => obs.disconnect();
  }, []);

  const documento = nomeDoDocumento(item);
  const formato = documento ? formatoDoNome(documento) : null;
  const rotuloDoArquivo = formato ? ROTULO_DO_FORMATO[formato] : "Arquivo";
  const miniaturaSrc = ehPagina && item.url && !semMiniatura ? urlMiniaturaItem(item, tema) : "";
  const iframeSrc = ehPagina && item.url ? urlPaginaComOpcoes(item.url, { tema, quadro: true }) : undefined;

  return (
    <button type="button" className="tb-cartao-pagina" onClick={aoAbrir}>
      {ehPagina && (
        <div className="tb-cartao-pagina__previa">
          {miniaturaSrc ? (
            <img
              src={miniaturaSrc}
              alt={`Prévia de ${item.nome}`}
              className="tb-cartao-pagina__thumb"
              loading="lazy"
              onError={() => setSemMiniatura(true)}
            />
          ) : (
            <iframe
              title={item.nome}
              className="tb-cartao-pagina__iframe"
              sandbox="allow-scripts"
              src={iframeSrc}
              srcDoc={!item.url ? aplicarTemaNoHtml(htmlLocal, tema) : undefined}
              tabIndex={-1}
            />
          )}
          <div className="tb-cartao-pagina__degrade" aria-hidden="true" />
        </div>
      )}
      {documento && item.url && (
        <div className="tb-cartao-pagina__documento">
          <PreviaDoArquivo item={item} />
        </div>
      )}
      {ehImagem && item.url && (
        <div className="tb-cartao-pagina__imagem">
          <img src={item.url} alt={item.nome} loading="lazy" />
        </div>
      )}
      <div className="tb-cartao-pagina__rodape">
        <span className="tb-cartao-pagina__icone">
          <IconeItem tipo={item.tipo} nome={documento ?? undefined} tamanho={20} />
        </span>
        <span className="tb-cartao-pagina__meta">
          <span className="tb-cartao-pagina__linha-nome">
            <span className="tb-cartao-pagina__nome">{item.nome}</span>
            {item.fixado && (
              <span className="tb-cartao-pagina__fixado" aria-label="Fixado">
                <Pin size={12} />
              </span>
            )}
          </span>
          <span className="tb-cartao-pagina__tipo">
            <span>{ehPagina ? "Página" : ehImagem ? "Imagem" : `${rotuloDoArquivo} · ${formatarTamanho(item.tamanho)}`}</span>
            {item.guardaDados && (
              <span className="tb-cartao-pagina__selo">
                <Database size={11} aria-hidden="true" />
                Guarda dados
              </span>
            )}
          </span>
        </span>
      </div>
    </button>
  );
}
