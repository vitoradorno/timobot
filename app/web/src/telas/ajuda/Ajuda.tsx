import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { ArrowLeft, Search, X } from "lucide-react";
import { AvatarBot } from "@/componentes/AvatarBot";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { TelaDoArtigo } from "./Artigo";
import { useArtigos } from "./artigos";
import { Inicio } from "./Inicio";
import { useLeitor } from "./leitor";
import { podeLer } from "./manual";
import { abrirAjuda, fecharAjuda, useAjuda } from "./rota";
import "./Ajuda.css";

function Aviso({ titulo, texto, botao, aoClicar }: { titulo: string; texto: string; botao: string; aoClicar: () => void }) {
  return (
    <div className="tb-ajuda__estado">
      <AvatarBot forma="bolinha" cor="preto" tamanho={56} humor="triste" fundoRecorte="var(--fundo)" />
      <h1>{titulo}</h1>
      <p>{texto}</p>
      <button type="button" className="tb-ajuda__botao" onClick={aoClicar}>
        {botao}
      </button>
    </div>
  );
}

const Esqueleto = () => (
  <div className="tb-ajuda__esqueleto" role="status" aria-label="Abrindo a ajuda">
    {[34, 56, 100, 82, 91, 74, 88].map((largura, i) => (
      <span key={i} style={{ width: `${largura}%` }} />
    ))}
  </div>
);

export default function Ajuda() {
  const { artigo: slug, secao } = useAjuda();
  const { artigos, erro, tentarDeNovo } = useArtigos();
  const leitor = useLeitor();
  const [consulta, setConsulta] = useState("");
  const campo = useRef<HTMLInputElement>(null);
  const rolagem = useRef<HTMLDivElement>(null);

  const visiveis = artigos?.filter((a) => podeLer(a, leitor)) ?? [];
  const posicao = visiveis.findIndex((a) => a.slug === slug);
  const artigo = posicao >= 0 ? visiveis[posicao] : null;
  const restrito = !artigo && slug ? artigos?.find((a) => a.slug === slug) : undefined;

  // A ordem importa: o título de antes é guardado antes de a ajuda escrever o dela.
  useEffect(() => {
    const antes = document.title;
    return () => {
      document.title = antes;
    };
  }, []);
  const titulo = artigo ? `${artigo.titulo} · Ajuda do Timobot` : "Ajuda do Timobot";
  useEffect(() => {
    document.title = titulo;
  }, [titulo]);

  // Cada artigo começa do alto, ou na seção pedida.
  const pronto = Boolean(artigo);
  useEffect(() => {
    const alvo = secao ? document.getElementById(secao) : null;
    if (alvo) alvo.scrollIntoView({ block: "start" });
    else rolagem.current?.scrollTo({ top: 0 });
  }, [slug, pronto]); // eslint-disable-line react-hooks/exhaustive-deps

  const procurar = () => {
    abrirAjuda();
    requestAnimationFrame(() => campo.current?.focus());
  };

  const teclas = (e: KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    // Os atalhos do app não agem por baixo da ajuda. O "?" passa, porque abre a lista deles.
    if (e.key !== "?") e.stopPropagation();
    if (mod && e.key.toLowerCase() === "k") {
      e.preventDefault();
      procurar();
    }
  };

  return (
    <Dialog.Root open onOpenChange={(aberto) => !aberto && void fecharAjuda()}>
      <Dialog.Portal>
        <Dialog.Overlay className="tb-ajuda__fundo" />
        <Dialog.Content
          className="tb-ajuda"
          onKeyDown={teclas}
          onOpenAutoFocus={(e) => {
            // O foco vai para a janela; no computador, a tela do começo o leva para a procura.
            e.preventDefault();
            const caixa = e.currentTarget as HTMLElement;
            if (!caixa.contains(document.activeElement)) caixa.focus();
          }}
          onEscapeKeyDown={(e) => {
            // O primeiro Esc apaga a procura; o segundo fecha.
            if (!slug && consulta) {
              e.preventDefault();
              setConsulta("");
            }
          }}
          tabIndex={-1}
        >
          <div className="tb-ajuda__barra">
            {slug && (
              <button type="button" className="tb-ajuda__voltar" onClick={() => abrirAjuda()}>
                <ArrowLeft size={15} />
                Todos os artigos
              </button>
            )}
            <Dialog.Title className={slug ? "sr-only" : "tb-ajuda__nome"}>Ajuda</Dialog.Title>
            <Dialog.Description className="sr-only">Como usar o Timobot.</Dialog.Description>
            <div className="tb-ajuda__barra-fim">
              {slug && (
                <BotaoIcone rotulo="Procurar na ajuda" tamanho={36} onClick={procurar}>
                  <Search size={17} />
                </BotaoIcone>
              )}
              <Dialog.Close asChild>
                <BotaoIcone rotulo="Fechar a ajuda" tamanho={36}>
                  <X size={17} />
                </BotaoIcone>
              </Dialog.Close>
            </div>
          </div>
          <div className="tb-ajuda__rolagem" ref={rolagem}>
            {erro ? (
              <Aviso
                titulo="A ajuda não abriu"
                texto="Confira a conexão com o Timobot e tente de novo."
                botao="Tentar de novo"
                aoClicar={tentarDeNovo}
              />
            ) : !artigos ? (
              <Esqueleto />
            ) : artigo ? (
              <TelaDoArtigo
                key={artigo.slug}
                artigo={artigo}
                anterior={visiveis[posicao - 1]}
                proximo={visiveis[posicao + 1]}
                rolagem={rolagem}
              />
            ) : slug ? (
              <Aviso
                titulo={restrito ? "Este artigo é restrito" : "Este artigo não existe"}
                texto={
                  !restrito
                    ? "O endereço pode ter mudado. Procure pelo assunto."
                    : !leitor.logado
                      ? "Entre na sua conta para ler."
                      : restrito.papel === "instalacao"
                        ? "Ele é para quem cuida da instalação. Peça a essa pessoa."
                        : "Ele é para quem administra o espaço. Peça a essa pessoa."
                }
                botao="Ver todos os artigos"
                aoClicar={() => abrirAjuda()}
              />
            ) : (
              <Inicio artigos={visiveis} consulta={consulta} aoMudarConsulta={setConsulta} campo={campo} />
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
