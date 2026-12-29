import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  ClipboardCopy,
  ClipboardPaste,
  Ellipsis,
  FolderClosed,
  GraduationCap,
  Hand,
  Maximize2,
  Minimize2,
  Monitor,
  MousePointer2,
  Power,
  Square,
  SquareTerminal,
  X,
} from "lucide-react";
import type { Bot, ResumoComputador } from "@comum/tipos";
import type { Humor } from "@/avatar/boneco";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { DialogoConfirmar } from "@/componentes/Dialogo";
import { Dica } from "@/componentes/Dica";
import { type ItemMenu, Menu } from "@/componentes/Menu";
import { type AbaDoComputador, useComputador } from "@/estado/computador";
import { useLoja } from "@/estado/loja";
import { estadoParaHumor } from "@/estado/util";
import { copiarDaTela, DialogoColar } from "./Transferencia";
import type { Fase, QuemControla } from "./fases";
import { fraseDoComputador } from "./frases";
import { folgaDaBarra } from "./medidas";
import { doBot } from "./nomes";
import { useNomeDoColega } from "./pessoas";
import "./Barra.css";

interface Props {
  bot: Bot;
  resumo: ResumoComputador;
  fase: Fase;
  quem: QuemControla;
  /** o pedido de ajuda já traz o botão principal dele */
  pediuAjuda: boolean;
  abas: boolean;
  aba: AbaDoComputador;
  celular: boolean;
  podeLado: boolean;
  ensinando: boolean;
  aoEnsinar: () => void;
  aoFechar: () => void;
}

