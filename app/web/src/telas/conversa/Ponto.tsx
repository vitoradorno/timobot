/** O ponto ao lado do título: trabalhando, esperando você ou não lida. */
import { NOME_DO_SINAL, sinalDa, type Aba } from "./Abas.logica";

export function Ponto({ aba }: { aba: Pick<Aba, "estado" | "naoLidas"> }) {
  const sinal = sinalDa(aba);
  if (!sinal) return null;
  return (
    <span className={`tb-sinal tb-sinal--${sinal}`} title={NOME_DO_SINAL[sinal]}>
      <span className="sr-only">, {NOME_DO_SINAL[sinal]}</span>
    </span>
  );
}
