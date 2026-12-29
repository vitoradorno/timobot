import { lazy, Suspense, useEffect } from "react";
import { Modal } from "@/componentes/Modal";
import { useLoja } from "@/estado/loja";
import { fecharAjuda, useAjuda } from "./rota";
import "./Atalhos.css";

/** Sem rede o pedaço da ajuda não chega. Sem isto, o erro derrubaria o app inteiro. */
const NaoAbriu = () => (
  <Modal aberto aoMudarAberto={(aberto) => !aberto && void fecharAjuda()} titulo="A ajuda não abriu" largura={420}>
    <p>Confira a conexão com o Timobot e recarregue a página.</p>
    <button type="button" className="tb-ajuda-falhou" onClick={() => location.reload()}>
      Recarregar
    </button>
  </Modal>
);

/** A tela da ajuda só é baixada quando alguém a abre. */
const Ajuda = lazy(() => import("./Ajuda").catch(() => ({ default: NaoAbriu })));

const escrevendo = (alvo: EventTarget | null) =>
  alvo instanceof HTMLElement && (alvo.isContentEditable || Boolean(alvo.closest("input, textarea, select, .xterm, canvas")));

/** Fica por cima de qualquer tela, com ou sem conta: a ajuda e a tecla "?". */
export function AjudaGlobal() {
  const aberta = useAjuda((s) => s.aberta);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || escrevendo(e.target)) return;
      const janela = e.target instanceof Element ? e.target.closest('[role="dialog"]') : null;
      if (janela && !janela.classList.contains("tb-ajuda")) return;
      e.preventDefault();
      useLoja.setState({ modalAtalhos: true });
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);

  return aberta ? (
    <Suspense fallback={null}>
      <Ajuda />
    </Suspense>
  ) : null;
}
