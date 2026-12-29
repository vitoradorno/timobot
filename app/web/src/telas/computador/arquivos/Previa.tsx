import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, X } from "lucide-react";
import type { ArquivoDoComputador } from "@comum/computador";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { VisorDeDocumento } from "@/componentes/documento/indice";
import { Dica } from "@/componentes/Dica";
import { ErroApi } from "@/estado/api";
import { formatarTamanho } from "@/estado/util";
import { apiComputador } from "../api";
import { baixar } from "./baixar";
import { FolhaDoArquivo } from "./FolhaDoArquivo";
import { ehNumero, lerCsv, quando, type TipoDePrevia, tipoDePrevia } from "./regras";
import "./Previa.css";

interface Props {
  botId: string;
  arquivo: ArquivoDoComputador;
  sumiu: boolean;
  /** cobre a lista em vez de ficar ao lado dela */
  cobre: boolean;
  aoFechar: () => void;
}

type Conteudo =
  | { tipo: "imagem"; endereco: string }
  | { tipo: "csv" | "texto" | "pagina"; texto: string };
type Situacao = { em: "abrindo" } | { em: "pronta"; conteudo: Conteudo } | { em: "sumiu" } | { em: "erro"; texto: string };

export function Previa({ botId, arquivo, sumiu, cobre, aoFechar }: Props) {
  const tipo = tipoDePrevia(arquivo);
  const situacao = useConteudo(botId, arquivo, tipo);
  const baixarEste = () => baixar(apiComputador().enderecoParaBaixar(botId, arquivo.caminho), arquivo.nome);
  const raiz = useRef<HTMLElement>(null);
  useEffect(() => {
    // Por cima da lista, ela deixa de receber foco: sem isto, o teclado ficaria no vazio.
    if (cobre) raiz.current?.focus({ preventScroll: true });
  }, [cobre]);
  const foiEmbora = sumiu || situacao.em === "sumiu";

  return (
    <section ref={raiz} tabIndex={-1} className={cobre ? "tb-pc-previa tb-pc-previa--cobre" : "tb-pc-previa"} aria-label={`Prévia de ${arquivo.nome}`}>
      <header className="tb-pc-previa__topo">
        {cobre && (
          <BotaoIcone rotulo="Voltar para a lista" tamanho={30} onClick={aoFechar}>
            <ArrowLeft size={16} />
          </BotaoIcone>
        )}
        <span className="tb-pc-previa__titulo">
          <strong title={arquivo.nome}>{arquivo.nome}</strong>
          <span>
            {formatarTamanho(arquivo.tamanho)}, {quando(arquivo.alteradoEm)}
          </span>
        </span>
        <Dica texto="Baixar" lado="bottom">
          <BotaoIcone rotulo={`Baixar ${arquivo.nome}`} tamanho={28} disabled={foiEmbora} onClick={baixarEste}>
            <Download size={15} />
          </BotaoIcone>
        </Dica>
        {!cobre && (
          <Dica texto="Fechar a prévia" lado="bottom">
            <BotaoIcone rotulo="Fechar a prévia" tamanho={28} onClick={aoFechar}>
              <X size={15} />
            </BotaoIcone>
          </Dica>
        )}
      </header>
      <div className="tb-pc-previa__corpo">
        {foiEmbora ? (
          <Recado nome={arquivo.nome} titulo="Este arquivo não está mais aqui" texto="Ele foi apagado, mudou de nome ou de pasta." />
        ) : tipo === "documento" || tipo === "pdf" ? (
          <Documento key={arquivo.caminho} botId={botId} arquivo={arquivo} aoBaixar={baixarEste} />
        ) : tipo === "grande" ? (
          <Recado nome={arquivo.nome} titulo="Grande demais para mostrar" texto="Baixe para abrir na sua máquina." aoBaixar={baixarEste} />
        ) : tipo === "nenhuma" ? (
          <Recado nome={arquivo.nome} titulo="Sem prévia" texto="Este tipo de arquivo só abre no programa dele." aoBaixar={baixarEste} />
        ) : situacao.em === "erro" ? (
          <Recado nome={arquivo.nome} titulo="O arquivo não abriu" texto={situacao.texto} aoBaixar={baixarEste} />
        ) : situacao.em === "pronta" ? (
          <Mostrar conteudo={situacao.conteudo} arquivo={arquivo} />
        ) : (
          <span className="tb-pc-previa__abrindo" role="status">
            <span className="sr-only">Abrindo {arquivo.nome}</span>
          </span>
        )}
      </div>
    </section>
  );
}

