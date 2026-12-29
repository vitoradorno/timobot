/**
 * O trabalho de uma resposta num bloco só. Enquanto o bot trabalha, mostra o passo de agora; quando termina,
 * vira uma linha que abre a lista completa.
 */
import { useEffect, useId, useState } from "react";
import { Check, ChevronDown, Square, X } from "lucide-react";
import type { Bot, Mensagem } from "@comum/tipos";
import { duracao } from "@/telas/computador/nomes";
import { MioloDoCartao } from "./Cartoes";
import { estadoDoPasso, resumoDoTrabalho } from "./Trabalho.logica";

interface Props {
  msgs: Mensagem[];
  falhou: boolean;
  bot: Bot | null;
  navegadorRecenteId: string | null;
  destaque: number;
}

const contar = (n: number) => (n === 1 ? "1 passo" : `${n} passos`);

export function Trabalho({ msgs, falhou, bot, navegadorRecenteId, destaque }: Props) {
  const [aberto, setAberto] = useState(false);
  const lista = useId();
  // Um link para um passo de dentro abre o bloco, e ele fica aberto quando o destaque apaga.
  useEffect(() => {
    if (destaque) setAberto(true);
  }, [destaque]);

  const vivo = msgs.findLast((m) => estadoDoPasso(m) === "rodando") ?? null;
  const recolhidos = vivo ? msgs.filter((m) => m !== vivo) : msgs;
  const { passos, tempoMs } = resumoDoTrabalho(recolhidos);
  const parou = estadoDoPasso(msgs[msgs.length - 1]) === "parado";
  const tempo = tempoMs >= 1000 ? ` ${duracao(tempoMs)}` : "";
  const frase = vivo
    ? `${contar(passos)} antes`
    : `${falhou ? "Não deu certo" : parou ? "Parado" : `Trabalhou${tempo}`} · ${contar(passos)}`;
  const Marca = falhou ? X : parou ? Square : Check;

  const cartao = (m: Mensagem) => (
    <MioloDoCartao key={m.id} msg={m} bot={bot} navegadorRecente={m.id === navegadorRecenteId} perguntaAtiva={false} />
  );

  return (
    <div className="tb-trabalho">
      <button
        type="button"
        className={falhou && !vivo ? "tb-trabalho__linha tb-trabalho__linha--falhou" : "tb-trabalho__linha"}
        aria-expanded={aberto}
        aria-controls={aberto ? lista : undefined}
        onClick={() => setAberto((v) => !v)}
      >
        <span className="tb-trabalho__marca">{!vivo && <Marca size={parou ? 11 : 15} aria-hidden="true" />}</span>
        <span>{frase}</span>
        <ChevronDown size={14} className="tb-trabalho__seta" aria-hidden="true" />
      </button>
      {aberto && (
        <div id={lista} className="tb-trabalho__lista">
          {recolhidos.map(cartao)}
        </div>
      )}
      {vivo && cartao(vivo)}
    </div>
  );
}
