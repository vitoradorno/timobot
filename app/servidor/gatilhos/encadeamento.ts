import type { Rotina } from "../../compartilhado/tipos.ts";
import type { RepoRotinas } from "../dados/rotinas.ts";
import { envolverDadoExterno } from "./contratos.ts";

/**
 * Confere se ligar `rotinaId` para rodar depois de `dependeDeId` criaria um círculo.
 * Recusa também autorreferência (A -> A) e destino inexistente.
 */
export function validarEncadeamentoRotina(
  repo: RepoRotinas,
  rotinaId: string | null,
  dependeDeId: string,
): { ok: true; origem: Rotina } | { ok: false; erro: string } {
  const alvo = dependeDeId.trim();
  if (!alvo) {
    return { ok: false, erro: "Escolha qual rotina deve terminar antes desta começar." };
  }
  if (rotinaId && alvo === rotinaId) {
    return { ok: false, erro: "Uma rotina não pode depender dela mesma." };
  }
  const origem = repo.buscar(alvo);
  if (!origem) {
    return { ok: false, erro: "A rotina escolhida como gatilho não foi encontrada." };
  }

  // Caminha para trás a partir da rotina escolhida: se chegar em `rotinaId`, forma círculo.
  const visitadas = new Set<string>();
  let cursor: Rotina | null = origem;
  while (cursor) {
    if (rotinaId && cursor.id === rotinaId) {
      return {
        ok: false,
        erro: "Essa ligação formaria um círculo entre rotinas. Escolha outra rotina para iniciar esta.",
      };
    }
    if (visitadas.has(cursor.id)) {
      return {
        ok: false,
        erro: "A rotina escolhida já faz parte de um círculo. Ajuste a cadeia antes de ligar esta.",
      };
    }
    visitadas.add(cursor.id);
    if (cursor.gatilho.tipo !== "rotina") break;
    cursor = repo.buscar(cursor.gatilho.rotinaId);
  }

  return { ok: true, origem };
}

export function montarContextoRotinaAnterior(origem: Rotina, resumoSaida: string): string {
  const corpo = resumoSaida.trim()
    ? `A rotina "${origem.nome}" terminou com o seguinte resultado:\n\n${resumoSaida.trim().slice(0, 6000)}`
    : `A rotina "${origem.nome}" terminou bem.`;
  return envolverDadoExterno("rotina", corpo, { rotina: origem.nome, id: origem.id });
}
