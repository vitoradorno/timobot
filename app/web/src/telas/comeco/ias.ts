import type { ChaveIa } from "@comum/ia";
import type { EstadoMotor, MotorId } from "@comum/tipos";

/** `contaDaMaquina`: os programas logados por quem instalou só valem no espaço pessoal dessa pessoa. */
export function iasProntas(
  motores: Array<Pick<EstadoMotor, "id" | "conectado" | "fonte">>,
  chaves: Array<Pick<ChaveIa, "estado">>,
  contaDaMaquina: boolean,
): MotorId[] {
  const daMaquina = motores.filter((m) => m.id !== "api" && m.conectado && (contaDaMaquina || m.fonte === "chave")).map((m) => m.id);
  return chaves.some((c) => c.estado === "ok") ? [...daMaquina, "api"] : daMaquina;
}

/** A que já vem marcada. O Antigravity é experimental: só a pessoa marca. */
export const iaMarcada = (escolhida: MotorId | null, prontas: MotorId[]): MotorId | null =>
  escolhida && prontas.includes(escolhida) ? escolhida : (prontas.find((id) => id !== "antigravity") ?? null);
