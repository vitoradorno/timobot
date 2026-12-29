/** Uma linha da conversa. Memorizada: numa conversa longa, só o que mudou é desenhado de novo. */
import { memo, useMemo, useState } from "react";
import { Info } from "lucide-react";
import type { Bot, Mensagem } from "@comum/tipos";
import { AnexosDaMensagem } from "@/componentes/Anexos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { abrirTrocaDeIa } from "@/estado/ia";
import { useLoja } from "@/estado/loja";
import { formatarSeparadorData } from "@/estado/util";
import { useSkillsDaConversa } from "@/telas/CampoMensagem.opcoes";
import { AvatarPessoa } from "@/telas/equipe/AvatarPessoa";
import { falhaDeIa } from "./Abas.logica";
import { acoesDe } from "./Acoes.logica";
import { BarraDeAcoes, FolhaDeAcoes, useToqueLongo } from "./Acoes";
import { Barreira } from "@/componentes/Barreira";
import { Botao } from "@/componentes/Botao";
import { MioloDoCartao } from "./Cartoes";
import { LinhaDeEvento } from "./Evento";
import type { Item } from "./itens";
import { TextoRico } from "./TextoRico";
import { Trabalho } from "./Trabalho";
import { textoLimpo } from "./textoLimpo";
import { useTextoSuave } from "./useTextoSuave";

export interface PropsLinha {
  item: Item;
  /** conversa de grupo: cada sequência diz o nome do bot */
  emGrupo: boolean;
  botDaConversa: string | null;
  /** nesta linha está a última resposta: ações à vista e "refazer" */
  ehUltimaResposta: boolean;
  navegadorRecente: boolean;
  perguntaAtiva: boolean;
  /** muda a cada pedido de mostrar a mensagem, para o destaque acender de novo */
  destaque: number;
  /** longe do fim numa conversa comprida: o navegador pode deixar de desenhar */
  longe: boolean;
  /** mensagem entregue com o bot ocupado, enquanto a tarefa não acaba */
  emTarefa?: boolean;
}

const useBot = (botId: string | null, reserva: string | null): Bot | null =>
  useLoja((s) => s.bots.find((b) => b.id === botId) ?? s.bots.find((b) => b.id === reserva) ?? null);

