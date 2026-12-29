import type { CSSProperties } from "react";
import type { PessoaResumo } from "@comum/contas";
import { hexDaCor } from "@/avatar/formas";
import { iniciaisDoNome } from "@/estado/util";
import "./AvatarPessoa.css";

interface PropsPessoa {
  pessoa: Pick<PessoaResumo, "nome" | "cor" | "foto">;
  tamanho?: number;
  className?: string;
}

const estilo = (cor: string, tamanho: number) =>
  ({ "--tam": `${tamanho}px`, "--cor": cor.startsWith("#") ? cor : hexDaCor(cor) }) as CSSProperties;

/** Pessoa é redonda com iniciais, ou com a foto. Bot é personagem: um nunca se passa pelo outro. */
export function AvatarPessoa({ pessoa, tamanho = 36, className = "" }: PropsPessoa) {
  return (
    <span className={`tb-pessoa ${className}`} style={estilo(pessoa.cor, tamanho)} aria-hidden="true">
      {pessoa.foto ? <img src={pessoa.foto} alt="" draggable={false} /> : iniciaisDoNome(pessoa.nome)}
    </span>
  );
}

/** Espaço é um quadradinho com a inicial. */
export function SeloDoEspaco({ nome, cor, tamanho = 24 }: { nome: string; cor: string; tamanho?: number }) {
  return (
    <span className="tb-pessoa tb-pessoa--espaco" style={estilo(cor, tamanho)} aria-hidden="true">
      {nome.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}
