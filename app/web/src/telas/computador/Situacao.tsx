import { type ReactNode, useEffect, useState } from "react";
import type { Bot, ResumoComputador } from "@comum/tipos";
import { Avatar } from "@/avatar/Avatar";
import type { Humor } from "@/avatar/boneco";
import { coresDoPersonagem, usarEscuro } from "@/avatar/tema";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { useComputador } from "@/estado/computador";
import { useLoja } from "@/estado/loja";
import { formaSegura } from "@/estado/util";
import { apiComputador } from "./api";
import type { Fase } from "./fases";
import { numeroPorExtenso } from "./nomes";
import "./Situacao.css";

interface Props {
  bot: Bot;
  resumo: ResumoComputador;
  fase: Exclude<Fase, "ligado">;
  aoFechar: () => void;
}

interface Conteudo {
  humor: Humor;
  titulo: string;
  texto: ReactNode;
  acao?: ReactNode;
}

/** O computador quando não há tela para ver: dormindo, ligando, sendo preparado, sem vaga ou com problema. */
export function Situacao({ bot, resumo, fase, aoFechar }: Props) {
  const escuro = usarEscuro();
  const { corpo, olho } = coresDoPersonagem(bot.cor, escuro);
  const { humor, titulo, texto, acao } = useConteudo(bot, resumo, fase, aoFechar);

  return (
    <div className="tb-pc-situacao" data-tela>
      <div className="tb-pc-situacao__meio" role={fase === "erro" || fase === "erro_ao_preparar" ? "alert" : "status"}>
        <Avatar forma={formaSegura(bot.forma)} cor={corpo} corOlho={olho} humor={humor} tamanho={104} reage={false} />
        <h2>{titulo}</h2>
        <div className="tb-pc-situacao__texto">{texto}</div>
        {acao && <div className="tb-pc-situacao__acao">{acao}</div>}
      </div>
    </div>
  );
}

function useConteudo(bot: Bot, resumo: ResumoComputador, fase: Props["fase"], aoFechar: () => void): Conteudo {
  const caixa = useComputador((s) => s.caixa);
  const ligar = useComputador((s) => s.ligar);
  const [erroAoPreparar, setErroAoPreparar] = useState<string | null>(null);
  const ligarAgora = () => void ligar(bot.id);
  const preparar = () => {
    setErroAoPreparar(null);
    apiComputador()
      .preparar()
      .catch((e: unknown) => setErroAoPreparar(e instanceof Error ? e.message : "Não começou. Tente de novo."));
  };

  // O andamento da preparação chega por evento; perguntar de vez em quando cobre a conexão que caiu.
  useEffect(() => {
    if (fase !== "preparando" || useLoja.getState().modoExemplo) return;
    const relogio = window.setInterval(() => void useComputador.getState().carregarCaixa(), 4000);
    return () => window.clearInterval(relogio);
  }, [fase]);

  switch (fase) {
    case "dormindo":
      return {
        humor: "dormindo",
        titulo: "O computador está dormindo",
        texto: <p>Ele liga sozinho quando {bot.nome} precisar. Nada do que estava guardado se perdeu.</p>,
        acao: (
          <Botao variante="primario" tamanho="lg" onClick={ligarAgora}>
            Ligar
          </Botao>
        ),
      };
    case "ligando":
      return { humor: "preparando", titulo: "Ligando o computador", texto: <p>Leva alguns segundos.</p> };
    case "falta_preparar":
      return {
        humor: "descanso",
        titulo: "Falta preparar o computador",
        texto: <p>{erroAoPreparar ?? "Leva alguns minutos. Depois disso, ele liga em segundos."}</p>,
        acao: (
          <Botao variante="primario" tamanho="lg" onClick={preparar}>
            Preparar agora
          </Botao>
        ),
      };
    case "preparando":
      return {
        humor: "trabalhando",
        titulo: "Preparando o computador",
        texto: <Andamento andamento={caixa?.andamento ?? null} passo={caixa?.passo ?? null} />,
      };
    case "erro_ao_preparar":
      return {
        humor: "triste",
        titulo: "A preparação parou no meio",
        texto: <p>{erroAoPreparar ?? caixa?.texto ?? "Algo impediu a instalação."}</p>,
        acao: (
          <Botao variante="primario" tamanho="lg" onClick={preparar}>
            Tentar de novo
          </Botao>
        ),
      };
    case "vagas":
      return {
        humor: "esperando",
        titulo: tituloDasVagas(caixa?.vagas.usadas),
        texto: <Ocupantes botId={bot.id} />,
        acao: (
          <Botao variante="primario" tamanho="lg" onClick={ligarAgora}>
            Tentar de novo
          </Botao>
        ),
      };
    case "desligado":
      return {
        humor: "descanso",
        titulo: `${bot.nome} não usa computador`,
        texto: <p>Com um computador, dá para abrir sites, criar arquivos e rodar programas. Você liga nos ajustes.</p>,
        acao: (
          <Botao
            variante="primario"
            tamanho="lg"
            onClick={() => {
              aoFechar();
              useLoja.getState().abrirPaginaBot(bot.id);
            }}
          >
            Abrir os ajustes
          </Botao>
        ),
      };
    case "erro":
      return {
        humor: "triste",
        titulo: "O computador não ligou",
        texto: <p>{resumo.erro || "Algo impediu. Tente de novo."}</p>,
        acao: (
          <Botao variante="primario" tamanho="lg" onClick={ligarAgora}>
            Tentar de novo
          </Botao>
        ),
      };
  }
}

