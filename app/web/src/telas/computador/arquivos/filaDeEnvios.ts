import { create } from "zustand";
import { apiComputador } from "../api";

export interface Envio {
  id: number;
  botId: string;
  pasta: string;
  nome: string;
  tamanho: number;
  andamento: number;
  estado: "esperando" | "enviando" | "pronto" | "erro";
  erro: string | null;
}

interface LojaDeEnvios {
  envios: Envio[];
  enviar: (botId: string, pasta: string, arquivos: File[]) => void;
  tentarDeNovo: (id: number) => void;
  tirar: (id: number) => void;
}

/** Quanto o "pronto" fica à vista antes de sair sozinho. */
const PRONTO_POR_MS = 2500;

const arquivos = new Map<number, { arquivo: File; parar: AbortController }>();
let proximo = 1;
let andando = false;

/** Fila de arquivos subindo. Mora fora da tela: trocar de aba não interrompe o envio. */
export const useEnvios = create<LojaDeEnvios>((set, get) => {
  const mudar = (id: number, dados: Partial<Envio>) =>
    set((s) => ({ envios: s.envios.map((e) => (e.id === id ? { ...e, ...dados } : e)) }));

  const andar = async () => {
    if (andando) return;
    andando = true;
    for (let vez = proximaVez(); vez; vez = proximaVez()) {
      const { id, botId, pasta } = vez;
      const guardado = arquivos.get(id);
      if (!guardado) {
        get().tirar(id);
        continue;
      }
      mudar(id, { estado: "enviando", andamento: 0, erro: null });
      try {
        await apiComputador().enviar(botId, pasta, guardado.arquivo, (andamento) => mudar(id, { andamento }), guardado.parar.signal);
        mudar(id, { estado: "pronto", andamento: 1 });
        window.setTimeout(() => get().tirar(id), PRONTO_POR_MS);
      } catch (e) {
        if (!guardado.parar.signal.aborted) mudar(id, { estado: "erro", erro: e instanceof Error ? e.message : "Não chegou. Tente de novo." });
      }
    }
    andando = false;
  };
  const proximaVez = () => get().envios.find((e) => e.estado === "esperando");

  return {
    envios: [],
    enviar: (botId, pasta, lista) => {
      const novos = lista.map((arquivo): Envio => {
        const id = proximo++;
        arquivos.set(id, { arquivo, parar: new AbortController() });
        return { id, botId, pasta, nome: arquivo.name, tamanho: arquivo.size, andamento: 0, estado: "esperando", erro: null };
      });
      set((s) => ({ envios: [...s.envios, ...novos] }));
      void andar();
    },
    tentarDeNovo: (id) => {
      mudar(id, { estado: "esperando", erro: null });
      void andar();
    },
    tirar: (id) => {
      arquivos.get(id)?.parar.abort();
      arquivos.delete(id);
      set((s) => ({ envios: s.envios.filter((e) => e.id !== id) }));
    },
  };
});
