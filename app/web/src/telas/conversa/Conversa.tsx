/** A tela em que a pessoa passa o dia: topo, mensagens, o fim com o que está acontecendo e o campo. */
import { useEffect, useMemo } from "react";
import { ehPedido } from "@comum/paravoce";
import { ArrowDown } from "lucide-react";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { useConta } from "@/estado/conta";
import { useBotDaConversa } from "@/estado/botDaConversa";
import { useLoja } from "@/estado/loja";
import { useParaVoce } from "@/estado/paravoce";
import { estiloDeDestaque } from "@/estado/util";
import { CampoMensagem } from "@/telas/CampoMensagem";
import { ChatDeVoz } from "@/telas/ChatDeVoz";
import { Abas, ID_DO_PAINEL } from "./Abas";
import { botNaConversa, comPedidos, noMeioDaVez, ordenarAbas, virtual } from "./Abas.logica";
import { Arquivadas } from "./Arquivadas";
import { pararLeitura } from "./Acoes.logica";
import { Atividade } from "./Atividade";
import { montarItens, ultimaRespostaDoBot } from "./itens";
import { Linha } from "./Linha";
import { CitarSelecao } from "./Selecao";
import { Topo } from "./Topo";
import { useAtalhosDeConversa, useDescartarRascunhoVazio } from "./useConversas";
import { useRolagem } from "./useRolagem";
import { Vazio } from "./Vazio";
import "./Conversa.css";
import "./Mensagens.css";
// depois das mensagens, para os ajustes de toque das ações ficarem por último
import "./Acoes.css";
import "./Conversas.css";

/** A partir daqui as linhas distantes do fim deixam de ser desenhadas enquanto não aparecem. */
const CONVERSA_COMPRIDA = 120;
const SEMPRE_DESENHADAS = 40;

const NENHUMA: never[] = [];

