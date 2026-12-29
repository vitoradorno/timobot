import { AlertTriangle, CheckCircle2, RotateCcw } from "lucide-react";
import type { ResultadoExecucaoManual } from "@comum/rotina";
import type { Bot, Rotina } from "@comum/tipos";
import type { Humor } from "@/avatar/boneco";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { ROTULO_RESULTADO } from "./ModalRotina.historico";

interface Props {
  bot: Bot | null;
  rotinaAtual: Rotina | null;
  humor: Humor;
  resumoQuando: string;
  nome: string;
  focoSecao: "quando" | "acao";
  religando: boolean;
  resultadoExecucao: ResultadoExecucaoManual | null;
  aoTocarQuando: () => void;
  aoTocarAcao: () => void;
  aoReligar: () => void;
  aoAbrirConversa: () => void;
}

export function ModalRotinaFrase({
  bot,
  rotinaAtual,
  humor,
  resumoQuando,
  nome,
  focoSecao,
  religando,
  resultadoExecucao,
  aoTocarQuando,
  aoTocarAcao,
  aoReligar,
  aoAbrirConversa,
}: Props) {
  return (
    <>
      <section className="tb-rot-frase" aria-label="Resumo da rotina">
        {bot && (
          <div className="tb-rot-frase__bot">
            <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={42} humor={humor} />
          </div>
        )}
        <p className="tb-rot-frase__texto">
          <span>Quando </span>
          <button
            type="button"
            className={["tb-rot-peca", focoSecao === "quando" ? "tb-rot-peca--foco" : ""].join(" ")}
            onClick={aoTocarQuando}
          >
            {resumoQuando}
          </button>
          <span>, {bot?.nome ?? "o bot"} roda </span>
          <button
            type="button"
            className={["tb-rot-peca tb-rot-peca--fim", focoSecao === "acao" ? "tb-rot-peca--foco" : ""].join(" ")}
            onClick={aoTocarAcao}
          >
            {nome.trim() || "esta rotina"}
          </button>
          <span className="tb-rot-frase__ponto">.</span>
        </p>
      </section>

      {rotinaAtual?.pausadaPor && (
        <div className="tb-rot-alerta-pausa" role="alert">
          <div className="tb-rot-alerta-pausa__corpo">
            <AlertTriangle size={16} aria-hidden="true" />
            <div>
              <div className="tb-rot-alerta-pausa__titulo">Rotina pausada sozinha</div>
              <div className="tb-rot-alerta-pausa__motivo">{rotinaAtual.pausadaPor}</div>
            </div>
          </div>
          <Botao
            variante="contorno"
            tamanho="sm"
            disabled={religando}
            icone={<RotateCcw size={13} />}
            onClick={aoReligar}
          >
            {religando ? "Religando..." : "Religar rotina"}
          </Botao>
        </div>
      )}

      {resultadoExecucao && (
        <div
          className={[
            "tb-rot-banner-res",
            resultadoExecucao.resultado === "erro" ? "tb-rot-banner-res--erro" : "tb-rot-banner-res--ok",
          ].join(" ")}
          aria-live="polite"
        >
          <CheckCircle2 size={15} aria-hidden="true" />
          <div className="tb-rot-banner-res__texto">
            <strong>
              {resultadoExecucao.resultado === "iniciada"
                ? "Rotina iniciada"
                : ROTULO_RESULTADO[resultadoExecucao.resultado] ?? "Concluída"}
            </strong>
            <span>{resultadoExecucao.texto}</span>
          </div>
          {resultadoExecucao.mensagemId && bot && (
            <button type="button" className="tb-rot-link-acao" onClick={aoAbrirConversa}>
              Abrir conversa
            </button>
          )}
        </div>
      )}
    </>
  );
}
