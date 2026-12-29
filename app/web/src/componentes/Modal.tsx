import { useEffect, useRef, type ReactNode } from "react";
import { Dialog } from "radix-ui";
import { X } from "lucide-react";
import { BotaoIcone } from "./BotaoIcone";
import "./Modal.css";

interface Props {
  aberto: boolean;
  aoMudarAberto: (aberto: boolean) => void;
  titulo?: string;
  descricao?: string;
  ocultarCabecalho?: boolean;
  largura?: number;
  altura?: number;
  semPadding?: boolean;
  alinharTopo?: boolean;
  className?: string;
  children: ReactNode;
}

/** O item de um menu some junto com ele: o foco precisa voltar para o botão que abriu o menu. */
function quemAbriu(elemento: HTMLElement): HTMLElement {
  const menu = elemento.closest('[role="menu"]');
  const botao = menu && document.getElementById(menu.getAttribute("aria-labelledby") ?? "");
  return botao ? quemAbriu(botao) : elemento;
}

export function Modal({
  aberto,
  aoMudarAberto,
  titulo,
  descricao,
  ocultarCabecalho = false,
  largura = 520,
  altura,
  semPadding = false,
  alinharTopo = false,
  className = "",
  children,
}: Props) {
  // Guarda de onde o foco veio antes da janela abrir, já que ela não usa Dialog.Trigger.
  const focoAnteriorRef = useRef<HTMLElement | null>(null);
  const estavaAbertoRef = useRef(false);
  if (aberto && !estavaAbertoRef.current && typeof document !== "undefined") {
    const ativo = document.activeElement;
    focoAnteriorRef.current = ativo instanceof HTMLElement && ativo !== document.body ? quemAbriu(ativo) : null;
  }
  useEffect(() => {
    estavaAbertoRef.current = aberto;
  }, [aberto]);

  return (
    <Dialog.Root open={aberto} onOpenChange={aoMudarAberto}>
      <Dialog.Portal>
        <Dialog.Overlay className="tb-modal__fundo" />
        <Dialog.Content
          tabIndex={-1}
          onOpenAutoFocus={(e) => {
            // O foco vai para a janela, a menos que ela tenha um campo pedindo atenção.
            const caixa = e.currentTarget as HTMLElement;
            if (caixa.querySelector("[autofocus], [data-foco]")) return;
            e.preventDefault();
            caixa.focus();
          }}
          onCloseAutoFocus={(e) => {
            const alvo = focoAnteriorRef.current;
            focoAnteriorRef.current = null;
            // Se a ação da janela já levou o foco a outro lugar, ele fica lá.
            if (alvo?.isConnected && document.activeElement === document.body) {
              e.preventDefault();
              alvo.focus();
            }
          }}
          className={[
            "tb-modal__caixa",
            semPadding ? "tb-modal__caixa--sem-padding" : "",
            alinharTopo ? "tb-modal__caixa--topo" : "",
            className,
          ]
            .filter(Boolean)
            .join(" ")}
          style={{
            width: `min(${largura}px, calc(100vw - 24px))`,
            ...(altura ? { height: `min(${altura}px, calc(100vh - 32px))` } : {}),
          }}
        >
          {ocultarCabecalho ? (
            <>
              <Dialog.Title className="sr-only">{titulo ?? "Janela"}</Dialog.Title>
              <Dialog.Description className="sr-only">{descricao ?? ""}</Dialog.Description>
            </>
          ) : (
            <div className="tb-modal__cabecalho">
              <Dialog.Title className="tb-modal__titulo">{titulo}</Dialog.Title>
              {descricao ? (
                <Dialog.Description className="tb-modal__descricao">{descricao}</Dialog.Description>
              ) : (
                <Dialog.Description className="sr-only">{titulo}</Dialog.Description>
              )}
              <Dialog.Close asChild>
                <BotaoIcone rotulo="Fechar" tamanho={32} className="tb-modal__fechar">
                  <X size={16} />
                </BotaoIcone>
              </Dialog.Close>
            </div>
          )}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