export function Barra({ bot, resumo, fase, quem, pediuAjuda, abas, aba, celular, podeLado, ensinando, aoEnsinar, aoFechar }: Props) {
  const barra = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(900);
  const [desligando, setDesligando] = useState(false);
  const [colando, setColando] = useState(false);
  const telaCheia = useComputador((s) => s.telaCheia);
  const { assumir, soltar, desligar, mudarTelaCheia } = useComputador.getState();
  const pararTarefa = useLoja((s) => s.pararTarefa);
  const colega = useNomeDoColega(resumo.noControle);

  useEffect(() => {
    if (!barra.current) return;
    const vigia = new ResizeObserver(([e]) => setLargura(e.contentRect.width));
    vigia.observe(barra.current);
    return () => vigia.disconnect();
  }, []);

  const folga = folgaDaBarra(largura);
  const ligado = fase === "ligado";
  const trabalhando = bot.estado === "trabalhando" || bot.estado === "preparando" || bot.estado === "esperando";
  // No celular sobram uns 80 px ao lado do "Devolver": sem o personagem, e com uma frase menor, dá para ler.
  const apertado = celular && ligado && quem === "eu";
  const noMeuControle = resumo.gravando ? "Aprendendo" : "No controle";
  const frase = apertado ? noMeuControle : fraseDoComputador(bot, resumo, fase, quem, colega);
  const podeEnsinar = ligado && !ensinando && quem !== "colega";
  const podeAmpliar = !celular && podeLado;

  const itens: ItemMenu[] = [
    ...(folga === "minima" && podeEnsinar ? [{ rotulo: "Ensinar uma tarefa", icone: <GraduationCap size={15} />, aoClicar: aoEnsinar }] : []),
    ...(folga === "minima" && podeAmpliar
      ? [
          {
            rotulo: telaCheia ? "Sair da tela cheia" : "Tela cheia",
            icone: telaCheia ? <Minimize2 size={15} /> : <Maximize2 size={15} />,
            aoClicar: () => mudarTelaCheia(!telaCheia),
          },
        ]
      : []),
    ...(abas && ligado
      ? [
          { rotulo: "Copiar da tela", icone: <ClipboardCopy size={15} />, aoClicar: () => void copiarDaTela(bot) },
          {
            rotulo: "Colar na tela",
            icone: <ClipboardPaste size={15} />,
            desabilitado: quem !== "eu",
            direita: quem === "eu" ? undefined : "no controle",
            aoClicar: () => setColando(true),
          },
        ]
      : []),
    ...(trabalhando ? [{ rotulo: "Parar a tarefa", icone: <Square size={14} />, aoClicar: () => void pararTarefa(bot.id) }] : []),
    ...(ligado ? [{ tipo: "divisor" as const }, { rotulo: "Desligar", icone: <Power size={15} />, perigo: true, aoClicar: () => setDesligando(true) }] : []),
  ].filter((item, i) => i > 0 || !("tipo" in item) || item.tipo !== "divisor");

  return (
    <div ref={barra} className={`tb-pc-barra tb-pc-barra--${folga}`} role="toolbar" aria-label="Computador">
      <div className="tb-pc-barra__quem">
        {!apertado && (
          <AvatarBot
            forma={bot.forma}
            cor={bot.cor}
            tamanho={26}
            humor={ligado ? estadoParaHumor(bot.estado, true, 0) : HUMOR_DESLIGADO[fase]}
            reage={false}
          />
        )}
        <span className="tb-pc-barra__textos">
          <span className="tb-pc-barra__nome">{celular ? bot.nome : `Computador ${doBot(bot.nome)}`}</span>
          <span className={ligado && quem === "bot" && bot.estado === "trabalhando" ? "tb-pc-barra__frase texto-brilho" : "tb-pc-barra__frase"} role="status" title={frase}>
            {resumo.gravando && <span className="tb-pc-barra__gravando" aria-hidden="true" />}
            {frase}
          </span>
        </span>
      </div>

      {abas ? <Abas aba={aba} soIcones={folga !== "larga"} /> : <span />}

      <div className="tb-pc-barra__acoes">
        {ligado && quem === "bot" && !pediuAjuda && (
          <BotaoQueEncolhe
            curto={folga !== "larga" && folga !== "media"}
            texto="Assumir controle"
            icone={<Hand size={14} />}
            aoClicar={() => void assumir(bot.id)}
          />
        )}
        {ligado && quem === "eu" && !pediuAjuda && (
          <Dica texto="Devolver ao bot" teclas={celular ? undefined : ["Alt", "Alt"]} lado="bottom">
            <Botao variante="primario" tamanho="sm" className="tb-pc-barra__botao" onClick={() => void soltar(bot.id)}>
              Devolver
            </Botao>
          </Dica>
        )}
        {ligado && quem === "colega" && (
          <BotaoQueEncolhe
            curto={folga !== "larga" && folga !== "media"}
            texto="Assumir mesmo assim"
            icone={<MousePointer2 size={14} />}
            aoClicar={() => void assumir(bot.id)}
          />
        )}
        {podeEnsinar && folga !== "minima" && (
          <BotaoQueEncolhe curto={folga !== "larga"} texto="Ensinar uma tarefa" icone={<GraduationCap size={16} />} fantasma aoClicar={aoEnsinar} />
        )}
        {itens.length > 0 && (
          <Menu
            alinhar="end"
            largura={200}
            itens={itens}
            gatilho={
              <BotaoIcone rotulo="Mais opções" tamanho={28}>
                <Ellipsis size={16} />
              </BotaoIcone>
            }
          />
        )}
        {podeAmpliar && folga !== "minima" && (
          <Dica texto={telaCheia ? "Sair da tela cheia" : "Tela cheia"} lado="bottom">
            <BotaoIcone rotulo={telaCheia ? "Sair da tela cheia" : "Tela cheia"} tamanho={28} onClick={() => mudarTelaCheia(!telaCheia)}>
              {telaCheia ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </BotaoIcone>
          </Dica>
        )}
        <Dica texto="Fechar" teclas={celular || quem === "eu" ? undefined : ["Esc"]} lado="bottom" alinhar="end">
          <BotaoIcone rotulo="Fechar o computador" tamanho={28} onClick={aoFechar}>
            <X size={16} />
          </BotaoIcone>
        </Dica>
      </div>

      {colando && <DialogoColar bot={bot} aoFechar={() => setColando(false)} />}
      {desligando && (
        <DialogoConfirmar
          titulo={`Desligar o computador ${doBot(bot.nome)}?`}
          texto="O que está aberto na tela fecha. Os arquivos continuam guardados."
          acao="Desligar"
          perigo
          aoConfirmar={() => void desligar(bot.id)}
          aoFechar={() => setDesligando(false)}
        />
      )}
    </div>
  );
}

const HUMOR_DESLIGADO: Record<Exclude<Fase, "ligado">, Humor> = {
  desligado: "descanso",
  dormindo: "dormindo",
  ligando: "preparando",
  falta_preparar: "descanso",
  preparando: "preparando",
  erro_ao_preparar: "triste",
  vagas: "descanso",
  erro: "triste",
};

const ABAS: Array<{ valor: AbaDoComputador; rotulo: string; icone: ReactNode }> = [
  { valor: "tela", rotulo: "Tela", icone: <Monitor size={15} /> },
  { valor: "terminal", rotulo: "Terminal", icone: <SquareTerminal size={15} /> },
  { valor: "arquivos", rotulo: "Arquivos", icone: <FolderClosed size={15} /> },
];

function Abas({ aba, soIcones }: { aba: AbaDoComputador; soIcones: boolean }) {
  const mudarAba = useComputador((s) => s.mudarAba);
  const lista = useRef<HTMLDivElement>(null);
  const irPara = (i: number) => {
    const n = (i + ABAS.length) % ABAS.length;
    mudarAba(ABAS[n].valor);
    lista.current?.querySelectorAll<HTMLElement>("[role=tab]")[n]?.focus();
  };

  return (
    <div ref={lista} className="tb-pc-abas" role="tablist" aria-label="Partes do computador">
      {ABAS.map(({ valor, rotulo, icone }, i) => (
        <Dica key={valor} texto={rotulo} lado="bottom" desativada={!soIcones}>
          <button
            type="button"
            role="tab"
            id={`tb-pc-aba-${valor}`}
            aria-controls="tb-pc-conteudo"
            aria-label={rotulo}
            aria-selected={aba === valor}
            tabIndex={aba === valor ? 0 : -1}
            className={aba === valor ? "tb-pc-abas__aba tb-pc-abas__aba--ativa" : "tb-pc-abas__aba"}
            onClick={() => mudarAba(valor)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") irPara(i + 1);
              else if (e.key === "ArrowLeft") irPara(i - 1);
              else if (e.key === "Home") irPara(0);
              else if (e.key === "End") irPara(ABAS.length - 1);
              else return;
              e.preventDefault();
            }}
          >
            {soIcones ? icone : rotulo}
          </button>
        </Dica>
      ))}
    </div>
  );
}

interface PropsBotao {
  curto: boolean;
  texto: string;
  icone: ReactNode;
  fantasma?: boolean;
  aoClicar: () => void;
}

/** Botão com texto que, sem lugar, vira só o ícone com o nome na dica. */
function BotaoQueEncolhe({ curto, texto, icone, fantasma, aoClicar }: PropsBotao) {
  if (curto) {
    return (
      <Dica texto={texto} lado="bottom">
        <BotaoIcone rotulo={texto} tamanho={28} variante={fantasma ? "fantasma" : "suave"} onClick={aoClicar}>
          {icone}
        </BotaoIcone>
      </Dica>
    );
  }
  return (
    <Botao variante={fantasma ? "fantasma" : "contorno"} tamanho="sm" className="tb-pc-barra__botao" onClick={aoClicar}>
      {texto}
    </Botao>
  );
}
