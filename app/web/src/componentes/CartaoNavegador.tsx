import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Maximize2, StopCircle } from "lucide-react";
import type { Bot, NavegacaoConversa } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Dica } from "@/componentes/Dica";
import { resumoPadraoComputador, useComputador } from "@/estado/computador";
import { useLoja } from "@/estado/loja";
import { useNaTela } from "@/estado/miniatura";
import { emLista, nomeDoSite } from "@/estado/util";
import { useConta } from "@/estado/conta";
import { quemControla } from "@/telas/computador/fases";
import { useFotoDoComputador } from "@/telas/computador/foto";
import { useNomeDoColega } from "@/telas/computador/pessoas";
import { origemDe } from "@/telas/computador/voo";
import { textoLimpo } from "@/telas/conversa/textoLimpo";
import "./CartaoNavegador.css";

interface Props {
  navegador: NavegacaoConversa;
  bot: Bot;
  /** último cartão deste bot na conversa: só ele ainda leva à tela do navegador */
  recente: boolean;
}

type Fase = NavegacaoConversa["estado"] | "esperando" | "voce" | "colega";

const TEMPO_DA_DOBRA_MS = 230;

export function CartaoNavegador({ navegador, bot, recente }: Props) {
  const modoExemplo = useLoja((s) => s.modoExemplo);
  const resumo = useComputador((s) => s.resumos[bot.id]) ?? resumoPadraoComputador(bot.id);
  const aberto = useComputador((s) => s.visorAbertoId === bot.id);
  const minhaConta = useConta((s) => s.inicio?.conta?.id ?? null);
  const colega = useNomeDoColega(resumo.noControle);
  const { carregar, abrirVisor, soltar } = useComputador.getState();
  const [raizRef, naTela] = useNaTela<HTMLDivElement>();

  const vivo = navegador.estado === "trabalhando";
  const fase: Fase = !vivo
    ? navegador.estado
    : quemControla(resumo, minhaConta) === "eu"
      ? "voce"
      : quemControla(resumo, minhaConta) === "colega"
        ? "colega"
        : bot.estado === "esperando"
          ? "esperando"
          : "trabalhando";
  const comTela = fase === "trabalhando" || fase === "voce" || fase === "colega";

  // Aplicativo reaberto no meio da tarefa: o estado do computador ainda não chegou por aqui.
  useEffect(() => {
    if (!modoExemplo && (vivo || recente)) void carregar(bot.id);
  }, [bot.id, carregar, modoExemplo, recente, vivo]);

  // A tela sai do lugar depois de fechar, para a dobra ter o que mostrar enquanto anda.
  const [telaMontada, setTelaMontada] = useState(comTela);
  useEffect(() => {
    if (comTela) {
      setTelaMontada(true);
      return;
    }
    const timer = window.setTimeout(() => setTelaMontada(false), TEMPO_DA_DOBRA_MS);
    return () => window.clearTimeout(timer);
  }, [comTela]);

  const foto = useFotoDoComputador(bot.id, comTela && naTela && !aberto && resumo.estado === "ativo", {
    aoVivo: true,
    sinal: `${resumo.endereco} ${bot.atividade}`,
  });

  const { sites } = navegador;
  // Na área de trabalho, o site que ficou aberto atrás não é o que ele está fazendo.
  const siteAgora = sites.length ? nomeDoSite(resumo.endereco) || sites.at(-1) || "" : "";
  const frase =
    fase === "trabalhando"
      ? bot.atividade || navegador.atividade || "Usando o computador"
      : fase === "esperando"
        ? "Parado, esperando você"
        : fase === "voce"
          ? "Você está no controle"
          : fase === "colega"
            ? `${colega ?? "Alguém do time"} está no controle`
            : fase === "concluido" && !sites.length
              ? "Usou o computador"
              : fase === "concluido"
                ? `Navegou em ${sites.length === 1 ? sites[0] : `${sites.length} sites`}`
            : navegador.atividade;
  // O site só vai embaixo quando a frase de cima ainda não o disse.
  const embaixo = vivo ? (frase.includes(siteAgora) ? "" : siteAgora) : fase === "concluido" && sites.length === 1 ? "" : emLista(sites);
  const abrir = () => abrirVisor(bot.id, { origem: origemDe(raizRef.current) });

  return (
    <div ref={raizRef} className={`tb-navegador tb-navegador--${fase}${aberto ? " tb-navegador--no-painel" : ""}`}>
      <div className="tb-navegador__topo">
        <span className="tb-navegador__selo">
          {vivo ? (
            <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={28} humor={comTela ? "trabalhando" : "esperando"} reage={false} />
          ) : fase === "concluido" ? (
            <CheckCircle2 size={16} color="var(--verde)" />
          ) : fase === "erro" ? (
            <AlertCircle size={16} color="var(--vermelho)" />
          ) : (
            <StopCircle size={16} />
          )}
        </span>

        <div className="tb-navegador__textos">
          <span
            className={["tb-navegador__frase", fase === "trabalhando" ? "texto-brilho" : ""].filter(Boolean).join(" ")}
            role={vivo ? "status" : undefined}
            title={frase}
          >
            {frase}
          </span>
          {embaixo && (
            <span className="tb-navegador__embaixo" title={embaixo}>
              {embaixo}
            </span>
          )}
        </div>

        {vivo && aberto ? null : fase === "voce" ? (
          <Botao variante="primario" onClick={() => void soltar(bot.id)}>
            Devolver ao bot
          </Botao>
        ) : vivo ? (
          <Botao
            className="tb-navegador__abrir"
            aria-label={`Abrir computador de ${bot.nome}`}
            icone={<Maximize2 size={13} />}
            onClick={abrir}
          >
            Abrir computador
          </Botao>
        ) : (
          recente &&
          resumo.estado === "ativo" && (
            <Dica texto="Abrir computador">
              <BotaoIcone rotulo={`Abrir computador de ${bot.nome}`} tamanho={28} onClick={abrir}>
                <Maximize2 size={14} />
              </BotaoIcone>
            </Dica>
          )
        )}
      </div>

      <div className={comTela ? "tb-navegador__dobra tb-navegador__dobra--aberta" : "tb-navegador__dobra"} inert={!comTela}>
        <div className="tb-navegador__miolo">
          {telaMontada && (
            <button type="button" className="tb-navegador__tela" data-computador-de={bot.id} aria-label={`Abrir computador de ${bot.nome}`} onClick={abrir}>
              {resumo.estado === "erro" || (resumo.estado === "repouso" && sites.length > 0) ? (
                <span className="tb-navegador__sem-tela">
                  <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={44} humor="descanso" reage={false} />
                  <span>{resumo.erro || "O computador foi desligado. Ele liga de novo na próxima ação."}</span>
                </span>
              ) : foto ? (
                <img src={foto} alt="" draggable={false} className="tb-navegador__foto" />
              ) : (
                <span className="tb-navegador__esqueleto" />
              )}
            </button>
          )}
          {comTela && navegador.legenda && !aberto && (
            <p key={navegador.legenda} className="tb-navegador__legenda">
              {textoLimpo(navegador.legenda)}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
