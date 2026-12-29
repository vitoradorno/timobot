/**
 * Onde a tela está olhando. Acompanha o fim enquanto a pessoa está no fim; se ela subiu, nada a puxa para baixo,
 * nem quando entram mensagens antigas em cima, nem quando a coluna muda de largura (computador ao lado).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLoja } from "@/estado/loja";

/** distância do fim que ainda conta como "no fim" */
const FOLGA_DO_FIM = 60;
/** distância de uma ponta que já pede o trecho seguinte */
const PEDE_MAIS = 240;
const DURA_O_DESTAQUE = 2400;
/** o último pedido já mostrado; fora do componente, para não repetir ao voltar da página do bot */
let pedidoMostrado = 0;

interface Ancora {
  id: string;
  desloc: number;
}

interface Dados {
  conversaId: string | null;
  primeiraId: string | undefined;
  ultimaId: string | undefined;
  /** a última é minha: ir ao fim, onde quer que a tela esteja */
  ultimaMinhaId: string | null;
  temMais: boolean;
  temDepois: boolean;
  carregando: boolean;
}

export function useRolagem({ conversaId, primeiraId, ultimaId, ultimaMinhaId, temMais, temDepois, carregando }: Dados) {
  const listaRef = useRef<HTMLDivElement>(null);
  const colunaRef = useRef<HTMLDivElement>(null);
  const colado = useRef(true);
  const ultimoTopo = useRef(0);
  const ancora = useRef<Ancora | null>(null);
  const [longeDoFim, setLongeDoFim] = useState(false);
  const [temNovidade, setTemNovidade] = useState(false);
  const [destaque, setDestaque] = useState<{ id: string; vez: number } | null>(null);
  const alvo = useLoja((s) => (s.mensagemAlvo?.conversaId === conversaId ? s.mensagemAlvo : null));

  /** A primeira linha à vista e a que distância ela está do alto. */
  const marcarLugar = useCallback(() => {
    const lista = listaRef.current;
    const coluna = colunaRef.current;
    if (!lista || !coluna) return;
    const alto = lista.getBoundingClientRect().top;
    for (const el of coluna.querySelectorAll<HTMLElement>(":scope > [data-ids]")) {
      const caixa = el.getBoundingClientRect();
      if (caixa.bottom > alto + 8) {
        ancora.current = { id: el.dataset.ids!.split(" ")[0], desloc: caixa.top - alto };
        return;
      }
    }
  }, []);

  const voltarAoLugar = useCallback(() => {
    const lista = listaRef.current;
    const marca = ancora.current;
    if (!lista || !marca) return;
    const el = colunaRef.current?.querySelector<HTMLElement>(`:scope > [data-ids~="${CSS.escape(marca.id)}"]`);
    if (!el) return;
    const dif = el.getBoundingClientRect().top - lista.getBoundingClientRect().top - marca.desloc;
    if (Math.abs(dif) > 1) lista.scrollTop += dif;
  }, []);

  const rolarParaFim = useCallback((suave = false) => {
    const el = listaRef.current;
    if (!el) return;
    colado.current = true;
    setLongeDoFim(false);
    setTemNovidade(false);
    const calmo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: suave && !calmo ? "smooth" : "auto" });
  }, []);

  const irParaFim = useCallback(async () => {
    if (temDepois && conversaId) await useLoja.getState().voltarAoFim(conversaId);
    requestAnimationFrame(() => rolarParaFim(!temDepois));
  }, [temDepois, conversaId, rolarParaFim]);

  // Trocou de conversa ou mandei mensagem: vai para o fim, a não ser que alguém tenha pedido um ponto certo.
  useLayoutEffect(() => {
    ancora.current = null;
    setDestaque(null);
    const pedido = useLoja.getState().mensagemAlvo;
    if (pedido?.conversaId !== conversaId || pedido?.vez === pedidoMostrado) rolarParaFim(false);
  }, [conversaId, rolarParaFim]);
  useLayoutEffect(() => {
    const pedido = useLoja.getState().mensagemAlvo;
    if (ultimaMinhaId && (!pedido || pedido.vez === pedidoMostrado)) rolarParaFim(false);
  }, [ultimaMinhaId, rolarParaFim]);

  // O lugar é medido no instante em que a lista muda, antes de a tela redesenhar: o que foi guardado na última
  // rolagem pode ter mudado, porque linhas não desenhadas só ganham a altura certa depois.
  useEffect(
    () =>
      useLoja.subscribe((s, antes) => {
        if (!conversaId || colado.current) return;
        if (s.mensagensPorConversa[conversaId] !== antes.mensagensPorConversa[conversaId]) marcarLugar();
      }),
    [conversaId, marcarLugar],
  );

  // Mensagens antigas entraram em cima: a linha que estava à vista continua onde estava.
  useLayoutEffect(() => {
    if (colado.current) return;
    voltarAoLugar();
    // As linhas não desenhadas entram com altura estimada: acerta de novo depois que o navegador as mede.
    const quadro = requestAnimationFrame(voltarAoLugar);
    return () => cancelAnimationFrame(quadro);
  }, [primeiraId, voltarAoLugar]);

  // Só conta como novidade o que entrou nesta conversa: abrir outra, parada no meio, não é.
  const vista = useRef({ conversaId, ultimaId });
  useEffect(() => {
    const antes = vista.current;
    vista.current = { conversaId, ultimaId };
    if (antes.conversaId !== conversaId || !antes.ultimaId) setTemNovidade(false);
    else if (antes.ultimaId !== ultimaId && !colado.current && !ultimaMinhaId) setTemNovidade(true);
  }, [conversaId, ultimaId, ultimaMinhaId]);

  // Mostrar uma mensagem pedida (busca, citação, link) e acender o destaque.
  useLayoutEffect(() => {
    if (!alvo || alvo.vez === pedidoMostrado) return;
    const achar = () => colunaRef.current?.querySelector<HTMLElement>(`:scope > [data-ids~="${CSS.escape(alvo.mensagemId)}"]`);
    const el = achar();
    if (!el) return;
    pedidoMostrado = alvo.vez;
    colado.current = false;
    el.scrollIntoView({ block: "center" });
    // As linhas não desenhadas têm altura estimada: acerta de novo depois que o navegador as mede.
    requestAnimationFrame(() => {
      achar()?.scrollIntoView({ block: "center" });
      marcarLugar();
      const lista = listaRef.current;
      if (lista) setLongeDoFim(lista.scrollHeight - lista.scrollTop - lista.clientHeight > FOLGA_DO_FIM || temDepois);
    });
    setDestaque({ id: alvo.mensagemId, vez: alvo.vez });
  }, [alvo, primeiraId, ultimaId, temDepois, marcarLugar]);

  useEffect(() => {
    if (!destaque) return;
    const t = window.setTimeout(() => setDestaque(null), DURA_O_DESTAQUE);
    return () => window.clearTimeout(t);
  }, [destaque]);

  // Qualquer coisa que mude de altura ou largura (texto chegando, imagem, cartão, janela, computador ao lado).
  useEffect(() => {
    const lista = listaRef.current;
    const coluna = colunaRef.current;
    if (!lista || !coluna) return;
    let largura = coluna.clientWidth;
    const olho = new ResizeObserver(() => {
      if (colado.current) lista.scrollTop = lista.scrollHeight;
      else if (coluna.clientWidth !== largura) voltarAoLugar();
      largura = coluna.clientWidth;
    });
    olho.observe(lista);
    olho.observe(coluna);
    return () => olho.disconnect();
  }, [conversaId, voltarAoLugar]);

  const aoRolar = useCallback(() => {
    const el = listaRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    // Só quem sobe larga o fim. Texto novo chegando também afasta do fim, mas aí a tela deve acompanhar.
    const subiu = el.scrollTop < ultimoTopo.current - 1;
    ultimoTopo.current = el.scrollTop;
    if (dist < FOLGA_DO_FIM && !temDepois) colado.current = true;
    else if (subiu || temDepois) colado.current = false;
    if (colado.current) setTemNovidade(false);
    else marcarLugar();
    setLongeDoFim(temDepois || (dist > 80 && !colado.current));
    if (!conversaId || carregando) return;
    if (el.scrollTop < PEDE_MAIS && temMais) void useLoja.getState().carregarMaisMensagens(conversaId);
    else if (dist < PEDE_MAIS && temDepois) void useLoja.getState().carregarDepois(conversaId);
  }, [conversaId, temMais, temDepois, carregando, marcarLugar]);

  return { listaRef, colunaRef, aoRolar, irParaFim, longeDoFim: longeDoFim || temDepois, temNovidade, destaque };
}
