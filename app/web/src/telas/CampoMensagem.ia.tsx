// Adaptado de OpenMausBot (Apache-2.0): src/components/ModelPickerTrigger.tsx
import { useEffect, useMemo, useRef, useState } from "react";
import { Popover } from "radix-ui";
import { ChevronRight } from "lucide-react";
import { create } from "zustand";
import type { Bot, Grupo } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { Dica } from "@/componentes/Dica";
import { MarcaDaIa } from "@/componentes/ia/MarcaDaIa";
import { MenuDaIa } from "@/componentes/ia/MenuDaIa";
import {
  fonteDaEscolha, fontesDaConversa, iaEmUso, mesmaIa, nomeCurto, nomeDaEscolha, problemaDaIa, temCapricho, type Fonte, type IaDoBot,
} from "@/componentes/ia/regras";
import { aoPedirTrocaDeIa, trocarIaDoBot, useFontes, useResponsavel } from "@/estado/ia";
import { useBotDaConversa } from "@/estado/botDaConversa";
import { useLoja } from "@/estado/loja";
import { alcanca, usePapel } from "./ajustes/papel";
import "@/componentes/ia/EscolherIa.css";
import "./CampoMensagem.ia.css";

interface Troca {
  botId: string;
  nome: string;
  /** como a IA nova se chama, para a frase */
  para: string;
  antes: IaDoBot;
  /** a resposta em curso continua com a de antes */
  naProxima: boolean;
  erro: string | null;
}

/** A última troca, para o aviso com "Desfazer": aparece no menu enquanto ele está aberto e em cima do campo depois. */
const useTroca = create<{ troca: Troca | null; menuAberto: boolean }>(() => ({ troca: null, menuAberto: false }));
const TEMPO_DO_AVISO = 9000;
let relogio = 0;

function avisarTroca(troca: Troca | null) {
  window.clearTimeout(relogio);
  useTroca.setState({ troca });
  if (troca) relogio = window.setTimeout(() => useTroca.setState({ troca: null }), TEMPO_DO_AVISO);
}

const trabalhando = (b: Bot) => b.estado === "trabalhando" || b.estado === "preparando";

/** O nome de uma escolha como a pessoa vê na pílula e nos avisos. */
function useNomes(fontes: Fonte[] | null) {
  const motores = useLoja((s) => s.motores);
  const p = useLoja((s) => s.preferencias);
  return useMemo(
    () => ({
      motores,
      p,
      doBot: (bot: IaDoBot) => {
        const uso = iaEmUso(bot, p);
        const nome = fontes || uso.motor !== "api" ? nomeDaEscolha(uso, fontes ?? [], motores) : "";
        return { uso, nome, curto: nome && nomeCurto(nome, uso.esforco), fonte: fonteDaEscolha(uso, fontes ?? []), problema: fontes ? problemaDaIa(uso, fontes) : "" };
      },
    }),
    [fontes, motores, p],
  );
}

