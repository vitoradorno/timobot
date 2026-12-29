import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Download, Ellipsis, Eye, FolderOpen, Pencil, Trash2 } from "lucide-react";
import type { ArquivoDoComputador } from "@comum/computador";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { type ItemMenu, Menu } from "@/componentes/Menu";
import { formatarTamanho } from "@/estado/util";
import { apiComputador } from "../api";
import { baixar } from "./baixar";
import { FolhaDoArquivo, PastaDoArquivo } from "./FolhaDoArquivo";
import { type Ordem, problemaNoNome, quando } from "./regras";

interface Props {
  botId: string;
  itens: ArquivoDoComputador[];
  nomes: string[];
  cortada: boolean;
  ordem: Ordem;
  aberto: string | null;
  criando: boolean;
  celular: boolean;
  aoOrdenar: (ordem: Ordem) => void;
  aoAbrir: (item: ArquivoDoComputador) => void;
  aoRenomear: (item: ArquivoDoComputador, nome: string) => void;
  aoApagar: (item: ArquivoDoComputador) => void;
  aoCriar: (nome: string) => void;
  aoDesistirDeCriar: () => void;
}

const COLUNAS: Array<{ por: Ordem["por"]; rotulo: string }> = [
  { por: "nome", rotulo: "Nome" },
  { por: "data", rotulo: "Alterado" },
  { por: "tamanho", rotulo: "Tamanho" },
];

