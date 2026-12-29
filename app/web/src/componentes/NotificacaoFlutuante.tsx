import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { ehPedido, type EntradaParaVoce } from "@comum/paravoce";
import { useLoja } from "@/estado/loja";
import { abrirParaVoce, useNaPagina, useParaVoce } from "@/estado/paravoce";
import { MioloDoCartao } from "@/telas/conversa/Cartoes";
import { AvatarBot } from "./AvatarBot";
import { BotaoIcone } from "./BotaoIcone";
import "./NotificacaoFlutuante.css";

function Pilha({ pedidos, dispensar }: { pedidos: EntradaParaVoce[]; dispensar: () => void }) {
  const [aberto, abrir] = useState(false);
  const topo = pedidos[0];
  const bot = useLoja((s) => s.bots.find((b) => b.id === topo.botId));
  const gatilho = useRef<HTMLButtonElement>(null);
  const acao = aberto ? "Recolher pedido" : "Responder aqui";
  return <div className="tb-notificacao-pilha" onKeyDown={(e) => {
    if (e.key === "Escape" && aberto) { abrir(false); gatilho.current?.focus(); e.stopPropagation(); }
  }}>
    <div className="tb-notificacao-pilha__topo">
      <button ref={gatilho} type="button" title={acao} aria-expanded={aberto}
        className="tb-notificacao-pilha__gatilho" onClick={() => abrir(!aberto)}>
        <AvatarBot forma={bot?.forma ?? "bolinha"} cor={bot?.cor ?? "preto"} tamanho={32} humor="esperando" />
        <span><strong>{bot?.nome ?? "Timobot"} espera você</strong>
          {!aberto && <span className="tb-notificacao__texto">{topo.titulo}</span>}</span>
        {aberto ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
      <BotaoIcone rotulo="Dispensar pedido daqui" title="Dispensar pedido daqui" onClick={dispensar}><X size={16} /></BotaoIcone>
    </div>
    {aberto && topo.mensagem && <MioloDoCartao msg={topo.mensagem} bot={bot ?? null} navegadorRecente={false} perguntaAtiva={false} />}
    {pedidos.length > 1 && <button className="tb-notificacao-pilha__todos" type="button" onClick={abrirParaVoce}>
      Ver os {pedidos.length} pedidos
    </button>}
  </div>;
}

export function NotificacaoFlutuante() {
  const notificacoes = useLoja((s) => s.notificacoes);
  const fechar = useLoja((s) => s.fecharNotificacao);
  const selecionar = useLoja((s) => s.selecionarConversa);
  const atual = useLoja((s) => s.conversaAtivaId);
  const menu = useLoja((s) => s.menuMovelAberto);
  const pagina = useNaPagina();
  const itens = useParaVoce((s) => s.itens);
  const [dispensados, dispensar] = useState<string[]>([]);
  const [rodape, altura] = useState(0);
  useEffect(() => {
    const el = document.querySelector(".tb-conversa__rodape");
    if (!el) return altura(0);
    const observar = new ResizeObserver(() => altura(el.getBoundingClientRect().height));
    observar.observe(el);
    return () => observar.disconnect();
  }, [atual, pagina]);
  const encosto = useLoja((s) =>
    s.painelDireitoAberto && !s.paginaBotAbertaId && !s.itemVisorAbertoId ? s.larguraPainelDireito : 0,
  );
  const todos = itens.filter((i) => ehPedido(i.tipo));
  const pedidos = pagina ? [] : todos.filter((i) => i.conversaId !== atual && !dispensados.includes(i.id));
  const avisos = notificacoes.filter((n) => !n.conversaId || !todos.some((i) => i.conversaId === n.conversaId));
  if (menu || (!avisos.length && !pedidos.length)) return null;
  return (
    <div className="tb-notificacoes" role="region" aria-label="Notificações" aria-live="polite"
      style={{ "--encosto": `${pagina ? 0 : encosto}px`, "--rodape": `${rodape}px` } as CSSProperties}>
      {!!pedidos.length && <Pilha key={pedidos[0].id} pedidos={pedidos}
        dispensar={() => dispensar([...dispensados, pedidos[0].id])} />}
      {avisos.map((n) => (
        <div key={n.id} className="tb-notificacao">
          <button type="button" className="tb-notificacao__corpo" disabled={!n.conversaId}
            onClick={() => { if (n.conversaId) { void selecionar(n.conversaId); fechar(n.id); } }}>
            <span className="tb-notificacao__titulo">{n.titulo}</span>
            <span className="tb-notificacao__texto">{n.texto}</span>
          </button>
          {n.acao && <button type="button" className="tb-dialogo__botao" onClick={() => { fechar(n.id); n.acao?.executar(); }}>{n.acao.rotulo}</button>}
          <BotaoIcone rotulo="Dispensar" title="Dispensar" onClick={() => fechar(n.id)}><X size={14} /></BotaoIcone>
        </div>
      ))}
    </div>
  );
}
