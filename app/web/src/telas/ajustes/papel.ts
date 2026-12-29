import type { Papel } from "@comum/contas";
import { useConta } from "@/estado/conta";

const ORDEM: Record<Papel, number> = { membro: 0, admin: 1, dono: 2 };

/** O papel da pessoa no espaço aberto. O servidor confere de novo: aqui só se decide o que mostrar. */
export function usePapel(): Papel {
  return useConta((s) => {
    const id = s.espacoAbertoId ?? s.inicio?.espacoAtual;
    return s.inicio?.espacos.find((e) => e.id === id)?.papel ?? "membro";
  });
}

export function alcanca(papel: Papel, minimo: Papel | undefined): boolean {
  return minimo === undefined || ORDEM[papel] >= ORDEM[minimo];
}
