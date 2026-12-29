import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, Search } from "lucide-react";
import { Custo } from "./Custo";
import { avisoDaFonte, local, buscarModelos, escolhaDaFonte, type EscolhaDeIa, type Fonte, type ModeloNaLista } from "./regras";
import "./ListaDeModelos.css";

const BUSCA_A_PARTIR_DE = 12;
const A_VISTA = 8;
/** Desenhar centenas de linhas trava a abertura; quem procura o resto escreve. */
const NO_MAXIMO = 60;

interface Props {
  fontes: Fonte[];
  /** `null`: nada marcado na lista, porque vale o automático */
  marcada: EscolhaDeIa | null;
  /** a linha do topo, "Automático"; sem ela, a pessoa precisa escolher uma */
  automatico?: { texto: string; marcado: boolean };
  /** `null` é o automático */
  aoEscolher: (e: EscolhaDeIa | null) => void;
  /** com uma fonte só, o título dela não ajuda */
  semTitulos?: boolean;
  rotulo: string;
  /** o que vem depois da lista e não é um modelo, como as IAs que faltam ligar; some durante a busca */
  rodape?: ReactNode;
}

type Item =
  | { tipo: "automatico"; id: string }
  | { tipo: "modelo"; id: string; modelo: ModeloNaLista | null; fonte: Fonte }
  | { tipo: "mais"; id: string; fonte: Fonte; quantos: number };

