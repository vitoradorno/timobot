/** Os cartões que moram no fluxo da conversa: pergunta, licença, navegador, terminal, arquivos, páginas. */
import type { Bot, Mensagem } from "@comum/tipos";
import { CartaoAprovacao } from "@/componentes/CartaoAprovacao";
import { CartaoLogin } from "@/componentes/CartaoLogin";
import { CartaoNavegador } from "@/componentes/CartaoNavegador";
import { CartaoPagina } from "@/componentes/CartaoPagina";
import { CartaoPergunta } from "@/componentes/CartaoPergunta";
import { useComputador } from "@/estado/computador";
import { useLoja } from "@/estado/loja";
import { CartaoDaMensagem } from "@/telas/computador/CartaoDaMensagem";

export interface ContextoDoCartao {
  bot: Bot | null;
  /** é o cartão de navegador mais novo deste bot: só ele mostra a tela ao vivo */
  navegadorRecente: boolean;
  /** é a pergunta em aberto mais nova: só ela aceita o teclado */
  perguntaAtiva: boolean;
}

export function MioloDoCartao({ msg, bot, navegadorRecente, perguntaAtiva }: { msg: Mensagem } & ContextoDoCartao) {
  const item = useLoja((s) => (msg.itemId ? s.itensBiblioteca.find((i) => i.id === msg.itemId) : undefined));
  const html = useLoja((s) => (msg.itemId ? s.htmlLocalPorItem[msg.itemId] : undefined));
  const abrirNavegador = () => {
    if (msg.botId) useComputador.getState().abrirVisor(msg.botId);
  };

  if (msg.tipo === "pergunta" && msg.pergunta) {
    return (
      <CartaoPergunta
        pergunta={msg.pergunta}
        ativo={perguntaAtiva}
        aoResponder={(opcoes) => void useLoja.getState().responderPergunta(msg.id, opcoes)}
      />
    );
  }
  if (msg.tipo === "cartao") return <CartaoDaMensagem mensagem={msg} bot={bot} />;
  if (msg.tipo === "navegador" && msg.navegador) {
    return bot && <CartaoNavegador navegador={msg.navegador} bot={bot} recente={navegadorRecente} />;
  }
  if (msg.tipo === "aprovacao" && msg.aprovacao) {
    return msg.aprovacao.login ? (
      <CartaoLogin
        mensagemId={msg.id}
        aprovacao={msg.aprovacao}
        aoResponder={(resposta) => useLoja.getState().responderLogin(msg.id, resposta)}
        aoRecusar={() => void useLoja.getState().decidirAprovacao(msg.id, false)}
        aoAbrirNavegador={abrirNavegador}
      />
    ) : (
      <CartaoAprovacao
        mensagemId={msg.id}
        aprovacao={msg.aprovacao}
        aoDecidir={(permitir, alcance) => void useLoja.getState().decidirAprovacao(msg.id, permitir, alcance)}
        aoAbrirNavegador={abrirNavegador}
      />
    );
  }
  if (msg.tipo === "item" && item) {
    return <CartaoPagina item={item} htmlLocal={html} aoAbrir={() => useLoja.getState().abrirVisorItem(item.id)} />;
  }
  return null;
}
