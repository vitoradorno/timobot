import type { ButtonHTMLAttributes, ReactNode } from "react";
import "./Botao.css";

export type VarianteBotao = "primario" | "secundario" | "contorno" | "fantasma" | "perigo" | "azul";
export type TamanhoBotao = "sm" | "md" | "lg";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: VarianteBotao;
  tamanho?: TamanhoBotao;
  pilula?: boolean;
  larguraTotal?: boolean;
  icone?: ReactNode;
  /** depois do texto: a setinha de quem abre um menu */
  iconeFim?: ReactNode;
}

export function Botao({
  variante = "secundario",
  tamanho = "md",
  pilula = true,
  larguraTotal = false,
  icone,
  iconeFim,
  className = "",
  children,
  type = "button",
  ...resto
}: Props) {
  return (
    <button
      type={type}
      className={[
        "tb-botao",
        `tb-botao--${variante}`,
        `tb-botao--${tamanho}`,
        pilula ? "tb-botao--pilula" : "",
        larguraTotal ? "tb-botao--total" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...resto}
    >
      {icone && <span className="tb-botao__icone">{icone}</span>}
      <span>{children}</span>
      {iconeFim && <span className="tb-botao__icone">{iconeFim}</span>}
    </button>
  );
}
