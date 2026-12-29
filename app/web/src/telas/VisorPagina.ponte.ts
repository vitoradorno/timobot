import type { ItemBiblioteca } from "@comum/tipos";
import { base } from "@/estado/rota";

export interface VersaoPagina {
  numero: number;
  nome: string;
  descricao: string;
  tamanho: number;
  criadaEm: string;
  salvaEm: string;
}

export interface ErroNaPagina {
  mensagem: string;
  linha: number | null;
  coluna: number | null;
  pilha: string | null;
}

export interface ResumoDadosPagina {
  dados: Record<string, unknown>;
  totalChaves: number;
  totalBytes: number;
}

/** Armazenamento em memória usado apenas no modo `?exemplo`. */
const dadosExemploPorItem = new Map<string, Record<string, unknown>>();

export function temaEfetivoAtual(): "claro" | "escuro" {
  return document.documentElement.dataset.tema === "escuro" ? "escuro" : "claro";
}

/** Aplica o tema atual num HTML local (usado nas prévias de exemplo sem servidor). */
export function aplicarTemaNoHtml(html: string | undefined, tema: "claro" | "escuro"): string | undefined {
  if (!html) return html;
  return html.replace(/<html(\b[^>]*)>/i, (_, attrs: string) => `<html${attrs.replace(/\sdata-tema="[^"]*"/gi, "")} data-tema="${tema}">`);
}

export function urlMiniaturaItem(item: ItemBiblioteca, tema: "claro" | "escuro" = temaEfetivoAtual()): string {
  if (!item.url) return "";
  const limpa = item.url.endsWith("/") ? item.url : `${item.url}/`;
  const arquivo = tema === "escuro" ? "miniatura-escuro.png" : "miniatura.png";
  return `${limpa}${arquivo}?v=${encodeURIComponent(item.atualizadoEm)}`;
}

/** `quadro` vai em todo iframe: fora do HTTPS o navegador não conta ao servidor que o pedido é de um quadro. */
export function urlPaginaComOpcoes(
  urlBase: string,
  opcoes: { versao?: number | null; tema?: "claro" | "escuro"; quadro?: boolean; baixar?: boolean },
): string {
  if (!urlBase) return "";
  const params = new URLSearchParams();
  if (opcoes.versao) params.set("versao", String(opcoes.versao));
  if (opcoes.tema) params.set("tema", opcoes.tema);
  if (opcoes.quadro) params.set("quadro", "1");
  if (opcoes.baixar) params.set("baixar", "1");
  const qs = params.toString();
  if (!qs) return urlBase;
  return `${urlBase}${urlBase.includes("?") ? "&" : "?"}${qs}`;
}

