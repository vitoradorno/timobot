import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUpRight, Check, CheckCheck, ChevronDown, ChevronLeft, PanelLeft, ThumbsDown, ThumbsUp } from "lucide-react";
import { ehPedido, type EntradaParaVoce as Entrada } from "@comum/paravoce";
import type { Bot } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Dica } from "@/componentes/Dica";
import { Menu } from "@/componentes/Menu";
import { aoEvento } from "@/estado/api";
import { useLoja } from "@/estado/loja";
import { abrirItem, avaliar, carregar, marcarVisto, useParaVoce } from "@/estado/paravoce";
import { MioloDoCartao } from "@/telas/conversa/Cartoes";
import "./PaginaParaVoce.css";

function tempo(em: string) {
  const minutos = Math.max(0, Math.floor((Date.now() - Date.parse(em)) / 60000));
  if (!minutos) return "agora";
  if (minutos < 60) return `há ${minutos} min`;
  if (minutos < 1440) return `há ${Math.floor(minutos / 60)} h`;
  return `há ${Math.floor(minutos / 1440)} d`;
}
const hora = (em: string) => new Date(em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

function Acao({ nome, icone, agir, ativa }: { nome: string; icone: ReactNode; agir: () => void; ativa?: boolean }) {
  return <Dica texto={nome}><BotaoIcone rotulo={nome} aria-pressed={ativa} ativo={ativa} onClick={agir}>
    {icone}
  </BotaoIcone></Dica>;
}

function Novidade({ item, bot }: { item: Entrada; bot?: Bot }) {
  const [pausando, pausar] = useState(false);
  const pausarRotina = async () => {
    if (!item.rotinaId) return;
    pausar(true);
    try {
      await useLoja.getState().atualizarRotina(item.rotinaId, { ativa: false });
      await marcarVisto(item.id);
    } catch {
      useLoja.getState().notificar("A rotina continua ativa", "Confira a conexão e tente de novo.");
    } finally { pausar(false); }
  };
  return <div className="tb-pv__aviso">
    <div className="tb-pv__linha">
      <button className="tb-pv__ler" type="button" onClick={() => abrirItem(item)}>
        <AvatarBot tamanho={36} cor={bot?.cor ?? "preto"} forma={bot?.forma ?? "bolinha"}
          humor={item.tipo === "falha" ? "triste" : "descanso"} />
        <span className="tb-pv__conteudo">
          <span className="tb-pv__autor">{bot?.nome ?? "Timobot"}</span>
          <span className="tb-pv__frase" title={[item.titulo, item.texto].join(" ")}>
            {item.titulo}{item.texto && item.texto !== item.titulo && <>{/[.!?]$/.test(item.titulo) ? " " : ". "}{item.texto}</>}
          </span>
        </span>
      </button>
      <time dateTime={item.criadoEm} title={new Date(item.criadoEm).toLocaleString("pt-BR")}>{hora(item.criadoEm)}</time>
      <div className="tb-pv__acoes">
        {item.tipo === "aviso" && <>
          <Acao nome="Útil" ativa={item.util === true} icone={<ThumbsUp size={15} />} agir={() => void avaliar(item.id, true)} />
          <Acao nome="Não útil" ativa={item.util === false} icone={<ThumbsDown size={15} />} agir={() => void avaliar(item.id, false)} />
        </>}
        <Acao nome="Marcar como visto" icone={<Check size={16} />} agir={() => void marcarVisto(item.id)} />
        <Acao nome={item.tipo === "falha" ? "Abrir rotina" : "Abrir"} icone={<ArrowUpRight size={16} />} agir={() => abrirItem(item)} />
      </div>
    </div>
    {item.sugerirPausa && <div className="tb-pv__pausa">
      Pausar esta rotina? <Botao disabled={pausando} onClick={() => void pausarRotina()}>Pausar</Botao>
      <Botao variante="fantasma" onClick={() => void marcarVisto(item.id)}>Manter</Botao>
    </div>}
  </div>;
}

function Pedido({ item, bot, saiu }: { item: Entrada; bot?: Bot; saiu: boolean }) {
  const [resposta, atualizar] = useState<Entrada["mensagem"]>(null);
  // A loja de conversas só conserva mensagens de conversas já abertas nesta janela.
  useEffect(() => aoEvento((ev) => {
    if (ev.tipo === "mensagem" && ev.mensagem.id === item.mensagemId) atualizar(ev.mensagem);
  }), [item.mensagemId]);
  const m = useLoja((s) => item.conversaId && s.mensagensPorConversa[item.conversaId]?.find((m) => m.id === item.mensagemId)) || resposta;
  const decisao = m && m.aprovacao?.decisao;
  const resultado = decisao === "permitida" ? "Permitido" : decisao === "negada" ? "Negado"
    : decisao === "expirada" ? "Sem resposta" : m && m.pergunta?.respostas ? "Respondida" : "Pedido encerrado";
  return <div className="tb-pv__pedido">
    <div className="tb-pv__quem">
      <AvatarBot forma={bot?.forma ?? "bolinha"} cor={bot?.cor ?? "preto"} tamanho={32} humor={saiu ? "feliz" : "esperando"} />
      <span className="tb-pv__autor">{bot?.nome ?? "Timobot"}</span>
      {!saiu && <time dateTime={item.criadoEm}>{tempo(item.criadoEm)}</time>}
      {saiu && <span role="status">{resultado}</span>}
      <Botao variante="fantasma" tamanho="sm" iconeFim={<ArrowUpRight size={14} />} onClick={() => abrirItem(item)}>
        Abrir conversa
      </Botao>
    </div>
    {!saiu && item.mensagem && <MioloDoCartao msg={item.mensagem} bot={bot ?? null} navegadorRecente={false} perguntaAtiva={false} />}
  </div>;
}

function Descanso({ pular }: { pular: boolean }) {
  const proxima = useParaVoce((s) => s.proxima);
  const nome = useLoja((s) => s.bots.find((b) => b.id === proxima?.botId)?.nome);
  return <div className="tb-pv__vazia" role="status">
    <AvatarBot forma="bolinha" cor="preto" tamanho={80} humor="dormindo" aoNascer={pular} reage={false} />
    <h2>Nada esperando por você.</h2>
    {proxima && nome ? <p>A próxima novidade deve vir às {hora(proxima.em)}, de {nome}.</p> :
      <><p>Os pedidos e as novidades dos bots aparecem aqui.</p>
        <Botao onClick={() => useLoja.setState({ modalBusca: true })}>Buscar uma conversa</Botao></>}
  </div>;
}

function useFila(itens: Entrada[]) {
  const [fila, definir] = useState(itens);
  const prazo = useRef(new Map<string, number>());
  const [sairam, guardar] = useState<string[]>([]);
  const tinha = useRef(false);
  useEffect(() => {
    if (itens.length) tinha.current = true;
    const agora = Date.now();
    const presentes = new Set(itens.map((i) => i.id));
    for (const [id, fim] of prazo.current) if (presentes.has(id) || fim <= agora) prazo.current.delete(id);
    const antigos = fila.filter((i) => ehPedido(i.tipo) && !presentes.has(i.id));
    for (const i of antigos) if (!prazo.current.has(i.id)) prazo.current.set(i.id, agora + 2000);
    const nova = [...itens];
    for (const i of antigos) nova.splice(fila.indexOf(i), 0, i);
    definir(nova);
    guardar(antigos.map((i) => i.id));
    if (!antigos.length) return;
    const timers = antigos.map((i) => setTimeout(() => {
      prazo.current.delete(i.id);
      definir((lista) => lista.filter((x) => x.id !== i.id));
      guardar((lista) => lista.filter((id) => id !== i.id));
    }, Math.max(0, prazo.current.get(i.id)! - agora)));
    return () => timers.forEach(clearTimeout);
  }, [itens]);
  return { fila, sairam, pular: tinha.current };
}

export function PaginaParaVoce() {
  const { itens, carregando, erro } = useParaVoce();
  const bots = useLoja((s) => s.bots);
  const oculta = useLoja((s) => s.preferencias.lateral === "oculta");
  const [filtro, filtrar] = useState("");
  const [, horaAtual] = useState(0);
  const pagina = useRef<HTMLDivElement>(null);
  const { fila, sairam, pular } = useFila(itens);
  const opcoes = bots.filter((bot) => fila.some((i) => i.botId === bot.id));
  const escolhido = opcoes.length > 3 && opcoes.find((bot) => bot.id === filtro);
  const visiveis = fila.filter((i) => !escolhido || i.botId === escolhido.id);
  const pedidos = visiveis.filter((i) => ehPedido(i.tipo));
  const avisos = visiveis.filter((i) => !ehPedido(i.tipo));
  useEffect(() => {
    pagina.current?.focus({ preventScroll: true });
    const t = setInterval(() => horaAtual(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  const tecla = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.metaKey || e.altKey || e.ctrlKey || e.repeat || e.defaultPrevented) return;
    const alvo = e.target as HTMLElement;
    if (alvo.closest("input, textarea, select, [contenteditable], [role=menu]")) return;
    const linhas = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-entrada]")];
    const atual = alvo.closest<HTMLElement>("[data-entrada]");
    const indice = atual ? linhas.indexOf(atual) : -1;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      linhas[Math.min(linhas.length - 1, Math.max(0, indice + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
      return;
    }
    if (!atual || alvo !== atual) return;
    const item = visiveis.find((i) => i.id === atual.dataset.entrada);
    if (!item || sairam.includes(item.id)) return;
    const k = e.key.toLowerCase();
    if (k === "enter") abrirItem(item);
    else if (k === "e" && !ehPedido(item.tipo)) void marcarVisto(item.id);
    else if ((k === "p" || k === "n") && item.tipo === "aprovacao" && item.mensagemId)
      void useLoja.getState().decidirAprovacao(item.mensagemId, k === "p");
    else return;
    e.preventDefault();
  };

  const linha = (i: Entrada) => {
    const bot = bots.find((b) => b.id === i.botId);
    return <article key={i.id} tabIndex={0} data-entrada={i.id} aria-label={i.titulo} className="tb-pv__item">
      {ehPedido(i.tipo) ? <Pedido item={i} bot={bot} saiu={sairam.includes(i.id)} /> : <Novidade item={i} bot={bot} />}
      <small className="tb-pv__teclas">↑ ↓ Navegar · Enter Abrir
        {i.tipo === "aprovacao" ? " · P Permitir · N Negar" : !ehPedido(i.tipo) ? " · E Marcar como visto" : ""}</small>
    </article>;
  };
  return <div className="tb-pv rolavel" ref={pagina} tabIndex={-1} onKeyDown={tecla}>
    <div className="tb-pv__coluna">
      <header className="tb-pv__topo">
        <span className="tb-pv__voltar"><Acao nome="Voltar para a lista" icone={<ChevronLeft size={20} />}
          agir={() => useLoja.setState({ menuMovelAberto: true })} /></span>
        {oculta && <span className="tb-pv__abrir"><Acao nome="Abrir barra lateral" icone={<PanelLeft size={18} />}
          agir={useLoja.getState().ciclarLateral} /></span>}
        <h1>Para você</h1>
        {opcoes.length > 3 && <Menu alinhar="end" gatilho={<Botao variante="fantasma" iconeFim={<ChevronDown size={14} />}>
          <span>{escolhido ? escolhido.nome : "Todos os bots"}</span></Botao>}
          itens={[{ rotulo: "Todos os bots", marcado: !escolhido, aoClicar: () => filtrar("") },
            ...opcoes.map((bot) => ({ rotulo: bot.nome, marcado: bot.id === filtro, aoClicar: () => filtrar(bot.id) }))]} />}
      </header>
      {erro && <div role="alert" className="tb-pv__erro">{erro} <Botao onClick={() => void carregar()}>Tentar de novo</Botao></div>}
      {carregando ? <div role="status" className="tb-pv__espera"><span className="sr-only">Buscando novidades</span></div>
        : !fila.length && !erro && <Descanso pular={pular} />}
      {!!pedidos.length && <section><h2>Esperando você</h2>{pedidos.map(linha)}</section>}
      {!!avisos.length && <section>
        <div className="tb-pv__novidades"><h2>Novidades</h2>
          {!escolhido && avisos.length > 1 && <Botao variante="fantasma" tamanho="sm" icone={<CheckCheck size={16} />}
            onClick={() => void marcarVisto()}>Marcar todas como vistas</Botao>}
        </div>
        {avisos.map(linha)}
      </section>}
    </div>
  </div>;
}
