import { useEffect, useRef, useState } from "react";
import { chaveOrigem, useDocumentos } from "@/estado/documento";
import { MiniaturaDeDocumento } from "./MiniaturaDeDocumento";
import "./PreviaDoArquivo.css";

const LARGURA_MAXIMA = 320;
/** Respiro dos dois lados da miniatura dentro do quadro (--esp-4). */
const RESPIRO = 16;

/**
 * A primeira página do arquivo para o cartão da conversa e a biblioteca.
 * O quadro já nasce no tamanho final, então nada pula enquanto a prévia chega.
 */
export function PreviaDoArquivo({ item }: { item: { id: string } }) {
  const entrada = useDocumentos((s) => s.entradas[chaveOrigem({ item: item.id })]);
  const carregar = useDocumentos((s) => s.carregar);
  const quadro = useRef<HTMLSpanElement>(null);
  const [largura, setLargura] = useState(0);

  useEffect(() => {
    void carregar({ item: item.id });
  }, [item.id, carregar]);

  useEffect(() => {
    const alvo = quadro.current;
    if (!alvo) return;
    const medir = () => setLargura(Math.max(0, Math.min(LARGURA_MAXIMA, alvo.clientWidth - RESPIRO * 2)));
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(alvo);
    return () => observador.disconnect();
  }, []);

  const pronta = entrada?.estado === "pronto" ? entrada.previa : undefined;

  return (
    <span ref={quadro} className="tb-previa-arquivo" aria-hidden="true">
      {largura > 0 &&
        (pronta || entrada?.estado === "erro" ? (
          <MiniaturaDeDocumento previa={pronta ?? { tipo: "sem_previa", motivo: "" }} largura={largura} />
        ) : (
          <span className="tb-previa-arquivo__esqueleto" style={{ width: largura, height: Math.round(largura * 0.62) }} />
        ))}
    </span>
  );
}