async function pedirPagina<T>(caminho: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${base()}/api${caminho}`, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!res.ok) {
    const corpo = (await res.json().catch(() => null)) as { erro?: string } | null;
    throw new Error(corpo?.erro ?? `Não deu certo (erro ${res.status}).`);
  }
  return (await res.json()) as T;
}

export async function buscarDadosPagina(itemId: string, modoExemplo: boolean): Promise<Record<string, unknown>> {
  if (modoExemplo) {
    return { ...(dadosExemploPorItem.get(itemId) ?? {}) };
  }
  const res = await pedirPagina<ResumoDadosPagina>(`/itens/${encodeURIComponent(itemId)}/dados`);
  return res.dados ?? {};
}

export async function salvarDadoPagina(
  itemId: string,
  chave: string,
  valor: unknown,
  modoExemplo: boolean,
): Promise<void> {
  if (modoExemplo) {
    const atual = dadosExemploPorItem.get(itemId) ?? {};
    dadosExemploPorItem.set(itemId, { ...atual, [chave]: valor });
    return;
  }
  await pedirPagina(`/itens/${encodeURIComponent(itemId)}/dados/${encodeURIComponent(chave)}`, {
    method: "PUT",
    body: JSON.stringify({ valor }),
  });
}

export async function apagarDadoPagina(itemId: string, chave: string, modoExemplo: boolean): Promise<void> {
  if (modoExemplo) {
    const atual = { ...(dadosExemploPorItem.get(itemId) ?? {}) };
    delete atual[chave];
    dadosExemploPorItem.set(itemId, atual);
    return;
  }
  await pedirPagina(`/itens/${encodeURIComponent(itemId)}/dados/${encodeURIComponent(chave)}`, {
    method: "DELETE",
  });
}

export async function buscarVersoesPagina(itemId: string, modoExemplo: boolean): Promise<VersaoPagina[]> {
  if (modoExemplo) return [];
  return pedirPagina<VersaoPagina[]>(`/itens/${encodeURIComponent(itemId)}/versoes`);
}

export async function restaurarVersaoPagina(
  itemId: string,
  numero: number,
  modoExemplo: boolean,
): Promise<{ item: ItemBiblioteca; versoes: VersaoPagina[] } | null> {
  if (modoExemplo) return null;
  return pedirPagina<{ item: ItemBiblioteca; versoes: VersaoPagina[] }>(
    `/itens/${encodeURIComponent(itemId)}/versoes/${numero}/restaurar`,
    { method: "POST" },
  );
}

export interface ControladorPonte {
  enviarTema: (tema: "claro" | "escuro") => void;
  aplicarSnapshotExterno: (novos: Record<string, unknown>) => void;
  destruir: () => void;
}

interface OpcoesPonte {
  itemId: string;
  modoExemplo: boolean;
  obterIframe: () => HTMLIFrameElement | null;
  somenteLeitura: () => boolean;
  aoPedir: (texto: string) => void;
  aoErro: (erro: ErroNaPagina) => void;
  aoSalvarDado?: () => void;
}

/**
 * Ponte segura por postMessage entre o app e o iframe isolado da página.
 * Só aceita mensagens vindas do `contentWindow` do quadro aberto para este `itemId`.
 */
export function criarPontePagina(opcoes: OpcoesPonte): ControladorPonte {
  let snapshot: Record<string, unknown> = {};
  let pronto = false;

  const postar = (msg: Record<string, unknown>) => {
    const win = opcoes.obterIframe()?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(msg, "*");
    } catch {
      // ignora quadro desmontado
    }
  };

  const carregarInicial = async () => {
    try {
      snapshot = await buscarDadosPagina(opcoes.itemId, opcoes.modoExemplo);
      if (pronto) {
        postar({ tipo: "timobot:iniciar", tema: temaEfetivoAtual(), dados: snapshot });
      }
    } catch {
      // página sem dados ou temporariamente indisponível
    }
  };

  void carregarInicial();

  const aoMensagem = (ev: MessageEvent) => {
    const win = opcoes.obterIframe()?.contentWindow;
    // Segurança: recusa qualquer mensagem que não veio do iframe exato desta página.
    if (!win || ev.source !== win) return;
    const msg = ev.data as Record<string, unknown> | null;
    if (!msg || typeof msg !== "object" || typeof msg.tipo !== "string") return;

    if (msg.tipo === "timobot:pronto") {
      pronto = true;
      postar({ tipo: "timobot:iniciar", tema: temaEfetivoAtual(), dados: snapshot });
      return;
    }

    if (msg.tipo === "timobot:pedir" && typeof msg.texto === "string") {
      const texto = msg.texto.trim().slice(0, 4000);
      if (texto) opcoes.aoPedir(texto);
      return;
    }

    if (msg.tipo === "timobot:erro" && typeof msg.mensagem === "string") {
      opcoes.aoErro({
        mensagem: msg.mensagem.slice(0, 600),
        linha: typeof msg.linha === "number" ? msg.linha : null,
        coluna: typeof msg.coluna === "number" ? msg.coluna : null,
        pilha: typeof msg.pilha === "string" ? msg.pilha.slice(0, 1400) : null,
      });
      return;
    }

    const idReq = typeof msg.idReq === "string" ? msg.idReq : "";
    const chave = typeof msg.chave === "string" ? msg.chave.trim() : "";

    if (msg.tipo === "timobot:dados:ler") {
      const valor = chave ? snapshot[chave] : snapshot;
      postar({ tipo: "timobot:resposta", idReq, valor });
      return;
    }

    if (msg.tipo === "timobot:dados:guardar") {
      if (opcoes.somenteLeitura()) {
        postar({ tipo: "timobot:resposta", idReq, erro: "Você está vendo uma versão anterior. Restaure para editar." });
        return;
      }
      if (!chave) {
        postar({ tipo: "timobot:resposta", idReq, erro: "Informe a chave a guardar." });
        return;
      }
      const valor = msg.valor;
      void salvarDadoPagina(opcoes.itemId, chave, valor, opcoes.modoExemplo)
        .then(() => {
          snapshot = { ...snapshot, [chave]: valor };
          postar({ tipo: "timobot:resposta", idReq, valor: true });
          opcoes.aoSalvarDado?.();
        })
        .catch((err) => {
          postar({
            tipo: "timobot:resposta",
            idReq,
            erro: err instanceof Error ? err.message : "Não foi possível guardar este dado.",
          });
        });
      return;
    }

    if (msg.tipo === "timobot:dados:remover") {
      if (opcoes.somenteLeitura()) {
        postar({ tipo: "timobot:resposta", idReq, erro: "Você está vendo uma versão anterior." });
        return;
      }
      if (!chave) {
        postar({ tipo: "timobot:resposta", idReq, valor: false });
        return;
      }
      void apagarDadoPagina(opcoes.itemId, chave, opcoes.modoExemplo)
        .then(() => {
          const copia = { ...snapshot };
          delete copia[chave];
          snapshot = copia;
          postar({ tipo: "timobot:resposta", idReq, valor: true });
        })
        .catch((err) => {
          postar({
            tipo: "timobot:resposta",
            idReq,
            erro: err instanceof Error ? err.message : "Não foi possível remover este dado.",
          });
        });
    }
  };

  window.addEventListener("message", aoMensagem);

  return {
    enviarTema: (tema) => postar({ tipo: "timobot:tema", tema }),
    aplicarSnapshotExterno: (novos) => {
      const anterior = snapshot;
      snapshot = { ...novos };
      const chaves = new Set([...Object.keys(anterior), ...Object.keys(novos)]);
      for (const chave of chaves) {
        const tinha = Object.prototype.hasOwnProperty.call(anterior, chave);
        const tem = Object.prototype.hasOwnProperty.call(novos, chave);
        if (tinha && !tem) {
          postar({ tipo: "timobot:dados:mudou", chave, removida: true });
        } else if (!tinha || JSON.stringify(anterior[chave]) !== JSON.stringify(novos[chave])) {
          postar({ tipo: "timobot:dados:mudou", chave, valor: novos[chave], removida: false });
        }
      }
    },
    destruir: () => {
      window.removeEventListener("message", aoMensagem);
    },
  };
}
