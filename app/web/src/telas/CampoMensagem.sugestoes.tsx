import { useEffect, useRef, type ReactNode } from "react";

export interface Sugestao {
  id: string;
  secao: string;
  rotulo: string;
  detalhe?: string;
  /** o que se digita para chegar aqui */
  atalho?: string;
  icone: ReactNode;
  escolher: () => void;
}

interface Props {
  id: string;
  rotulo: string;
  itens: Sugestao[];
  ativo: number;
  aoAtivar: (indice: number) => void;
  /** o que dizer quando nada combina */
  vazio: string;
}

export const idDaSugestao = (lista: string, indice: number) => `${lista}-${indice}`;

/** Lista que abre em cima do campo com "@" e "/". O foco continua no campo: quem manda é o teclado dele. */
export function ListaDeSugestoes({ id, rotulo, itens, ativo, aoAtivar, vazio }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [ativo]);

  let secao = "";
  return (
    <div ref={ref} id={id} role="listbox" aria-label={rotulo} className="tb-sugestoes rolavel" onMouseDown={(e) => e.preventDefault()}>
      {itens.length === 0 && (
        <p className="tb-sugestoes__vazio" role="status">
          {vazio}
        </p>
      )}
      {itens.map((item, i) => {
        const abreSecao = item.secao !== secao;
        secao = item.secao;
        return (
          <div key={item.id} role="presentation">
            {abreSecao && (
              <div className="tb-sugestoes__secao" role="presentation">
                {item.secao}
              </div>
            )}
            <div
              id={idDaSugestao(id, i)}
              role="option"
              aria-selected={i === ativo}
              className="tb-sugestoes__item"
              onMouseMove={() => i !== ativo && aoAtivar(i)}
              onClick={item.escolher}
            >
              <span className="tb-sugestoes__icone">{item.icone}</span>
              <span className="tb-sugestoes__textos">
                <span className="tb-sugestoes__rotulo">{item.rotulo}</span>
                {item.detalhe && <span className="tb-sugestoes__detalhe">{item.detalhe}</span>}
              </span>
              {item.atalho && <span className="tb-sugestoes__atalho">{item.atalho}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
