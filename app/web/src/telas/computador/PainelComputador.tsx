import { type CSSProperties, type KeyboardEvent, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Bot } from "@comum/tipos";
import { botIdDaConversa } from "@/estado/botDaConversa";
import { LARGURA_PADRAO_DA_CONVERSA, resumoPadraoComputador, useComputador } from "@/estado/computador";
import { useConta } from "@/estado/conta";
import { useLoja } from "@/estado/loja";
import { corHexBot } from "@/estado/util";
import { AvisoDeAjuda } from "./AvisoDeAjuda";
import { Arquivos } from "./arquivos/Arquivos";
import { Barra } from "./Barra";
import { Ensinar } from "./Ensinar";
import { ajudaAberta, faseDoComputador, quemControla } from "./fases";
import { larguraDaConversa, RESPIRO } from "./medidas";
import { doBot } from "./nomes";
import { Tela } from "./Tela";
import { Terminal } from "./Terminal";
import { abrirDe, cartaoNaTela, deslizar, fecharPara } from "./voo";
import "./PainelComputador.css";

const DUPLO_ALT_MS = 500;
const CELULAR = "(max-width: 768px)";

/** O computador do bot aberto. Fica montado sempre; sem computador aberto, não mostra nada. */
export function PainelComputador() {
  const abertoId = useComputador((s) => s.visorAbertoId);
  const modoExemplo = useLoja((s) => s.modoExemplo);
  const [montadoId, setMontadoId] = useState(abertoId);
  const bot = useLoja((s) => s.bots.find((b) => b.id === (abertoId ?? montadoId)));

  useEffect(() => {
    if (abertoId) setMontadoId(abertoId);
  }, [abertoId]);

  useEffect(() => {
    if (modoExemplo) void import("./exemplo/cenas").then((m) => m.ligarCena());
  }, [modoExemplo]);

  const aoSair = useCallback(() => setMontadoId(null), []);
  if (!bot || (!abertoId && !montadoId)) return null;
  return <Painel key={bot.id} bot={bot} saindo={!abertoId} aoSair={aoSair} />;
}

