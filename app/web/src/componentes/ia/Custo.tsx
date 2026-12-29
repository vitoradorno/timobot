import { Dica } from "@/componentes/Dica";
import type { ModeloNaLista } from "./regras";
import "./Custo.css";

const FALADO = ["de graça", "custo baixo", "custo médio", "custo alto"];

/** Três cifrões, acesos conforme o preço. O valor certo está na dica. */
export function Custo({ custo }: { custo: ModeloNaLista["custo"] }) {
  if (!custo) return <span className="tb-custo" />;
  return (
    <Dica texto={custo.dica} lado="left">
      <span className="tb-custo">
        <span className="sr-only">
          {FALADO[custo.nivel]}, {custo.dica}
        </span>
        <span aria-hidden="true">
          {custo.nivel === 0 ? "Grátis" : [1, 2, 3].map((n) => <i key={n} className={n <= custo.nivel ? "tb-custo__aceso" : undefined}>$</i>)}
        </span>
      </span>
    </Dica>
  );
}
