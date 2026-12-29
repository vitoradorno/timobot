import type { HTMLAttributes, ReactNode } from "react";
import "./Cartao.css";

interface Props extends HTMLAttributes<HTMLDivElement> {
  dividido?: boolean;
  espacado?: boolean;
  children: ReactNode;
}

export function Cartao({ dividido = false, espacado = false, className = "", children, ...resto }: Props) {
  return (
    <div
      className={[
        "tb-cartao",
        dividido ? "tb-cartao--dividido" : "",
        espacado ? "tb-cartao--espacado" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...resto}
    >
      {children}
    </div>
  );
}