function Painel({ bot, saindo, aoSair }: { bot: Bot; saindo: boolean; aoSair: () => void }) {
  const resumo = useComputador((s) => s.resumos[bot.id]) ?? resumoPadraoComputador(bot.id);
  const caixa = useComputador((s) => s.caixa);
  const abaPedida = useComputador((s) => s.aba);
  const telaCheia = useComputador((s) => s.telaCheia);
  const larguraPedida = useComputador((s) => s.larguraDaConversa);
  const { fecharVisor, mudarTelaCheia, soltar } = useComputador.getState();
  const minhaConta = useConta((s) => s.inicio?.conta?.id ?? null);
  const paginaAberta = useLoja((s) => !!s.paginaBotAbertaId || !!s.itemVisorAbertoId);
  const daConversa = useLoja((s) => (s.conversaAtivaId ? s.mensagensPorConversa[s.conversaAtivaId] : undefined));
  const doBotSozinho = useLoja((s) => s.mensagensPorConversa[bot.id]);
  const ajuda = ajudaAberta(daConversa, bot.id) ?? ajudaAberta(doBotSozinho, bot.id);
  // Fechar e abrir de novo no meio de uma gravação volta para ela.
  const [ensinando, setEnsinando] = useState(() => !!useComputador.getState().gravacoes[bot.id] || (resumo.gravando && quemControla(resumo, minhaConta) === "eu"));

  const raiz = useRef<HTMLDivElement>(null);
  const quadro = useRef<HTMLDivElement>(null);
  const sombra = useRef<HTMLDivElement>(null);
  const [assentado, setAssentado] = useState(false);
  const { disponivel, celular } = useEspaco(raiz);

  const conversa = larguraDaConversa(disponivel, larguraPedida);
  const podeLado = !celular && conversa !== null && !paginaAberta;
  const cheia = telaCheia || !podeLado;

  const fase = faseDoComputador(resumo, caixa);
  const quem = quemControla(resumo, minhaConta);
  const emControle = fase === "ligado" && quem === "eu" && !saindo;
  const completo = resumo.tipo === "completo";
  const aba = completo ? abaPedida : "tela";

  const fechar = useCallback(() => {
    const r = useComputador.getState().resumos[bot.id];
    if (r && quemControla(r, minhaConta) === "eu") void soltar(bot.id);
    fecharVisor();
  }, [bot.id, fecharVisor, minhaConta, soltar]);

  useEffect(() => {
    if (useLoja.getState().modoExemplo) return;
    void useComputador.getState().carregar(bot.id);
    void useComputador.getState().carregarCaixa();
  }, [bot.id]);

  useVizinhos(bot.id, cheia, saindo, raiz, fechar);
  useAltDuasVezes(emControle, useCallback(() => void soltar(bot.id), [bot.id, soltar]));

  // A entrada: o quadro já está no lugar final e a animação só o traz de onde a pessoa tocou.
  const jaEntrou = useRef(false);
  useLayoutEffect(() => {
    if (jaEntrou.current || !disponivel || !quadro.current || !sombra.current) return;
    jaEntrou.current = true;
    const { origem } = useComputador.getState();
    if (!cheia) deslizar(document.querySelector<HTMLElement>(".tb-principal"), (disponivel - (conversa ?? 0)) / 2);
    const pecas = { quadro: quadro.current, tela: quadro.current.querySelector<HTMLElement>("[data-tela]"), sombra: sombra.current };
    void abrirDe({ ...pecas, canto: cheia ? 0 : undefined }, origem).then(() => setAssentado(true));
    quadro.current.focus({ preventScroll: true });
  }, [cheia, conversa, disponivel]);

  // A saída: a conversa volta ao tamanho dela na hora, e o quadro voa por cima até o cartão.
  useLayoutEffect(() => {
    const [r, q, s] = [raiz.current, quadro.current, sombra.current];
    if (!saindo || !r || !q || !s) return;
    const caixaAtual = r.getBoundingClientRect();
    Object.assign(r.style, {
      position: "fixed",
      left: `${caixaAtual.left}px`,
      top: `${caixaAtual.top}px`,
      width: `${caixaAtual.width}px`,
      height: `${caixaAtual.height}px`,
      pointerEvents: "none",
    });
    const pedido = requestAnimationFrame(() => {
      const pecas = { quadro: q, tela: q.querySelector<HTMLElement>("[data-tela]"), sombra: s };
      void fecharPara({ ...pecas, canto: cheia ? 0 : undefined }, cartaoNaTela(bot.id)).then(aoSair);
    });
    return () => cancelAnimationFrame(pedido);
    // Só a saída importa: mudar de tamanho no meio dela não recomeça a animação.
  }, [saindo]);

  const aoTeclar = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.stopPropagation();
    if (telaCheia && podeLado) mudarTelaCheia(false);
    else fechar();
  };

  return (
    <div
      ref={raiz}
      className={["tb-pc", cheia ? "tb-pc--cheia" : "tb-pc--lado", celular ? "tb-pc--celular" : ""].filter(Boolean).join(" ")}
      style={{ "--cor-do-bot": corHexBot(bot.cor), width: cheia ? undefined : disponivel - (conversa ?? 0) } as CSSProperties}
    >
      {!cheia && <Divisoria disponivel={disponivel} conversa={conversa ?? 0} />}
      <div ref={sombra} className="tb-pc__sombra" />
      <div
        ref={quadro}
        className="tb-pc__quadro"
        role={cheia ? "dialog" : "region"}
        aria-modal={cheia || undefined}
        aria-label={`Computador ${doBot(bot.nome)}`}
        tabIndex={-1}
        onKeyDown={aoTeclar}
      >
        <Barra
          bot={bot}
          resumo={resumo}
          fase={fase}
          quem={quem}
          pediuAjuda={!!ajuda}
          abas={completo}
          aba={aba}
          celular={celular}
          podeLado={podeLado}
          ensinando={ensinando}
          aoEnsinar={() => setEnsinando(true)}
          aoFechar={fechar}
        />
        {ajuda && <AvisoDeAjuda key={ajuda.mensagemId} {...ajuda} bot={bot} quem={quem} ligado={fase === "ligado"} />}
        <div className="tb-pc__corpo">
          <div className="tb-pc__area" id="tb-pc-conteudo" role={completo ? "tabpanel" : undefined} aria-labelledby={completo ? `tb-pc-aba-${aba}` : undefined}>
            {aba === "tela" && (
              <Tela bot={bot} resumo={resumo} fase={fase} quem={quem} assentado={assentado} emControle={emControle} celular={celular} aoFechar={fechar} />
            )}
            {completo && <Terminal bot={bot} fase={fase} visivel={aba === "terminal"} celular={celular} />}
            {aba === "arquivos" && <Arquivos bot={bot} celular={celular} />}
          </div>
          {ensinando && <Ensinar bot={bot} ligado={fase === "ligado"} aoFechar={() => setEnsinando(false)} />}
        </div>
      </div>
    </div>
  );
}

