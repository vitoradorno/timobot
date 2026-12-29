import "./Comeco.css";
import type { ReactNode } from "react";
import { BotaoGrande } from "@/telas/entrada/pecas";

/** Uma pergunta por tela: título, uma frase e o que responder. */
export function Pergunta({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <header className="tb-com__pergunta">
      <h1 tabIndex={-1}>{titulo}</h1>
      {children && <p>{children}</p>}
    </header>
  );
}

interface PropsAcoes {
  principal: string;
  aoSeguir?: () => void;
  /** botão de enviar do formulário com este id */
  formulario?: string;
  desabilitado?: boolean;
  enviando?: boolean;
  rotuloEnviando?: string;
  pular?: { texto: string; aoPular: () => void };
}

export function Acoes({ principal, aoSeguir, formulario, desabilitado, enviando, rotuloEnviando, pular }: PropsAcoes) {
  return (
    <div className="tb-com__acoes">
      <BotaoGrande type={formulario ? "submit" : "button"} aoClicar={aoSeguir} desabilitado={desabilitado} enviando={enviando} rotuloEnviando={rotuloEnviando}>
        {principal}
      </BotaoGrande>
      {pular && (
        <button type="button" className="tb-ent-link" disabled={enviando} onClick={pular.aoPular}>
          {pular.texto}
        </button>
      )}
    </div>
  );
}