export const Linha = memo(function Linha(props: PropsLinha) {
  const { item, destaque, longe } = props;
  const classes = [
    "tb-item",
    `tb-item--${item.respiro}`,
    longe ? "tb-item--longe" : "",
    destaque ? "tb-item--destaque" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const ids = item.tipo === "leitura" || item.tipo === "trabalho" ? item.msgs.map((m) => m.id) : "msg" in item ? [item.msg.id] : [];

  return (
    <div className={classes} data-chave={item.chave} data-ids={ids.join(" ") || undefined}>
      <Conteudo {...props} />
    </div>
  );
}, mesmaLinha);

function mesmaLinha(a: PropsLinha, b: PropsLinha): boolean {
  const chaves = Object.keys(b) as Array<keyof PropsLinha>;
  return chaves.every((c) => (c === "item" ? mesmoItem(a.item, b.item) : a[c] === b[c]));
}

function mesmoItem(a: Item, b: Item): boolean {
  if (a.tipo !== b.tipo || a.chave !== b.chave || a.respiro !== b.respiro) return false;
  if (a.tipo === "data") return a.iso === (b as typeof a).iso;
  if (a.tipo === "naolida") return true;
  if (a.tipo === "leitura") {
    const outro = b as typeof a;
    return a.primeiro === outro.primeiro && a.msgs.length === outro.msgs.length && a.msgs.every((m, i) => m === outro.msgs[i]);
  }
  if (a.tipo === "trabalho") {
    const outro = b as typeof a;
    return (
      a.primeiro === outro.primeiro &&
      a.falhou === outro.falhou &&
      a.msgs.length === outro.msgs.length &&
      a.msgs.every((m, i) => m === outro.msgs[i])
    );
  }
  if (a.tipo === "evento") return a.msg === (b as typeof a).msg;
  const outro = b as typeof a;
  return (
    a.msg === outro.msg &&
    a.lado === outro.lado &&
    a.primeiro === outro.primeiro &&
    (a.tipo !== "balao" || a.posicao === (outro as typeof a).posicao)
  );
}

function Conteudo(props: PropsLinha) {
  return (
    <Barreira reserva={<p className="tb-data-sep">Não consegui mostrar esta mensagem</p>}>
      <ConteudoDaLinha {...props} />
    </Barreira>
  );
}

function ConteudoDaLinha(props: PropsLinha) {
  const { item } = props;
  switch (item.tipo) {
    case "data":
      return <div className="tb-data-sep">{formatarSeparadorData(item.iso)}</div>;
    case "naolida":
      return (
        <div className="tb-nao-lida-div" role="separator">
          <span>Não lida</span>
        </div>
      );
    case "evento":
      return <LinhaDeEvento msg={item.msg} />;
    case "cartao":
      return <Cartao {...props} item={item} />;
    case "balao":
      return <Balao {...props} item={item} />;
    case "leitura":
      return <Leitura {...props} item={item} />;
    case "trabalho":
      return <BlocoDeTrabalho {...props} item={item} />;
  }
}

type Com<T extends Item["tipo"]> = PropsLinha & { item: Extract<Item, { tipo: T }> };

function Cartao({ item, emGrupo, botDaConversa, navegadorRecente, perguntaAtiva }: Com<"cartao">) {
  const { msg } = item;
  const bot = useBot(msg.botId, botDaConversa);
  // A troca de IA é um recado no meio da conversa, sem coluna de cartão.
  if (msg.cartao?.tipo === "troca") {
    return (
      <div className="tb-linha-msg tb-linha-msg--meio">
        <MioloDoCartao msg={msg} bot={bot} navegadorRecente={false} perguntaAtiva={false} />
      </div>
    );
  }
  const acoes = msg.pergunta ? acoesDe([msg], { refazer: false }) : null;
  return (
    <div className="tb-linha-msg tb-linha-msg--bot tb-linha-msg--cartao">
      <div className="tb-cartao-coluna">
        {emGrupo && item.primeiro && bot && <NomeDoBot bot={bot} />}
        <MioloDoCartao msg={msg} bot={bot} navegadorRecente={navegadorRecente} perguntaAtiva={perguntaAtiva} />
      </div>
      {acoes && <BarraDeAcoes acoes={acoes} id={msg.id} botAtual={msg.botId} lugar="lado" />}
    </div>
  );
}

function BlocoDeTrabalho({ item, emGrupo, botDaConversa, navegadorRecente, destaque }: Com<"trabalho">) {
  const bot = useBot(item.msgs[0].botId, botDaConversa);
  const navegadores = item.msgs.filter((m) => m.tipo === "navegador");
  return (
    <div className="tb-linha-msg tb-linha-msg--bot tb-linha-msg--cartao">
      <div className="tb-cartao-coluna">
        {emGrupo && item.primeiro && bot && <NomeDoBot bot={bot} />}
        <Trabalho
          msgs={item.msgs}
          falhou={item.falhou}
          bot={bot}
          navegadorRecenteId={navegadorRecente ? (navegadores[navegadores.length - 1]?.id ?? null) : null}
          destaque={destaque}
        />
      </div>
    </div>
  );
}

function NomeDoBot({ bot }: { bot: Bot }) {
  return <div className="tb-grupo-autor">{bot.nome}</div>;
}

/** A fala citada leva de volta à mensagem de onde veio. */
function Citacao({ msg }: { msg: Mensagem }) {
  if (!msg.citacao) return null;
  const { mensagemId, texto } = msg.citacao;
  return mensagemId ? (
    <button
      type="button"
      className="tb-citacao-pilula"
      title={texto}
      onClick={() => void useLoja.getState().abrirMensagem(msg.conversaId, mensagemId)}
    >
      {texto}
    </button>
  ) : (
    <div className="tb-citacao-pilula" title={texto}>
      {texto}
    </div>
  );
}

function Fala({ msg }: { msg: Mensagem }) {
  const texto = useTextoSuave(msg.texto, msg.parcial);
  if (msg.autor === "voce") return <FalaDaPessoa msg={msg} />;
  return <TextoRico texto={texto} chegando={msg.parcial} />;
}

/** No que a pessoa escreveu, a skill chamada com "/" aparece marcada. */
function FalaDaPessoa({ msg }: { msg: Mensagem }) {
  const skills = useSkillsDaConversa(msg.conversaId, msg.texto);
  const apelidos = useMemo(() => (skills ? new Set(skills.map((s) => s.apelido)) : undefined), [skills]);
  return <TextoRico texto={msg.texto} apelidos={apelidos} />;
}

function Reacao({ msg }: { msg: Mensagem }) {
  if (!msg.reacao) return null;
  return (
    <button
      type="button"
      className="tb-balao__reacao"
      aria-label={`Tirar a reação ${msg.reacao}`}
      title="Tirar a reação"
      onClick={() => void useLoja.getState().reagirMensagem(msg.id, null)}
    >
      {msg.reacao}
    </button>
  );
}

const NOME_DO_CANAL: Record<string, string> = { telegram: "Telegram", whatsapp: "WhatsApp" };

/** Quem falou. O que chegou por um canal é de fora, e isso fica à vista. */
function Autor({ msg }: { msg: Mensagem }) {
  const nome = msg.canal ? `${NOME_DO_CANAL[msg.canal.tipo] ?? "Canal"} · ${msg.canal.contato}` : (msg.pessoa?.nome ?? "");
  return (
    <div className="tb-grupo-autor" title={nome}>
      {nome}
    </div>
  );
}

function Balao({ item, emGrupo, botDaConversa, ehUltimaResposta, emTarefa }: Com<"balao">) {
  const { msg, lado, posicao, primeiro } = item;
  const bot = useBot(msg.botId, botDaConversa);
  const [folha, setFolha] = useState(false);
  const toque = useToqueLongo(() => setFolha(true));
  const acoes = acoesDe([msg], { refazer: ehUltimaResposta, voz: bot?.voz });
  const colega = lado === "colega";
  const barra = <BarraDeAcoes acoes={acoes} id={msg.id} botAtual={msg.botId} lugar="lado" />;

  return (
    <div
      className={[
        "tb-linha-msg",
        `tb-linha-msg--${lado === "eu" ? "voce" : lado}`,
        msg.reacao ? "tb-linha-msg--reagida" : "",
      ].join(" ")}
    >
      {colega && (
        <span className="tb-linha-msg__quem">
          {primeiro && msg.pessoa && <AvatarPessoa pessoa={msg.pessoa} tamanho={28} />}
        </span>
      )}
      <div className={emTarefa ? "tb-balao-coluna tb-balao-coluna--no-meio" : "tb-balao-coluna"}>
        {colega && primeiro && <Autor msg={msg} />}
        {emGrupo && lado === "bot" && primeiro && bot && <NomeDoBot bot={bot} />}
        <Citacao msg={msg} />
        <div className="tb-balao-linha">
          {lado === "eu" && barra}
          <div
            {...toque}
            data-mensagem-id={msg.id}
            className={[
              "tb-balao",
              `tb-balao--${lado === "eu" ? "voce" : lado}`,
              msg.tipo === "erro" ? "tb-balao--erro" : "",
              `tb-balao--${posicao}`,
              msg.parcial ? "tb-balao--parcial" : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {msg.tipo === "erro" && (
              <div className="tb-balao__erro-topo">
                <Info size={14} />
                <span>Não foi possível concluir</span>
              </div>
            )}
            {msg.texto && <Fala msg={msg} />}
            {msg.tipo === "erro" && falhaDeIa(msg.texto) && (msg.botId ?? botDaConversa) && (
              <div className="tb-balao__erro-acao">
                <Botao variante="contorno" tamanho="sm" onClick={() => abrirTrocaDeIa(msg.botId ?? botDaConversa)}>
                  Trocar de IA
                </Botao>
              </div>
            )}
            {msg.anexos.length > 0 && <AnexosDaMensagem anexos={msg.anexos} />}
            <Reacao msg={msg} />
          </div>
          {lado !== "eu" && barra}
        </div>
        {emTarefa && (posicao === "fim" || posicao === "unico") && (
          <div className="tb-balao__no-meio" role="status">
            {msg.noMeio === "lida" ? "Lida no meio da tarefa" : "Entregue no meio da tarefa"}
          </div>
        )}
      </div>
      {folha && (
        <FolhaDeAcoes
          acoes={acoes}
          id={msg.id}
          botAtual={msg.botId}
          previa={textoLimpo(msg.texto).slice(0, 160)}
          aoFechar={() => setFolha(false)}
        />
      )}
    </div>
  );
}

/** Resposta comprida ou com estrutura: um bloco de leitura na largura da coluna, sem balão. */
function Leitura({ item, emGrupo, botDaConversa, ehUltimaResposta }: Com<"leitura">) {
  const { msgs, primeiro } = item;
  const ultima = msgs[msgs.length - 1];
  const bot = useBot(ultima.botId, botDaConversa);
  const [folha, setFolha] = useState(false);
  const toque = useToqueLongo(() => setFolha(true));
  const chegando = ultima.parcial;
  const inteiro = msgs.map((m) => m.texto).join("\n\n");
  const texto = useTextoSuave(inteiro, chegando);
  const acoes = acoesDe(msgs, { refazer: ehUltimaResposta, voz: bot?.voz });

  return (
    <div className={ultima.reacao ? "tb-linha-msg tb-linha-msg--leitura tb-linha-msg--reagida" : "tb-linha-msg tb-linha-msg--leitura"}>
      {emGrupo && primeiro && bot && (
        <div className="tb-leitura__autor">
          <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={20} humor="descanso" reage={false} />
          <span>{bot.nome}</span>
        </div>
      )}
      <Citacao msg={msgs[0]} />
      <div {...toque} className="tb-leitura" data-mensagem-id={ultima.id}>
        <TextoRico texto={texto} chegando={chegando} />
        <Reacao msg={ultima} />
      </div>
      {!chegando && (
        <BarraDeAcoes acoes={acoes} id={ultima.id} botAtual={ultima.botId} lugar="embaixo" sempreVisivel={ehUltimaResposta} />
      )}
      {folha && (
        <FolhaDeAcoes
          acoes={acoes}
          id={ultima.id}
          botAtual={ultima.botId}
          previa={textoLimpo(inteiro).slice(0, 160)}
          aoFechar={() => setFolha(false)}
        />
      )}
    </div>
  );
}