/** Largura que a conversa e o computador dividem, e se é um celular. */
function useEspaco(raiz: RefObject<HTMLDivElement | null>) {
  const [espaco, setEspaco] = useState({ disponivel: 0, celular: matchMedia(CELULAR).matches });
  useLayoutEffect(() => {
    const principal = document.querySelector<HTMLElement>(".tb-principal");
    const medir = () => {
      const el = raiz.current;
      if (!principal || !el) return;
      const doPainel = getComputedStyle(el).position === "fixed" ? 0 : el.offsetWidth;
      const disponivel = principal.clientWidth + doPainel;
      const celular = matchMedia(CELULAR).matches;
      setEspaco((a) => (a.disponivel === disponivel && a.celular === celular ? a : { disponivel, celular }));
    };
    medir();
    const vigia = new ResizeObserver(medir);
    if (principal) vigia.observe(principal);
    return () => vigia.disconnect();
  }, [raiz]);
  return espaco;
}

/** O que muda em volta enquanto o computador está aberto: painel de detalhes, foco, e o que fica atrás da tela cheia. */
function useVizinhos(botId: string, cheia: boolean, saindo: boolean, raiz: RefObject<HTMLDivElement | null>, fechar: () => void) {
  const fecharAgora = useRef(fechar);
  fecharAgora.current = fechar;

  useEffect(() => {
    if (saindo) return;
    const antes = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const tinhaDetalhes = useLoja.getState().painelDireitoAberto;
    if (tinhaDetalhes) useLoja.setState({ painelDireitoAberto: false });
    const parar = useLoja.subscribe((agora, anterior) => {
      if (agora.painelDireitoAberto && !anterior.painelDireitoAberto) fecharAgora.current();
      if (agora.conversaAtivaId !== anterior.conversaAtivaId) {
        const membros = agora.grupos.find((g) => g.id === agora.conversaAtivaId)?.membros;
        const dono = botIdDaConversa(agora.conversaAtivaId, agora.conversas);
        if (dono !== botId && !membros?.includes(botId)) fecharAgora.current();
      }
    });
    return () => {
      parar();
      if (tinhaDetalhes && !useComputador.getState().visorAbertoId) useLoja.setState({ painelDireitoAberto: true });
      if (antes?.isConnected) antes.focus({ preventScroll: true });
    };
  }, [botId, saindo]);

  useEffect(() => {
    if (!cheia || saindo) return;
    const irmaos = [...(raiz.current?.parentElement?.children ?? [])].filter((el) => el.matches(".tb-principal, .tb-lateral"));
    for (const el of irmaos) el.setAttribute("inert", "");
    return () => {
      for (const el of irmaos) el.removeAttribute("inert");
    };
  }, [cheia, raiz, saindo]);
}

/** Esc é do computador do bot enquanto a pessoa está no controle: para sair, Alt duas vezes. */
function useAltDuasVezes(ligado: boolean, sair: () => void) {
  useEffect(() => {
    if (!ligado) return;
    let ultimo = 0;
    const aoTeclar = (e: globalThis.KeyboardEvent) => {
      if (e.repeat) return;
      const agora = Date.now();
      if (e.key !== "Alt") ultimo = 0;
      else if (agora - ultimo < DUPLO_ALT_MS) {
        ultimo = 0;
        e.preventDefault();
        sair();
      } else ultimo = agora;
    };
    window.addEventListener("keydown", aoTeclar, true);
    return () => window.removeEventListener("keydown", aoTeclar, true);
  }, [ligado, sair]);
}

function Divisoria({ disponivel, conversa }: { disponivel: number; conversa: number }) {
  const mudar = useComputador((s) => s.mudarLarguraDaConversa);
  const [arrastando, setArrastando] = useState(false);
  const inicio = useRef({ x: 0, largura: 0 });
  const certa = (pedida: number) => larguraDaConversa(disponivel, pedida) ?? conversa;

  return (
    <div
      className={arrastando ? "tb-pc__divisoria tb-pc__divisoria--ativa" : "tb-pc__divisoria"}
      style={{ width: RESPIRO + 8 }}
      role="separator"
      aria-orientation="vertical"
      aria-label="Largura da conversa"
      aria-valuenow={conversa}
      aria-valuemin={certa(1)}
      aria-valuemax={certa(99_999)}
      tabIndex={0}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        inicio.current = { x: e.clientX, largura: conversa };
        setArrastando(true);
      }}
      onPointerMove={(e) => arrastando && mudar(certa(inicio.current.largura + e.clientX - inicio.current.x), false)}
      onPointerUp={() => {
        setArrastando(false);
        mudar(conversa);
      }}
      onPointerCancel={() => setArrastando(false)}
      onDoubleClick={() => mudar(LARGURA_PADRAO_DA_CONVERSA)}
      onKeyDown={(e) => {
        const passo = e.key === "ArrowLeft" ? -24 : e.key === "ArrowRight" ? 24 : 0;
        if (!passo) return;
        e.preventDefault();
        mudar(certa(conversa + passo));
      }}
    />
  );
}
