import fs from "node:fs";
import path from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import type { PreviaDeDocumento } from "../../../compartilhado/documento.ts";
import { ErroDocumento, motivoDeErro } from "./erros.ts";
import {
  parsearIntervaloNumerico,
  parsearPartePlanilha,
  pdfPaginasParaMarkdown,
  planilhaParaMarkdown,
  slidesParaMarkdown,
  textoParaMarkdown,
} from "./markdown.ts";
import { lerPdfMeta, lerTextoPdf } from "./pdf.ts";
import { lerCsvOuTsv, lerXlsx } from "./planilha.ts";
import { lerPptx } from "./slides.ts";
import { lerDocx, lerMarkdownOuTexto } from "./texto.ts";
import { ehOle2, MAX_ARQUIVO_BYTES, MOTIVO_ARQUIVO_GRANDE, pareceCriptografadoOle2 } from "./zip.ts";

export interface PedidoTrabalhador {
  modo: "previa" | "texto";
  caminho: string;
  nome: string;
  parte?: string;
  limite?: number;
  /** Usado apenas em testes para validar encerramento por tempo estourado. */
  atrasoTesteMs?: number;
}

export type RespostaTrabalhador =
  | { ok: true; previa: PreviaDeDocumento }
  | { ok: true; texto: string }
  | { ok: false; motivo: string };


function mensagemFormatoAntigo(ext: string, bytes: Uint8Array): PreviaDeDocumento {
  if (ehOle2(bytes) && pareceCriptografadoOle2(bytes)) {
    return { tipo: "sem_previa", motivo: "Este arquivo tem senha." };
  }
  if (ext === ".xls") {
    return { tipo: "sem_previa", motivo: "Formato antigo do Excel (.xls). Salve como .xlsx para ver aqui." };
  }
  if (ext === ".doc") {
    return { tipo: "sem_previa", motivo: "Formato antigo do Word (.doc). Salve como .docx para ver aqui." };
  }
  if (ext === ".ppt") {
    return { tipo: "sem_previa", motivo: "Formato antigo do PowerPoint (.ppt). Salve como .pptx para ver aqui." };
  }
  return { tipo: "sem_previa", motivo: `Formato ${ext || "desconhecido"} sem prévia disponível.` };
}

async function executar(pedido: PedidoTrabalhador): Promise<RespostaTrabalhador> {
  if (pedido.atrasoTesteMs && pedido.atrasoTesteMs > 0) {
    await new Promise((r) => setTimeout(r, pedido.atrasoTesteMs));
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(pedido.caminho);
  } catch {
    return pedido.modo === "previa"
      ? { ok: true, previa: { tipo: "sem_previa", motivo: "Arquivo não encontrado." } }
      : { ok: false, motivo: "Arquivo não encontrado." };
  }

  if (!stat.isFile()) {
    return pedido.modo === "previa"
      ? { ok: true, previa: { tipo: "sem_previa", motivo: "Este caminho não é um arquivo." } }
      : { ok: false, motivo: "Este caminho não é um arquivo." };
  }

  if (stat.size > MAX_ARQUIVO_BYTES) {
    const motivo = MOTIVO_ARQUIVO_GRANDE;
    return pedido.modo === "previa" ? { ok: true, previa: { tipo: "sem_previa", motivo } } : { ok: false, motivo };
  }

  const bytes = new Uint8Array(fs.readFileSync(pedido.caminho));
  const ext = path.extname(pedido.nome || pedido.caminho).toLowerCase();

  try {
    if (ext === ".xls" || ext === ".doc" || ext === ".ppt") {
      const sem = mensagemFormatoAntigo(ext, bytes);
      return pedido.modo === "previa"
        ? { ok: true, previa: sem }
        : { ok: true, texto: sem.tipo === "sem_previa" ? sem.motivo : "" };
    }

    if (pedido.modo === "previa") {
      if (ext === ".xlsx") return { ok: true, previa: lerXlsx(bytes) };
      if (ext === ".csv" || ext === ".tsv") return { ok: true, previa: lerCsvOuTsv(bytes, pedido.nome) };
      if (ext === ".docx") return { ok: true, previa: lerDocx(bytes) };
      if (ext === ".md" || ext === ".markdown") return { ok: true, previa: lerMarkdownOuTexto(bytes, true) };
      if (ext === ".txt") return { ok: true, previa: lerMarkdownOuTexto(bytes, false) };
      if (ext === ".pptx") return { ok: true, previa: lerPptx(bytes) };
      if (ext === ".pdf") return { ok: true, previa: await lerPdfMeta(bytes) };

      return {
        ok: true,
        previa: {
          tipo: "sem_previa",
          motivo: "Este tipo de arquivo ainda não tem prévia aqui. Baixe para abrir.",
        },
      };
    }

    // Modo texto para IA
    const limite = pedido.limite ?? 32_000;
    if (ext === ".xlsx" || ext === ".csv" || ext === ".tsv") {
      const parte = parsearPartePlanilha(pedido.parte);
      const opcoes = {
        abaAlvo: parte.aba,
        linhaInicio: parte.linhaInicio,
        linhaFim: parte.linhaFim,
        maxLinhas: Math.max(500, parte.linhaFim - parte.linhaInicio + 1),
      };
      const previa = ext === ".xlsx" ? lerXlsx(bytes, opcoes) : lerCsvOuTsv(bytes, pedido.nome, opcoes);
      return { ok: true, texto: planilhaParaMarkdown(previa, parte, limite) };
    }
    if (ext === ".docx") {
      return { ok: true, texto: textoParaMarkdown(lerDocx(bytes), pedido.parte, limite) };
    }
    if (ext === ".md" || ext === ".markdown") {
      return { ok: true, texto: textoParaMarkdown(lerMarkdownOuTexto(bytes, true), pedido.parte, limite) };
    }
    if (ext === ".txt") {
      return { ok: true, texto: textoParaMarkdown(lerMarkdownOuTexto(bytes, false), pedido.parte, limite) };
    }
    if (ext === ".pptx") {
      return { ok: true, texto: slidesParaMarkdown(lerPptx(bytes), pedido.parte, limite) };
    }
    if (ext === ".pdf") {
      const { inicio, fim } = parsearIntervaloNumerico(pedido.parte, 20);
      const paginas = await lerTextoPdf(bytes, inicio, fim);
      return { ok: true, texto: pdfPaginasParaMarkdown(paginas, limite) };
    }

    return { ok: false, motivo: "Este tipo de arquivo não pode ser lido como documento." };
  } catch (erro) {
    const motivo =
      erro instanceof ErroDocumento
        ? erro.message
        : motivoDeErro(erro, "Não foi possível abrir este arquivo. Ele pode estar corrompido.");
    return pedido.modo === "previa" ? { ok: true, previa: { tipo: "sem_previa", motivo } } : { ok: false, motivo };
  }
}

if (parentPort) {
  const pedido = workerData as PedidoTrabalhador;
  executar(pedido)
    .then((res) => parentPort!.postMessage(res))
    .catch((erro) =>
      parentPort!.postMessage({
        ok: false,
        motivo: motivoDeErro(erro, "Erro ao processar este arquivo."),
      } satisfies RespostaTrabalhador),
    );
}
