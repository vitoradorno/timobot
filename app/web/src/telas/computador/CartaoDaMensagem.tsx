import type { Bot, Mensagem } from "@comum/tipos";
import { CartaoAjuda } from "@/componentes/CartaoAjuda";
import { CartaoArquivos } from "@/componentes/CartaoArquivos";
import { CartaoTerminal } from "@/componentes/CartaoTerminal";
import { CartaoTroca } from "@/componentes/CartaoTroca";

/** O cartão certo para uma mensagem de `tipo` "cartao". A troca de IA é uma linha no meio da conversa; os outros são cartões. */
export function CartaoDaMensagem({ mensagem, bot }: { mensagem: Mensagem; bot: Bot | null }) {
  const { cartao } = mensagem;
  switch (cartao?.tipo) {
    case "terminal":
      return <CartaoTerminal cartao={cartao} bot={bot} />;
    case "ajuda":
      return bot && <CartaoAjuda mensagemId={mensagem.id} cartao={cartao} bot={bot} />;
    case "arquivos":
      return <CartaoArquivos cartao={cartao} botId={mensagem.botId} />;
    case "troca":
      return <CartaoTroca cartao={cartao} />;
    default:
      return null;
  }
}
