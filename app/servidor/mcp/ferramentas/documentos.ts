import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { apagarPasta } from "../../apagar.ts";
import type {
  EntradaCriarApresentacao,
  EntradaCriarPdf,
  EntradaCriarPlanilha,
  EntradaCriarTexto,
  SlideCriar,
} from "../../../compartilhado/documento.ts";
import {
  criarApresentacao,
  criarImpressoraChrome,
  criarPdf,
  criarPlanilha,
  criarTexto,
  type Impressora,
} from "../../documentos/criar/indice.ts";
import { caminhoNaPastaDoBot, copiarDoBot, ErroArquivo, gravarNoBot, lerDoBot } from "../../computador/arquivos.ts";
import { faltaNasAbas, faltaNosSlides } from "../../documentos/criar/conferir.ts";
import { textoDoDocumento } from "../../documentos/ler/indice.ts";
import { MAX_ARQUIVO_BYTES, MOTIVO_ARQUIVO_GRANDE } from "../../documentos/ler/zip.ts";
import type { FerramentaMcp } from "../tipos.ts";

const EXT_POR_TIPO: Record<string, string> = {
  planilha: ".xlsx",
  texto: ".docx",
  apresentacao: ".pptx",
  pdf: ".pdf",
};

const MIME_IMAGEM_POR_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

