// Adaptado de Hermes Agent (MIT): agent/reasoning_effort.py, clamp_effort
import type { Esforco } from "../../compartilhado/tipos.ts";

const niveis: Esforco[] = ["low", "medium", "high", "xhigh", "max"];

export function ajustarEsforco(pedido: Esforco | null, aceitos: readonly string[]): Esforco | null {
  if (!pedido) return null;
  for (let i = niveis.indexOf(pedido); i >= 0; i--) {
    if (aceitos.includes(niveis[i])) return niveis[i];
  }
  return null;
}
