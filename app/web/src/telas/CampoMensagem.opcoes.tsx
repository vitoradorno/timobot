import { useMemo } from "react";
import { AudioLines, Clock, Cpu, LayoutGrid, Mic, Paperclip, Search, Sparkles, Square, SquarePen, Users } from "lucide-react";
import { AvatarBot } from "@/componentes/AvatarBot";
import { useBotDaConversa } from "@/estado/botDaConversa";
import { abrirTrocaDeIa } from "@/estado/ia";
import { useLoja } from "@/estado/loja";
import { abrirSkills, useSkillsDosBots } from "@/estado/skills";
import { navegadorEscuta } from "@/estado/voz";
import { filtrar, skillsDaBarra, type Gatilho, type SkillNoMenu } from "./CampoMensagem.logica";
import type { Sugestao } from "./CampoMensagem.sugestoes";
import { virtual } from "./conversa/Abas.logica";
import { abrirBusca } from "./PaletaBusca.estado";

export type AcaoDoCampo = "anexar" | "rotina" | "voz" | "ditar" | "parar" | "outra";

interface Pedido {
  gatilho: Gatilho | null;
  conversaId: string;
  /** `null` enquanto a lista não chegou */
  skills: SkillNoMenu[] | null;
  ocupado: boolean;
  compacto: boolean;
  /** troca o que foi digitado depois do sinal por este texto */
  aoInserir: (texto: string) => void;
  aoComandar: (acao: AcaoDoCampo) => void;
}

interface Comando {
  atalho: string;
  rotulo: string;
  icone: React.ReactNode;
  acao?: AcaoDoCampo;
  fazer?: () => void;
}

/** Skills ligadas em quem responde nesta conversa. Só busca quando o texto tem uma barra. */
export function useSkillsDaConversa(conversaId: string, texto: string): SkillNoMenu[] | null {
  const bot = useBotDaConversa(conversaId);
  const grupo = useLoja((s) => s.grupos.find((g) => g.id === conversaId) ?? null);
  const bots = useLoja((s) => s.bots);
  const donos = useMemo(() => (grupo ? grupo.membros.flatMap((id) => bots.find((b) => b.id === id) ?? []) : bot ? [bot] : []), [grupo, bot, bots]);
  const porBot = useSkillsDosBots(donos.map((d) => d.id), texto.includes("/"));
  return useMemo(
    () => (donos.every((d) => porBot[d.id]) ? skillsDaBarra(donos, porBot, texto, !!grupo) : null),
    [donos, porBot, texto, grupo],
  );
}

/** O que a lista mostra para o "@" (bots) ou o "/" (skills do bot e ações do app). */
export function useSugestoes({ gatilho, conversaId, skills, ocupado, compacto, aoInserir, aoComandar }: Pedido): Sugestao[] {
  const bots = useLoja((s) => s.bots);
  const grupo = useLoja((s) => s.grupos.find((g) => g.id === conversaId) ?? null);
  const bot = useBotDaConversa(conversaId);

  if (!gatilho) return [];

  if (gatilho.tipo === "@") {
    // No grupo só dá para chamar quem está nele; na conversa direta, qualquer colega do bot.
    const podem = grupo
      ? grupo.membros.map((id) => bots.find((b) => b.id === id)).filter((b) => b !== undefined)
      : bots.filter((b) => !b.oculto && b.id !== bot?.id);
    return filtrar(podem, gatilho.termo, (b) => b.nome).map((b) => ({
      id: b.id,
      secao: grupo ? "No grupo" : "Chamar outro bot",
      rotulo: b.nome,
      detalhe: b.resumo || undefined,
      icone: <AvatarBot forma={b.forma} cor={b.cor} tamanho={28} humor="descanso" reage={false} fundoRecorte="var(--fundo-elevado)" />,
      escolher: () => aoInserir(`@${b.nome} `),
    }));
  }

  const dasSkills = filtrar(skills ?? [], gatilho.termo, (s) => `${s.apelido} ${s.nome}`).map((s) => ({
    id: `skill-${s.id}`,
    secao: bot ? `Skills de ${bot.nome}` : "Skills do grupo",
    rotulo: s.nome,
    detalhe: [grupo ? s.deQuem.join(", ") : "", s.descricao].filter(Boolean).join(" · ") || undefined,
    atalho: `/${s.apelido}`,
    icone: <Sparkles size={15} />,
    escolher: () => aoInserir(`/${s.apelido} `),
  }));
  // No meio da frase a barra só chama skill: as ações apagariam o que já foi escrito.
  if (gatilho.inicio > 0) return dasSkills;

  const comandos: Comando[] = [
    ...(ocupado ? [{ atalho: "parar", rotulo: "Parar a resposta", icone: <Square size={14} />, acao: "parar" as const }] : []),
    ...(bot && !compacto && !virtual(conversaId)
      ? [{ atalho: "nova", rotulo: "Nova conversa", icone: <SquarePen size={15} />, fazer: () => useLoja.getState().novaConversa(bot.id) }]
      : []),
    { atalho: "ia", rotulo: grupo ? "Trocar a IA de um bot" : "Trocar de IA", icone: <Cpu size={15} />, fazer: () => abrirTrocaDeIa() },
    { atalho: "anexar", rotulo: "Anexar arquivo", icone: <Paperclip size={15} />, acao: "anexar" },
    { atalho: "rotina", rotulo: "Criar uma rotina", icone: <Clock size={15} />, acao: "rotina" },
    ...(compacto ? [] : [{ atalho: "buscar", rotulo: "Procurar nesta conversa", icone: <Search size={15} />, fazer: () => abrirBusca(conversaId) }]),
    ...(bot && !compacto ? [{ atalho: "voz", rotulo: "Conversar por voz", icone: <AudioLines size={15} />, acao: "voz" as const }] : []),
    ...(navegadorEscuta() ? [{ atalho: "ditar", rotulo: "Ditar", icone: <Mic size={15} />, acao: "ditar" as const }] : []),
    {
      atalho: "grupo",
      rotulo: grupo ? "Editar este grupo" : "Criar um grupo",
      icone: <Users size={15} />,
      fazer: () => useLoja.getState().editarGrupo(grupo?.id ?? null),
    },
    { atalho: "aplicativos", rotulo: "Conectar aplicativos", icone: <LayoutGrid size={15} />, fazer: () => useLoja.setState({ modalConectores: true }) },
    { atalho: "skills", rotulo: skills?.length === 0 ? "Criar uma skill" : "Ver todas as skills", icone: <Sparkles size={15} />, fazer: abrirSkills },
  ];

  return [
    ...dasSkills,
    ...filtrar(comandos, gatilho.termo, (c) => `${c.atalho} ${c.rotulo}`).map((c) => ({
      id: `acao-${c.atalho}`,
      secao: "Ações",
      rotulo: c.rotulo,
      atalho: `/${c.atalho}`,
      icone: c.icone,
      escolher: () => {
        aoComandar(c.acao ?? "outra");
        c.fazer?.();
      },
    })),
  ];
}
