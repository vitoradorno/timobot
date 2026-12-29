import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { copiar } from "@/estado/copiar";
import "./LinkParaCopiar.css";

interface Props {
  endereco: string;
  rotulo: string;
  /** o link acabou de nascer de um clique: já chega copiado */
  copiarAoAbrir?: boolean;
}

/** Link que só aparece uma vez, com o botão de copiar ao lado. */
export function LinkParaCopiar({ endereco, rotulo, copiarAoAbrir = false }: Props) {
  const [estado, setEstado] = useState<"parado" | "copiado" | "falhou">("parado");
  const campo = useRef<HTMLInputElement>(null);
  const relogio = useRef(0);

  const agir = async () => {
    const deu = await copiar(endereco);
    setEstado(deu ? "copiado" : "falhou");
    if (!deu) campo.current?.select();
    window.clearTimeout(relogio.current);
    relogio.current = window.setTimeout(() => setEstado("parado"), 2600);
  };
  const aoAbrir = useRef(agir);
  aoAbrir.current = agir;

  useEffect(() => {
    if (copiarAoAbrir) void aoAbrir.current();
    return () => window.clearTimeout(relogio.current);
  }, [endereco, copiarAoAbrir]);

  return (
    <div className="tb-link">
      <input ref={campo} readOnly aria-label={rotulo} value={endereco} onFocus={(e) => e.currentTarget.select()} />
      <button type="button" className={estado === "copiado" ? "tb-link__copiado" : ""} onClick={() => void agir()}>
        {estado === "copiado" ? <Check size={15} strokeWidth={2.2} /> : <Copy size={15} strokeWidth={1.8} />}
        <span aria-live="polite">{estado === "copiado" ? "Copiado" : estado === "falhou" ? "Use Ctrl+C" : "Copiar"}</span>
      </button>
    </div>
  );
}
