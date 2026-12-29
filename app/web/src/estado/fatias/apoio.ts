import type { StoreApi } from "zustand";
import type { EstadoLoja } from "../loja";

export type Definir = StoreApi<EstadoLoja>["setState"];
export type Ler = StoreApi<EstadoLoja>["getState"];

export function uid(prefixo: string) {
  return `${prefixo}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Esta janela está mostrando a conversa agora, com o app à vista. */
export function estaVendo(conversaId: string, s: { conversaAtivaId: string | null; paginaBotAbertaId: string | null }) {
  return s.conversaAtivaId === conversaId && !s.paginaBotAbertaId && !document.hidden;
}

/**
 * O que a pessoa está digitando aqui manda sobre o que volta do servidor: o aviso chega
 * atrasado e, sem isto, devolveria ao campo o texto que acabou de ser enviado.
 */
export function comEstadoLocal<T extends { rascunho: string }>(doServidor: T, daqui: T | undefined): T {
  return daqui ? { ...doServidor, rascunho: daqui.rascunho } : doServidor;
}

/** A conversa aberta deixou de existir: vai para a do bot principal. */
export function irParaPrincipal(s: EstadoLoja, set: Definir) {
  const destino = s.bots.find((b) => b.principal) ?? s.bots[0];
  if (destino) void s.selecionarConversa(destino.id);
  else set({ conversaAtivaId: null });
}
