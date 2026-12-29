import { useConta, useEspacoAberto } from "@/estado/conta";
import type { Leitor } from "./manual";

/** Quem está lendo, para saber quais artigos aparecem. */
export function useLeitor(): Leitor {
  const conta = useConta((s) => s.inicio?.conta);
  const espaco = useEspacoAberto();
  return {
    logado: Boolean(conta),
    cuidaDoEspaco: espaco?.papel === "admin" || espaco?.papel === "dono",
    cuidaDaInstalacao: Boolean(conta?.administraInstalacao),
  };
}
