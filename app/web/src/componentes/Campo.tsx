import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";
import "./Campo.css";

interface PropsCampo extends InputHTMLAttributes<HTMLInputElement> {
  iconeEsquerda?: ReactNode;
  pilula?: boolean;
}

export function Campo({ iconeEsquerda, pilula = false, className = "", ...resto }: PropsCampo) {
  return (
    <div className={["tb-campo-wrap", pilula ? "tb-campo-wrap--pilula" : "", className].filter(Boolean).join(" ")}>
      {iconeEsquerda && <span className="tb-campo-wrap__icone">{iconeEsquerda}</span>}
      <input className="tb-campo" {...resto} />
    </div>
  );
}

export function AreaTexto({ className = "", ...resto }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={["tb-area-texto", className].filter(Boolean).join(" ")} {...resto} />;
}
