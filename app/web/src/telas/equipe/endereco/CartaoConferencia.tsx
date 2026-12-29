// O mesmo resumo do `timobot conferir`: cada linha com a situação e o que fazer.
import { useState } from "react";
import type { LinhaDaConferencia } from "@comum/instalacao";
import { Botao } from "@/componentes/Botao";
import { instalacao } from "@/estado/instalacao";
import { Lista, Secao, useBusca } from "../pecas";
import "./endereco.css";

const TOM: Record<LinhaDaConferencia["situacao"], { cor: string; dito: string }> = {
  ok: { cor: "verde", dito: "Tudo certo" },
  atencao: { cor: "ambar", dito: "Atenção" },
  erro: { cor: "vermelho", dito: "Erro" },
};

export function CartaoConferencia() {
  const busca = useBusca(instalacao.conferir);
  const [conferindo, setConferindo] = useState(false);

  const conferir = async () => {
    setConferindo(true);
    try {
      const novas = await instalacao.conferir();
      busca.trocar(() => novas);
    } catch {
      busca.buscar();
    } finally {
      setConferindo(false);
    }
  };

  return (
    <Secao
      titulo="Está tudo bem?"
      acao={
        busca.dados && (
          <Botao variante="fantasma" disabled={conferindo} onClick={() => void conferir()}>
            Conferir de novo
          </Botao>
        )
      }
    >
      <Lista busca={busca} linhas={4}>
        {(linhas) =>
          linhas.map((l) => (
            <div key={l.id} className="tb-end__exame">
              <i className={`tb-end__ponto tb-end__ponto--${TOM[l.situacao].cor}`} aria-hidden="true" />
              <div>
                <strong>
                  {l.titulo}
                  <span className="tb-end__so-leitor">: {TOM[l.situacao].dito}</span>
                </strong>
                <span>{l.texto}</span>
                {l.fazer && <small>{l.fazer}</small>}
              </div>
            </div>
          ))
        }
      </Lista>
    </Secao>
  );
}
