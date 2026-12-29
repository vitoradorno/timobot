/** Os cartões de terminal e de navegador de uma mesma resposta: o que são e como resumir. Puro, para dar para testar. */
import type { Mensagem } from "@comum/tipos";

export type EstadoDoPasso = "rodando" | "ok" | "erro" | "parado";

export const ehTrabalho = (m: Mensagem): boolean =>
  (m.tipo === "cartao" && m.cartao?.tipo === "terminal") || (m.tipo === "navegador" && !!m.navegador);

export function estadoDoPasso(m: Mensagem): EstadoDoPasso {
  const estado = m.cartao?.tipo === "terminal" ? m.cartao.estado : m.navegador?.estado;
  if (estado === "rodando" || estado === "trabalhando") return "rodando";
  if (estado === "erro") return "erro";
  return estado === "parado" ? "parado" : "ok";
}

export function resumoDoTrabalho(msgs: Mensagem[]): { passos: number; tempoMs: number } {
  let passos = 0;
  let tempoMs = 0;
  for (const m of msgs) {
    if (m.cartao?.tipo === "terminal") {
      passos += m.cartao.comandos.length;
      for (const c of m.cartao.comandos) tempoMs += c.duracaoMs ?? 0;
    } else {
      passos += 1;
      const fim = m.navegador?.terminadoEm;
      if (fim) tempoMs += Math.max(0, Date.parse(fim) - Date.parse(m.criadaEm));
    }
  }
  return { passos, tempoMs };
}

/**
 * A falha só grita se encerrou a tarefa: quando o último passo deu errado e nada da mesma resposta deu certo
 * depois. O que o bot contornou fica na lista, sem vermelho na conversa.
 */
export function falhaEncerrou(grupo: Mensagem[], depois: Mensagem[]): boolean {
  const ultimo = grupo[grupo.length - 1];
  if (estadoDoPasso(ultimo) !== "erro") return false;
  return !depois.some(
    (m) => ehTrabalho(m) && m.botId === ultimo.botId && ultimo.rodadaId !== null && m.rodadaId === ultimo.rodadaId && estadoDoPasso(m) === "ok",
  );
}
