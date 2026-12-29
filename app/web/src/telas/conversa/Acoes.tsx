/** Barra de ações ao passar o mouse (ou o foco) e a folha de baixo que o toque longo abre no celular. */
import { useRef, useState, type PointerEvent as EventoDePonteiro } from "react";
import { Dialog, Popover } from "radix-ui";
import { Copy, CornerUpLeft, Forward, MoreHorizontal, RotateCcw, Smile, Square, Volume2, X } from "lucide-react";
import { AvatarBot } from "@/componentes/AvatarBot";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Menu, type ItemMenu } from "@/componentes/Menu";
import { useLoja } from "@/estado/loja";
import { type AcoesDaMensagem, EMOJIS_RAPIDOS, useLeitura } from "./Acoes.logica";

function useOutrosBots(botAtual: string | null) {
  const bots = useLoja((s) => s.bots);
  return bots.filter((b) => !b.oculto && b.id !== botAtual);
}

function Emojis({ atual, aoEscolher }: { atual: string | null; aoEscolher: (emoji: string) => void }) {
  return (
    <>
      {EMOJIS_RAPIDOS.map((em) => (
        <button
          key={em}
          type="button"
          className="tb-acoes-msg__emoji"
          aria-label={atual === em ? `Tirar a reação ${em}` : `Reagir com ${em}`}
          aria-pressed={atual === em}
          onClick={() => aoEscolher(em)}
        >
          {em}
        </button>
      ))}
    </>
  );
}

interface PropsBarra {
  acoes: AcoesDaMensagem;
  id: string;
  botAtual: string | null;
  /** na resposta em bloco a barra fica embaixo; no balão, ao lado */
  lugar: "lado" | "embaixo";
  sempreVisivel?: boolean;
}

