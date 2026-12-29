import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { AlertDialog, Dialog } from "radix-ui";
import "./Dialogo.css";

function useFocoAnterior() {
  const ref = useRef<HTMLElement | null>(
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : null,
  );
  return (e: Event) => {
    const alvo = ref.current;
    ref.current = null;
    // Quem abriu outra coisa ao fechar (a conversa nova, por exemplo) já pôs o foco no lugar certo.
    if (alvo?.isConnected && document.activeElement === document.body) {
      e.preventDefault();
      alvo.focus();
    }
  };
}

interface PropsConfirmar {
  titulo: string;
  texto: ReactNode;
  acao: string;
  perigo?: boolean;
  aoConfirmar: () => void;
  aoFechar: () => void;
}

/** Janela pequena de "tem certeza?". Fica aberta enquanto estiver montada. */
export function DialogoConfirmar({ titulo, texto, acao, perigo = false, aoConfirmar, aoFechar }: PropsConfirmar) {
  const restaurarFoco = useFocoAnterior();
  return (
    <AlertDialog.Root open onOpenChange={(aberto) => !aberto && aoFechar()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="tb-modal__fundo tb-dialogo__fundo" />
        <AlertDialog.Content className="tb-dialogo" onCloseAutoFocus={restaurarFoco}>
          <AlertDialog.Title className="tb-dialogo__titulo">{titulo}</AlertDialog.Title>
          <AlertDialog.Description className="tb-dialogo__texto">{texto}</AlertDialog.Description>
          <div className="tb-dialogo__acoes">
            <AlertDialog.Cancel className="tb-dialogo__botao">Cancelar</AlertDialog.Cancel>
            <AlertDialog.Action
              className={["tb-dialogo__botao", perigo ? "tb-dialogo__botao--perigo" : "tb-dialogo__botao--forte"].join(" ")}
              onClick={aoConfirmar}
            >
              {acao}
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

interface PropsTexto {
  titulo: string;
  rotulo: string;
  valorInicial?: string;
  exemplo?: string;
  acao: string;
  aoSalvar: (valor: string) => void;
  aoFechar: () => void;
}

/** Janela pequena que pede um nome. */
export function DialogoTexto({ titulo, rotulo, valorInicial = "", exemplo, acao, aoSalvar, aoFechar }: PropsTexto) {
  const restaurarFoco = useFocoAnterior();
  const [valor, setValor] = useState(valorInicial);
  const limpo = valor.trim();

  const salvar = (e: FormEvent) => {
    e.preventDefault();
    if (!limpo) return;
    aoSalvar(limpo);
    aoFechar();
  };

  return (
    <Dialog.Root open onOpenChange={(aberto) => !aberto && aoFechar()}>
      <Dialog.Portal>
        <Dialog.Overlay className="tb-modal__fundo tb-dialogo__fundo" />
        <Dialog.Content className="tb-dialogo" aria-describedby={undefined} onCloseAutoFocus={restaurarFoco}>
          <Dialog.Title className="tb-dialogo__titulo">{titulo}</Dialog.Title>
          <form onSubmit={salvar}>
            <input
              autoFocus
              className="tb-dialogo__campo"
              aria-label={rotulo}
              placeholder={exemplo}
              maxLength={60}
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
            />
            <div className="tb-dialogo__acoes">
              <Dialog.Close type="button" className="tb-dialogo__botao">
                Cancelar
              </Dialog.Close>
              <button type="submit" className="tb-dialogo__botao tb-dialogo__botao--forte" disabled={!limpo}>
                {acao}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
