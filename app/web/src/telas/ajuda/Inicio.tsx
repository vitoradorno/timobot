import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useState } from "react";
import { ChevronRight, Search, X } from "lucide-react";
import { AvatarBot } from "@/componentes/AvatarBot";
import { appAberto, perguntarAoTimo } from "./acoes";
import { type Achado, type Artigo, buscar, GRUPOS_DA_AJUDA } from "./manual";
import { abrirAjuda } from "./rota";

/** A AGPL pede que quem usa pela rede ache o código. Quem publica uma versão mudada troca este endereço pelo dela. */
const CODIGO_FONTE = "https://github.com/vitoradorno/timobot";

interface Props {
  artigos: Artigo[];
  consulta: string;
  aoMudarConsulta: (texto: string) => void;
  campo: RefObject<HTMLInputElement | null>;
}

function Marcado({ trecho, marcas }: Pick<Achado, "trecho" | "marcas">) {
  const pedacos: ReactNode[] = [];
  let feito = 0;
  marcas.forEach(([de, ate]) => {
    pedacos.push(trecho.slice(feito, de), <mark key={de}>{trecho.slice(de, ate)}</mark>);
    feito = ate;
  });
  pedacos.push(trecho.slice(feito));
  return <>{pedacos}</>;
}

export function Inicio({ artigos, consulta, aoMudarConsulta, campo }: Props) {
  const [escolhido, setEscolhido] = useState(0);
  const procurando = consulta.trim().length > 0;
  const achados = procurando ? buscar(artigos, consulta) : [];
  const nada = procurando && achados.length === 0;
  const atual = Math.min(escolhido, achados.length - 1);

  // Aqui e não na janela: quando ela abre, os artigos podem não ter chegado.
  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) campo.current?.focus({ preventScroll: true });
  }, [campo]);
  useEffect(() => setEscolhido(0), [consulta]);
  useEffect(() => {
    document.getElementById(`tb-achado-${atual}`)?.scrollIntoView({ block: "nearest" });
  }, [atual]);

  const abrir = (a: Achado) => abrirAjuda(a.artigo.slug, a.secao?.id ?? null);

  const teclas = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!achados.length) return;
      e.preventDefault();
      setEscolhido((atual + (e.key === "ArrowDown" ? 1 : -1) + achados.length) % achados.length);
    } else if (e.key === "Enter" && achados[atual]) {
      e.preventDefault();
      abrir(achados[atual]);
    }
  };

  return (
    <div className="tb-ajuda__inicio">
      <header className="tb-ajuda__abre">
        <AvatarBot forma="bolinha" cor="preto" tamanho={64} humor={nada ? "triste" : procurando ? "atento" : "descanso"} fundoRecorte="var(--fundo)" />
        <h1>Como posso ajudar?</h1>
        <div className="tb-ajuda__busca">
          <Search size={17} aria-hidden />
          <input
            ref={campo}
            value={consulta}
            onChange={(e) => aoMudarConsulta(e.target.value)}
            onKeyDown={teclas}
            placeholder="Procurar na ajuda"
            aria-label="Procurar na ajuda"
            role="combobox"
            aria-expanded={achados.length > 0}
            aria-controls="tb-ajuda-achados"
            aria-activedescendant={achados.length ? `tb-achado-${atual}` : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          {consulta && (
            <button
              type="button"
              aria-label="Limpar a procura"
              onClick={() => {
                aoMudarConsulta("");
                campo.current?.focus();
              }}
            >
              <X size={15} />
            </button>
          )}
        </div>
        <p className="sr-only" aria-live="polite">
          {procurando ? `${achados.length} resultados` : ""}
        </p>
      </header>

      {nada ? (
        <div className="tb-ajuda__nada">
          <p>
            Nada encontrado para <strong>{consulta.trim()}</strong>.
          </p>
          <p>{appAberto() ? "Tente outra palavra ou pergunte ao Timo." : "Tente outra palavra."}</p>
          {appAberto() && (
            <button type="button" className="tb-ajuda__botao" onClick={() => void perguntarAoTimo(consulta.trim())}>
              Perguntar ao Timo
            </button>
          )}
        </div>
      ) : procurando ? (
        <ul className="tb-ajuda__achados" id="tb-ajuda-achados" role="listbox" aria-label="Resultados">
          {achados.map((a, i) => (
            <li
              key={a.artigo.slug}
              id={`tb-achado-${i}`}
              role="option"
              aria-selected={i === atual}
              onPointerMove={() => setEscolhido(i)}
              onClick={() => abrir(a)}
            >
              <strong>{a.artigo.titulo}</strong>
              <span className="tb-ajuda__onde">{a.secao ? a.secao.texto : a.artigo.grupo}</span>
              <p>
                <Marcado trecho={a.trecho} marcas={a.marcas} />
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <div className="tb-ajuda__grupos">
          {GRUPOS_DA_AJUDA.map((grupo) => {
            const doGrupo = artigos.filter((a) => a.grupo === grupo);
            if (!doGrupo.length) return null;
            const { forma, cor } = doGrupo[0].personagem;
            return (
              <section key={grupo} aria-label={grupo}>
                <header>
                  <AvatarBot forma={forma} cor={cor} tamanho={36} reage={false} fundoRecorte="var(--fundo)" />
                  <h2>{grupo}</h2>
                </header>
                <ul>
                  {doGrupo.map((a) => (
                    <li key={a.slug}>
                      <a
                        href={`/ajuda/${a.slug}`}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                          e.preventDefault();
                          abrirAjuda(a.slug);
                        }}
                      >
                        <span>
                          <strong>{a.titulo}</strong>
                          <small>{a.resumo}</small>
                        </span>
                        <ChevronRight size={16} aria-hidden />
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      <p className="tb-ajuda__licenca">
        O Timobot é software livre, com a licença AGPL-3.0.{" "}
        <a href={CODIGO_FONTE} target="_blank" rel="noopener noreferrer">
          Ver o código-fonte
        </a>
      </p>
    </div>
  );
}
