/** Os atalhos das conversas e o que acontece com um rascunho quando a pessoa sai dele. */
import { useEffect } from "react";
import { useLoja } from "@/estado/loja";
import { botIdDaConversa } from "@/estado/botDaConversa";
import { useEnvios } from "@/telas/CampoMensagem.envios";
import { virtual } from "./Abas.logica";

/** Sair de uma conversa nova sem ter escrito nem anexado nada não deixa rastro. */
export function useDescartarRascunhoVazio(conversaId: string | null) {
  useEffect(() => {
    if (!conversaId || !virtual(conversaId)) return;
    return () => {
      const s = useLoja.getState();
      // A tela pode só ter saído de cena (página do bot, visor): o rascunho continua aberto.
      if (s.conversaAtivaId === conversaId) return;
      const texto = s.conversas.find((c) => c.id === conversaId)?.rascunho.trim();
      const anexos = useEnvios.getState().envios.some((e) => e.conversaId === conversaId);
      if (!texto && !anexos && !s.citacoes[conversaId]) s.descartarRascunho(conversaId);
    };
  }, [conversaId]);
}

/**
 * Alt+Shift+N abre uma conversa nova; Alt+W fecha a aberta (arquiva, com "Desfazer", ou larga o rascunho).
 * O navegador fica com Ctrl+N, Ctrl+T e Ctrl+W.
 */
export function useAtalhosDeConversa() {
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      const nova = e.shiftKey && e.code === "KeyN";
      const fechar = !e.shiftKey && e.code === "KeyW";
      if (!nova && !fechar) return;
      // Janela ou menu aberto, e o terminal, ficam com as próprias teclas.
      if (document.querySelector('[role="dialog"][data-state="open"], [role="menu"]')) return;
      if ((e.target as HTMLElement | null)?.closest(".xterm")) return;
      const s = useLoja.getState();
      const id = s.conversaAtivaId;
      const botId = botIdDaConversa(id, s.conversas);
      if (!id || !botId) return;
      e.preventDefault();
      if (nova) s.novaConversa(botId);
      else if (virtual(id)) s.descartarRascunho(id);
      else if (id !== botId) void s.alterarConversa(id, { arquivada: true });
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, []);
}
