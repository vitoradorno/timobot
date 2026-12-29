import type { FonteDeDados } from "../cerebro/trava.ts";
import { dadosEmRisco, type ServicosDaNavegacao, type TarefaNoNavegador } from "./navegacao.ts";
import { DadosDasPastas } from "./pasta-dados.ts";

type Tarefa = Pick<TarefaNoNavegador, "botId" | "dados">;

export function marcasDasPastas(servicos: Pick<ServicosDaNavegacao, "config" | "computadores">): DadosDasPastas {
  return new DadosDasPastas(servicos.config ?? servicos.computadores.obterConfig());
}

/** Terminal e área de trabalho saem pela mesma porta: aberta enquanto a tarefa não leu nada da pessoa, ou se ela liberou. */
function ajustar(servicos: ServicosDaNavegacao, tarefa: Tarefa): void {
  if (servicos.computadores.temSegredoNoTerminal(tarefa.botId)) return;
  const travaLigada = servicos.repoBots.obterPreferencias().travaDeDados;
  const pastaMarcada = travaLigada && marcasDasPastas(servicos).fontes(tarefa.botId).length > 0;
  const cortar = !tarefa.dados.terminalLiberado() && (pastaMarcada || dadosEmRisco(servicos, tarefa.dados).length > 0);
  servicos.computadores.definirInternetTerminal(tarefa.botId, !cortar);
}

/** O que está na pasta marcada conta como lido: por ali o bot abre qualquer arquivo sem o servidor saber qual. */
export function lerMarcasDaPasta(servicos: Pick<ServicosDaNavegacao, "config" | "computadores">, tarefa: Tarefa): void {
  const lidas = new Set(tarefa.dados.fontes().map((f) => f.nome));
  for (const f of marcasDasPastas(servicos).fontes(tarefa.botId)) if (!lidas.has(f.nome)) tarefa.dados.leu(f);
}

/** Antes de usar o terminal ou a tela: junta as marcas da pasta, anota nela o que a tarefa já leu e acerta a internet. */
export function prepararRede(servicos: ServicosDaNavegacao, tarefa: Tarefa): FonteDeDados[] {
  lerMarcasDaPasta(servicos, tarefa);
  const emRisco = dadosEmRisco(servicos, tarefa.dados);
  marcasDasPastas(servicos).marcar(tarefa.botId, emRisco);
  ajustar(servicos, tarefa);
  return emRisco;
}

/**
 * Do começo ao fim da tarefa, a internet do computador cai no instante em que o bot lê algo da pessoa,
 * venha de onde vier. No fim, o que ele deixou rodando não herda a licença que valia só para esta tarefa.
 */
export function vigiarRede(servicos: ServicosDaNavegacao, tarefa: Tarefa): () => void {
  ajustar(servicos, tarefa);
  const parar = tarefa.dados.observar(() => ajustar(servicos, tarefa));
  return () => {
    parar();
    if (servicos.computadores.temSegredoNoTerminal(tarefa.botId)) return;
    const marcada = marcasDasPastas(servicos).fontes(tarefa.botId).length > 0;
    servicos.computadores.definirInternetTerminal(tarefa.botId, !marcada || !servicos.repoBots.obterPreferencias().travaDeDados);
  };
}
