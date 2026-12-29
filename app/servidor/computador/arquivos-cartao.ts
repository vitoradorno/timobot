import type { CartaoArquivos } from "../../compartilhado/computador.ts";
import type { ItemBiblioteca, Mensagem } from "../../compartilhado/tipos.ts";
import type { Barramento } from "../barramento.ts";
import type { RepoMensagens } from "../dados/mensagens.ts";

/**
 * Agrupa arquivos entregues na mesma resposta num único cartão `arquivos`.
 * Se já existe um cartão `arquivos` nesta rodada sem nenhuma mensagem depois dele, acrescenta o item ali;
 * caso contrário cria um cartão novo.
 */
export function agruparArquivoNoCartao(
  deps: { repoMensagens: RepoMensagens; barramento: Barramento },
  alvo: { conversaId: string; botId: string; rodadaId: string; antesDeMostrar?: () => void },
  item: Pick<ItemBiblioteca, "id" | "nome" | "mime" | "tamanho">,
): Mensagem {
  const entrada = { itemId: item.id, nome: item.nome, mime: item.mime, tamanho: item.tamanho };
  const daRodada = deps.repoMensagens.listarDaRodada(alvo.rodadaId);
  const ultimo = daRodada.at(-1);

  if (
    ultimo &&
    ultimo.tipo === "cartao" &&
    ultimo.cartao?.tipo === "arquivos" &&
    !deps.repoMensagens.temAlgoDepois(ultimo.id, alvo.rodadaId)
  ) {
    const jaTem = ultimo.cartao.itens.some((i) => i.itemId === item.id);
    const cartao: CartaoArquivos = {
      tipo: "arquivos",
      itens: jaTem ? ultimo.cartao.itens : [...ultimo.cartao.itens, entrada],
    };
    const atualizada = deps.repoMensagens.atualizarCartao(ultimo.id, cartao) ?? ultimo;
    deps.barramento.emitir({ tipo: "mensagem", mensagem: atualizada });
    return atualizada;
  }

  alvo.antesDeMostrar?.();
  const cartao: CartaoArquivos = { tipo: "arquivos", itens: [entrada] };
  const criada = deps.repoMensagens.criar({
    conversaId: alvo.conversaId,
    autor: "bot",
    botId: alvo.botId,
    tipo: "cartao",
    texto: "",
    cartao,
    rodadaId: alvo.rodadaId,
  });
  deps.barramento.emitir({ tipo: "mensagem", mensagem: criada });
  return criada;
}
