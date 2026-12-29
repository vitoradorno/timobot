import type { Rotina } from "../../compartilhado/tipos.ts";
import { envolverDadoExterno, type EventoMensagemCanal } from "./contratos.ts";

function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Verifica se uma rotina de canal deve disparar para a mensagem recebida. */
export function rotinaCasaComMensagemCanal(rotina: Rotina, evento: EventoMensagemCanal): boolean {
  if (!rotina.ativa || rotina.gatilho.tipo !== "canal") return false;
  if (rotina.gatilho.canalId !== evento.canalId) return false;
  const filtro = rotina.gatilho.contem?.trim() ?? "";
  if (!filtro) return true;
  return normalizar(evento.texto).includes(normalizar(filtro));
}

export function montarContextoCanal(evento: EventoMensagemCanal): string {
  return envolverDadoExterno("canal", evento.texto, {
    canal: evento.canalId,
    ...(evento.tipoCanal ? { tipo: evento.tipoCanal } : {}),
    contato: evento.contato,
  });
}
