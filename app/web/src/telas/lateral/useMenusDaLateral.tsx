import { useState } from "react";
import { AppWindow, ArrowLeftRight, BellDot, BellOff, Copy, Eye, EyeOff, FolderMinus, FolderPlus, Folder, Pencil, Pin, PinOff, Trash2, Users } from "lucide-react";
import type { Bot, Grupo, Secao } from "@comum/tipos";
import type { ItemMenu } from "@/componentes/Menu";
import { useEspacoAberto } from "@/estado/conta";
import { useLoja } from "@/estado/loja";
import { principalDoBot } from "@/telas/conversa/Abas.logica";
import { DialogoConfirmar, DialogoTexto } from "@/componentes/Dialogo";
import { enderecoDaConversa } from "@/estado/rota";

type Dialogo =
  | { tipo: "excluir-bot"; bot: Bot }
  | { tipo: "excluir-grupo"; grupo: Grupo }
  | { tipo: "excluir-secao"; secao: Secao }
  | { tipo: "nova-secao"; botId?: string }
  | { tipo: "renomear-secao"; secao: Secao }
  | { tipo: "renomear-grupo"; grupo: Grupo };

function abrirEmJanela(conversaId: string) {
  window.open(enderecoDaConversa(conversaId, { solo: true }), `timobot-${conversaId}`, "popup,width=920,height=760");
}

