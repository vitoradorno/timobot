import { Fragment } from "react";
import { GRUPOS_DE_ATALHOS, rotuloDaTecla } from "./atalhos";
import "./Atalhos.css";

/** Os atalhos agrupados, usados no quadro que abre com `?`. */
export function ListaDeAtalhos() {
  // A rolagem fica por fora: colunas com altura presa criariam colunas novas para o lado.
  return (
    <div className="tb-atalhos">
      <div className="tb-atalhos__colunas">
        {GRUPOS_DE_ATALHOS.map(({ grupo, atalhos }) => (
          <section key={grupo} aria-label={grupo}>
            <h3>{grupo}</h3>
            <dl>
              {atalhos.map((a) => (
                <div key={a.titulo}>
                  <dt>{a.titulo}</dt>
                  <dd>
                    {a.teclas.map((t, i) => (
                      <Fragment key={i}>
                        {i > 0 && (a.ou ? <span>ou</span> : null)}
                        <kbd className="tb-tecla">{rotuloDaTecla(t)}</kbd>
                      </Fragment>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </div>
  );
}
