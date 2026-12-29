import type { Inicio } from "@comum/contas";
import { enderecoDe, lerRota, type Rota } from "./rota";

/** A tela certa para quem está (ou não) dentro, a partir do endereço. */
export type Destino =
  | { tela: "entrar"; voltar: string | null }
  | { tela: "convite"; codigo: string }
  | { tela: "redefinir"; codigo: string }
  | { tela: "comeco"; espacoId: string | null }
  | { tela: "espaco"; espacoId: string; conversaId: string | null; dentro?: string; pedidoSemAcesso: boolean }
  /** conta sem nenhum espaço: não deveria acontecer, mas não pode virar tela branca */
  | { tela: "sem_espaco" };

export function espacoInicial(inicio: Pick<Inicio, "espacos" | "espacoAtual">): string | null {
  return inicio.espacos.find((e) => e.id === inicio.espacoAtual)?.id ?? inicio.espacos[0]?.id ?? null;
}

export function resolverDestino(inicio: Inicio, rota: Rota, conversaPedida: string | null = null): Destino {
  if (rota.tela === "convite" || rota.tela === "redefinir") return rota;
  if (!inicio.configurado) return { tela: "comeco", espacoId: null };
  if (!inicio.conta) {
    const voltar = rota.tela === "espaco" ? enderecoDe(rota) : rota.tela === "entrar" ? rota.voltar : null;
    return { tela: "entrar", voltar };
  }

  const padrao = espacoInicial(inicio);
  if (inicio.comeco && inicio.comeco.etapa !== "pronto") return { tela: "comeco", espacoId: padrao };

  const alvo = rota.tela === "entrar" && rota.voltar ? lerRota(rota.voltar) : rota;
  if (alvo.tela === "espaco") {
    if (inicio.espacos.some((e) => e.id === alvo.espacoId)) {
      const { espacoId, conversaId, dentro } = alvo;
      return { tela: "espaco", espacoId, conversaId, ...(dentro && { dentro }), pedidoSemAcesso: false };
    }
    return padrao
      ? { tela: "espaco", espacoId: padrao, conversaId: null, pedidoSemAcesso: true }
      : { tela: "sem_espaco" };
  }
  return padrao
    ? { tela: "espaco", espacoId: padrao, conversaId: conversaPedida, pedidoSemAcesso: false }
    : { tela: "sem_espaco" };
}

/** Endereço que combina com a tela, para a barra do navegador nunca mentir. */
export function rotaDoDestino(destino: Destino): Rota {
  switch (destino.tela) {
    case "comeco":
      return { tela: "comecar" };
    case "sem_espaco":
      return { tela: "raiz" };
    case "espaco":
      return {
        tela: "espaco",
        espacoId: destino.espacoId,
        conversaId: destino.conversaId,
        ...(destino.dentro && { dentro: destino.dentro }),
      };
    default:
      return destino;
  }
}
