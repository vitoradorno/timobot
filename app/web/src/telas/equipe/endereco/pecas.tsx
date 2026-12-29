import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import type { Humor } from "@/avatar/boneco";
import { AvatarBot } from "@/componentes/AvatarBot";
import { useLoja } from "@/estado/loja";
import { copiar } from "@/estado/copiar";

interface PropsSituacao {
  titulo: string;
  texto?: ReactNode;
  /** o domínio de que se está falando */
  sobre?: string | null;
  humor: Humor;
  tom?: "neutro" | "verde" | "ambar" | "vermelho";
  acao?: ReactNode;
}

/** A cabeça do cartão: o bot da casa reagindo ao que está acontecendo, e a frase. */
export function Situacao({ titulo, texto, sobre, humor, tom = "neutro", acao }: PropsSituacao) {
  const bot = useLoja((s) => s.bots.find((b) => b.principal) ?? s.bots[0]);
  return (
    <div className="tb-end__cabeca">
      <span className="tb-end__bot" aria-hidden="true">
        <AvatarBot forma={bot?.forma ?? "nuvem"} cor={bot?.cor ?? "azul"} tamanho={44} humor={humor} fundoRecorte="var(--fundo-elevado)" />
      </span>
      <div className="tb-end__textos" aria-live="polite">
        <strong className="tb-end__titulo">
          <i className={`tb-end__ponto tb-end__ponto--${tom}`} aria-hidden="true" />
          {titulo}
        </strong>
        {/* A frase do servidor às vezes já diz o domínio: não repete. */}
        {sobre && !(typeof texto === "string" && texto.includes(sobre)) && <span className="tb-end__sobre">{sobre}</span>}
        {texto && <span className="tb-end__texto">{texto}</span>}
      </div>
      {acao && <div className="tb-end__acao">{acao}</div>}
    </div>
  );
}

/** O que se copia, inteiro à vista: comando, valor de DNS ou endereço (com `abre`, vira link). */
export function Comando({ texto, abre = false }: { texto: string; abre?: boolean }) {
  const [copiado, setCopiado] = useState<boolean | null>(null);
  const relogio = useRef(0);
  useEffect(() => () => window.clearTimeout(relogio.current), []);
  return (
    <span className="tb-end__comando">
      <code>
        {abre ? (
          <a href={texto} target="_blank" rel="noreferrer">
            {texto}
          </a>
        ) : /^[0-9a-f:]{16,}$/i.test(texto) ? (
          // IPv6 quebra nos dois-pontos, e não no meio de um grupo.
          texto.split(/(?<=:)/).map((grupo, i) => (
            <Fragment key={i}>
              {grupo}
              <wbr />
            </Fragment>
          ))
        ) : (
          texto
        )}
      </code>
      <button
        type="button"
        aria-label={`Copiar: ${texto}`}
        onClick={async () => {
          setCopiado(await copiar(texto));
          window.clearTimeout(relogio.current);
          relogio.current = window.setTimeout(() => setCopiado(null), 2600);
        }}
      >
        {copiado ? <Check size={15} strokeWidth={2.2} /> : <Copy size={15} strokeWidth={1.8} />}
      </button>
      <span className="tb-end__so-leitor" aria-live="polite">
        {copiado === true ? "Copiado" : copiado === false ? "Não copiou. Selecione o texto." : ""}
      </span>
    </span>
  );
}
