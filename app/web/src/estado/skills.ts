/** Skills que cada bot pode usar agora. A página Skills guarda a lista inteira; aqui fica o que a conversa precisa. */
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import type { SkillDoBot } from "@comum/skills";
import { aoEvento, pedirNoEspaco } from "./api";
import { useLoja } from "./loja";
import { base, irPara, useRota } from "./rota";

const useGuardadas = create<{ raiz: string | null; porBot: Record<string, SkillDoBot[]> }>(() => ({ raiz: null, porBot: {} }));
const buscando = new Set<string>();

async function buscar(botId: string) {
  const raiz = base();
  if (useGuardadas.getState().raiz !== raiz) {
    useGuardadas.setState({ raiz, porBot: {} });
    buscando.clear();
  }
  if (buscando.has(botId)) return;
  buscando.add(botId);
  try {
    const lista = useLoja.getState().modoExemplo
      ? (await import("./skillsDeExemplo")).skillsDeExemplo(botId)
      : await pedirNoEspaco<SkillDoBot[]>(decodeURIComponent(raiz.slice("/e/".length)), `/bots/${encodeURIComponent(botId)}/skills`);
    if (base() === raiz) useGuardadas.setState((s) => ({ porBot: { ...s.porBot, [botId]: lista } }));
  } catch {
    // Sem a lista, a barra mostra só os comandos. Tenta de novo na próxima vez que ela abrir.
    if (base() === raiz) useGuardadas.setState((s) => ({ porBot: { ...s.porBot, [botId]: s.porBot[botId] ?? [] } }));
  } finally {
    buscando.delete(botId);
  }
}

/** A página Skills. `/e/<espaço>/skills` */
export function abrirSkills() {
  const { rota } = useRota.getState();
  if (rota.tela !== "espaco") return;
  useLoja.setState({ menuMovelAberto: false });
  irPara({ tela: "espaco", espacoId: rota.espacoId, conversaId: null, dentro: "skills" });
}

export const useNaPaginaSkills = () => useRota((s) => s.rota.tela === "espaco" && s.rota.dentro === "skills");

/** Só as ligadas, por bot. O que ainda não chegou não aparece no resultado. `precisa` evita buscar à toa. */
export function useSkillsDosBots(ids: string[], precisa = true): Record<string, SkillDoBot[]> {
  const chave = ids.join(",");
  const porBot = useGuardadas((s) => (s.raiz === base() ? s.porBot : null));
  useEffect(() => {
    if (!precisa) return;
    for (const id of chave.split(",").filter(Boolean)) void buscar(id);
    return aoEvento((ev) => {
      if (ev.tipo === "skills") for (const id of chave.split(",").filter(Boolean)) void buscar(id);
    });
  }, [chave, precisa]);
  return useMemo(
    () => Object.fromEntries(chave.split(",").filter((id) => id && porBot?.[id]).map((id) => [id, porBot![id].filter((s) => s.ligada)])),
    [chave, porBot],
  );
}

export function useSkillsDoBot(botId: string | null, precisa = true): SkillDoBot[] | null {
  const porBot = useSkillsDosBots(botId ? [botId] : [], precisa);
  return (botId && porBot[botId]) || null;
}
