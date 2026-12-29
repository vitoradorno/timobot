import { type RefObject, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLoja } from "./loja";
import { base } from "./rota";

/*
 * Foto recente da tela de cada bot. Há um relógio por bot, não um por cartão: a conversa, o painel e a página
 * do bot mostram a mesma foto, e um cartão que troca de lugar na conversa não volta a ficar em branco.
 */

const ESPERA_AO_VIVO_MS = 1500;
const ESPERA_MS = 4000;
/** Depois disso a foto guardada já não é "agora": quem voltar a olhar espera uma nova. */
const VALIDADE_MS = 15_000;

interface Canal {
  url: string | null;
  /** identifica a foto guardada: se a página não mudou, o servidor só avisa, sem mandar tudo de novo */
  marca: string | null;
  em: number;
  ouvintes: Set<() => void>;
  aoVivo: number;
  timer: number | null;
  buscando: boolean;
}

const canais = new Map<string, Canal>();

function canalDe(botId: string): Canal {
  let canal = canais.get(botId);
  if (!canal) {
    canal = { url: null, marca: null, em: 0, ouvintes: new Set(), aoVivo: 0, timer: null, buscando: false };
    canais.set(botId, canal);
  }
  return canal;
}

function trocarFoto(canal: Canal, url: string | null, marca: string | null): void {
  if (canal.url) URL.revokeObjectURL(canal.url);
  canal.url = url;
  canal.marca = marca;
  canal.em = Date.now();
  for (const avisar of canal.ouvintes) avisar();
}

async function buscar(botId: string): Promise<void> {
  const canal = canalDe(botId);
  if (canal.timer !== null) window.clearTimeout(canal.timer);
  canal.timer = null;
  if (canal.buscando) return;
  if (!document.hidden) {
    canal.buscando = true;
    try {
      const res = await fetch(`${base()}/api/bots/${encodeURIComponent(botId)}/computador/foto`, {
        cache: "no-store",
        headers: canal.marca ? { "If-None-Match": canal.marca } : undefined,
      });
      if (res.status === 304) canal.em = Date.now();
      if (res.status === 200) {
        const url = URL.createObjectURL(await res.blob());
        // Só troca depois de pronta para desenhar, senão a miniatura pisca a cada foto.
        const imagem = new Image();
        imagem.src = url;
        await imagem.decode();
        trocarFoto(canal, url, res.headers.get("etag"));
      }
    } catch {
      // Falha passageira: fica a foto anterior.
    }
    canal.buscando = false;
  }
  if (canal.ouvintes.size === 0) return;
  canal.timer = window.setTimeout(() => void buscar(botId), canal.aoVivo > 0 ? ESPERA_AO_VIVO_MS : ESPERA_MS);
}

function assinar(botId: string, avisar: () => void, aoVivo: boolean): () => void {
  const canal = canalDe(botId);
  if (canal.ouvintes.size === 0 && canal.url && Date.now() - canal.em > VALIDADE_MS) trocarFoto(canal, null, null);
  canal.ouvintes.add(avisar);
  if (aoVivo) canal.aoVivo += 1;
  void buscar(botId);
  return () => {
    canal.ouvintes.delete(avisar);
    if (aoVivo) canal.aoVivo -= 1;
    if (canal.ouvintes.size > 0 || canal.timer === null) return;
    window.clearTimeout(canal.timer);
    canal.timer = null;
  };
}

/**
 * `aoVivo`: busca mais vezes, para quem acompanha o bot trabalhar.
 * `sinal`: quando muda (a página trocou, por exemplo), a foto nova vem na hora em vez de esperar a vez.
 */
export function useMiniatura(botId: string, ligada: boolean, opcoes: { aoVivo?: boolean; sinal?: string } = {}): string | null {
  const modoExemplo = useLoja((s) => s.modoExemplo);
  const { aoVivo = false, sinal = "" } = opcoes;
  const buscarFotos = ligada && !modoExemplo;

  const assinarCanal = useCallback(
    (avisar: () => void) => (buscarFotos ? assinar(botId, avisar, aoVivo) : () => {}),
    [aoVivo, botId, buscarFotos],
  );

  useEffect(() => {
    if (buscarFotos && sinal) void buscar(botId);
  }, [botId, buscarFotos, sinal]);

  const url = useSyncExternalStore(assinarCanal, () => canais.get(botId)?.url ?? null);
  if (modoExemplo) return ligada ? "/exemplo/vitrine.jpg" : null;
  return url;
}

/** O elemento está aparecendo na tela? Fora dela não vale a pena buscar foto. */
export function useNaTela<T extends HTMLElement>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [naTela, setNaTela] = useState(true);
  useEffect(() => {
    if (!ref.current) return;
    const observador = new IntersectionObserver(([entrada]) => setNaTela(entrada.isIntersecting), { threshold: 0.05 });
    observador.observe(ref.current);
    return () => observador.disconnect();
  }, []);
  return [ref, naTela];
}
