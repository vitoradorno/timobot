import type { EventoConversa } from "../../../compartilhado/tipos.ts";
import type { ContextoRodadaMcp, ServicosMcp } from "../tipos.ts";

function encurtar(texto: string, maximo: number): string {
  const limpo = texto.replace(/\s+/g, " ").trim();
  return limpo.length <= maximo ? limpo : `${limpo.slice(0, maximo - 1).trimEnd()}…`;
}

/**
 * Linha discreta no meio da conversa: "Rotinas criadas ⏱ a e ⏱ b".
 * Coisas iguais feitas em seguida na mesma rodada entram na mesma linha.
 */
export function registrarNaConversa(
  ctx: ContextoRodadaMcp,
  s: ServicosMcp,
  icone: EventoConversa["icone"],
  textos: { um: string; varios: string },
  item: { rotulo: string; id?: string },
): void {
  ctx.antesDeMostrar?.();
  const novoItem = { icone, rotulo: encurtar(item.rotulo, 64), id: item.id };
  const igual = (x: { rotulo: string; id?: string }) => x.rotulo === novoItem.rotulo && x.id === novoItem.id;
  const ultima = s.repoMensagens.ultimaDaConversa(ctx.conversaId);
  const podeJuntar =
    ultima?.tipo === "evento" &&
    ultima.rodadaId === ctx.rodadaId &&
    ultima.evento?.icone === icone &&
    (ultima.evento.texto === textos.um || ultima.evento.texto === textos.varios);
  if (podeJuntar && ultima.evento!.itens.some(igual)) return;
  const mensagem = podeJuntar
    ? s.repoMensagens.atualizarEvento(ultima.id, {
        ...ultima.evento!,
        texto: textos.varios,
        itens: [...ultima.evento!.itens, novoItem],
      })
    : s.repoMensagens.criar({
        conversaId: ctx.conversaId,
        autor: "sistema",
        botId: ctx.botId,
        tipo: "evento",
        texto: "",
        evento: { icone, texto: textos.um, itens: [novoItem] },
        rodadaId: ctx.rodadaId,
      });
  if (mensagem) s.barramento.emitir({ tipo: "mensagem", mensagem });
  ctx.mostrouAlgo = true;
}
