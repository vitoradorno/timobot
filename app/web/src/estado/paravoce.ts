import { useEffect, useLayoutEffect } from "react";
import { create } from "zustand";
import { ehPedido, type EntradaParaVoce, type ResumoParaVoce } from "@comum/paravoce";
import { aoEvento, comCorpo, pedirNoEspaco } from "./api";
import { useLoja } from "./loja";
import { irPara, useRota } from "./rota";
import { exemploParaVoce } from "@/telas/paravoce/exemplo";

type Resumo = ResumoParaVoce & { proxima: { botId: string; em: string } | null };
interface Estado extends Resumo {
  espaco: string;
  itens: EntradaParaVoce[];
  carregando: boolean;
  erro: string;
}
const vazio = { itens: [], pedidos: 0, avisos: 0, proxima: null, carregando: true, erro: "", espaco: "" };
export const useParaVoce = create<Estado>(() => vazio);
let consulta = 0;

export function abrirParaVoce() {
  const rota = useRota.getState().rota;
  if (rota.tela !== "espaco") return;
  useLoja.setState({ menuMovelAberto: false });
  irPara({ tela: "espaco", espacoId: rota.espacoId, conversaId: null, dentro: "paravoce" });
}

export function useNaPagina() {
  return useRota((s) => s.rota.tela === "espaco" && s.rota.dentro === "paravoce");
}

export function usePaginaParaVoce(espaco: string) {
  const ativa = useNaPagina();
  const carregando = useLoja((s) => s.carregando);
  const pedidos = useParaVoce((s) => s.pedidos);
  useLayoutEffect(() => {
    if (ativa && !carregando) useLoja.setState({ conversaAtivaId: null, itemVisorAbertoId: null,
      paginaBotAbertaId: null, mensagemAlvo: null, menuMovelAberto: false });
  }, [ativa, carregando]);
  useLayoutEffect(() => {
    if (carregando) return;
    useParaVoce.setState({ ...vazio, espaco });
    const loja = useLoja.getState();
    if (loja.modoExemplo) {
      const itens = exemploParaVoce(loja.bots);
      const hora = new Date();
      hora.setHours(8, 0, 0, 0);
      atualizarExemplo(itens);
      useParaVoce.setState({ proxima: { botId: "bot_clara", em: hora.toISOString() } });
      return useLoja.subscribe((s, antes) => {
        if (s.mensagensPorConversa === antes.mensagensPorConversa) return;
        atualizarExemplo(useParaVoce.getState().itens.filter((i) => {
          if (!i.mensagem || !i.conversaId) return true;
          const m = s.mensagensPorConversa[i.conversaId]?.find((m) => m.id === i.mensagemId);
          return m?.aprovacao?.decisao === "pendente" || m?.pergunta?.respostas === null;
        }));
      });
    }
    void carregar();
    const parar = aoEvento((ev) => {
      if (ev.tipo === "paravoce" || ev.tipo === "ola" || ev.tipo === "rotina" || ev.tipo === "rotina.removida") {
        if (ev.tipo === "paravoce") useParaVoce.setState(ev.resumo);
        void carregar();
      }
    });
    return () => { consulta++; parar(); useParaVoce.setState(vazio); };
  }, [espaco, carregando]);
  useEffect(() => {
    const antes = document.title;
    document.title = (pedidos ? `(${pedidos}) ` : "") + (ativa ? "Para você · Timobot" : "Timobot");
    void navigator.setAppBadge?.(pedidos).catch(() => {});
    return () => { document.title = antes; void navigator.clearAppBadge?.().catch(() => {}); };
  }, [ativa, pedidos]);
  return ativa;
}

function atualizarExemplo(itens: EntradaParaVoce[]) {
  const pedidos = itens.filter((i) => ehPedido(i.tipo)).length;
  useParaVoce.setState({ itens, pedidos, avisos: itens.length - pedidos, carregando: false });
}

export async function carregar() {
  const chave = ++consulta;
  const { espaco } = useParaVoce.getState();
  try {
    const [resumo, itens] = await Promise.all([
      pedirNoEspaco<Resumo>(espaco, "/paravoce/resumo"),
      pedirNoEspaco<EntradaParaVoce[]>(espaco, "/paravoce"),
    ]);
    // Um pedido antigo não pode ficar escondido atrás de uma página inteira de avisos.
    while (chave === consulta && itens.length && itens.length < resumo.avisos + resumo.pedidos) {
      const mais = await pedirNoEspaco<EntradaParaVoce[]>(espaco, "/paravoce?antes=" + encodeURIComponent(itens.at(-1)!.id));
      if (!mais.length) break;
      itens.push(...mais);
    }
    if (chave === consulta) useParaVoce.setState({ ...resumo, itens, carregando: false, erro: "" });
  } catch (e) {
    if (chave === consulta) useParaVoce.setState({ carregando: false,
      erro: e instanceof Error ? e.message : "Não consegui buscar as novidades. Tente de novo." });
  }
}

export async function marcarVisto(id?: string) {
  const { espaco, itens } = useParaVoce.getState();
  if (useLoja.getState().modoExemplo) {
    atualizarExemplo(itens.filter((i) => ehPedido(i.tipo) || (id && i.id !== id)));
    return;
  }
  try {
    await pedirNoEspaco(espaco, id ? `/paravoce/${encodeURIComponent(id)}/visto` : "/paravoce/vistos", { method: "POST" });
    await carregar();
  } catch { useLoja.getState().notificar("Não consegui marcar como visto", "Confira a conexão e tente de novo."); }
}

export async function avaliar(id: string, util: boolean) {
  const { espaco, itens } = useParaVoce.getState();
  if (useLoja.getState().modoExemplo) {
    atualizarExemplo(itens.map((i) => i.id === id ? { ...i, util } : i));
    return;
  }
  try {
    await pedirNoEspaco(espaco, `/paravoce/${encodeURIComponent(id)}/util`, comCorpo("POST", { util }));
    await carregar();
  } catch { useLoja.getState().notificar("A avaliação não foi salva", "Confira a conexão e tente de novo."); }
}

export function abrirItem(item: EntradaParaVoce) {
  const loja = useLoja.getState();
  if (!ehPedido(item.tipo)) void marcarVisto(item.id);
  if (item.tipo === "ideia" && item.botId && item.id.startsWith("rev_")) return loja.abrirRevisao(item.botId, item.id);
  if (item.tipo === "ideia" && item.botId) {
    void loja.selecionarConversa(item.botId);
    loja.abrirPaginaBot(item.botId, "conhecimento");
  } else if (item.tipo === "falha" && item.rotinaId && item.botId) {
    const { botId, rotinaId } = item;
    const espaco = useParaVoce.getState().espaco;
    void loja.carregarAtividade(botId).then(() => {
      if (useParaVoce.getState().espaco !== espaco) return;
      if (useLoja.getState().rotinasPorBot[botId]?.some((r) => r.id === rotinaId)) {
        useLoja.setState({ rotinaAbertaId: rotinaId });
      } else {
        void loja.selecionarConversa(botId);
        loja.notificar("Não encontrei a rotina", "Confira a última execução na conversa.");
      }
    });
  }
  else if (item.conversaId && item.mensagemId) void loja.abrirMensagem(item.conversaId, item.mensagemId);
  else if (item.conversaId) void loja.selecionarConversa(item.conversaId);
}
