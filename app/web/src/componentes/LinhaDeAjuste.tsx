import type { ReactNode } from "react";
import "./LinhaDeAjuste.css";

interface Props {
  titulo: ReactNode;
  descricao?: ReactNode;
  aviso?: ReactNode;
  teclas?: string[];
  icone?: ReactNode;
  controle?: ReactNode;
  aoClicar?: () => void;
}

export function LinhaDeAjuste({ titulo, descricao, aviso, teclas, icone, controle, aoClicar }: Props) {
  const Conteudo = (
    <>
      <div className="tb-ajuste__esquerda">
        {icone && <span className="tb-ajuste__icone">{icone}</span>}
        <div className="tb-ajuste__textos">
          <div className="tb-ajuste__titulo">
            <span>{titulo}</span>
            {teclas && teclas.length > 0 && (
              <span className="tb-ajuste__teclas">
                {teclas.map((t) => (
                  <kbd key={t} className="tecla">
                    {t}
                  </kbd>
                ))}
              </span>
            )}
          </div>
          {descricao && <div className="tb-ajuste__descricao">{descricao}</div>}
          {aviso && <div className="tb-ajuste__aviso">{aviso}</div>}
        </div>
      </div>
      {controle && <div className="tb-ajuste__controle">{controle}</div>}
    </>
  );

  if (aoClicar) {
    return (
      <button type="button" className="tb-ajuste tb-ajuste--clicavel" onClick={aoClicar}>
        {Conteudo}
      </button>
    );
  }
  return <div className="tb-ajuste">{Conteudo}</div>;
}
