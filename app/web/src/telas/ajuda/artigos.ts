import { useEffect, useState } from "react";
import { type Artigo, lerArtigo, ordenar } from "./manual";

/** Cada artigo é um arquivo separado na compilação, e nenhum entra no app antes de a ajuda abrir. */
const FONTES = import.meta.glob<string>("../../../../../docs/4-manual/*.md", { query: "?raw", import: "default" });

/** Fotos por nome: `fotos/<nome>-claro.webp` e `fotos/<nome>-escuro.webp`. Só o endereço vem junto. */
const FOTOS = import.meta.glob<string>("../../../../../docs/4-manual/fotos/*.{webp,png}", { eager: true, query: "?url", import: "default" });

export function fotoDoManual(nome: string): { claro?: string; escuro?: string } {
  const achar = (tema: string) => Object.entries(FOTOS).find(([c]) => new RegExp(`/${nome}-${tema}\\.(webp|png)$`).test(c))?.[1];
  return { claro: achar("claro"), escuro: achar("escuro") };
}

let prontos: Promise<Artigo[]> | null = null;

function carregar(): Promise<Artigo[]> {
  prontos ??= Promise.all(
    Object.entries(FONTES).map(async ([caminho, ler]) => {
      const fonte = await ler();
      try {
        return lerArtigo(caminho, fonte);
      } catch (erro) {
        // O teste reprova o cabeçalho torto; aqui o artigo só fica de fora, sem derrubar a ajuda.
        console.error(erro);
        return null;
      }
    }),
  ).then((lidos) => ordenar(lidos.filter((a): a is Artigo => a !== null)));
  return prontos;
}

export function useArtigos() {
  const [artigos, setArtigos] = useState<Artigo[] | null>(null);
  const [erro, setErro] = useState(false);
  const [vez, setVez] = useState(0);
  useEffect(() => {
    let vivo = true;
    setErro(false);
    carregar().then(
      (lista) => vivo && setArtigos(lista),
      () => {
        prontos = null;
        if (vivo) setErro(true);
      },
    );
    return () => {
      vivo = false;
    };
  }, [vez]);
  return { artigos, erro, tentarDeNovo: () => setVez((v) => v + 1) };
}
