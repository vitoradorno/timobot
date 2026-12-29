import { useSyncExternalStore } from "react";
import { hexDaCor } from "./formas";

/** O tema que está valendo na página, sem depender de quem o escolheu. */
function ouvir(avisar: () => void): () => void {
  const vigia = new MutationObserver(avisar);
  vigia.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
  return () => vigia.disconnect();
}

export function usarEscuro(): boolean {
  return useSyncExternalStore(ouvir, () => document.documentElement.dataset.tema === "escuro", () => false);
}

/** No escuro, o personagem preto vira branco de olho preto; os outros não mudam. */
export function coresDoPersonagem(cor: string, escuro: boolean): { corpo: string; olho: string } {
  const preto = cor === "preto" || cor === "#0a0a0a" || cor === "#000000";
  if (preto && escuro) return { corpo: "#f2f2f2", olho: "#121212" };
  return { corpo: cor.startsWith("#") ? cor : hexDaCor(cor), olho: "#ffffff" };
}
