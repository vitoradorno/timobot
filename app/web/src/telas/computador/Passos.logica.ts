/** O que o bot fez no computador dele na última vez que o usou. Puro, para dar para testar. */
import type { Passo, Rodada } from "@comum/tipos";
import { noPassado } from "./passado";

export type SinalDoPasso = "agora" | "esperando" | "ok" | "erro" | "parado";

export interface PassoNaLista {
  id: string;
  em: string;
  frase: string;
  sinal: SinalDoPasso;
  vezes: number;
  /** aba que mostra o resto deste passo */
  leva: "terminal" | "arquivos" | null;
}

const NO_COMPUTADOR = /^(computador_|arquivo_|documento_)|^(Read|Write|Edit|Glob|Grep|Bash)$/;
const NO_TERMINAL = /^(computador_terminal|Bash)$/;
const COM_ARQUIVO = /^(arquivo_|documento_)|^(Read|Write|Edit)$/;

const semServidor = (ferramenta: string) => ferramenta.replace(/^mcp__\w+?__/, "");

function sinalDo(passo: Passo, rodada: Rodada, parado: "esperando" | "parado" | null): SinalDoPasso {
  if (passo.estado !== "rodando") return passo.estado;
  if (rodada.estado !== "rodando") return "parado";
  return parado ?? "agora";
}

function fraseDe(rotulo: string, sinal: SinalDoPasso): string {
  if (sinal === "ok") return noPassado(rotulo);
  if (sinal === "erro") return `Não deu certo: ${rotulo.charAt(0).toLowerCase()}${rotulo.slice(1)}`;
  return rotulo;
}

/** Do mais antigo para o mais novo. `travado` diz por que o passo de agora não está andando. */
export function passosNoComputador(rodadas: Rodada[], travado: "esperando" | "parado" | null = null): PassoNaLista[] {
  const doComputador = (r: Rodada) => r.passos.filter((p) => NO_COMPUTADOR.test(semServidor(p.ferramenta)));
  const rodada = [...rodadas].sort((a, b) => b.iniciadaEm.localeCompare(a.iniciadaEm)).find((r) => doComputador(r).length);
  if (!rodada) return [];

  const lista: PassoNaLista[] = [];
  for (const passo of doComputador(rodada)) {
    const ferramenta = semServidor(passo.ferramenta);
    const sinal = sinalDo(passo, rodada, travado);
    const frase = fraseDe(passo.rotulo, sinal);
    const anterior = lista.at(-1);
    if (anterior && anterior.frase === frase && anterior.sinal === sinal) {
      anterior.vezes += 1;
      anterior.em = passo.em;
      continue;
    }
    const leva = NO_TERMINAL.test(ferramenta) ? "terminal" : COM_ARQUIVO.test(ferramenta) ? "arquivos" : null;
    lista.push({ id: passo.id, em: passo.em, frase, sinal, vezes: 1, leva });
  }
  return lista;
}

/** A hora, se foi hoje; o dia, se foi antes. */
export function quandoFoi(iso: string, agora = new Date()): string {
  const d = new Date(iso);
  return d.toDateString() === agora.toDateString()
    ? d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}
