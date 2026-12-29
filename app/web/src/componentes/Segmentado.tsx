import "./Segmentado.css";

export interface OpcaoSegmento<T extends string> {
  valor: T;
  rotulo: string;
}

interface Props<T extends string> {
  opcoes: Array<OpcaoSegmento<T>>;
  valor: T;
  aoMudar: (valor: T) => void;
  variante?: "abas" | "caixa";
  className?: string;
}

export function Segmentado<T extends string>({
  opcoes,
  valor,
  aoMudar,
  variante = "abas",
  className = "",
}: Props<T>) {
  return (
    <div
      role="tablist"
      className={["tb-segmentado", `tb-segmentado--${variante}`, className].filter(Boolean).join(" ")}
    >
      {opcoes.map((op) => {
        const ativo = op.valor === valor;
        return (
          <button
            key={op.valor}
            type="button"
            role="tab"
            aria-selected={ativo}
            className={["tb-segmentado__item", ativo ? "tb-segmentado__item--ativo" : ""].filter(Boolean).join(" ")}
            onClick={() => aoMudar(op.valor)}
          >
            {op.rotulo}
          </button>
        );
      })}
    </div>
  );
}
