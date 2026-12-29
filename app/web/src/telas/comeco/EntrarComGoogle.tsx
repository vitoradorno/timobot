import { useEffect, useRef, useState, type FormEvent } from "react";
import { ExternalLink } from "lucide-react";
import type { MotorId } from "@comum/tipos";
import { Botao } from "@/componentes/Botao";
import { api } from "@/estado/api";
import { CampoDeEntrada } from "@/telas/entrada/pecas";

interface Props {
  motor: MotorId;
  /** página do Google que o programa pediu para abrir */
  endereco: string;
  aoEntrar: () => Promise<void>;
  aoFechar: () => void;
}

/** O Google termina numa página que só a pessoa vê: ela traz o código, ou o endereço, de volta para cá. */
export function EntrarComGoogle({ motor, endereco, aoEntrar, aoFechar }: Props) {
  const [volta, setVolta] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const abrir = useRef<HTMLAnchorElement>(null);
  useEffect(() => abrir.current?.focus(), []);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    if (!volta.trim()) {
      setErro("Cole aqui o código que o Google mostrou.");
      return campo.current?.focus();
    }
    setErro(null);
    setEnviando(true);
    try {
      await api.concluirEntradaNoMotor(motor, volta.trim());
      await aoEntrar();
    } catch (falhou) {
      setEnviando(false);
      setErro((falhou as Error).message);
      campo.current?.focus();
    }
  };
  const cancelar = () => {
    void api.cancelarEntradaNoMotor(motor).catch(() => undefined);
    aoFechar();
  };

  return (
    <form className="tb-com__chave" onSubmit={(e) => void enviar(e)} noValidate autoComplete="off">
      <div className="tb-com__chave-topo">
        <strong>Entre e volte aqui</strong>
        <a ref={abrir} href={endereco} target="_blank" rel="noreferrer noopener">
          Abrir o Google
          <ExternalLink size={13} />
        </a>
      </div>
      <p className="tb-com__chave-texto">No fim, copie o código que o Google mostrar. O endereço da página também serve.</p>
      <CampoDeEntrada
        ref={campo}
        rotulo="Código do Google"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={volta}
        erro={erro}
        onChange={(e) => {
          setVolta(e.target.value);
          setErro(null);
        }}
      />
      <div className="tb-com__chave-acoes">
        <Botao variante="fantasma" tamanho="lg" onClick={cancelar} disabled={enviando}>
          Cancelar
        </Botao>
        <Botao type="submit" tamanho="lg" disabled={enviando}>
          {enviando ? "Conferindo…" : "Concluir"}
        </Botao>
      </div>
    </form>
  );
}
