import { BellDot, CircleHelp, FileText, Image, Keyboard, LayoutGrid, LayoutTemplate, Monitor, Moon, Plus, Sparkles, Sun, Users } from "lucide-react";
import type { ReactNode } from "react";
import { AvatarBot } from "@/componentes/AvatarBot";
import { AvatarGrupo } from "@/componentes/AvatarGrupo";
import { type EstadoLoja, useLoja } from "@/estado/loja";
import { emLista } from "@/estado/util";
import { abrirAjuda } from "./ajuda/rota";
import { ABAS } from "./ajustes/indice";
import { alcanca, type usePapel } from "./ajustes/papel";
import { virtual } from "./conversa/Abas.logica";

export interface ItemPaleta {
  id: string;
  secao: string;
  titulo: string;
  caminho?: string;
  subtitulo?: string;
  /** nomes pelos quais a ação também é procurada */
  outrosNomes?: string;
  icone: ReactNode;
  marcado?: boolean;
  executar: () => void;
}

interface Contexto {
  papel: ReturnType<typeof usePapel>;
  fechar: () => void;
}

/** Bots, grupos, ações e ajustes: o que a paleta sabe sem perguntar ao servidor. */
export function itensDaPaleta({ papel, fechar }: Contexto): ItemPaleta[] {
  const { bots, grupos, conversas, conversaAtivaId, itensBiblioteca, preferencias } = useLoja.getState();
  const abrir = (parcial: Partial<EstadoLoja>) => () => {
    fechar();
    useLoja.setState(parcial);
  };
  const conversar = (id: string) => () => {
    fechar();
    void useLoja.getState().selecionarConversa(id);
  };
  const conversarCom = (botId: string) => () => {
    fechar();
    void useLoja.getState().abrirBot(botId);
  };
  const grupoAberto = grupos.find((g) => g.id === conversaAtivaId);

  const deBots: ItemPaleta[] = [...bots.filter((b) => !b.oculto), ...bots.filter((b) => b.oculto)].map((b) => ({
    id: `bot-${b.id}`,
    secao: "Bots",
    titulo: b.nome,
    subtitulo: b.oculto ? (b.resumo ? `Oculto · ${b.resumo}` : "Oculto da barra lateral") : b.resumo || undefined,
    outrosNomes: b.oculto ? "oculto escondido" : undefined,
    icone: <AvatarBot forma={b.forma} cor={b.cor} tamanho={28} humor="descanso" reage={false} fundoRecorte="var(--fundo-elevado)" />,
    executar: conversarCom(b.id),
  }));

  // Só aparecem na busca por nome; a lista de abertura continua como era.
  const deConversas: ItemPaleta[] = conversas
    .filter((c) => !c.arquivadaEm && !virtual(c.id))
    .flatMap((c) => {
      const b = bots.find((x) => x.id === c.botId);
      if (!b) return [];
      return [
        {
          id: `conversa-${c.id}`,
          secao: "Conversas",
          titulo: c.titulo,
          caminho: b.nome,
          icone: <AvatarBot forma={b.forma} cor={b.cor} tamanho={28} humor="descanso" reage={false} fundoRecorte="var(--fundo-elevado)" />,
          executar: conversar(c.id),
        },
      ];
    });

  const daBiblioteca: ItemPaleta[] = itensBiblioteca.map((i) => ({
    id: `biblioteca-${i.id}`,
    secao: "Biblioteca",
    titulo: i.nome,
    caminho: bots.find((b) => b.id === i.botId)?.nome,
    icone: i.tipo === "imagem" ? <Image size={16} /> : i.tipo === "pagina" ? <LayoutTemplate size={16} /> : <FileText size={16} />,
    executar: () => {
      fechar();
      useLoja.getState().abrirVisorItem(i.id);
    },
  }));

  const deGrupos: ItemPaleta[] = grupos.map((g) => ({
    id: `grupo-${g.id}`,
    secao: "Grupos",
    titulo: g.nome,
    subtitulo: emLista(g.membros.map((id) => bots.find((b) => b.id === id)?.nome).filter((n): n is string => !!n)) || undefined,
    icone: <AvatarGrupo membros={g.membros} tamanho={28} fundoRecorte="var(--fundo-elevado)" />,
    executar: conversar(g.id),
  }));

  const acoes: Array<Omit<ItemPaleta, "secao">> = [
    { id: "acao-novo-bot", titulo: "Novo bot", icone: <Plus size={16} />, executar: abrir({ modalCriarBot: true }) },
    {
      id: "acao-grupo",
      titulo: "Criar um grupo",
      outrosNomes: "novo grupo",
      icone: <Users size={16} />,
      executar: () => {
        fechar();
        useLoja.getState().editarGrupo(null);
      },
    },
    ...(grupoAberto
      ? [
          {
            id: "acao-editar-grupo",
            titulo: "Editar este grupo",
            subtitulo: grupoAberto.nome,
            icone: <Users size={16} />,
            executar: () => {
              fechar();
              useLoja.getState().editarGrupo(grupoAberto.id);
            },
          },
        ]
      : []),
    ...(conversaAtivaId && !virtual(conversaAtivaId)
      ? [
          {
            id: "acao-nao-lida",
            titulo: "Marcar como não lida",
            subtitulo: "Conversa atual",
            icone: <BellDot size={16} />,
            executar: () => {
              fechar();
              void useLoja.getState().marcarNaoLida(conversaAtivaId);
            },
          },
        ]
      : []),
    {
      id: "acao-modelos",
      titulo: "Modelos de bots",
      subtitulo: "Trazer um bot pronto",
      icone: <Sparkles size={16} />,
      executar: abrir({ modalModelos: true }),
    },
    { id: "acao-apps", titulo: "Conectar aplicativos", icone: <LayoutGrid size={16} />, executar: abrir({ modalConectores: true }) },
    {
      id: "acao-ajuda",
      titulo: "Ajuda",
      icone: <CircleHelp size={16} />,
      executar: () => {
        fechar();
        abrirAjuda();
      },
    },
    { id: "acao-atalhos", titulo: "Atalhos de teclado", icone: <Keyboard size={16} />, executar: abrir({ modalAtalhos: true }) },
  ];

  const temas = [
    { id: "sistema" as const, rotulo: "Tema: sistema", icone: <Monitor size={16} /> },
    { id: "claro" as const, rotulo: "Tema: claro", icone: <Sun size={16} /> },
    { id: "escuro" as const, rotulo: "Tema: escuro", icone: <Moon size={16} /> },
  ];

  const ajustes: ItemPaleta[] = [
    ...ABAS.filter((a) => alcanca(papel, a.papel)).map((a) => ({
      id: `cfg-${a.id}`,
      secao: "Configurações",
      titulo: a.rotulo,
      caminho: "Configurações",
      icone: <a.icone size={16} />,
      executar: abrir({ modalConfiguracoes: a.id }),
    })),
    ...temas.map((t) => ({
      id: `tema-${t.id}`,
      secao: "Configurações",
      titulo: t.rotulo,
      caminho: "Aparência",
      icone: t.icone,
      marcado: preferencias.tema === t.id,
      executar: () => void useLoja.getState().atualizarPreferencias({ tema: t.id }),
    })),
  ];

  return [...deBots, ...deGrupos, ...deConversas, ...daBiblioteca, ...acoes.map((a) => ({ ...a, secao: "Ações" })), ...ajustes];
}