function useConteudo(botId: string, { caminho, alteradoEm }: ArquivoDoComputador, tipo: TipoDePrevia): Situacao {
  const [situacao, setSituacao] = useState<Situacao>({ em: "abrindo" });
  useEffect(() => {
    if (tipo === "documento" || tipo === "pdf" || tipo === "grande" || tipo === "nenhuma") return;
    const parar = new AbortController();
    let endereco: string | null = null;
    const abrir = async () => {
      const blob = await apiComputador().ler(botId, caminho, parar.signal);
      if (tipo === "csv" || tipo === "texto" || tipo === "pagina") {
        const texto = lerTexto(await blob.arrayBuffer());
        if (!parar.signal.aborted) setSituacao({ em: "pronta", conteudo: { tipo, texto } });
        return;
      }
      if (parar.signal.aborted) return;
      const mime = /\.svg$/i.test(caminho) ? "image/svg+xml" : blob.type;
      endereco = URL.createObjectURL(new Blob([blob], { type: mime }));
      setSituacao({ em: "pronta", conteudo: { tipo, endereco } });
    };
    abrir().catch((e: unknown) => {
      if (parar.signal.aborted) return;
      if (e instanceof ErroApi && e.status === 404) setSituacao({ em: "sumiu" });
      else setSituacao({ em: "erro", texto: e instanceof Error ? e.message : "Tente de novo." });
    });
    return () => {
      parar.abort();
      if (endereco) URL.revokeObjectURL(endereco);
    };
  }, [alteradoEm, botId, caminho, tipo]);
  return situacao;
}

/** Planilha exportada por programa antigo vem em Windows-1252: lida como UTF-8, todo acento viraria um losango. */
function lerTexto(dados: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(dados);
  } catch {
    return new TextDecoder("windows-1252").decode(dados);
  }
}

function Mostrar({ conteudo, arquivo }: { conteudo: Conteudo; arquivo: ArquivoDoComputador }) {
  if (conteudo.tipo === "imagem") {
    return (
      <div className="tb-pc-previa__imagem">
        <img src={conteudo.endereco} alt={arquivo.nome} />
      </div>
    );
  }
  if (conteudo.tipo === "csv") return <Tabela texto={conteudo.texto} />;
  if (conteudo.tipo === "pagina") {
    // Sem permissão nenhuma: a página aparece, mas nada dentro dela roda nem sai daqui.
    return <iframe className="tb-pc-previa__quadro" sandbox="" srcDoc={conteudo.texto} title={arquivo.nome} />;
  }
  if (!conteudo.texto) return <Recado nome={arquivo.nome} titulo="Arquivo vazio" texto="Não há nada escrito nele." />;
  return (
    <pre className="tb-pc-previa__texto rolavel" tabIndex={0}>
      {conteudo.texto}
    </pre>
  );
}

function Documento({ botId, arquivo, aoBaixar }: { botId: string; arquivo: ArquivoDoComputador; aoBaixar: () => void }) {
  const { caminho, nome, alteradoEm } = arquivo;
  const pronta = apiComputador().previaPronta?.(caminho);
  return (
    <div className="tb-pc-previa__documento">
      <VisorDeDocumento
        origem={pronta ? { previa: pronta } : { arquivo: { botId, caminho, alteradoEm } }}
        url={apiComputador().enderecoParaBaixar(botId, caminho)}
        nome={nome}
        aoBaixar={aoBaixar}
      />
    </div>
  );
}

function Tabela({ texto }: { texto: string }) {
  const { linhas, cortada } = useMemo(() => lerCsv(texto), [texto]);
  if (!linhas.length) return <Recado nome="tabela.csv" titulo="Tabela vazia" texto="Não há nenhuma linha nela." />;
  const [cabeca, ...corpo] = linhas;
  const colunas = Math.max(...linhas.map((l) => l.length));
  const casas = Array.from({ length: colunas }, (_, i) => i);
  const numerica = casas.map((c) => corpo.length > 0 && corpo.slice(0, 40).every((l) => !l[c]?.trim() || ehNumero(l[c])));
  return (
    <div className="tb-pc-previa__tabela rolavel" tabIndex={0} role="group" aria-label="Tabela">
      <table>
        <thead>
          <tr>
            {casas.map((c) => (
              <th key={c} scope="col" className={numerica[c] ? "tb-pc-previa__numero" : undefined}>
                {cabeca[c]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {corpo.map((linha, i) => (
            <tr key={i}>
              {casas.map((c) => (
                <td key={c} className={numerica[c] ? "tb-pc-previa__numero" : undefined}>
                  {linha[c]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {cortada && <p>Mostrando as primeiras {linhas.length} linhas. Baixe para ver o resto.</p>}
    </div>
  );
}

function Recado({ nome, titulo, texto, aoBaixar }: { nome: string; titulo: string; texto: string; aoBaixar?: () => void }) {
  return (
    <div className="tb-pc-previa__recado">
      <FolhaDoArquivo nome={nome} tamanho={64} />
      <h3>{titulo}</h3>
      <p>{texto}</p>
      {aoBaixar && (
        <Botao variante="primario" icone={<Download size={14} />} onClick={aoBaixar}>
          Baixar
        </Botao>
      )}
    </div>
  );
}
