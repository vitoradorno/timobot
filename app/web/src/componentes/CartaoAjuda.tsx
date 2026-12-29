import { type FormEvent, useEffect, useRef, useState } from "react";
import { CheckCircle2, CircleSlash, Clock } from "lucide-react";
import type { CartaoAjuda as Dados } from "@comum/computador";
import type { Bot } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { useComputador } from "@/estado/computador";
import { useResposta } from "@/telas/computador/ajuda";
import "./CartaoAjuda.css";

interface Props {
  mensagemId: string;
  cartao: Dados;
  bot: Bot;
}

/** O bot parou num ponto que só uma pessoa resolve: um código no celular, um teste de "não sou robô", uma escolha. */
export function CartaoAjuda({ mensagemId, cartao, bot }: Props) {
  const aberto = useComputador((s) => s.visorAbertoId === bot.id);
  const { abrirVisor, assumir } = useComputador.getState();
  const { responder, enviando, erro } = useResposta(mensagemId, bot.id);
  const [recusando, setRecusando] = useState(false);
  const [recado, setRecado] = useState("");
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (recusando) campo.current?.focus();
  }, [recusando]);

  if (cartao.estado !== "esperando") return <Depois cartao={cartao} bot={bot} />;

  const recusar = (e: FormEvent) => {
    e.preventDefault();
    void responder(false, recado);
  };

  return (
    <div className="tb-cartao-ajuda">
      <div className="tb-cartao-ajuda__pedido">
        <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={28} humor="esperando" />
        <div>
          <strong>Preciso de você</strong>
          <p>{cartao.pedido}</p>
        </div>
      </div>
      {/* Com o computador aberto, as mesmas escolhas estão em cima da tela. */}
      {recusando ? (
        <form className="tb-cartao-ajuda__acoes" onSubmit={recusar}>
          <input ref={campo} aria-label="Recado para o bot" placeholder="Conte o porquê, se quiser" maxLength={400} value={recado} onChange={(e) => setRecado(e.target.value)} />
          <Botao variante="fantasma" onClick={() => setRecusando(false)}>
            Voltar
          </Botao>
          <Botao variante="primario" type="submit" disabled={enviando}>
            Avisar
          </Botao>
        </form>
      ) : aberto ? null : (
        <div className="tb-cartao-ajuda__acoes">
          <Botao
            variante="primario"
            disabled={enviando}
            onClick={() => {
              abrirVisor(bot.id);
              void assumir(bot.id);
            }}
          >
            Abrir computador
          </Botao>
          <Botao variante="fantasma" disabled={enviando} onClick={() => setRecusando(true)}>
            Não consigo agora
          </Botao>
        </div>
      )}
      {erro && (
        <p className="tb-cartao-ajuda__erro" role="alert">
          {erro}
        </p>
      )}
    </div>
  );
}

function Depois({ cartao, bot }: { cartao: Dados; bot: Bot }) {
  const { estado, pedido, recado } = cartao;
  const Icone = estado === "feito" ? CheckCircle2 : estado === "vencido" ? Clock : CircleSlash;
  const frase = estado === "feito" ? "Você resolveu" : estado === "vencido" ? `${bot.nome} esperou e seguiu sem isso` : "Você não pôde naquela hora";
  return (
    <div className="tb-cartao-ajuda tb-cartao-ajuda--depois">
      <Icone size={16} color={estado === "feito" ? "var(--verde)" : "var(--texto-secundario)"} aria-hidden="true" />
      <div>
        <strong>{frase}</strong>
        <p title={pedido}>{recado ? `"${recado}"` : pedido}</p>
      </div>
    </div>
  );
}
