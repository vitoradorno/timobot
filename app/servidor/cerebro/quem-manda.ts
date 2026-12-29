import type { ServicosRodada } from "./executar.ts";
import type { TarefaRodada } from "./rodadas.ts";

/** Quem responde pelo que uma tarefa faz. */
export interface QuemManda {
  contaId: string | null;
  /** a regra "Sempre" de um segredo do cofre só vale para pedido de quem administra o espaço */
  administra: boolean;
}

/**
 * Rotina responde quem escreveu o que ela faz, e não quem apertou "Rodar agora". Pedido de outro bot leva junto quem
 * mandou nele. Sem saber quem é, não administra: aparece o cartão.
 */
export function quemManda(
  s: Pick<ServicosRodada, "espaco" | "repoConhecimento">,
  tarefa: Pick<TarefaRodada, "quemManda" | "deFora" | "origem" | "rotinaId" | "pessoaId">,
): QuemManda {
  if (tarefa.quemManda) return tarefa.quemManda;
  // Contato de canal que não pode aprovar pedidos: conversa com o bot, mas não manda nele.
  if (tarefa.deFora && tarefa.origem !== "rotina") return { contaId: null, administra: false };
  const contaId = tarefa.rotinaId ? s.repoConhecimento.rotinas.escritaPor(tarefa.rotinaId) : tarefa.pessoaId;
  if (s.espaco.tipo !== "time") return { contaId, administra: true };
  const papel = contaId ? s.espaco.verComo(contaId)?.papel : undefined;
  return { contaId, administra: papel === "dono" || papel === "admin" };
}
