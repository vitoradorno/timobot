import { create } from "zustand";

/** O que a pessoa deixou escolhido numa aba continua lá quando ela troca de aba ou fecha a janela. */
interface Filtros {
  agrupUso: "origem" | "bot" | "rotina";
  diasUso: 7 | 30;
  /** `de` é o nome salvo quando ela começou a digitar */
  nomeEmEdicao: { de: string; texto: string } | null;
}

export const useFiltros = create<Filtros>(() => ({ agrupUso: "origem", diasUso: 7, nomeEmEdicao: null }));
