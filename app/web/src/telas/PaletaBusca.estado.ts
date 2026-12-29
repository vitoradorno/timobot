import { create } from "zustand";
import { useLoja } from "@/estado/loja";

/** Conversa em que a busca está presa (Ctrl+F); null procura em tudo. */
export const useEscopoDaBusca = create<{ conversaId: string | null }>(() => ({ conversaId: null }));

export function abrirBusca(conversaId: string | null = null) {
  useEscopoDaBusca.setState({ conversaId });
  useLoja.setState({ modalBusca: true });
}
