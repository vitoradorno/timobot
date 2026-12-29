/**
 * Endereço e tela andam juntos: um link abre a conversa (e a mensagem, o item ou a página do bot), e trocar
 * qualquer um deles entra no histórico, para o voltar e o avançar do navegador funcionarem.
 */
import { useEffect, useRef } from "react";
import { useLoja, type EstadoLoja } from "@/estado/loja";
import { enderecoDe, irPara, type Rota, useRota } from "@/estado/rota";
import { novaAba, virtual } from "./Abas.logica";
import { dentroDe, lerDentro } from "./endereco";

type RotaDoEspaco = Extract<Rota, { tela: "espaco" }>;

function rotaDaLoja(s: EstadoLoja, espacoId: string): RotaDoEspaco {
  const conversaId = s.conversaAtivaId;
  const dentro = dentroDe({
    conversaId,
    paginaBot: s.paginaBotAbertaId,
    aba: s.abaPaginaBot,
    item: s.itemVisorAbertoId,
    mensagem: s.mensagemAlvo?.conversaId === conversaId ? s.mensagemAlvo.mensagemId : null,
  });
  return { tela: "espaco", espacoId, conversaId, ...(dentro && { dentro }) };
}

/** Leva a tela até o que o endereço pede. */
function aplicar(rota: RotaDoEspaco) {
  const s = useLoja.getState();
  const pedida = rota.conversaId;
  // Conversa extra vale mesmo fora da lista: a arquivada é buscada, e a apagada leva à principal com aviso.
  const nova = pedida && virtual(pedida) ? s.bots.find((b) => novaAba(b.id).id === pedida) : null;
  const existe = pedida && (s.bots.some((b) => b.id === pedida) || s.grupos.some((g) => g.id === pedida) ||
    (pedida.startsWith("c_") && !virtual(pedida)));
  if (pedida !== s.conversaAtivaId) {
    if (nova) s.novaConversa(nova.id);
    else if (existe) void s.selecionarConversa(pedida);
  }
  const conversaId = useLoja.getState().conversaAtivaId;
  const { mensagem, item, pagina, bot } = lerDentro(rota.dentro);
  const atual = useLoja.getState();
  if (item) atual.abrirVisorItem(item);
  else if (pagina && (bot ?? conversaId)) atual.abrirPaginaBot(bot ?? conversaId, pagina);
  else {
    if (atual.itemVisorAbertoId) atual.abrirVisorItem(null);
    if (atual.paginaBotAbertaId) atual.abrirPaginaBot(null);
  }
  if (mensagem && conversaId) void useLoja.getState().abrirMensagem(conversaId, mensagem);
  else if (atual.mensagemAlvo) useLoja.setState({ mensagemAlvo: null });
}

export function useEnderecoDaConversa(espacoId: string) {
  const carregando = useLoja((s) => s.carregando || s.semServidor);
  const daLoja = useLoja((s) => enderecoDe(rotaDaLoja(s, espacoId)));
  const rota = useRota((s) => s.rota);
  /** o que cada lado dizia na última vez: quem mudou é quem manda */
  const visto = useRef<{ rota: string; loja: string } | null>(null);

  useEffect(() => {
    if (carregando || rota.tela !== "espaco" || rota.espacoId !== espacoId) return;
    const daRota = enderecoDe(rota);
    const antes = visto.current;
    if (!antes || daRota !== antes.rota) {
      aplicar(rota);
      const depois = rotaDaLoja(useLoja.getState(), espacoId);
      visto.current = { rota: daRota, loja: enderecoDe(depois) };
      // Endereço sem conversa (ou com uma que não existe) passa a dizer a que abriu.
      if (depois.conversaId && depois.conversaId !== rota.conversaId) {
        visto.current.rota = enderecoDe(depois);
        irPara(depois, { trocar: true });
      }
      return;
    }
    if (daLoja === antes.loja) return;
    const s = useLoja.getState();
    const nova = rotaDaLoja(s, espacoId);
    // A conversa de onde se saiu não existe mais (apagada, rascunho que virou conversa ou foi largado):
    // o "voltar" não pode cair nela.
    const sumiu = !!rota.conversaId?.startsWith("c_") && rota.conversaId !== nova.conversaId &&
      !s.conversas.some((c) => c.id === rota.conversaId);
    // Só o trecho em destaque saiu de cena: não é um passo novo no histórico.
    const soLimpou = nova.conversaId === rota.conversaId && !nova.dentro && !!rota.dentro?.startsWith("m=");
    visto.current = { rota: enderecoDe(nova), loja: enderecoDe(nova) };
    irPara(nova, { trocar: soLimpou || sumiu });
  }, [carregando, daLoja, rota, espacoId]);
}
