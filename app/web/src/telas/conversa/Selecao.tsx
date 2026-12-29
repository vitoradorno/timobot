/** Selecionou um trecho de uma mensagem: um botão pequeno leva o trecho para o campo (Ctrl+L). */
import { useEffect, useState } from "react";
import { useLoja } from "@/estado/loja";

interface Trecho {
  texto: string;
  mensagemId: string | null;
  x: number;
  y: number;
}

export function CitarSelecao() {
  const [selecao, setSelecao] = useState<Trecho | null>(null);

  const citar = (s: Trecho) => {
    useLoja.getState().definirCitacao({ mensagemId: s.mensagemId, texto: s.texto });
    window.getSelection()?.removeAllRanges();
    setSelecao(null);
  };

  useEffect(() => {
    const atualizar = () => {
      const sel = window.getSelection();
      const texto = sel && !sel.isCollapsed ? sel.toString().trim() : "";
      const ancora = sel?.anchorNode instanceof HTMLElement ? sel.anchorNode : sel?.anchorNode?.parentElement;
      const balao = ancora?.closest<HTMLElement>("[data-mensagem-id]");
      if (!sel || texto.length < 2 || !balao) return setSelecao(null);
      const ret = sel.getRangeAt(0).getBoundingClientRect();
      if (ret.width === 0 && ret.height === 0) return setSelecao(null);
      setSelecao({
        texto: texto.slice(0, 260),
        mensagemId: balao.dataset.mensagemId ?? null,
        x: Math.max(90, Math.min(window.innerWidth - 90, ret.left + ret.width / 2)),
        y: Math.max(58, ret.top - 10),
      });
    };
    document.addEventListener("selectionchange", atualizar);
    return () => document.removeEventListener("selectionchange", atualizar);
  }, []);

  useEffect(() => {
    if (!selecao) return;
    const aoTeclar = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l") {
        e.preventDefault();
        citar(selecao);
      }
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [selecao]);

  if (!selecao) return null;
  return (
    <button
      type="button"
      className="tb-selecao-flutuante"
      style={{ left: selecao.x, top: selecao.y }}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => citar(selecao)}
    >
      <span>Adicionar ao chat</span>
      <kbd className="tecla">Ctrl+L</kbd>
    </button>
  );
}
