import { receberConversa, tirarConversa } from "./fatias/conversas";
import type { EventoServidor } from "@comum/tipos";
import { useComputador } from "./computador";
import type { Definir, Ler } from "./fatias/apoio";
import { receberItem, tirarItem } from "./fatias/biblioteca";
import { receberBot, tirarBot } from "./fatias/bots";
import { acrescentarTexto, receberMensagem, tirarMensagem } from "./fatias/conversas";
import { receberGrupo, tirarGrupo } from "./fatias/grupos";
import { receberRodada, receberRotina, tirarRotina } from "./fatias/rotinas";
import { aplicarTemaNoDocumento } from "./util";

/** Tudo que o servidor conta ao vivo passa por aqui e segue para a fatia dona do assunto. */
export function aplicarEvento(ev: EventoServidor, set: Definir, get: Ler) {
  switch (ev.tipo) {
    case "conversa":
      receberConversa(ev.conversa, set, get);
      break;
    case "conversa.removida":
      tirarConversa(ev.id, ev.botId, set, get);
      break;
    case "bot":
      receberBot(ev.bot, set, get);
      break;
    case "bot.removido":
      tirarBot(ev.id, set, get);
      break;
    case "grupo":
      receberGrupo(ev.grupo, set, get);
      break;
    case "grupo.removido":
      tirarGrupo(ev.id, set, get);
      break;
    case "secoes":
      set({ secoes: ev.secoes });
      break;
    case "mensagem":
      if (ev.mensagem.pessoa) get().pararDeDigitar(ev.mensagem.conversaId, ev.mensagem.pessoa.id);
      receberMensagem(ev.mensagem, set, get);
      break;
    case "mensagem.texto":
      acrescentarTexto(ev.conversaId, ev.id, ev.acrescimo, set, get);
      break;
    case "mensagem.removida":
      tirarMensagem(ev.conversaId, ev.id, set, get);
      break;
    case "rodada":
      receberRodada(ev.rodada, set, get);
      break;
    case "rotina":
      receberRotina(ev.rotina, set, get);
      break;
    case "rotina.removida":
      tirarRotina(ev.botId, ev.id, set, get);
      break;
    case "item":
      receberItem(ev.item, set, get);
      break;
    case "item.removido":
      tirarItem(ev.id, set, get);
      break;
    case "conhecimento":
      void get().carregarConhecimento(ev.botId);
      break;
    case "preferencias":
      aplicarTemaNoDocumento(ev.preferencias.tema);
      set({ preferencias: ev.preferencias });
      break;
    case "motores":
      set({ motores: ev.motores });
      break;
    case "computador":
      useComputador.getState().receber(ev.computador);
      break;
    case "notificacao":
      if (ev.conversaId !== get().conversaAtivaId || document.hidden) {
        get().notificar(ev.titulo, ev.texto, ev.conversaId);
      }
      break;
    case "pessoas":
      set({ pessoas: ev.pessoas });
      break;
    case "digitando":
      get().receberDigitando(ev.conversaId, ev.pessoa);
      break;
    case "ola":
      set({ versao: ev.versao });
      break;
  }
}