export function Lista(props: Props) {
  const { botId, itens, nomes, cortada, ordem, aberto, criando, celular } = props;
  const [renomeando, setRenomeando] = useState<string | null>(null);
  const [focado, setFocado] = useState<string | null>(null);
  const lista = useRef<HTMLDivElement>(null);
  const comFoco = itens.some((i) => i.caminho === focado) ? focado : itens[0]?.caminho;

  const irPara = (i: number) => lista.current?.querySelectorAll<HTMLElement>(".tb-pc-arq__abrir")[i]?.focus();

  const aoTeclar = (e: KeyboardEvent, item: ArquivoDoComputador, i: number) => {
    if (e.key === "ArrowDown") irPara(Math.min(itens.length - 1, i + 1));
    else if (e.key === "ArrowUp") irPara(Math.max(0, i - 1));
    else if (e.key === "Home") irPara(0);
    else if (e.key === "End") irPara(itens.length - 1);
    else if (e.key === "F2") setRenomeando(item.caminho);
    else if (e.key === "Delete") props.aoApagar(item);
    else return;
    e.preventDefault();
  };

  const opcoes = (item: ArquivoDoComputador): ItemMenu[] => [
    { rotulo: item.tipo === "pasta" ? "Abrir" : "Ver", icone: item.tipo === "pasta" ? <FolderOpen size={15} /> : <Eye size={15} />, aoClicar: () => props.aoAbrir(item) },
    ...(item.tipo === "arquivo"
      ? [{ rotulo: "Baixar", icone: <Download size={15} />, aoClicar: () => baixar(apiComputador().enderecoParaBaixar(botId, item.caminho), item.nome) }]
      : []),
    { rotulo: "Renomear", icone: <Pencil size={15} />, direita: celular ? undefined : "F2", aoClicar: () => setRenomeando(item.caminho) },
    { tipo: "divisor" },
    { rotulo: "Apagar", icone: <Trash2 size={15} />, perigo: true, aoClicar: () => props.aoApagar(item) },
  ];

  return (
    <div className="tb-pc-arq__rolagem rolavel">
      <div ref={lista} role="table" aria-label="Arquivos" aria-rowcount={itens.length + 1}>
        <div className="tb-pc-arq__linha tb-pc-arq__linha--cabeca" role="row">
          {COLUNAS.map(({ por, rotulo }) => (
            <span key={por} role="columnheader" className={`tb-pc-arq__col--${por}`} aria-sort={ordem.por !== por ? "none" : ordem.crescente ? "ascending" : "descending"}>
              <button
                type="button"
                // Data e tamanho começam pelo que interessa: o mais novo e o maior.
                onClick={() => props.aoOrdenar({ por, crescente: ordem.por === por ? !ordem.crescente : por === "nome" })}
              >
                {rotulo}
                {ordem.por === por && (ordem.crescente ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
              </button>
            </span>
          ))}
          <span role="columnheader">
            <span className="sr-only">Opções</span>
          </span>
        </div>

        {criando && (
          <div className="tb-pc-arq__linha" role="row">
            <span role="cell" className="tb-pc-arq__col--nome">
              <PastaDoArquivo />
              <Nome inicial="Nova pasta" usados={nomes} rotulo="Nome da pasta" aoSalvar={props.aoCriar} aoDesistir={props.aoDesistirDeCriar} />
            </span>
          </div>
        )}

        {itens.map((item, i) => (
          <div
            key={item.caminho}
            role="row"
            className={aberto === item.caminho ? "tb-pc-arq__linha tb-pc-arq__linha--aberta" : "tb-pc-arq__linha"}
            onClick={(e) => !(e.target as Element).closest("button, input") && e.currentTarget.contains(e.target as Node) && props.aoAbrir(item)}
          >
            <span role="cell" className="tb-pc-arq__col--nome">
              {item.tipo === "pasta" ? <PastaDoArquivo /> : <FolhaDoArquivo nome={item.nome} />}
              {renomeando === item.caminho ? (
                <Nome
                  inicial={item.nome}
                  usados={nomes.filter((n) => n !== item.nome)}
                  rotulo="Nome novo"
                  aoSalvar={(nome) => {
                    setRenomeando(null);
                    if (nome !== item.nome) props.aoRenomear(item, nome);
                  }}
                  aoDesistir={() => setRenomeando(null)}
                />
              ) : (
                <button
                  type="button"
                  className="tb-pc-arq__abrir"
                  title={item.nome}
                  // O nome na tela são dois pedaços, e o leitor de tela leria um espaço no meio.
                  aria-label={item.nome}
                  tabIndex={item.caminho === comFoco ? 0 : -1}
                  onFocus={() => setFocado(item.caminho)}
                  onKeyDown={(e) => aoTeclar(e, item, i)}
                  onClick={() => props.aoAbrir(item)}
                >
                  <NomeCortado nome={item.nome} pasta={item.tipo === "pasta"} />
                </button>
              )}
            </span>
            <span role="cell" className="tb-pc-arq__col--data">
              {quando(item.alteradoEm)}
            </span>
            <span role="cell" className="tb-pc-arq__col--tamanho">
              {item.tipo === "arquivo" ? formatarTamanho(item.tamanho) : ""}
            </span>
            <span role="cell" className="tb-pc-arq__opcoes">
              <Menu
                alinhar="end"
                largura={180}
                itens={opcoes(item)}
                gatilho={
                  <BotaoIcone rotulo={`Opções de ${item.nome}`} tamanho={28} tabIndex={item.caminho === comFoco ? 0 : -1}>
                    <Ellipsis size={16} />
                  </BotaoIcone>
                }
              />
            </span>
          </div>
        ))}
      </div>
      {cortada && <p className="tb-pc-arq__cortada">Esta pasta tem mais arquivos do que cabe aqui. Mostrando os primeiros {itens.length.toLocaleString("pt-BR")}.</p>}
    </div>
  );
}

/** O fim do nome é o que diferencia "relatorio-final-v2.xlsx" de "relatorio-final-v3.xlsx": o corte é no meio. */
function NomeCortado({ nome, pasta }: { nome: string; pasta: boolean }) {
  if (pasta || nome.length < 18) return <span className="tb-pc-arq__nome-inicio">{nome}</span>;
  const corte = nome.length - 10;
  return (
    <>
      <span className="tb-pc-arq__nome-inicio">{nome.slice(0, corte)}</span>
      <span className="tb-pc-arq__nome-fim">{nome.slice(corte)}</span>
    </>
  );
}

interface PropsNome {
  inicial: string;
  usados: string[];
  rotulo: string;
  aoSalvar: (nome: string) => void;
  aoDesistir: () => void;
}

function Nome({ inicial, usados, rotulo, aoSalvar, aoDesistir }: PropsNome) {
  const [nome, setNome] = useState(inicial);
  const [mexeu, setMexeu] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const assentou = useRef(false);
  const problema = problemaNoNome(nome, usados);

  useEffect(() => {
    const focar = () => {
      // Quem renomeia quase nunca quer trocar a extensão.
      const ponto = inicial.lastIndexOf(".");
      campo.current?.focus();
      campo.current?.setSelectionRange(0, ponto > 0 ? ponto : inicial.length);
    };
    focar();
    // O menu que abriu este campo fecha depois dele e puxa o foco de volta para o próprio botão,
    // quando a animação acaba. O campo só sossega quando o foco ficou duas olhadas seguidas.
    let quietas = 0;
    const relogio = window.setInterval(() => {
      const menuAberto = !!document.querySelector('[role="menu"]');
      if (document.activeElement !== campo.current) {
        quietas = 0;
        if (!menuAberto) focar();
      } else if (!menuAberto && ++quietas === 2) {
        assentou.current = true;
        window.clearInterval(relogio);
      }
    }, 40);
    return () => window.clearInterval(relogio);
  }, [inicial]);

  const perdeuFoco = () => {
    if (!assentou.current || !document.hasFocus()) return;
    if (problema) aoDesistir();
    else aoSalvar(nome.trim());
  };

  return (
    <span className="tb-pc-arq__renomear">
      <input
        ref={campo}
        aria-label={rotulo}
        aria-invalid={mexeu && !!problema}
        value={nome}
        spellCheck={false}
        onChange={(e) => {
          setNome(e.target.value);
          setMexeu(true);
        }}
        onBlur={perdeuFoco}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && !problema) aoSalvar(nome.trim());
          if (e.key === "Escape") aoDesistir();
        }}
      />
      {mexeu && problema && (
        <span className="tb-pc-arq__problema" role="alert">
          {problema}
        </span>
      )}
    </span>
  );
}