function garantirExtensao(nome: string, extensao: string): string {
  const limpo = path.basename(nome.trim().replace(/[\\/:*?"<>|]/g, "-")) || `documento${extensao}`;
  return limpo.toLowerCase().endsWith(extensao) ? limpo : `${limpo}${extensao}`;
}

function prepararSlidesComImagens(slides: SlideCriar[], pastaBot: string): SlideCriar[] {
  return slides.map((s) => {
    if (s.tipo !== "imagem" || !s.imagem || s.imagem.startsWith("data:image/")) return s;
    const mime = MIME_IMAGEM_POR_EXT[path.extname(s.imagem).toLowerCase()];
    if (!mime) return s;
    let bytes: Buffer;
    try {
      bytes = lerDoBot(pastaBot, caminhoNaPastaDoBot(pastaBot, s.imagem), 4 * 1024 * 1024);
    } catch {
      return s;
    }
    return { ...s, imagem: `data:${mime};base64,${bytes.toString("base64")}` };
  });
}

let impressoraPadrao: Impressora | null = null;
function obterImpressora(): Impressora {
  if (!impressoraPadrao) impressoraPadrao = criarImpressoraChrome();
  return impressoraPadrao;
}

/** Permite trocar a impressora de PDF em testes ou quando o computador em contêiner fornecer a dele. */
export function definirImpressoraPdf(impressora: Impressora | null): void {
  impressoraPadrao = impressora;
}

export const DOCUMENTOS: FerramentaMcp[] = [
  {
    nome: "documento_ler",
    descricao:
      "Lê planilhas (.xlsx, .csv, .tsv), documentos (.docx, .md, .txt), apresentações (.pptx) e PDFs da pasta do bot (incluindo anexos/). Retorna o conteúdo em Markdown estruturado. Quando o arquivo for grande, use `parte` para ler o próximo trecho (ex.: `\"Vendas!501-1000\"` para planilha, `\"11-20\"` para páginas de PDF ou slides).",
    esquema: {
      type: "object",
      properties: {
        caminho: {
          type: "string",
          description: "Caminho relativo dentro da pasta do bot (ex.: \"anexos/vendas.xlsx\").",
        },
        parte: {
          type: "string",
          description:
            "Trecho opcional: \"Aba!501-1000\" ou \"NomeDaAba\" para planilhas, \"1-10\" para páginas de PDF ou slides.",
        },
        limite: {
          type: "number",
          description: "Limite aproximado de caracteres a retornar (padrão 32000).",
        },
      },
      required: ["caminho"],
    },
    executar: async (args, ctx) => {
      const caminho = String(args.caminho ?? "").trim();
      if (!caminho) {
        return { texto: "Informe o caminho do arquivo dentro da pasta do bot.", erro: true };
      }

      // O arquivo é copiado para uma pasta só do servidor antes de ser lido: assim o bot não consegue
      // trocá-lo por um atalho no meio da leitura.
      const pastaLeitura = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-ler-"));
      try {
        const relativo = caminhoNaPastaDoBot(ctx.pastaBot, caminho);
        const nomeArquivo = path.basename(relativo);
        const copia = path.join(pastaLeitura, `documento${path.extname(nomeArquivo).toLowerCase()}`);
        try {
          copiarDoBot(ctx.pastaBot, relativo, copia, MAX_ARQUIVO_BYTES);
        } catch (erro) {
          const grande = erro instanceof ErroArquivo && erro.status === 413;
          return { texto: grande ? MOTIVO_ARQUIVO_GRANDE : "Arquivo não encontrado ou fora da pasta do bot.", erro: true };
        }
        ctx.dados.leu({
          nome: relativo.startsWith("anexos/") ? `o anexo ${nomeArquivo}` : `o documento ${nomeArquivo}`,
        });
        return await textoDoDocumento(copia, {
          parte: typeof args.parte === "string" ? args.parte : undefined,
          limite: typeof args.limite === "number" && Number.isFinite(args.limite) ? args.limite : undefined,
          nome: nomeArquivo,
        });
      } catch (erro) {
        return { texto: erro instanceof Error ? erro.message : "Não consegui ler o arquivo.", erro: true };
      } finally {
        apagarPasta(pastaLeitura);
      }
    },
  },
  {
    nome: "documento_criar",
    descricao:
      "Cria um documento bonito (.xlsx, .docx, .pptx ou .pdf), guarda na biblioteca do bot e mostra um cartão na conversa. " +
      "Boas práticas obrigatórias: " +
      "(1) Planilha (`tipo: \"planilha\"`): declare `colunas` com `tipo` real (`moeda`, `porcentagem`, `numero`, `data`, `texto`, `logico`, `formula`) para formatação automática em pt-BR, use `total: true` para linha de totais com fórmula real e só passe fórmulas em colunas `formula` ou células `{ formula }`. " +
      "(2) Texto (`tipo: \"texto\"`): envie `titulo`, `subtitulo` opcional, `capa: true` para relatórios formais, e `markdown` limpo com títulos `#`/`##`/`###`, tabelas, listas e citações. " +
      "(3) Apresentação (`tipo: \"apresentacao\"`): uma ideia por slide, no máximo 4 a 5 tópicos curtos por slide (nunca esprema 10 itens); combine os tipos `capa`, `secao`, `numeros` (KPIs em destaque), `duas_colunas` (comparação), `topicos`, `tabela`, `imagem` e `citacao`, com uma única cor de destaque em `cor`. " +
      "(4) PDF (`tipo: \"pdf\"`): prefira `markdown` bem estruturado (ou `html` simples sem scripts/links externos) com `tamanho` (\"A4\" ou \"carta\") e `deitado` opcional.",
    esquema: {
      type: "object",
      properties: {
        tipo: {
          type: "string",
          enum: ["planilha", "texto", "apresentacao", "pdf"],
          description: "Tipo do documento a criar.",
        },
        nome: {
          type: "string",
          description: "Nome do arquivo ou título exibido na biblioteca (a extensão correta é garantida).",
        },
        descricao: {
          type: "string",
          description: "Resumo curto do documento para a biblioteca.",
        },
        abas: {
          type: "array",
          description: "Para planilha: lista de abas com nome, colunas tipadas, linhas e total opcional.",
          items: {
            type: "object",
            properties: {
              nome: { type: "string" },
              colunas: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    titulo: { type: "string" },
                    tipo: { type: "string", enum: ["texto", "numero", "moeda", "porcentagem", "data", "logico", "formula"] },
                    largura: { type: "number" },
                  },
                  required: ["titulo"],
                },
              },
              linhas: { type: "array", items: { type: "array" }, description: "Uma lista por linha, na ordem das colunas." },
              total: { type: "boolean", description: "Linha de totais com fórmula." },
            },
            required: ["nome", "colunas", "linhas"],
          },
        },
        titulo: {
          type: "string",
          description: "Para texto, apresentação ou pdf: título principal do documento.",
        },
        subtitulo: {
          type: "string",
          description: "Subtítulo opcional.",
        },
        markdown: {
          type: "string",
          description: "Para texto ou pdf: conteúdo em Markdown.",
        },
        html: {
          type: "string",
          description: "Para pdf: HTML opcional sem scripts nem recursos externos.",
        },
        capa: {
          type: "boolean",
          description: "Para texto ou pdf: inclui folha de capa.",
        },
        cor: {
          type: "string",
          description: "Para apresentação: cor de destaque em hex (ex.: \"#016ee4\").",
        },
        slides: {
          type: "array",
          description: "Para apresentação: lista de slides tipados.",
          items: {
            type: "object",
            properties: {
              tipo: { type: "string", enum: ["capa", "secao", "topicos", "duas_colunas", "numeros", "tabela", "imagem", "citacao"] },
              titulo: { type: "string" },
              subtitulo: { type: "string" },
              itens: { type: "array", description: "topicos: frases. numeros: objetos { valor, rotulo, detalhe }." },
              esquerda: { type: "object", description: "duas_colunas: { titulo, itens }." },
              direita: { type: "object", description: "duas_colunas: { titulo, itens }." },
              colunas: { type: "array", items: { type: "string" }, description: "tabela: títulos." },
              linhas: { type: "array", items: { type: "array" }, description: "tabela: uma lista por linha." },
              imagem: { type: "string", description: "imagem: caminho na pasta do bot." },
              legenda: { type: "string" },
              texto: { type: "string", description: "citacao: a frase." },
              autor: { type: "string" },
              notas: { type: "string", description: "Anotações do apresentador." },
            },
            required: ["tipo"],
          },
        },
        tamanho: {
          type: "string",
          enum: ["A4", "carta"],
          description: "Para pdf: formato da folha.",
        },
        deitado: {
          type: "boolean",
          description: "Para pdf: orientação paisagem.",
        },
      },
      required: ["tipo", "nome"],
    },
    executar: async (args, ctx, s) => {
      const tipo = String(args.tipo ?? "").trim().toLowerCase();
      const nomeBruto = String(args.nome ?? "").trim();
      const descricao = typeof args.descricao === "string" ? args.descricao.trim() : "";

      const extensao = EXT_POR_TIPO[tipo];
      if (!extensao) {
        return {
          texto: "Tipo inválido. Use planilha, texto, apresentacao ou pdf.",
          erro: true,
        };
      }
      if (!nomeBruto) {
        return { texto: "Informe o nome do documento.", erro: true };
      }

      let buffer: Buffer;
      try {
        if (tipo === "planilha") {
          const abas = Array.isArray(args.abas) ? (args.abas as EntradaCriarPlanilha["abas"]) : [];
          if (abas.length === 0) {
            return { texto: "Informe pelo menos uma aba em `abas` para criar a planilha.", erro: true };
          }
          const faltaNaAba = faltaNasAbas(abas);
          if (faltaNaAba) return { texto: faltaNaAba, erro: true };
          buffer = await criarPlanilha({ abas });
        } else if (tipo === "texto") {
          const entrada: EntradaCriarTexto = {
            titulo: typeof args.titulo === "string" && args.titulo.trim() ? args.titulo : nomeBruto.replace(/\.docx$/i, ""),
            subtitulo: typeof args.subtitulo === "string" ? args.subtitulo : undefined,
            markdown: typeof args.markdown === "string" ? args.markdown : "",
            capa: Boolean(args.capa),
          };
          if (!entrada.markdown.trim()) {
            return { texto: "Informe o conteúdo em `markdown` para criar o documento de texto.", erro: true };
          }
          buffer = await criarTexto(entrada);
        } else if (tipo === "apresentacao") {
          const slidesBrutos = Array.isArray(args.slides) ? (args.slides as SlideCriar[]) : [];
          if (slidesBrutos.length === 0) {
            return { texto: "Informe pelo menos um slide em `slides` para criar a apresentação.", erro: true };
          }
          const faltaNoSlide = faltaNosSlides(slidesBrutos);
          if (faltaNoSlide) return { texto: faltaNoSlide, erro: true };
          const entrada: EntradaCriarApresentacao = {
            titulo: typeof args.titulo === "string" && args.titulo.trim() ? args.titulo : nomeBruto.replace(/\.pptx$/i, ""),
            subtitulo: typeof args.subtitulo === "string" ? args.subtitulo : undefined,
            cor: typeof args.cor === "string" ? args.cor : undefined,
            slides: prepararSlidesComImagens(slidesBrutos, ctx.pastaBot),
          };
          buffer = await criarApresentacao(entrada);
        } else {
          const entrada: EntradaCriarPdf = {
            titulo: typeof args.titulo === "string" && args.titulo.trim() ? args.titulo : nomeBruto.replace(/\.pdf$/i, ""),
            subtitulo: typeof args.subtitulo === "string" ? args.subtitulo : undefined,
            markdown: typeof args.markdown === "string" ? args.markdown : undefined,
            html: typeof args.html === "string" ? args.html : undefined,
            capa: Boolean(args.capa),
            tamanho: args.tamanho === "carta" ? "carta" : "A4",
            deitado: Boolean(args.deitado),
          };
          if (!entrada.markdown?.trim() && !entrada.html?.trim()) {
            return { texto: "Informe `markdown` ou `html` para criar o PDF.", erro: true };
          }
          buffer = await criarPdf(entrada, obterImpressora());
        }
      } catch (erro) {
        const msg = erro instanceof Error ? erro.message : "Não foi possível gerar o documento.";
        return { texto: msg, erro: true };
      }

      const nomeArquivo = garantirExtensao(nomeBruto, extensao);
      const caminhoArquivo = `documentos/${nomeArquivo}`;
      gravarNoBot(ctx.pastaBot, caminhoArquivo, buffer);

      ctx.antesDeMostrar?.();
      const item = s.biblioteca.guardarArquivo({
        botId: ctx.botId,
        pastaBot: ctx.pastaBot,
        caminhoRelativo: caminhoArquivo,
        nome: nomeArquivo,
        descricao,
      });
      s.barramento.emitir({ tipo: "item", item });
      const msg = s.repoMensagens.criar({
        conversaId: ctx.conversaId,
        autor: "bot",
        botId: ctx.botId,
        tipo: "item",
        texto: item.nome,
        itemId: item.id,
        rodadaId: ctx.rodadaId,
      });
      s.barramento.emitir({ tipo: "mensagem", mensagem: msg });
      ctx.mostrouAlgo = true;

      return { texto: JSON.stringify(item) };
    },
  },
];
