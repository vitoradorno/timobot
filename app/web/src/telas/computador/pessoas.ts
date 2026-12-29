import type { PessoaResumo } from "@comum/contas";
import type { Mensagem } from "@comum/tipos";
import { useLoja } from "@/estado/loja";

const primeiro = (nome: string) => nome.trim().split(/\s+/)[0];

/** Primeiro nome de quem está com o mouse, quando é alguém do time. Sem a lista do time, vale quem já escreveu na conversa. */
export function useNomeDoColega(contaId: string | null | undefined): string | null {
  return useLoja((s) => {
    if (!contaId) return null;
    const { pessoas } = s as { pessoas?: PessoaResumo[] };
    const daLista = pessoas?.find((p) => p.id === contaId);
    if (daLista) return primeiro(daLista.nome);
    for (const conversa of Object.values<Mensagem[]>(s.mensagensPorConversa)) {
      const dela = conversa.find((m) => m.pessoa?.id === contaId)?.pessoa;
      if (dela) return primeiro(dela.nome);
    }
    return null;
  });
}
