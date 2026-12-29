import { ArrowLeftRight } from "lucide-react";
import type { CartaoTroca as Dados } from "@comum/computador";
import "./CartaoTroca.css";

const hora = new Intl.DateTimeFormat("pt-BR", { hour: "numeric", minute: "2-digit" });
const diaDaSemana = new Intl.DateTimeFormat("pt-BR", { weekday: "long" });

/** "às 18h40", "amanhã às 9h", "quinta-feira às 9h" */
export function horaDeVolta(iso: string, agora = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const [h, min] = hora.format(d).split(":");
  const quando = `às ${Number(h)}h${min === "00" ? "" : min}`;
  const meiaNoite = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dias = Math.round((meiaNoite(d) - meiaNoite(agora)) / 86_400_000);
  if (dias <= 0) return quando;
  return dias === 1 ? `amanhã ${quando}` : dias < 7 ? `${diaDaSemana.format(d)} ${quando}` : `dia ${d.getDate()}`;
}

/** A IA do bot mudou no meio do trabalho. Uma linha basta: nada parou. */
export function CartaoTroca({ cartao }: { cartao: Dados }) {
  const volta = cartao.voltaEm ? horaDeVolta(cartao.voltaEm) : "";
  return (
    <p className="tb-cartao-troca" title={cartao.motivo || undefined}>
      <ArrowLeftRight size={13} aria-hidden="true" />
      <span>
        O {cartao.de} chegou no limite. Continuei com o {cartao.para}.{volta && ` Volta ${volta}.`}
      </span>
    </p>
  );
}
