import { useState } from "react";
import { useComputador } from "@/estado/computador";
import { useConta } from "@/estado/conta";
import { useLoja } from "@/estado/loja";
import { apiComputador } from "./api";
import { quemControla } from "./fases";

/** Responde o "Preciso de você" do bot e devolve o mouse, venha a resposta do cartão ou de dentro do computador. */
export function useResposta(mensagemId: string, botId: string) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const responder = async (feito: boolean, recado: string) => {
    if (enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      const mensagem = await apiComputador().responderAjuda(mensagemId, { feito, recado: recado.trim() });
      useLoja.getState().aplicarEvento({ tipo: "mensagem", mensagem });
      const { resumos, soltar } = useComputador.getState();
      const minhaConta = useConta.getState().inicio?.conta?.id ?? null;
      if (resumos[botId] && quemControla(resumos[botId], minhaConta) === "eu") await soltar(botId);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "A resposta não chegou. Tente de novo.");
    } finally {
      setEnviando(false);
    }
  };
  return { responder, enviando, erro };
}