export function useMenusDaLateral(outros: Bot[]) {
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const secoes = useLoja((s) => s.secoes);
  const atualizarBot = useLoja((s) => s.atualizarBot);
  const excluirBot = useLoja((s) => s.excluirBot);
  const marcarNaoLida = useLoja((s) => s.marcarNaoLida);
  const marcarLida = useLoja((s) => s.marcarLida);
  const carregarArquivadas = useLoja((s) => s.carregarArquivadas);
  const moverBot = useLoja((s) => s.moverBot);
  const criarSecao = useLoja((s) => s.criarSecao);
  const renomearSecao = useLoja((s) => s.renomearSecao);
  const excluirSecao = useLoja((s) => s.excluirSecao);
  const atualizarGrupo = useLoja((s) => s.atualizarGrupo);
  const excluirGrupo = useLoja((s) => s.excluirGrupo);
  const notificar = useLoja((s) => s.notificar);
  // Excluir leva a conversa e a memória, que são do time: membro só oculta.
  const podeExcluirBot = useEspacoAberto()?.papel !== "membro";

  /* ---------- Menus ---------- */

  // O total do bot junta todas as conversas dele, até as arquivadas: ler o bot é ler cada uma.
  const lerTudo = async (id: string) => {
    if (id.startsWith("g_")) return marcarLida(id);
    await carregarArquivadas(id).catch(() => {});
    const s = useLoja.getState();
    const bot = s.bots.find((b) => b.id === id);
    if (bot && principalDoBot(bot).naoLidas > 0) await marcarLida(id);
    await Promise.all(s.conversas.filter((c) => c.botId === id && c.naoLidas > 0).map((c) => marcarLida(c.id)));
  };

  const itemDeLeitura = (id: string, naoLidas: number): ItemMenu =>
    naoLidas > 0
      ? { rotulo: "Marcar como lido", icone: <BellOff size={14} />, aoClicar: () => void lerTudo(id) }
      : { rotulo: "Marcar como não lido", icone: <BellDot size={14} />, aoClicar: () => void marcarNaoLida(id) };

  const itensDaConversa = (id: string): ItemMenu[] => [
    { rotulo: "Nova janela", icone: <AppWindow size={14} />, aoClicar: () => abrirEmJanela(id) },
    { tipo: "divisor" },
    {
      rotulo: "Copiar ID da conversa",
      icone: <Copy size={14} />,
      aoClicar: () => {
        void navigator.clipboard?.writeText(id);
        notificar("ID copiado", id);
      },
    },
    { tipo: "divisor" },
  ];

  const itemDeSecao = (bot: Bot): ItemMenu => {
    const nova: ItemMenu = {
      rotulo: secoes.length ? "Nova seção" : "Mover para nova seção",
      icone: <FolderPlus size={14} />,
      aoClicar: () => setDialogo({ tipo: "nova-secao", botId: bot.id }),
    };
    if (secoes.length === 0) return nova;
    return {
      rotulo: "Mover para seção",
      icone: <Folder size={14} />,
      subitens: [
        ...secoes.map(
          (s): ItemMenu => ({
            rotulo: s.nome,
            marcado: bot.secaoId === s.id,
            aoClicar: () => void moverBot(bot.id, { secaoId: s.id }),
          }),
        ),
        { tipo: "divisor" },
        nova,
        ...(bot.secaoId
          ? [
              {
                rotulo: "Tirar da seção",
                icone: <FolderMinus size={14} />,
                aoClicar: () => void moverBot(bot.id, { secaoId: null }),
              } satisfies ItemMenu,
            ]
          : []),
      ],
    };
  };

  const menuDoBot = (bot: Bot): ItemMenu[] =>
    bot.principal
      ? [
          itemDeLeitura(bot.id, bot.naoLidas),
          ...itensDaConversa(bot.id),
          {
            rotulo: "Substituir bot principal",
            icone: <ArrowLeftRight size={14} />,
            desabilitado: outros.length === 0,
            aoClicar: () => useLoja.setState({ modalSubstituirPrincipal: true }),
          },
        ]
      : [
          ...(bot.oculto
            ? []
            : [
                {
                  rotulo: bot.fixado ? "Desafixar" : "Fixar",
                  icone: bot.fixado ? <PinOff size={14} /> : <Pin size={14} />,
                  aoClicar: () => void atualizarBot(bot.id, { fixado: !bot.fixado }),
                } satisfies ItemMenu,
                itemDeSecao(bot),
              ]),
          itemDeLeitura(bot.id, bot.naoLidas),
          ...itensDaConversa(bot.id),
          bot.oculto
            ? {
                rotulo: "Mostrar na barra lateral",
                icone: <Eye size={14} />,
                aoClicar: () => void atualizarBot(bot.id, { oculto: false }),
              }
            : {
                rotulo: "Ocultar da barra lateral",
                icone: <EyeOff size={14} />,
                aoClicar: () => void atualizarBot(bot.id, { oculto: true }),
              },
          ...(podeExcluirBot
            ? [
                {
                  rotulo: "Excluir",
                  icone: <Trash2 size={14} />,
                  perigo: true,
                  aoClicar: () => setDialogo({ tipo: "excluir-bot", bot }),
                },
              ]
            : []),
        ];

  const menuDoGrupo = (grupo: Grupo): ItemMenu[] => [
    {
      rotulo: "Renomear",
      icone: <Pencil size={14} />,
      aoClicar: () => setDialogo({ tipo: "renomear-grupo", grupo }),
    },
    { rotulo: "Editar grupo", icone: <Users size={14} />, aoClicar: () => useLoja.getState().editarGrupo(grupo.id) },
    itemDeLeitura(grupo.id, grupo.naoLidas),
    ...itensDaConversa(grupo.id),
    {
      rotulo: "Excluir",
      icone: <Trash2 size={14} />,
      perigo: true,
      aoClicar: () => setDialogo({ tipo: "excluir-grupo", grupo }),
    },
  ];

  const menuDaSecao = (secao: Secao): ItemMenu[] => [
    {
      rotulo: "Renomear",
      icone: <Pencil size={14} />,
      aoClicar: () => setDialogo({ tipo: "renomear-secao", secao }),
    },
    {
      rotulo: "Excluir seção",
      icone: <Trash2 size={14} />,
      perigo: true,
      aoClicar: () => setDialogo({ tipo: "excluir-secao", secao }),
    },
  ];

  const dialogos = (
    <>
      {dialogo?.tipo === "excluir-bot" && (
        <DialogoConfirmar
          titulo={`Excluir “${dialogo.bot.nome}”`}
          texto="Isso apaga de vez o bot, a conversa, as memórias e as rotinas dele. Não dá para desfazer."
          acao="Excluir"
          perigo
          aoConfirmar={() => void excluirBot(dialogo.bot.id)}
          aoFechar={() => setDialogo(null)}
        />
      )}
      {dialogo?.tipo === "excluir-grupo" && (
        <DialogoConfirmar
          titulo={`Excluir “${dialogo.grupo.nome}”`}
          texto="Isso apaga de vez a conversa do grupo. Os bots continuam com você."
          acao="Excluir"
          perigo
          aoConfirmar={() => void excluirGrupo(dialogo.grupo.id)}
          aoFechar={() => setDialogo(null)}
        />
      )}
      {dialogo?.tipo === "excluir-secao" && (
        <DialogoConfirmar
          titulo={`Excluir a seção “${dialogo.secao.nome}”`}
          texto="Os bots dela voltam para a lista principal. Nada é apagado."
          acao="Excluir"
          perigo
          aoConfirmar={() => void excluirSecao(dialogo.secao.id)}
          aoFechar={() => setDialogo(null)}
        />
      )}
      {dialogo?.tipo === "nova-secao" && (
        <DialogoTexto
          titulo="Nova seção"
          rotulo="Nome da seção"
          exemplo="Ex.: Trabalho"
          acao="Criar"
          aoSalvar={(nome) => void criarSecao(nome, dialogo.botId)}
          aoFechar={() => setDialogo(null)}
        />
      )}
      {dialogo?.tipo === "renomear-secao" && (
        <DialogoTexto
          titulo="Renomear seção"
          rotulo="Nome da seção"
          valorInicial={dialogo.secao.nome}
          acao="Salvar"
          aoSalvar={(nome) => void renomearSecao(dialogo.secao.id, nome)}
          aoFechar={() => setDialogo(null)}
        />
      )}
      {dialogo?.tipo === "renomear-grupo" && (
        <DialogoTexto
          titulo="Renomear grupo"
          rotulo="Nome do grupo"
          valorInicial={dialogo.grupo.nome}
          acao="Salvar"
          aoSalvar={(nome) => void atualizarGrupo(dialogo.grupo.id, { nome })}
          aoFechar={() => setDialogo(null)}
        />
      )}
    </>
  );
  return { menuDoBot, menuDoGrupo, menuDaSecao, dialogos };
}
