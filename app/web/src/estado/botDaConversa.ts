import type { Bot, Conversa } from "@comum/tipos";
import { useLoja } from "./loja";

/** De qual bot é a conversa: a principal usa o id dele, a extra ("c_") aponta para ele, e grupo não tem dono. */
export function botIdDaConversa(conversaId: string | null, conversas: Conversa[]): string | null {
  if (!conversaId || conversaId.startsWith("g_")) return null;
  if (!conversaId.startsWith("c_")) return conversaId;
  return conversas.find((c) => c.id === conversaId)?.botId ?? null;
}

export function useBotDaConversa(conversaId: string | null): Bot | null {
  return useLoja((s) => {
    const id = botIdDaConversa(conversaId, s.conversas);
    return (id && s.bots.find((b) => b.id === id)) || null;
  });
}
