import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import type { Pergunta } from "@comum/tipos";
import { Botao } from "@/componentes/Botao";
import "./CartaoPergunta.css";

interface Props {
  pergunta: Pergunta;
  ativo: boolean;
  aoResponder: (opcoes: string[]) => void;
}

const LETRAS = ["A", "B", "C", "D", "E", "F"];

export function CartaoPergunta({ pergunta, ativo, aoResponder }: Props) {
  const respondida = pergunta.respostas !== null;
  const [selecionadas, setSelecionadas] = useState<string[]>(pergunta.respostas ?? []);

  const alternar = (id: string) => {
    if (respondida) return;
    if (!pergunta.multipla) {
      aoResponder([id]);
      return;
    }
    setSelecionadas((atual) => (atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id]));
  };

  useEffect(() => {
    if (!ativo || respondida) return;
    const aoTeclar = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.tagName === "INPUT" || alvo.tagName === "TEXTAREA" || alvo.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const idx = LETRAS.indexOf(e.key.toUpperCase());
      if (idx >= 0 && idx < pergunta.opcoes.length) {
        e.preventDefault();
        alternar(pergunta.opcoes[idx].id);
      }
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  });

  return (
    <div className={["tb-pergunta", respondida ? "tb-pergunta--respondida" : ""].filter(Boolean).join(" ")}>
      <div className="tb-pergunta__titulo">{pergunta.titulo}</div>
      {pergunta.detalhe && <div className="tb-pergunta__detalhe">{pergunta.detalhe}</div>}
      <div className="tb-pergunta__lista">
        {pergunta.opcoes.map((op, i) => {
          const marcada = respondida ? pergunta.respostas!.includes(op.id) : selecionadas.includes(op.id);
          return (
            <button
              key={op.id}
              type="button"
              disabled={respondida}
              onClick={() => alternar(op.id)}
              className={["tb-pergunta__opcao", marcada ? "tb-pergunta__opcao--marcada" : ""].filter(Boolean).join(" ")}
            >
              <span className="tb-pergunta__letra">
                {marcada ? <Check size={13} strokeWidth={2.5} /> : LETRAS[i] ?? String(i + 1)}
              </span>
              <span className="tb-pergunta__textos">
                <span className="tb-pergunta__rotulo">{op.rotulo}</span>
                {op.detalhe && <span className="tb-pergunta__op-detalhe">{op.detalhe}</span>}
              </span>
            </button>
          );
        })}
      </div>
      {pergunta.multipla && !respondida && (
        <div className="tb-pergunta__rodape">
          <Botao
            variante="primario"
            tamanho="md"
            disabled={selecionadas.length === 0}
            onClick={() => aoResponder(selecionadas)}
          >
            Concluído
          </Botao>
        </div>
      )}
    </div>
  );
}
