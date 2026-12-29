/*
 * O "voltar" do aparelho, como em todo app de conversa: fecha o que está por cima, a conversa vira a lista,
 * e da lista sai do app. Página do bot, item e ajuda entraram no histórico e saem por ele.
 */
import { useLoja } from "@/estado/loja";
import { useAjuda } from "@/telas/ajuda/rota";

export interface OndeEsta {
  /** Janela, menu ou o computador do bot em cima de tudo. */
  porCima: boolean;
  /** No celular a lista é outra tela. No tablet ela fica ao lado, e voltar é só o histórico. */
  celular: boolean;
  lista: boolean;
  painel: boolean;
  noHistorico: boolean;
}

export type Volta = "fechar" | "sair" | "historico" | "painel" | "lista";

export function paraOndeVoltar({ porCima, celular, lista, painel, noHistorico }: OndeEsta): Volta {
  if (porCima) return "fechar";
  if (!celular) return "historico";
  if (lista) return "sair";
  if (noHistorico) return "historico";
  return painel ? "painel" : "lista";
}

const POR_CIMA = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

function fecharPorCima(janela: Element) {
  const foco = document.activeElement;
  // No computador em controle, a tecla que nasce no campo vai para o site do bot, e não para a janela.
  const daJanela = !foco || foco === document.body || !!janela.closest(".tb-pc");
  (daJanela ? janela : foco).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
}

/** Responde ao app: `tratado` quando a página já voltou sozinha, `sair` quando não há mais para onde voltar. */
export function voltar(): { tratado: boolean; sair?: boolean } {
  // Um menu que ficou aberto na conversa escondida atrás da lista não conta.
  const abertas = [...document.querySelectorAll(POR_CIMA)]
    .filter((j) => j.getClientRects().length > 0 && getComputedStyle(j).visibility !== "hidden");
  const s = useLoja.getState();
  const volta = paraOndeVoltar({
    porCima: abertas.length > 0,
    celular: window.matchMedia("(max-width: 768px)").matches,
    lista: s.menuMovelAberto,
    painel: s.painelDireitoAberto,
    noHistorico: useAjuda.getState().aberta || !!s.itemVisorAbertoId || !!s.paginaBotAbertaId,
  });
  if (volta === "historico") return { tratado: false };
  if (volta === "sair") return { tratado: true, sair: true };
  if (volta === "fechar") fecharPorCima(abertas.at(-1)!);
  else if (volta === "painel") s.definirPainelDireito(false);
  else useLoja.setState({ menuMovelAberto: true });
  return { tratado: true };
}
