import type { Context, MiddlewareHandler } from "hono";
import type { Conta, Papel } from "../../compartilhado/contas.ts";

/** Quem está fazendo o pedido. A central confere o login e entrega isto pronto para o espaço. */
export interface PessoaNoEspaco {
  conta: Conta;
  papel: Papel;
  sessaoId: string;
}

export type AmbienteDoEspaco = { Bindings: { pessoa?: PessoaNoEspaco } };

export function pessoaDe(c: Context<AmbienteDoEspaco>): PessoaNoEspaco | null {
  return c.env?.pessoa ?? null;
}

const FORCA: Record<Papel, number> = { membro: 0, admin: 1, dono: 2 };

/** Sem pessoa (testes que montam só o espaço) vale como dono. */
export function temPapel(c: Context<AmbienteDoEspaco>, minimo: Papel): boolean {
  const pessoa = pessoaDe(c);
  return !pessoa || FORCA[pessoa.papel] >= FORCA[minimo];
}

/** Barra quem não tem o papel mínimo. */
export function exigirPapel(minimo: Papel): MiddlewareHandler<AmbienteDoEspaco> {
  return async (c, next) => {
    if (!temPapel(c, minimo)) {
      const quem = minimo === "dono" ? "quem criou o espaço" : "quem administra o espaço";
      return c.json({ erro: `Só ${quem} pode fazer isso.` }, 403);
    }
    await next();
  };
}
