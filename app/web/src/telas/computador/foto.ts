import { useMiniatura } from "@/estado/miniatura";
import { useLoja } from "@/estado/loja";
import { apiComputador } from "./api";

/** Foto recente da tela do bot. No `?exemplo`, cada bot tem a imagem da cena dele. */
export function useFotoDoComputador(botId: string, ligada: boolean, opcoes: { aoVivo?: boolean; sinal?: string } = {}): string | null {
  const modoExemplo = useLoja((s) => s.modoExemplo);
  const foto = useMiniatura(botId, ligada, opcoes);
  return modoExemplo ? (apiComputador().imagemDaTela(botId) ?? foto) : foto;
}
