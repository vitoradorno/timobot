import type { ButtonHTMLAttributes, ReactNode } from "react";
import "./BotaoIcone.css";

export type VarianteBotaoIcone = "fantasma" | "flutuante" | "suave" | "solido";
export type TamanhoBotaoIcone = 24 | 28 | 30 | 32 | 34 | 36;

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  rotulo: string;
  variante?: VarianteBotaoIcone;
  tamanho?: TamanhoBotaoIcone;
  ativo?: boolean;
  children: ReactNode;
}

export function BotaoIcone({
  rotulo,
  variante = "fantasma",
  tamanho = 32,
  ativo = false,
  className = "",
  children,
  type = "button",
  style,
  ...resto
}: Props) {
  return (
    <button
      type={type}
      aria-label={rotulo}
      className={[
        "tb-icone-btn",
        `tb-icone-btn--${variante}`,
        ativo ? "tb-icone-btn--ativo" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ width: tamanho, height: tamanho, ...style }}
      {...resto}
    >
      {children}
    </button>
  );
}
