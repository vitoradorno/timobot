import { create } from "zustand";
import { criarFatiaAjustes, type FatiaAjustes } from "./fatias/ajustes";
import { criarFatiaAplicativos, type FatiaAplicativos } from "./fatias/aplicativos";
import { criarFatiaBiblioteca, type FatiaBiblioteca } from "./fatias/biblioteca";
import { criarFatiaBots, type FatiaBots } from "./fatias/bots";
import { criarFatiaConexao, type FatiaConexao } from "./fatias/conexao";
import { criarFatiaConhecimento, type FatiaConhecimento } from "./fatias/conhecimento";
import { criarFatiaConversas, type FatiaConversas } from "./fatias/conversas";
import { criarFatiaGrupos, type FatiaGrupos } from "./fatias/grupos";
import { criarFatiaInterface, type FatiaInterface } from "./fatias/interface";
import { criarFatiaMensagens, type FatiaMensagens } from "./fatias/mensagens";
import { criarFatiaModelos, type FatiaModelos } from "./fatias/modelos";
import { criarFatiaPessoas, type FatiaPessoas } from "./fatias/pessoas";
import { criarFatiaRespostas, type FatiaRespostas } from "./fatias/respostas";
import { criarFatiaRotinas, type FatiaRotinas } from "./fatias/rotinas";

export type { AbaConfiguracoes, AbaPainelDireito, NotificacaoTela } from "./fatias/interface";
export type { SugestaoPainel } from "./fatias/rotinas";

/** Cada assunto é uma fatia em `fatias/`; aqui elas só se juntam. */
export type EstadoLoja = FatiaAjustes &
  FatiaAplicativos &
  FatiaBiblioteca &
  FatiaBots &
  FatiaConexao &
  FatiaConhecimento &
  FatiaConversas &
  FatiaGrupos &
  FatiaInterface &
  FatiaMensagens &
  FatiaModelos &
  FatiaPessoas &
  FatiaRespostas &
  FatiaRotinas;

export const useLoja = create<EstadoLoja>((...a) => ({
  ...criarFatiaAjustes(...a),
  ...criarFatiaAplicativos(...a),
  ...criarFatiaBiblioteca(...a),
  ...criarFatiaBots(...a),
  ...criarFatiaConexao(...a),
  ...criarFatiaConhecimento(...a),
  ...criarFatiaConversas(...a),
  ...criarFatiaGrupos(...a),
  ...criarFatiaInterface(...a),
  ...criarFatiaMensagens(...a),
  ...criarFatiaModelos(...a),
  ...criarFatiaPessoas(...a),
  ...criarFatiaRespostas(...a),
  ...criarFatiaRotinas(...a),
}));