export function ListaDeModelos({ fontes, marcada, automatico, aoEscolher, semTitulos = false, rotulo, rodape }: Props) {
  const raiz = useId();
  const [busca, setBusca] = useState("");
  const [abertas, setAbertas] = useState<ReadonlySet<string>>(new Set());
  const [cursor, setCursor] = useState<string | null>(null);
  const lista = useRef<HTMLDivElement>(null);
  const temBusca = fontes.reduce((n, f) => n + f.modelos.length, 0) > BUSCA_A_PARTIR_DE;
  const buscando = busca.trim() !== "";

  const { grupos, sobrou } = useMemo(() => {
    let cabem = NO_MAXIMO;
    let sobrou = 0;
    const achados = buscando ? buscarModelos(fontes, busca) : fontes.map((fonte) => ({ fonte, modelos: fonte.modelos }));
    const grupos = achados.map(({ fonte, modelos }) => {
      const destaques = modelos.filter((m) => m.recomendado || (m.motor === marcada?.motor && m.modelo === marcada.modelo));
      const poucos = destaques.length > 0 ? destaques : modelos.slice(0, A_VISTA);
      const inteiro = buscando || abertas.has(fonte.id) || modelos.length <= A_VISTA;
      const mostrar = (inteiro ? modelos : poucos).slice(0, cabem);
      cabem -= mostrar.length;
      if (inteiro) sobrou += modelos.length - mostrar.length;
      const itens: Item[] = mostrar.map((modelo) => ({ tipo: "modelo", id: `${raiz}-${fonte.id}-${modelo.modelo}`, modelo, fonte }));
      // Programa que não conta os modelos que tem: a linha é ele mesmo.
      if (!buscando && modelos.length === 0) itens.push({ tipo: "modelo", id: `${raiz}-${fonte.id}`, modelo: null, fonte });
      if (!inteiro) itens.push({ tipo: "mais", id: `${raiz}-${fonte.id}-mais`, fonte, quantos: modelos.length - mostrar.length });
      return { fonte, itens };
    });
    return { grupos, sobrou };
  }, [fontes, busca, buscando, abertas, marcada?.motor, marcada?.modelo, raiz]);

  const itens = useMemo<Item[]>(
    () => [...(automatico && !buscando ? [{ tipo: "automatico" as const, id: `${raiz}-auto` }] : []), ...grupos.flatMap((g) => g.itens)],
    [grupos, automatico, buscando, raiz],
  );

  const ehMarcada = (i: Item) => {
    if (i.tipo === "automatico") return !!automatico?.marcado;
    if (i.tipo === "mais" || !marcada) return false;
    const e = i.modelo ?? escolhaDaFonte(i.fonte);
    return e.motor === marcada.motor && e.modelo === marcada.modelo;
  };
  const atual = itens.find((i) => i.id === cursor) ?? (buscando ? itens[0] : (itens.find(ehMarcada) ?? itens[0]));

  // Abre já na que está valendo, sem animação: a lista não pode parecer que está fugindo.
  useEffect(() => {
    lista.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, []);

  const ativar = (i: Item) => {
    if (i.tipo === "automatico") return aoEscolher(null);
    if (i.tipo === "modelo") return aoEscolher(i.modelo ? { motor: i.modelo.motor, modelo: i.modelo.modelo } : escolhaDaFonte(i.fonte));
    const primeiroNovo = i.fonte.modelos.find((m) => !grupos.some((g) => g.itens.some((x) => x.tipo === "modelo" && x.modelo === m)));
    setAbertas((s) => new Set(s).add(i.fonte.id));
    setCursor(primeiroNovo ? `${raiz}-${i.fonte.id}-${primeiroNovo.modelo}` : null);
  };

  const aoTeclar = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const onde = itens.findIndex((i) => i.id === atual?.id);
    const ir = (n: number) => {
      e.preventDefault();
      const alvo = itens[Math.max(0, Math.min(itens.length - 1, n))];
      if (!alvo) return;
      setCursor(alvo.id);
      document.getElementById(alvo.id)?.scrollIntoView({ block: "nearest" });
    };
    if (e.key === "ArrowDown") ir(onde + 1);
    else if (e.key === "ArrowUp") ir(onde - 1);
    else if (e.key === "PageDown") ir(onde + 6);
    else if (e.key === "PageUp") ir(onde - 6);
    else if (e.key === "Home" && !buscando) ir(0);
    else if (e.key === "End" && !buscando) ir(itens.length - 1);
    else if ((e.key === "Enter" || (e.key === " " && !temBusca)) && atual) {
      e.preventDefault();
      ativar(atual);
    }
  };

  const linha = (i: Item, textos: ReactNode, fim?: ReactNode) => (
    <div
      key={i.id}
      id={i.id}
      role="option"
      aria-selected={ehMarcada(i)}
      className={["tb-lista-ia__item", i.id === atual?.id ? "tb-lista-ia__item--cursor" : "", i.tipo === "mais" ? "tb-lista-ia__item--mais" : ""].filter(Boolean).join(" ")}
      onPointerMove={() => cursor !== i.id && setCursor(i.id)}
      // O foco fica na busca, ou na lista: é de lá que as setas funcionam.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => ativar(i)}
    >
      <span className="tb-lista-ia__textos">{textos}</span>
      {fim}
      <span className="tb-lista-ia__check">{ehMarcada(i) && <Check size={15} aria-hidden="true" />}</span>
    </div>
  );

  const desenhar = (i: Item) => {
    if (i.tipo === "mais") return linha(i, i.quantos === 1 ? "Ver mais 1 modelo" : `Ver mais ${i.quantos} modelos`);
    if (i.tipo === "automatico") return linha(i, <><strong>Automático</strong><span>{automatico?.texto}</span></>);
    return linha(
      i,
      <>
        <strong title={i.modelo?.nome}>{i.modelo?.nome ?? i.fonte.nome}</strong>
        <span>{i.modelo ? i.modelo.para : "Ele mesmo escolhe o modelo"}</span>
      </>,
      <Custo custo={i.modelo?.custo ?? null} />,
    );
  };

  const doTeclado = { "aria-controls": `${raiz}-lista`, "aria-activedescendant": atual?.id, onKeyDown: aoTeclar };
  return (
    <div className="tb-lista-ia">
      {temBusca && (
        <label className="tb-lista-ia__busca">
          <Search size={15} aria-hidden="true" />
          <input
            data-foco
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-label="Buscar um modelo"
            placeholder="Buscar um modelo"
            autoComplete="off"
            spellCheck={false}
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setCursor(null);
              lista.current?.scrollTo({ top: 0 });
            }}
            {...doTeclado}
          />
        </label>
      )}
      <div ref={lista} className="tb-lista-ia__lista rolavel">
        <div
          id={`${raiz}-lista`}
          role="listbox"
          aria-label={rotulo}
          className="tb-lista-ia__opcoes"
          {...(temBusca ? {} : { tabIndex: 0, "data-foco": "", ...doTeclado })}
        >
          {automatico && !buscando && desenhar({ tipo: "automatico", id: `${raiz}-auto` })}
          {grupos.map(({ fonte, itens: doGrupo }) => (
            <div key={fonte.id} role="group" aria-label={[fonte.nome, avisoDaFonte(fonte)].filter(Boolean).join(", ")}>
              {!semTitulos && (
                <div className="tb-lista-ia__fonte" aria-hidden="true">
                  <span>{fonte.nome}</span>
                  <span>{avisoDaFonte(fonte) || (fonte.experimental ? "Experimental" : fonte.tipo === "conta" ? "No plano" : local(fonte) ? "Local" : "Chave de API")}</span>
                </div>
              )}
              {doGrupo.map(desenhar)}
            </div>
          ))}
        </div>
        {buscando && itens.length === 0 && <p className="tb-lista-ia__nada">Nenhum modelo com “{busca.trim()}”.</p>}
        {sobrou > 0 && <p className="tb-lista-ia__nada">{buscando ? `Mais ${sobrou}. Escreva mais para achar.` : `Mais ${sobrou}. Use a busca para achar.`}</p>}
        {!buscando && rodape}
      </div>
      <span className="sr-only" role="status">
        {buscando ? `${itens.length + sobrou} modelos` : ""}
      </span>
    </div>
  );
}
