import { useId, useState, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Avatar } from "@/avatar/Avatar";
import type { Humor } from "@/avatar/boneco";
import { coresDoPersonagem, usarEscuro } from "@/avatar/tema";
import { Botao } from "@/componentes/Botao";
import "./pecas.css";

interface PropsCampo extends Omit<InputHTMLAttributes<HTMLInputElement>, "id"> {
  rotulo: string;
  erro?: string | null;
  /** fica no lugar do erro enquanto não há erro */
  ajuda?: string;
  /** dentro do campo, à direita */
  fim?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}

/** Campo das telas de entrada: rótulo em cima, e a linha de erro com lugar guardado embaixo. */
export function CampoDeEntrada({ rotulo, erro, ajuda, fim, ref, className = "", ...resto }: PropsCampo) {
  const id = useId();
  return (
    <div className={`tb-ent-campo ${erro ? "tb-ent-campo--erro" : ""} ${className}`}>
      <label htmlFor={id}>{rotulo}</label>
      <div className="tb-ent-campo__caixa">
        <input ref={ref} id={id} aria-invalid={!!erro} aria-describedby={`${id}-nota`} {...resto} />
        {fim}
      </div>
      <div id={`${id}-nota`} className="tb-ent-campo__nota" aria-live="polite">
        {erro || ajuda}
      </div>
    </div>
  );
}

/** Senha com olho. À mostra, o campo avisa a turma do palco, que olha para o outro lado. */
export function CampoDeSenha(props: Omit<PropsCampo, "type" | "fim">) {
  const [aMostra, setAMostra] = useState(false);
  return (
    <CampoDeEntrada
      {...props}
      type={aMostra ? "text" : "password"}
      data-senha-visivel={aMostra ? "" : undefined}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      fim={
        <button
          type="button"
          className="tb-ent-campo__olho"
          aria-label={aMostra ? "Esconder a senha" : "Mostrar a senha"}
          aria-pressed={aMostra}
          // Sem tirar o foco do campo, a turma vira o rosto na hora em que a senha aparece.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setAMostra((v) => !v)}
        >
          {aMostra ? <EyeOff size={18} strokeWidth={1.7} /> : <Eye size={18} strokeWidth={1.7} />}
        </button>
      }
    />
  );
}

interface PropsBotao {
  children: ReactNode;
  enviando?: boolean;
  /** o que o leitor de tela ouve enquanto espera */
  rotuloEnviando?: string;
  desabilitado?: boolean;
  type?: "button" | "submit";
  aoClicar?: () => void;
  className?: string;
}

/** A ação principal da tela. Enviando, mantém a largura e troca o texto por três pontos. */
export function BotaoGrande({
  children,
  enviando = false,
  rotuloEnviando = "Enviando",
  desabilitado = false,
  type = "submit",
  aoClicar,
  className = "",
}: PropsBotao) {
  return (
    <Botao
      type={type}
      variante="primario"
      tamanho="lg"
      larguraTotal
      className={`tb-ent-botao ${enviando ? "tb-ent-botao--enviando" : ""} ${className}`}
      disabled={desabilitado}
      aria-disabled={enviando || undefined}
      aria-busy={enviando || undefined}
      onClick={(e) => {
        if (enviando) e.preventDefault();
        else aoClicar?.();
      }}
    >
      <span className="tb-ent-botao__texto" aria-hidden={enviando || undefined}>
        {children}
      </span>
      {enviando && (
        <span className="tb-ent-botao__pontos">
          <i />
          <i />
          <i />
          <span className="sr-only">{rotuloEnviando}</span>
        </span>
      )}
    </Botao>
  );
}

/** O rosto do Timo, no tema que estiver valendo. */
export function RostoDoTimo({ tamanho = 56, humor = "atento" }: { tamanho?: number; humor?: Humor }) {
  const { corpo, olho } = coresDoPersonagem("preto", usarEscuro());
  return (
    <span aria-hidden="true" style={{ display: "inline-flex", width: tamanho, height: tamanho }}>
      <Avatar forma="bolinha" cor={corpo} corOlho={olho} humor={humor} tamanho={tamanho} />
    </span>
  );
}
