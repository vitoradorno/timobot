import { create } from "zustand";
import { ehDocumentoVisualizavel, type PreviaDeDocumento } from "@comum/documento";
import { base } from "./rota";

/** O que o servidor sabe abrir. `alteradoEm` faz o arquivo regravado pelo bot ser lido de novo. */
export type OrigemNoServidor = { item: string } | { anexo: string } | { arquivo: { botId: string; caminho: string; alteradoEm: string } };

export type OrigemDocumento = OrigemNoServidor | { previa: PreviaDeDocumento };

interface EntradaCache {
  estado: "carregando" | "pronto" | "erro";
  previa?: PreviaDeDocumento;
  erro?: string;
}

interface EstadoDocumentos {
  entradas: Record<string, EntradaCache>;
  carregar: (origem: OrigemNoServidor, forcar?: boolean) => Promise<void>;
}

const emVoo = new Map<string, Promise<void>>();

export type FormatoDeDocumento = "planilha" | "documento" | "apresentacao" | "pdf" | "texto";

export const ROTULO_DO_FORMATO: Record<FormatoDeDocumento, string> = {
  planilha: "Planilha",
  documento: "Documento",
  apresentacao: "Apresentação",
  pdf: "PDF",
  texto: "Texto",
};

export function formatoDoNome(nome: string): FormatoDeDocumento | null {
  if (!ehDocumentoVisualizavel(nome)) return null;
  const ext = nome.slice(nome.lastIndexOf(".") + 1).toLowerCase();
  if (["xlsx", "xls", "csv", "tsv"].includes(ext)) return "planilha";
  if (["pptx", "ppt"].includes(ext)) return "apresentacao";
  if (["docx", "doc"].includes(ext)) return "documento";
  return ext === "pdf" ? "pdf" : "texto";
}

/** O nome que diz o formato: o que a pessoa vê, ou o do arquivo guardado quando ela tirou a extensão ao renomear. */
export function nomeDoDocumento(item: { nome: string; url: string; tipo: string }): string | null {
  if (item.tipo !== "arquivo") return null;
  if (ehDocumentoVisualizavel(item.nome)) return item.nome;
  const guardado = item.url.split("?")[0]!.split("/").pop() ?? "";
  return ehDocumentoVisualizavel(guardado) ? guardado : null;
}

export function chaveOrigem(origem: OrigemNoServidor): string {
  if ("item" in origem) return `item:${origem.item}`;
  if ("anexo" in origem) return `anexo:${origem.anexo}`;
  const { botId, caminho, alteradoEm } = origem.arquivo;
  return `arquivo:${botId}:${alteradoEm}:${caminho}`;
}

export function enderecoPrevia(origem: OrigemNoServidor): string {
  const prefixo = `${base()}/api`;
  if ("item" in origem) return `${prefixo}/itens/${encodeURIComponent(origem.item)}/previa`;
  if ("anexo" in origem) return `${prefixo}/anexos/${encodeURIComponent(origem.anexo)}/previa`;
  const { botId, caminho } = origem.arquivo;
  return `${prefixo}/bots/${encodeURIComponent(botId)}/arquivos/previa?caminho=${encodeURIComponent(caminho)}`;
}

export const useDocumentos = create<EstadoDocumentos>((set, get) => ({
  entradas: {},

  async carregar(origem, forcar = false) {
    const chave = chaveOrigem(origem);
    const atual = get().entradas[chave];
    if (!forcar && atual && (atual.estado === "pronto" || atual.estado === "carregando")) {
      return;
    }
    const pendente = emVoo.get(chave);
    if (!forcar && pendente) return pendente;

    set((s) => ({
      entradas: { ...s.entradas, [chave]: { estado: "carregando" } },
    }));

    const promessa = (async () => {
      try {
        const resp = await fetch(enderecoPrevia(origem), { credentials: "same-origin" });
        if (!resp.ok) {
          let msg = "Não foi possível carregar a prévia deste arquivo.";
          try {
            const corpo = (await resp.json()) as { erro?: string };
            if (corpo.erro) msg = corpo.erro;
          } catch {
            // Mantém mensagem padrão.
          }
          set((s) => ({
            entradas: { ...s.entradas, [chave]: { estado: "erro", erro: msg } },
          }));
          return;
        }
        const previa = (await resp.json()) as PreviaDeDocumento;
        // Estouro de tempo é do momento (máquina cheia): vira erro, com "Tentar de novo", e não fica guardado.
        if (previa.tipo === "sem_previa" && previa.motivo.includes("demorou demais")) {
          set((s) => ({
            entradas: { ...s.entradas, [chave]: { estado: "erro", erro: previa.motivo } },
          }));
          return;
        }
        set((s) => ({
          entradas: { ...s.entradas, [chave]: { estado: "pronto", previa } },
        }));
      } catch {
        set((s) => ({
          entradas: {
            ...s.entradas,
            [chave]: {
              estado: "erro",
              erro: "Sem conexão para carregar a prévia. Tente novamente ou baixe o arquivo.",
            },
          },
        }));
      } finally {
        emVoo.delete(chave);
      }
    })();

    emVoo.set(chave, promessa);
    return promessa;
  },
}));
