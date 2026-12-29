import { type RefObject, useEffect, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { AvatarBot } from "@/componentes/AvatarBot";
import { appAberto, perguntarAoTimo } from "./acoes";
import { Conteudo } from "./Conteudo";
import type { Artigo } from "./manual";
import { abrirAjuda } from "./rota";

const chave = (slug: string) => `timobot.ajuda.util.${slug}`;

/** A resposta fica só neste aparelho: nada é enviado. */
function lembrar(slug: string, resposta?: "sim" | "nao"): "sim" | "nao" | null {
  try {
    if (resposta) localStorage.setItem(chave(slug), resposta);
    const guardada = localStorage.getItem(chave(slug));
    return guardada === "sim" || guardada === "nao" ? guardada : null;
  } catch {
    return resposta ?? null;
  }
}

function AjudouOuNao({ artigo }: { artigo: Artigo }) {
  const [resposta, setResposta] = useState(() => lembrar(artigo.slug));
  return (
    <div className="tb-ajuda__ajudou" aria-live="polite">
      {resposta === null ? (
        <>
          <p>Isto ajudou?</p>
          <div>
            <button type="button" className="tb-ajuda__botao" onClick={() => setResposta(lembrar(artigo.slug, "sim"))}>
              Sim
            </button>
            <button type="button" className="tb-ajuda__botao" onClick={() => setResposta(lembrar(artigo.slug, "nao"))}>
              Não
            </button>
          </div>
        </>
      ) : resposta === "sim" ? (
        <p>Que bom. A resposta fica só neste aparelho.</p>
      ) : (
        <>
          <p>{appAberto() ? "Pergunte ao Timo o que faltou." : "A resposta fica só neste aparelho."}</p>
          {appAberto() && (
            <button type="button" className="tb-ajuda__botao" onClick={() => void perguntarAoTimo(`sobre "${artigo.titulo}", `)}>
              Perguntar ao Timo
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** A seção que está sendo lida: a última cujo título já passou do alto. */
function useSecaoNaTela(rolagem: RefObject<HTMLDivElement | null>, artigo: Artigo) {
  const [atual, setAtual] = useState(artigo.secoes[0]?.id ?? "");
  useEffect(() => {
    const caixa = rolagem.current;
    if (!caixa) return;
    const olhar = () => {
      const alto = caixa.getBoundingClientRect().top + 96;
      const noFim = caixa.scrollTop + caixa.clientHeight >= caixa.scrollHeight - 2;
      const passadas = artigo.secoes.filter((s) => {
        const titulo = document.getElementById(s.id);
        return titulo && (noFim ? titulo.getBoundingClientRect().top < window.innerHeight : titulo.getBoundingClientRect().top <= alto);
      });
      setAtual((passadas[passadas.length - 1] ?? artigo.secoes[0])?.id ?? "");
    };
    olhar();
    caixa.addEventListener("scroll", olhar, { passive: true });
    return () => caixa.removeEventListener("scroll", olhar);
  }, [rolagem, artigo]);
  return atual;
}

interface Props {
  artigo: Artigo;
  anterior?: Artigo;
  proximo?: Artigo;
  rolagem: RefObject<HTMLDivElement | null>;
}

export function TelaDoArtigo({ artigo, anterior, proximo, rolagem }: Props) {
  const lendo = useSecaoNaTela(rolagem, artigo);
  const secoes = artigo.secoes.filter((s) => s.nivel === 2);
  const { forma, cor } = artigo.personagem;

  const indice = (
    <ul>
      {secoes.map((s) => (
        <li key={s.id}>
          <a
            href={`/ajuda/${artigo.slug}#${s.id}`}
            aria-current={lendo === s.id ? "location" : undefined}
            onClick={(e) => {
              e.preventDefault();
              abrirAjuda(artigo.slug, s.id);
              document.getElementById(s.id)?.scrollIntoView({ block: "start" });
              e.currentTarget.closest("details")?.removeAttribute("open");
            }}
          >
            {s.texto}
          </a>
        </li>
      ))}
    </ul>
  );

  const vizinho = (a: Artigo, lado: "anterior" | "proximo") => (
    <button type="button" className={`tb-ajuda__vizinho tb-ajuda__vizinho--${lado}`} onClick={() => abrirAjuda(a.slug)}>
      <small>
        {lado === "anterior" && <ArrowLeft size={13} />}
        {lado === "anterior" ? "Anterior" : "Próximo"}
        {lado === "proximo" && <ArrowRight size={13} />}
      </small>
      <span>{a.titulo}</span>
    </button>
  );

  return (
    <div className="tb-ajuda__artigo">
      <article>
        <header className="tb-ajuda__titulo">
          <AvatarBot forma={forma} cor={cor} tamanho={48} fundoRecorte="var(--fundo)" />
          <p className="tb-ajuda__grupo">{artigo.grupo}</p>
          <h1 tabIndex={-1}>{artigo.titulo}</h1>
          <p className="tb-ajuda__resumo">{artigo.resumo}</p>
        </header>
        {secoes.length > 1 && (
          <details className="tb-ajuda__nesta">
            <summary>Nesta página</summary>
            {indice}
          </details>
        )}
        <Conteudo corpo={artigo.corpo} secoes={artigo.secoes} />
        <footer>
          <AjudouOuNao key={artigo.slug} artigo={artigo} />
          <nav aria-label="Outros artigos">
            {anterior ? vizinho(anterior, "anterior") : <span />}
            {proximo ? vizinho(proximo, "proximo") : <span />}
          </nav>
        </footer>
      </article>
      {secoes.length > 1 && (
        <nav className="tb-ajuda__indice" aria-label="Nesta página">
          <p>Nesta página</p>
          {indice}
        </nav>
      )}
    </div>
  );
}