function tituloDasVagas(usadas = 0): string {
  if (usadas < 1) return "Não há vaga para mais um";
  const quantos = numeroPorExtenso(usadas);
  return usadas === 1 ? "Um computador já está ligado" : `${quantos[0].toUpperCase()}${quantos.slice(1)} computadores já estão ligados`;
}

function Andamento({ andamento, passo }: { andamento: number | null; passo: string | null }) {
  const porcento = andamento === null ? null : Math.round(andamento * 100);
  return (
    <>
      <div
        className="tb-pc-situacao__barra"
        role="progressbar"
        aria-label="Andamento da preparação"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={porcento ?? undefined}
      >
        <span className={porcento === null ? "tb-pc-situacao__cheio tb-pc-situacao__cheio--sem-numero" : "tb-pc-situacao__cheio"} style={{ width: `${porcento ?? 30}%` }} />
      </div>
      <p className="tb-pc-situacao__passo">
        <span>{!passo ? "Baixando" : passo.startsWith("Conferindo") ? passo : `Instalando: ${passo}`}</span>
        {porcento !== null && <span>{porcento}%</span>}
      </p>
      <p>Leva alguns minutos. Pode fechar: a preparação continua.</p>
    </>
  );
}

/** Quem está com as vagas, para a pessoa escolher qual desligar. */
function Ocupantes({ botId }: { botId: string }) {
  const resumos = useComputador((s) => s.resumos);
  const desligar = useComputador((s) => s.desligar);
  const bots = useLoja((s) => s.bots);
  const ligados = bots.filter((b) => b.id !== botId && resumos[b.id]?.tipo === "completo" && resumos[b.id]?.estado === "ativo");
  if (!ligados.length) return <p>Espere um deles desligar, ou tente daqui a pouco.</p>;
  return (
    <>
      <p>Desligue um para abrir lugar. Os arquivos dele continuam guardados.</p>
      <ul className="tb-pc-situacao__ocupantes">
        {ligados.map((b) => (
          <li key={b.id}>
            <AvatarBot forma={b.forma} cor={b.cor} tamanho={24} reage={false} humor={b.estado === "trabalhando" ? "trabalhando" : "descanso"} />
            <span className="tb-pc-situacao__ocupante">
              <strong>{b.nome}</strong>
              <span>{b.estado === "trabalhando" ? b.atividade || "Trabalhando" : "Livre agora"}</span>
            </span>
            <Botao tamanho="sm" onClick={() => void desligar(b.id)} aria-label={`Desligar o computador de ${b.nome}`}>
              Desligar
            </Botao>
          </li>
        ))}
      </ul>
    </>
  );
}
