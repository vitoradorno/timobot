import type { PreviaPdf } from "../../../compartilhado/documento.ts";
import { ErroDocumento } from "./erros.ts";

interface TarefaPdf {
  promise: Promise<DocumentoPdfProxy>;
  destroy(): Promise<void>;
}

interface ModuloPdfJs {
  getDocument(src: Record<string, unknown>): TarefaPdf;
}

interface DocumentoPdfProxy {
  numPages: number;
  getMetadata(): Promise<{ info?: Record<string, unknown> }>;
  getPage(numero: number): Promise<{
    getViewport(opcoes: { scale: number }): { width: number; height: number };
    getTextContent(): Promise<{ items: Array<{ str?: string; hasEOL?: boolean }> }>;
    cleanup?: () => void;
  }>;
  destroy?: () => Promise<void>;
}

let moduloPdfCache: Promise<ModuloPdfJs> | null = null;

async function carregarPdfJs(): Promise<ModuloPdfJs> {
  if (!moduloPdfCache) {
    moduloPdfCache = import("pdfjs-dist/legacy/build/pdf.mjs") as unknown as Promise<ModuloPdfJs>;
  }
  return moduloPdfCache;
}

function verificarAssinaturaPdf(bytes: Uint8Array): void {
  const inicio = Buffer.from(bytes.subarray(0, Math.min(1024, bytes.length))).toString("latin1");
  if (!inicio.includes("%PDF-")) {
    throw new ErroDocumento("invalido", "Este arquivo não parece ser um PDF válido.");
  }
}

function classificarErroPdf(erro: unknown): never {
  if (erro instanceof ErroDocumento) throw erro;
  const nome = erro instanceof Error ? erro.name : "";
  const msg = erro instanceof Error ? erro.message.toLowerCase() : String(erro).toLowerCase();
  if (nome === "PasswordException" || msg.includes("password") || msg.includes("encrypted")) {
    throw new ErroDocumento("senha", "Este arquivo tem senha.");
  }
  throw new ErroDocumento("invalido", "Este PDF está corrompido ou não pôde ser lido.");
}

async function abrirPdf(bytes: Uint8Array): Promise<{ doc: DocumentoPdfProxy; fechar: () => Promise<void> }> {
  verificarAssinaturaPdf(bytes);
  const pdfjs = await carregarPdfJs();
  const tarefa = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    enableXfa: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const doc = await tarefa.promise;
    return {
      doc,
      fechar: async () => {
        if (typeof doc.destroy === "function") await doc.destroy().catch(() => undefined);
        if (typeof tarefa.destroy === "function") await tarefa.destroy().catch(() => undefined);
      },
    };
  } catch (erro) {
    if (typeof tarefa.destroy === "function") await tarefa.destroy().catch(() => undefined);
    classificarErroPdf(erro);
  }
}

export async function lerPdfMeta(bytes: Uint8Array): Promise<PreviaPdf> {
  let aberto: { doc: DocumentoPdfProxy; fechar: () => Promise<void> } | null = null;
  try {
    aberto = await abrirPdf(bytes);
    const { doc } = aberto;
    const paginas = doc.numPages;
    if (paginas < 1) {
      throw new ErroDocumento("invalido", "Este PDF não tem páginas.");
    }
    const primeira = await doc.getPage(1);
    const vp = primeira.getViewport({ scale: 1 });
    primeira.cleanup?.();

    let titulo: string | undefined;
    try {
      const meta = await doc.getMetadata();
      const bruto = meta.info?.["Title"];
      if (typeof bruto === "string" && bruto.trim()) {
        titulo = bruto.trim();
      }
    } catch {
      // Metadados opcionais.
    }

    return {
      tipo: "pdf",
      paginas,
      ...(titulo ? { titulo } : {}),
      largura: Math.round(vp.width) || 595,
      altura: Math.round(vp.height) || 842,
    };
  } catch (erro) {
    classificarErroPdf(erro);
  } finally {
    if (aberto) await aberto.fechar();
  }
}

export async function lerTextoPdf(
  bytes: Uint8Array,
  inicioPagina: number,
  fimPagina: number,
): Promise<{ totalPaginas: number; paginas: Array<{ numero: number; texto: string }> }> {
  let aberto: { doc: DocumentoPdfProxy; fechar: () => Promise<void> } | null = null;
  try {
    aberto = await abrirPdf(bytes);
    const { doc } = aberto;
    const totalPaginas = doc.numPages;
    const inicio = Math.max(1, Math.min(totalPaginas, inicioPagina));
    const fim = Math.max(inicio, Math.min(totalPaginas, fimPagina));
    const paginas: Array<{ numero: number; texto: string }> = [];

    for (let n = inicio; n <= fim; n++) {
      const pagina = await doc.getPage(n);
      const conteudo = await pagina.getTextContent();
      const partes: string[] = [];
      for (const item of conteudo.items) {
        if (typeof item.str === "string") {
          partes.push(item.str);
          partes.push(item.hasEOL ? "\n" : " ");
        }
      }
      pagina.cleanup?.();
      const texto = partes
        .join("")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
      paginas.push({ numero: n, texto });
    }

    return { totalPaginas, paginas };
  } catch (erro) {
    classificarErroPdf(erro);
  } finally {
    if (aberto) await aberto.fechar();
  }
}