export function BarraDeAcoes({ acoes, id, botAtual, lugar, sempreVisivel = false }: PropsBarra) {
  const [emojis, setEmojis] = useState(false);
  const lendo = useLeitura((s) => s.lendoId === id);
  const outros = useOutrosBots(botAtual);
  const emBaixo = lugar === "embaixo";

  const mais: ItemMenu[] = [];
  if (!emBaixo) mais.push({ rotulo: "Copiar texto", icone: <Copy size={14} />, aoClicar: acoes.copiar });
  if (acoes.ler) {
    mais.push({
      rotulo: lendo ? "Parar leitura" : "Ler em voz alta",
      icone: lendo ? <Square size={13} /> : <Volume2 size={14} />,
      aoClicar: acoes.ler,
    });
  }
  if (acoes.refazer && !emBaixo) mais.push({ rotulo: "Refazer resposta", icone: <RotateCcw size={14} />, aoClicar: acoes.refazer });
  if (acoes.encaminhar && outros.length > 0) {
    mais.push({
      rotulo: "Mandar para outro bot",
      icone: <Forward size={14} />,
      subitens: outros.map((b) => ({
        rotulo: b.nome,
        icone: <AvatarBot forma={b.forma} cor={b.cor} tamanho={18} humor="descanso" reage={false} />,
        aoClicar: () => acoes.encaminhar?.(b.id),
      })),
    });
  }

  return (
    <div
      className={[
        "tb-acoes-msg",
        `tb-acoes-msg--${lugar}`,
        emojis || sempreVisivel ? "tb-acoes-msg--visivel" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {emBaixo && (
        <BotaoIcone rotulo="Copiar resposta" tamanho={28} onClick={acoes.copiar}>
          <Copy size={14} />
        </BotaoIcone>
      )}
      {emBaixo && acoes.refazer && (
        <BotaoIcone rotulo="Refazer resposta" tamanho={28} onClick={acoes.refazer}>
          <RotateCcw size={14} />
        </BotaoIcone>
      )}
      <Popover.Root open={emojis} onOpenChange={setEmojis}>
        <Popover.Trigger asChild>
          <BotaoIcone rotulo="Reagir" tamanho={28}>
            <Smile size={14} />
          </BotaoIcone>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content className="tb-acoes-msg__emojis" side="top" sideOffset={6} collisionPadding={8}>
            <Emojis
              atual={acoes.reacao}
              aoEscolher={(em) => {
                acoes.reagir(em);
                setEmojis(false);
              }}
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <BotaoIcone rotulo="Responder citando" tamanho={28} onClick={acoes.responder}>
        <CornerUpLeft size={14} />
      </BotaoIcone>
      {mais.length > 0 && (
        <Menu
          lado="top"
          alinhar="end"
          gatilho={
            <BotaoIcone rotulo="Mais ações" tamanho={28}>
              <MoreHorizontal size={14} />
            </BotaoIcone>
          }
          itens={mais}
        />
      )}
    </div>
  );
}

const ESPERA_DO_TOQUE = 450;
/** quanto o dedo pode tremer sem o toque longo virar rolagem */
const FOLGA_DO_TOQUE = 10;

/** Segurar o dedo numa mensagem. Só vale para toque: com mouse, a barra já está ao lado. */
export function useToqueLongo(aoSegurar: () => void) {
  const espera = useRef<number | null>(null);
  const inicio = useRef({ x: 0, y: 0 });
  const largar = () => {
    if (espera.current) window.clearTimeout(espera.current);
    espera.current = null;
  };
  return {
    onPointerDown: (e: EventoDePonteiro) => {
      if (e.pointerType !== "touch" || (e.target as HTMLElement).closest("a, button, input, .tb-tabela, pre")) return;
      largar();
      inicio.current = { x: e.clientX, y: e.clientY };
      espera.current = window.setTimeout(() => {
        navigator.vibrate?.(8);
        aoSegurar();
      }, ESPERA_DO_TOQUE);
    },
    onPointerMove: (e: EventoDePonteiro) => {
      if (Math.abs(e.clientX - inicio.current.x) + Math.abs(e.clientY - inicio.current.y) > FOLGA_DO_TOQUE) largar();
    },
    onPointerUp: largar,
    onPointerCancel: largar,
    onContextMenu: (e: { preventDefault: () => void }) => {
      if (window.matchMedia("(pointer: coarse)").matches) e.preventDefault();
    },
  };
}

export function FolhaDeAcoes({
  acoes,
  id,
  botAtual,
  previa,
  aoFechar,
}: {
  acoes: AcoesDaMensagem;
  id: string;
  botAtual: string | null;
  previa: string;
  aoFechar: () => void;
}) {
  const [encaminhando, setEncaminhando] = useState(false);
  const lendo = useLeitura((s) => s.lendoId === id);
  const outros = useOutrosBots(botAtual);
  const fazer = (agir: () => void) => () => {
    agir();
    aoFechar();
  };

  return (
    <Dialog.Root open onOpenChange={(aberto) => !aberto && aoFechar()}>
      <Dialog.Portal>
        <Dialog.Overlay className="tb-folha-acoes__fundo" />
        {/* O foco vai para a folha, e não para o primeiro emoji. */}
        <Dialog.Content
          className="tb-folha-acoes"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement | null)?.focus();
          }}
        >
          <Dialog.Title className="sr-only">{encaminhando ? "Mandar para outro bot" : "Ações da mensagem"}</Dialog.Title>
          <Dialog.Description className="tb-folha-acoes__previa">{previa}</Dialog.Description>
          {encaminhando ? (
            <div className="tb-folha-acoes__lista">
              {outros.map((b) => (
                <button key={b.id} type="button" className="tb-folha-acoes__item" onClick={fazer(() => acoes.encaminhar?.(b.id))}>
                  <AvatarBot forma={b.forma} cor={b.cor} tamanho={22} humor="descanso" reage={false} />
                  <span>{b.nome}</span>
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className="tb-folha-acoes__emojis">
                <Emojis atual={acoes.reacao} aoEscolher={(em) => fazer(() => acoes.reagir(em))()} />
              </div>
              <div className="tb-folha-acoes__lista">
                <button type="button" className="tb-folha-acoes__item" onClick={fazer(acoes.copiar)}>
                  <Copy size={18} />
                  <span>Copiar texto</span>
                </button>
                <button type="button" className="tb-folha-acoes__item" onClick={fazer(acoes.responder)}>
                  <CornerUpLeft size={18} />
                  <span>Responder citando</span>
                </button>
                {acoes.refazer && (
                  <button type="button" className="tb-folha-acoes__item" onClick={fazer(acoes.refazer)}>
                    <RotateCcw size={18} />
                    <span>Refazer resposta</span>
                  </button>
                )}
                {acoes.ler && (
                  <button type="button" className="tb-folha-acoes__item" onClick={fazer(acoes.ler)}>
                    {lendo ? <Square size={16} /> : <Volume2 size={18} />}
                    <span>{lendo ? "Parar leitura" : "Ler em voz alta"}</span>
                  </button>
                )}
                {acoes.encaminhar && outros.length > 0 && (
                  <button type="button" className="tb-folha-acoes__item" onClick={() => setEncaminhando(true)}>
                    <Forward size={18} />
                    <span>Mandar para outro bot</span>
                  </button>
                )}
              </div>
            </>
          )}
          <Dialog.Close className="tb-folha-acoes__fechar" aria-label="Fechar">
            <X size={18} />
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
