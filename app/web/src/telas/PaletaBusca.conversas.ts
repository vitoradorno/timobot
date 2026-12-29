import { useCallback, useEffect, useRef, useState } from "react";
import type { AchadoNaBusca } from "@comum/paravoce";
import { api } from "@/estado/api";
import { useLoja } from "@/estado/loja";
import { procurarNoExemplo } from "./PaletaBusca.exemplo";

const POR_PAGINA = 30;
const ESPERA_MS = 160;
/** Uma letra só, por começo de palavra, traz quase tudo. */
export const MINIMO_DE_LETRAS = 2;

export interface Achados {
  achados: AchadoNaBusca[];
  estado: "parado" | "procurando" | "pronto" | "erro";
  temMais: boolean;
  buscandoMais: boolean;
  mais: () => void;
  repetir: () => void;
}

async function pedirPagina(q: string, conversaId: string | null, antes?: string): Promise<AchadoNaBusca[]> {
  if (useLoja.getState().modoExemplo) return procurarNoExemplo(q, conversaId, antes, POR_PAGINA);
  return api.buscarNasConversas(q, conversaId ?? undefined, antes);
}

/** Procura nas conversas enquanto se digita. Resposta atrasada de uma busca antiga é jogada fora. */
export function useAchados(busca: string, conversaId: string | null, aberto: boolean): Achados {
  const q = busca.trim();
  const vale = aberto && q.length >= MINIMO_DE_LETRAS;
  const [achados, setAchados] = useState<AchadoNaBusca[]>([]);
  const [estado, setEstado] = useState<Achados["estado"]>("parado");
  const [temMais, setTemMais] = useState(false);
  const [buscandoMais, setBuscandoMais] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const vez = useRef(0);

  useEffect(() => {
    const minha = ++vez.current;
    setBuscandoMais(false);
    if (!vale) {
      setAchados([]);
      setTemMais(false);
      setEstado("parado");
      return;
    }
    setEstado("procurando");
    const relogio = window.setTimeout(() => {
      pedirPagina(q, conversaId).then(
        (pagina) => {
          if (minha !== vez.current) return;
          setAchados(pagina);
          setTemMais(pagina.length === POR_PAGINA);
          setEstado("pronto");
        },
        () => {
          if (minha !== vez.current) return;
          setAchados([]);
          setTemMais(false);
          setEstado("erro");
        },
      );
    }, ESPERA_MS);
    return () => window.clearTimeout(relogio);
  }, [q, vale, conversaId, tentativa]);

  const mais = useCallback(() => {
    const ultimo = achados.at(-1);
    if (!ultimo || buscandoMais) return;
    const minha = vez.current;
    setBuscandoMais(true);
    pedirPagina(q, conversaId, ultimo.mensagemId).then(
      (pagina) => {
        if (minha !== vez.current) return;
        setAchados((s) => [...s, ...pagina]);
        setTemMais(pagina.length === POR_PAGINA);
        setBuscandoMais(false);
      },
      () => {
        if (minha !== vez.current) return;
        setBuscandoMais(false);
        useLoja.getState().notificar("Não deu para trazer mais", "Confira a conexão e tente de novo.");
      },
    );
  }, [achados, buscandoMais, q, conversaId]);

  return { achados, estado, temMais, buscandoMais, mais, repetir: () => setTentativa((t) => t + 1) };
}
