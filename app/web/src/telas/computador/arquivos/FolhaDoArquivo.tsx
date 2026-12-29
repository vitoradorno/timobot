import { extensao } from "./regras";
import "./FolhaDoArquivo.css";

/** Folha de papel com a extensão escrita: diz o tipo sem precisar de cor nem de marca de programa. */
export function FolhaDoArquivo({ nome, tamanho = 28 }: { nome: string; tamanho?: number }) {
  const fim = extensao(nome).slice(0, 4).toUpperCase();
  return (
    <svg className="tb-folha" width={tamanho} height={tamanho} viewBox="0 0 28 28" aria-hidden="true">
      <path className="tb-folha__papel" d="M7.5 2.5h8.9l6.1 6.1v14.4a2.5 2.5 0 0 1-2.5 2.5H7.5A2.5 2.5 0 0 1 5 23V5a2.5 2.5 0 0 1 2.5-2.5Z" />
      <path className="tb-folha__dobra" d="M16.4 2.5v3.9a2.2 2.2 0 0 0 2.2 2.2h3.9" />
      {fim ? (
        <text x="13.75" y="19.6" textAnchor="middle" className="tb-folha__tipo" style={{ fontSize: fim.length > 3 ? 6 : 6.8 }}>
          {fim}
        </text>
      ) : (
        <path className="tb-folha__linhas" d="M9 14.5h9.5M9 18h6.5" />
      )}
    </svg>
  );
}

export function PastaDoArquivo({ tamanho = 28 }: { tamanho?: number }) {
  return (
    <svg className="tb-folha" width={tamanho} height={tamanho} viewBox="0 0 28 28" aria-hidden="true">
      <path className="tb-folha__pasta-fundo" d="M3 8a2.5 2.5 0 0 1 2.5-2.5h5c.7 0 1.3.3 1.8.7l1.5 1.5c.3.3.7.5 1.1.5h7.6A2.5 2.5 0 0 1 25 10.7V20a2.5 2.5 0 0 1-2.5 2.5h-17A2.5 2.5 0 0 1 3 20Z" />
      <path className="tb-folha__pasta-frente" d="M3 13a2 2 0 0 1 2-2h18a2 2 0 0 1 2 2v7a2.5 2.5 0 0 1-2.5 2.5h-17A2.5 2.5 0 0 1 3 20Z" />
    </svg>
  );
}