/** A IA que responde nesta conversa, a um clique do campo. */
export function IaDaConversa({ conversaId, ocupado, compacto, aoFechar }: { conversaId: string; ocupado: boolean; compacto: boolean; aoFechar: () => void }) {
  const bot = useBotDaConversa(conversaId);
  const grupo = useLoja((s) => s.grupos.find((g) => g.id === conversaId) ?? null);
  const bots = useLoja((s) => s.bots);
  const fontes = useFontes();
  const nomes = useNomes(fontes);
  const [aberto, setAberto] = useState(false);
  /** no grupo, de quem é a IA que está sendo trocada */
  const [membroId, setMembroId] = useState<string | null>(null);
  const painel = useRef<HTMLDivElement>(null);
  const administra = alcanca(usePapel(), "admin");

  const membros = useMemo(() => (grupo ? grupo.membros.flatMap((id) => bots.find((b) => b.id === id) ?? []) : []), [grupo, bots]);
  const alvo = bot ?? membros.find((b) => b.id === membroId) ?? null;
  const semNenhuma = fontes !== null && fontesDaConversa(fontes).ligadas.length === 0 && [bot, ...membros].every((b) => !b || b.motor !== "simulado");

  const abrir = (vai: boolean, membro: string | null = null) => {
    if (vai && semNenhuma && administra) return irParaIa();
    setMembroId(membro);
    setAberto(vai);
    useTroca.setState({ menuAberto: vai });
  };
  const irParaIa = () => {
    setAberto(false);
    useTroca.setState({ menuAberto: false });
    useLoja.setState({ paginaBotAbertaId: null, modalConfiguracoes: "ia" });
  };

  const abrirRef = useRef(abrir);
  abrirRef.current = abrir;
  useEffect(
    () =>
      aoPedirTrocaDeIa((quem) => {
        // Com a conversa e o visor abertos há dois campos: quem atende é o da conversa.
        if (compacto && document.querySelector(".tb-compositor-wrap:not(.tb-compositor-wrap--compacto)")) return;
        abrirRef.current(true, quem);
      }),
    [compacto],
  );
  useEffect(() => {
    setAberto(false);
    setMembroId(null);
    useTroca.setState({ menuAberto: false });
  }, [conversaId]);

  if (!bot && membros.length === 0) return null;

  const trocar = async (quem: Bot, nova: IaDoBot) => {
    const antes: IaDoBot = { motor: quem.motor, modelo: quem.modelo, esforco: quem.esforco };
    const naProxima = trabalhando(quem);
    // Sem capricho para ajustar, não há mais nada para fazer aqui dentro.
    if (!temCapricho(iaEmUso(nova, nomes.p), fontes ?? [])) {
      if (grupo) setMembroId(null);
      else abrir(false);
    }
    if (mesmaIa(antes, nova)) return;
    const para = nomes.doBot(nova).curto;
    try {
      await trocarIaDoBot(quem, nova);
      avisarTroca({ botId: quem.id, nome: quem.nome, para, antes, naProxima, erro: null });
    } catch (e) {
      avisarTroca({ botId: quem.id, nome: quem.nome, para, antes, naProxima, erro: e instanceof Error ? e.message : "Tente de novo." });
    }
  };

  const doBot = bot && nomes.doBot(bot);
  const dosMembros = membros.map((b) => ({ bot: b, ...nomes.doBot(b) }));
  const diferentes = new Set(dosMembros.map((m) => m.curto)).size;
  const problema = doBot ? doBot.problema : (dosMembros.find((m) => m.problema)?.problema ?? "");
  const rotulo = semNenhuma ? "Ligar uma IA" : doBot ? doBot.curto : diferentes === 1 ? dosMembros[0].curto : `${diferentes} IAs`;
  const primeira = doBot ?? dosMembros[0];
  const porExtenso = semNenhuma
    ? "Nenhuma IA ligada"
    : problema || (doBot ? `Trocar de IA. Em uso: ${doBot.curto || "carregando"}` : "Ver a IA de cada bot do grupo");

  return (
    <Popover.Root open={aberto} onOpenChange={(v) => abrir(v)}>
      <Dica texto={porExtenso} desativada={aberto}>
        <Popover.Trigger className="tb-ia-pilula" aria-label={doBot && !semNenhuma ? `IA de ${bot.nome}: ${porExtenso}` : porExtenso} data-atencao={problema || semNenhuma ? "" : undefined}>
          <span className="tb-ia-pilula__marca">
            <MarcaDaIa fonte={primeira.fonte} motor={primeira.uso.motor} />
          </span>
          {/* A coluna vai de 1fr a 0fr quando falta espaço: a pílula encolhe até a marca sem ninguém medir nada. */}
          <span className="tb-ia-pilula__resto">
            <span>{rotulo || <i className="tb-escolher-ia__osso" />}</span>
          </span>
        </Popover.Trigger>
      </Dica>
      <Popover.Portal>
        <Popover.Content
          ref={painel}
          tabIndex={-1}
          className="tb-escolher-ia__painel tb-ia-painel"
          side="top"
          align="end"
          sideOffset={10}
          collisionPadding={12}
          aria-label={alvo ? `IA de ${alvo.nome}` : "IA de cada bot do grupo"}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            // No celular, focar a busca abriria o teclado em cima da lista.
            const toque = window.matchMedia("(pointer: coarse)").matches;
            (toque ? painel.current : (painel.current?.querySelector<HTMLElement>("[data-foco]") ?? painel.current))?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            aoFechar();
          }}
        >
          {semNenhuma ? (
            <SemIa />
          ) : alvo ? (
            <MenuDaIa
              bot={alvo}
              ocupado={trabalhando(alvo) || (!grupo && ocupado)}
              fontes={fontes ?? []}
              motores={nomes.motores}
              preferencias={nomes.p}
              aoTrocar={(nova) => void trocar(alvo, nova)}
              aoLigar={administra ? irParaIa : undefined}
              aoVoltar={grupo ? () => setMembroId(null) : undefined}
              recado={<FraseDaTroca botId={alvo.id} />}
            />
          ) : (
            grupo && <DoGrupo grupo={grupo} membros={dosMembros} aoAbrir={setMembroId} />
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function DoGrupo({ grupo, membros, aoAbrir }: { grupo: Grupo; membros: Array<{ bot: Bot; curto: string; problema: string }>; aoAbrir: (id: string) => void }) {
  return (
    <div className="tb-ia-grupo">
      <header className="tb-menu-ia__topo">
        <span>
          <strong>IA de cada bot</strong>
          <span>No grupo {grupo.nome}, cada um responde com a sua.</span>
        </span>
      </header>
      <ul className="rolavel">
        {membros.map(({ bot, curto, problema }, i) => (
          <li key={bot.id}>
            <button type="button" data-foco={i === 0 ? "" : undefined} onClick={() => aoAbrir(bot.id)}>
              <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={28} humor="descanso" reage={false} fundoRecorte="var(--fundo-elevado)" />
              <span className="tb-ia-grupo__textos">
                <strong>{bot.nome}</strong>
                <span className={problema ? "tb-menu-ia__problema" : undefined}>{problema || curto || "Carregando"}</span>
              </span>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Quem só conversa não liga IA: fica sabendo com quem falar. */
function SemIa() {
  const responsavel = useResponsavel(true);
  return (
    <div className="tb-escolher-ia__vazio">
      <p>Nenhuma IA ligada neste espaço. {responsavel ? `Peça para ${responsavel} ligar uma.` : "Quem administra o espaço liga uma nas configurações."}</p>
    </div>
  );
}

function FraseDaTroca({ botId }: { botId?: string }) {
  const troca = useTroca((s) => s.troca);
  const [voltando, setVoltando] = useState(false);
  if (!troca || (botId && troca.botId !== botId)) return null;
  const desfazer = async () => {
    const bot = useLoja.getState().bots.find((b) => b.id === troca.botId);
    if (!bot) return avisarTroca(null);
    setVoltando(true);
    try {
      await trocarIaDoBot(bot, troca.antes);
      avisarTroca(null);
    } catch (e) {
      avisarTroca({ ...troca, erro: e instanceof Error ? e.message : "Tente de novo." });
    } finally {
      setVoltando(false);
    }
  };
  if (troca.erro) return <p className="tb-ia-troca tb-ia-troca--erro">A IA de {troca.nome} não mudou. {troca.erro}</p>;
  return (
    <p className="tb-ia-troca">
      <span>
        {troca.nome} passa a usar {troca.para}
        {troca.naProxima ? " na próxima resposta" : ""}.
      </span>
      <Botao variante="fantasma" tamanho="sm" disabled={voltando} onClick={() => void desfazer()}>
        Desfazer
      </Botao>
    </p>
  );
}

/** O aviso em cima do campo, depois que o menu fechou. */
export function AvisoDaTroca({ conversaId }: { conversaId: string }) {
  const { troca, menuAberto } = useTroca();
  const bot = useBotDaConversa(conversaId);
  const noGrupo = useLoja((s) => !!troca && !!s.grupos.find((g) => g.id === conversaId)?.membros.includes(troca.botId));
  if (!troca || menuAberto || (troca.botId !== bot?.id && !noGrupo)) return null;
  return (
    <div className="tb-compositor__aviso tb-compositor__aviso--calmo">
      <FraseDaTroca />
    </div>
  );
}
