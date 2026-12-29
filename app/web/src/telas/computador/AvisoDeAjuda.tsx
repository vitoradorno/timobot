import { type FormEvent, useState } from "react";
import type { Bot } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { useComputador } from "@/estado/computador";
import { useResposta } from "./ajuda";
import type { QuemControla } from "./fases";
import "./AvisoDeAjuda.css";

interface Props {
  mensagemId: string;
  pedido: string;
  bot: Bot;
  quem: QuemControla;
  ligado: boolean;
}

/** O pedido do bot, escrito em cima da tela enquanto ninguém responde. */
export function AvisoDeAjuda({ mensagemId, pedido, bot, quem, ligado }: Props) {
  const { responder, enviando, erro } = useResposta(mensagemId, bot.id);
  const [recusando, setRecusando] = useState(false);
  const [recado, setRecado] = useState("");
  const assumir = useComputador((s) => s.assumir);

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    void responder(false, recado);
  };

  return (
    <div className="tb-pc-ajuda" role="group" aria-label={`${bot.nome} precisa de você`}>
      <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={28} humor="esperando" reage={false} />
      {recusando ? (
        <form className="tb-pc-ajuda__recado" onSubmit={enviar}>
          <input
            autoFocus
            aria-label="Recado para o bot"
            placeholder="Conte o porquê"
            maxLength={400}
            value={recado}
            onChange={(e) => setRecado(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.preventDefault();
              setRecusando(false);
            }}
          />
          <Botao tamanho="sm" variante="fantasma" onClick={() => setRecusando(false)}>
            Voltar
          </Botao>
          <Botao tamanho="sm" variante="primario" type="submit" disabled={enviando}>
            Avisar
          </Botao>
        </form>
      ) : (
        <>
          <p className={erro ? "tb-pc-ajuda__pedido tb-pc-ajuda__pedido--erro" : "tb-pc-ajuda__pedido"} role={erro ? "alert" : undefined}>
            {erro ?? pedido}
          </p>
          <div className="tb-pc-ajuda__acoes">
            <Botao tamanho="sm" variante="fantasma" disabled={enviando} onClick={() => setRecusando(true)}>
              Não consigo agora
            </Botao>
            {quem === "eu" ? (
              <Botao tamanho="sm" variante="primario" disabled={enviando} onClick={() => void responder(true, "")}>
                Pronto, devolver
              </Botao>
            ) : (
              ligado && (
                <Botao tamanho="sm" variante="primario" onClick={() => void assumir(bot.id)}>
                  Assumir controle
                </Botao>
              )
            )}
          </div>
        </>
      )}
    </div>
  );
}
