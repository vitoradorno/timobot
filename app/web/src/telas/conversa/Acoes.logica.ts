/** O que dá para fazer com uma mensagem, num lugar só: a barra do computador e a folha do celular usam o mesmo. */
import { create } from "zustand";
import type { Bot, Mensagem } from "@comum/tipos";
import { copiar } from "@/estado/copiar";
import { useLoja } from "@/estado/loja";
import { calar, falar, navegadorFala } from "@/estado/voz";
import { textoLimpo } from "./textoLimpo";

export const EMOJIS_RAPIDOS = ["👍", "❤️", "😂", "🎉", "👀", "🙏"];

/** Qual mensagem está sendo lida em voz alta. */
export const useLeitura = create<{ lendoId: string | null }>(() => ({ lendoId: null }));

export function pararLeitura() {
  if (!useLeitura.getState().lendoId) return;
  calar();
  useLeitura.setState({ lendoId: null });
}

function lerEmVozAlta(id: string, texto: string, voz: Bot["voz"] | undefined) {
  if (useLeitura.getState().lendoId === id) return pararLeitura();
  useLeitura.setState({ lendoId: id });
  void falar(texto, voz, {
    aoTerminar: () => useLeitura.setState((s) => (s.lendoId === id ? { lendoId: null } : s)),
  });
}

/** Quanto de uma resposta vai junto quando ela é mandada para outro bot. */
const MAXIMO_ENCAMINHADO = 6000;

export interface AcoesDaMensagem {
  reacao: string | null;
  copiar: () => void;
  responder: () => void;
  reagir: (emoji: string) => void;
  /** null quando não faz sentido: a minha própria fala não se manda para outro bot */
  encaminhar: ((botId: string) => void) | null;
  refazer: (() => void) | null;
  ler: (() => void) | null;
}

/** `msgs` são os pedaços de uma fala: um balão, ou os vários de uma resposta lida como texto só. */
export function acoesDe(msgs: Mensagem[], opcoes: { refazer: boolean; voz?: Bot["voz"] }): AcoesDaMensagem {
  const ultima = msgs[msgs.length - 1];
  const bruto = msgs.map((m) => m.pergunta?.titulo ?? m.texto).join("\n\n");
  const doBot = ultima.autor === "bot";
  const loja = () => useLoja.getState();

  return {
    reacao: ultima.reacao,
    copiar: () => {
      void copiar(doBot ? textoLimpo(bruto) : bruto).then((foi) =>
        foi
          ? loja().notificar("Copiado", "O texto está na área de transferência.")
          : loja().notificar("Não deu para copiar", "Selecione o texto e copie pelo teclado."),
      );
    },
    responder: () => loja().definirCitacao({ mensagemId: ultima.id, texto: textoLimpo(bruto).slice(0, 140) }),
    reagir: (emoji) => void loja().reagirMensagem(ultima.id, ultima.reacao === emoji ? null : emoji),
    encaminhar: doBot
      ? (botId) => {
          const origem = loja().bots.find((b) => b.id === ultima.botId)?.nome;
          const texto = `${origem ? `${origem} respondeu: ` : ""}${textoLimpo(bruto)}`.slice(0, MAXIMO_ENCAMINHADO);
          void loja()
            .selecionarConversa(botId)
            .then(() => loja().definirCitacao({ mensagemId: ultima.id, texto }));
        }
      : null,
    refazer: opcoes.refazer ? () => void loja().refazerResposta(ultima.conversaId) : null,
    ler: doBot && navegadorFala() && bruto.trim() ? () => lerEmVozAlta(ultima.id, textoLimpo(bruto), opcoes.voz) : null,
  };
}
