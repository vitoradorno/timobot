import { Suspense, lazy, useEffect } from "react";
import { Download, RefreshCw } from "lucide-react";
import type { PreviaDeDocumento } from "@comum/documento";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { chaveOrigem, useDocumentos, type OrigemDocumento } from "@/estado/documento";
import { VisorPlanilha } from "./VisorPlanilha";
import { VisorSlides } from "./VisorSlides";
import { VisorTexto } from "./VisorTexto";
import "./VisorDeDocumento.css";

const VisorPdf = lazy(() => import("./VisorPdf"));

export interface PropsVisorDeDocumento {
  origem: OrigemDocumento;
  url?: string;
  nome: string;
  aoBaixar?: () => void;
}

function tipoEsqueletoPorNome(nome: string): "planilha" | "slides" | "texto" {
  const baixo = nome.toLowerCase();
  if (baixo.endsWith(".xlsx") || baixo.endsWith(".csv") || baixo.endsWith(".tsv")) return "planilha";
  if (baixo.endsWith(".pptx")) return "slides";
  return "texto";
}

function EsqueletoDocumento({ nome }: { nome: string }) {
  const forma = tipoEsqueletoPorNome(nome);

  if (forma === "planilha") {
    return (
      <div className="tb-doc-esq tb-doc-esq--planilha" role="status" aria-label="Carregando planilha">
        <div className="tb-doc-esq__barra" />
        <div className="tb-doc-esq__grade">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="tb-doc-esq__linha-grade">
              <span className="tb-doc-esq__cel" style={{ width: "22%" }} />
              <span className="tb-doc-esq__cel" style={{ width: "30%" }} />
              <span className="tb-doc-esq__cel" style={{ width: "20%" }} />
              <span className="tb-doc-esq__cel" style={{ width: "28%" }} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (forma === "slides") {
    return (
      <div className="tb-doc-esq tb-doc-esq--slides" role="status" aria-label="Carregando apresentação">
        <div className="tb-doc-esq__tira">
          <div className="tb-doc-esq__mini" />
          <div className="tb-doc-esq__mini" />
          <div className="tb-doc-esq__mini" />
        </div>
        <div className="tb-doc-esq__palco">
          <div className="tb-doc-esq__quadro" />
        </div>
      </div>
    );
  }

  return (
    <div className="tb-doc-esq tb-doc-esq--texto" role="status" aria-label="Carregando documento">
      <div className="tb-doc-esq__folha">
        <div className="tb-doc-esq__traco tb-doc-esq__traco--titulo" />
        <div className="tb-doc-esq__traco" style={{ width: "92%" }} />
        <div className="tb-doc-esq__traco" style={{ width: "78%" }} />
        <div className="tb-doc-esq__traco" style={{ width: "86%" }} />
        <div className="tb-doc-esq__bloco" />
        <div className="tb-doc-esq__traco" style={{ width: "88%" }} />
        <div className="tb-doc-esq__traco" style={{ width: "64%" }} />
      </div>
    </div>
  );
}

/** Visor unificado de documentos: escolhe entre planilha, texto, slides, PDF ou sem prévia. */
export function VisorDeDocumento({ origem, url, nome, aoBaixar }: PropsVisorDeDocumento) {
  const temPreviaLocal = "previa" in origem;
  const chave = temPreviaLocal ? null : chaveOrigem(origem);
  const entrada = useDocumentos((s) => (chave ? s.entradas[chave] : undefined));
  const carregar = useDocumentos((s) => s.carregar);

  // Só a chave manda: `origem` nasce de novo a cada desenho, e depender dela repetiria sem parar um pedido que falhou.
  useEffect(() => {
    if (!temPreviaLocal) void carregar(origem);
  }, [chave, carregar]);

  const baixar = () => {
    if (aoBaixar) {
      aoBaixar();
      return;
    }
    if (url) {
      const a = document.createElement("a");
      a.href = url;
      a.download = nome;
      a.click();
    }
  };

  if (!temPreviaLocal) {
    if (!entrada || entrada.estado === "carregando") {
      return <EsqueletoDocumento nome={nome} />;
    }
    if (entrada.estado === "erro") {
      return (
        <div className="tb-doc-estado" role="alert">
          <AvatarBot forma="bola" cor="cinza" tamanho={52} humor="triste" reage={false} />
          <h2 className="tb-doc-estado__titulo">Não foi possível abrir a prévia</h2>
          <p className="tb-doc-estado__texto">{entrada.erro}</p>
          <div className="tb-doc-estado__acoes">
            {(aoBaixar || url) && (
              <Botao variante="primario" icone={<Download size={15} />} onClick={baixar}>
                Baixar arquivo
              </Botao>
            )}
            <Botao variante="secundario" icone={<RefreshCw size={15} />} onClick={() => void carregar(origem, true)}>
              Tentar de novo
            </Botao>
          </div>
        </div>
      );
    }
  }

  const previa: PreviaDeDocumento | undefined = temPreviaLocal ? origem.previa : entrada?.previa;
  if (!previa) return <EsqueletoDocumento nome={nome} />;

  if (previa.tipo === "planilha") {
    return <VisorPlanilha previa={previa} nome={nome} />;
  }

  if (previa.tipo === "texto") {
    return <VisorTexto previa={previa} nome={nome} />;
  }

  if (previa.tipo === "slides") {
    return <VisorSlides previa={previa} nome={nome} />;
  }

  if (previa.tipo === "pdf") {
    if (!url) {
      return (
        <div className="tb-doc-estado" role="status">
          <AvatarBot forma="bola" cor="cinza" tamanho={52} humor="descanso" reage={false} />
          <h2 className="tb-doc-estado__titulo">{nome}</h2>
          <p className="tb-doc-estado__texto">
            PDF com {previa.paginas} {previa.paginas === 1 ? "página" : "páginas"}. Endereço do arquivo indisponível para exibição.
          </p>
        </div>
      );
    }
    return (
      <Suspense fallback={<EsqueletoDocumento nome={nome} />}>
        <VisorPdf url={url} nome={nome} previa={previa} aoBaixar={aoBaixar || url ? baixar : undefined} />
      </Suspense>
    );
  }

  return (
    <div className="tb-doc-estado" role="status">
      <AvatarBot forma="bola" cor="cinza" tamanho={52} humor="triste" reage={false} />
      <h2 className="tb-doc-estado__titulo">{nome}</h2>
      <p className="tb-doc-estado__texto">{previa.motivo}</p>
      {(aoBaixar || url) && (
        <div className="tb-doc-estado__acoes">
          <Botao variante="primario" icone={<Download size={15} />} onClick={baixar}>
            Baixar arquivo
          </Botao>
        </div>
      )}
    </div>
  );
}