export function Conversa() {
  const conversaId = useLoja((s) => s.conversaAtivaId);
  const bots = useLoja((s) => s.bots);
  const grupos = useLoja((s) => s.grupos);
  const destaquePreferido = useLoja((s) => s.preferencias.destaque);
  const mensagens = useLoja((s) => (s.conversaAtivaId ? s.mensagensPorConversa[s.conversaAtivaId] : undefined) ?? NENHUMA);
  // Uma conversa que ainda não nasceu não tem o que buscar.
  const carregada = useLoja(
    (s) => !!(s.conversaAtivaId && (s.mensagensPorConversa[s.conversaAtivaId] || virtual(s.conversaAtivaId))) || s.modoExemplo,
  );
  const temMais = useLoja((s) => !!(s.conversaAtivaId && s.temMaisPorConversa[s.conversaAtivaId]));
  const temDepois = useLoja((s) => !!(s.conversaAtivaId && s.temDepoisPorConversa[s.conversaAtivaId]));
  const carregando = useLoja((s) => !!(s.conversaAtivaId && s.carregandoMensagens[s.conversaAtivaId]));
  const divisor = useLoja((s) => (s.conversaAtivaId ? s.divisorNaoLidaPorConversa[s.conversaAtivaId] ?? null : null));
  const vozAberta = useLoja((s) => s.vozAberta);
  const rodadasPorBot = useLoja((s) => s.rodadasPorBot);
  const eu = useConta((s) => s.inicio?.conta?.id ?? null);

  const conversas = useLoja((s) => s.conversas);
  const bot = useBotDaConversa(conversaId);
  const extra = useMemo(() => conversas.find((c) => c.id === conversaId) ?? null, [conversas, conversaId]);
  // Estado e atividade são os desta conversa, e não os de outra em que o bot esteja trabalhando.
  const botAqui = useMemo(() => (bot ? botNaConversa(bot, extra) : null), [bot, extra]);
  const paraVoce = useParaVoce((s) => s.itens);
  const abas = useMemo(() => {
    if (!bot || !conversaId) return [];
    const esperando = new Set(paraVoce.flatMap((i) => (ehPedido(i.tipo) && i.conversaId ? [i.conversaId] : [])));
    return comPedidos(ordenarAbas(bot, conversas, conversaId), esperando);
  }, [bot, conversas, conversaId, paraVoce]);
  const grupo = useMemo(() => grupos.find((g) => g.id === conversaId) ?? null, [grupos, conversaId]);
  const itens = useMemo(() => montarItens(mensagens, eu, divisor), [mensagens, eu, divisor]);
  const noMeio = useMemo(() => noMeioDaVez(mensagens), [mensagens]);
  const ultimaResposta = useMemo(() => ultimaRespostaDoBot(mensagens), [mensagens]);
  /** o cartão mais recente do navegador de cada bot */
  const navegadorPorBot = useMemo(
    () => new Map(mensagens.filter((m) => m.tipo === "navegador" && m.botId).map((m) => [m.botId!, m.id])),
    [mensagens],
  );
  const perguntaAberta = useMemo(
    () => [...mensagens].reverse().find((m) => m.tipo === "pergunta" && m.pergunta && m.pergunta.respostas === null)?.id,
    [mensagens],
  );

  const ultima = mensagens.at(-1);
  const minha = ultima?.autor === "voce" && !ultima.canal && (!ultima.pessoa || !eu || ultima.pessoa.id === eu);
  const rolagem = useRolagem({
    conversaId,
    primeiraId: mensagens[0]?.id,
    ultimaId: ultima?.id,
    ultimaMinhaId: minha ? ultima.id : null,
    temMais,
    temDepois,
    carregando,
  });

  // Trocar de conversa corta a leitura em voz alta.
  useEffect(() => pararLeitura, [conversaId]);
  useDescartarRascunhoVazio(conversaId);
  useAtalhosDeConversa();

  // Endereço de uma conversa que ainda está sendo buscada.
  if (conversaId?.startsWith("c_") && !bot) {
    return (
      <section className="tb-conversa">
        <div className="tb-conversa__esqueleto" role="status">
          <span className="sr-only">Abrindo a conversa</span>
          <i />
          <i />
          <i />
          <i />
        </div>
      </section>
    );
  }

  if (!conversaId || (!bot && !grupo)) {
    return (
      <section className="tb-conversa tb-conversa--vazia">
        <div className="tb-conversa__vazio">
          <AvatarBot forma="bolinha" cor="preto" tamanho={72} humor="atento" />
          <h2>Bem-vindo ao Timobot</h2>
          <p>Crie seu primeiro bot com personagem, memória e rotinas.</p>
          <Botao variante="primario" tamanho="lg" onClick={() => useLoja.setState({ modalCriarBot: true })}>
            Criar novo bot
          </Botao>
        </div>
      </section>
    );
  }

  const nome = bot?.nome ?? grupo?.nome ?? "Conversa";
  const trabalhando = grupo
    ? bots.filter(
        (b) =>
          grupo.membros.includes(b.id) &&
          (rodadasPorBot[b.id] ?? []).some((r) => r.conversaId === grupo.id && r.estado === "rodando"),
      )
    : [];
  const ocupado = botAqui?.estado === "preparando" || botAqui?.estado === "trabalhando";
  const emTarefa = ocupado || botAqui?.estado === "esperando" || trabalhando.length > 0;
  const comAbas = abas.length > 1;
  const vazia = carregada && !carregando && mensagens.length === 0 && !ocupado;
  const abrindo = mensagens.length === 0 && (carregando || !carregada);
  const comprida = itens.length > CONVERSA_COMPRIDA;

  return (
    <section
      className={comAbas ? "tb-conversa tb-conversa--com-abas" : "tb-conversa"}
      style={estiloDeDestaque(bot?.cor, destaquePreferido)}
      aria-label={`Conversa com ${nome}`}
    >
      {vozAberta && botAqui && <ChatDeVoz key={conversaId} bot={botAqui} conversaId={conversaId} />}

      <Topo bot={bot} grupo={grupo} abas={abas} conversaId={conversaId} />
      <div className="tb-conversa__fade-topo" aria-hidden="true" />
      {comAbas && bot && <Abas key={bot.id} bot={bot} abas={abas} ativa={conversaId} />}
      <Arquivadas />

      <div
        ref={rolagem.listaRef}
        id={ID_DO_PAINEL}
        role={comAbas ? "tabpanel" : undefined}
        aria-label={comAbas ? extra?.titulo ?? "Principal" : undefined}
        className="tb-conversa__lista rolavel"
        onScroll={rolagem.aoRolar}
      >
        <div className="tb-conversa__coluna" ref={rolagem.colunaRef}>
          {carregando && mensagens.length > 0 && (
            <div className="tb-conversa__buscando" role="status">
              <span className="sr-only">Buscando mensagens</span>
              <span className="tb-pontinhos" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            </div>
          )}
          {abrindo && (
            <div className="tb-conversa__esqueleto" role="status">
              <span className="sr-only">Abrindo a conversa</span>
              <i />
              <i />
              <i />
              <i />
            </div>
          )}
          {vazia && <Vazio bot={botAqui} grupo={grupo} />}

          {itens.map((item, indice) => {
            const msgs = item.tipo === "leitura" || item.tipo === "trabalho" ? item.msgs : "msg" in item ? [item.msg] : [];
            const marcado = rolagem.destaque && msgs.some((m) => m.id === rolagem.destaque?.id);
            const botDoCartao = item.tipo === "cartao" || item.tipo === "trabalho" ? (msgs[0].botId ?? conversaId) : null;
            return (
              <Linha
                key={item.chave}
                item={item}
                emGrupo={!!grupo}
                botDaConversa={bot?.id ?? null}
                ehUltimaResposta={msgs.some((m) => m.id === ultimaResposta)}
                navegadorRecente={!!botDoCartao && msgs.some((m) => navegadorPorBot.get(botDoCartao) === m.id)}
                perguntaAtiva={msgs[0]?.id === perguntaAberta}
                destaque={marcado ? rolagem.destaque!.vez : 0}
                longe={comprida && indice < itens.length - SEMPRE_DESENHADAS}
                emTarefa={emTarefa && item.tipo === "balao" && noMeio.has(item.msg.id)}
              />
            );
          })}

          {!temDepois && (
            <Atividade conversaId={conversaId} bot={botAqui} grupo={grupo} mensagens={mensagens} trabalhando={trabalhando} />
          )}
          <div className="tb-conversa__espaco-final" />
        </div>
      </div>

      <CitarSelecao />

      <div
        className="tb-conversa__rodape"
        onInput={(e) => {
          if (e.target instanceof HTMLTextAreaElement && e.target.value.trim()) useLoja.getState().avisarDigitando(conversaId);
        }}
      >
        <div className="tb-conversa__fade-base" aria-hidden="true" />
        {rolagem.longeDoFim && (
          <button type="button" className="tb-descer-btn" onClick={() => void rolagem.irParaFim()}>
            <ArrowDown size={15} aria-hidden="true" />
            <span>{rolagem.temNovidade ? "Novas mensagens" : "Ir para o fim"}</span>
          </button>
        )}
        {extra?.arquivadaEm && (
          <div className="tb-arquivada" role="status">
            <span>Esta conversa está arquivada</span>
            <Botao tamanho="sm" onClick={() => void useLoja.getState().alterarConversa(conversaId, { arquivada: false })}>
              Trazer de volta
            </Botao>
          </div>
        )}
        <CampoMensagem conversaId={conversaId} nomeAlvo={nome} corBot={bot?.cor ?? "preto"} ocupado={emTarefa} />
      </div>
    </section>
  );
}
