/** O endereço da ajuda, `/ajuda/<artigo>#<seção>`, por cima do que estiver aberto. O app embaixo não se mexe. */
import { create } from "zustand";
import { enderecoDe, useRota } from "@/estado/rota";

export interface LugarDaAjuda {
  aberta: boolean;
  artigo: string | null;
  secao: string | null;
}

export function lerAjuda(caminho: string, hash: string): LugarDaAjuda {
  const [primeira, artigo] = caminho.split("/").filter(Boolean);
  if (primeira !== "ajuda") return { aberta: false, artigo: null, secao: null };
  return { aberta: true, artigo: artigo ?? null, secao: hash.replace(/^#/, "") || null };
}

export const enderecoDaAjuda = (artigo?: string | null, secao?: string | null) =>
  `/ajuda${artigo ? `/${artigo}` : ""}${artigo && secao ? `#${secao}` : ""}`;

const daJanela = () =>
  typeof location === "undefined" ? lerAjuda("/", "") : lerAjuda(location.pathname, location.hash);

export const useAjuda = create<LugarDaAjuda>(() => daJanela());

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => useAjuda.setState(daJanela()));
}

/** Quantas entradas do histórico a ajuda empilhou: fechar volta todas de uma vez. */
const fundo = () => (history.state as { ajuda?: number } | null)?.ajuda ?? 0;

export function abrirAjuda(artigo: string | null = null, secao: string | null = null) {
  const endereco = enderecoDaAjuda(artigo, secao) + location.search;
  const estado = { ajuda: fundo() + 1 };
  if (location.pathname + location.hash === enderecoDaAjuda(artigo, secao)) history.replaceState(history.state, "", endereco);
  else history.pushState(estado, "", endereco);
  useAjuda.setState(daJanela());
}

/** Resolve quando a tela de baixo já está de volta, para quem quer abrir outra coisa em seguida. */
export function fecharAjuda(): Promise<void> {
  const passos = fundo();
  if (passos > 0) {
    return new Promise((ok) => {
      window.addEventListener("popstate", () => ok(), { once: true });
      history.go(-passos);
    });
  }
  // Entrou direto em /ajuda: não há para onde voltar, então o endereço vira o da tela de baixo.
  history.replaceState(null, "", enderecoDe(useRota.getState().rota) + location.search);
  useAjuda.setState(daJanela());
  return Promise.resolve();
}
