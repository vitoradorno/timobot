import type {
  AlinhamentoHorizontal,
  BlocoDocumento,
  CelulaTabelaDocumento,
  ItemListaDocumento,
  LinhaTabelaDocumento,
  PreviaTexto,
  TrechoTexto,
} from "../../../compartilhado/documento.ts";
import { ErroDocumento } from "./erros.ts";
import { fundirTrechosTexto, lerMarkdownOuTexto, parsearInlineMarkdown, slugTituloDocumento } from "./textoMarkdown.ts";
export { lerMarkdownOuTexto, parsearInlineMarkdown };
import {
  analisarXml,
  analisarXmlOrdenado,
  atributosOrdenados,
  filhosOrdenados,
  lerRelacoes,
  listaObjetos,
  nomeTagOrdenada,
  resolverDestinoRelacao,
  sanitizarLink,
  textoOrdenado,
  type NoXmlOrdenado,
  type RelacaoOoxml,
} from "./xml.ts";
import { abrirZipSeguro, type ArquivoZipSeguro } from "./zip.ts";

const MAX_IMAGEM_BYTES = 2 * 1024 * 1024;
const MAX_IMAGENS_TOTAL = 20;

const MIME_IMAGEM: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
};

function mimePorExtensao(caminho: string): string | null {
  const ponto = caminho.lastIndexOf(".");
  if (ponto < 0) return null;
  return MIME_IMAGEM[caminho.slice(ponto).toLowerCase()] ?? null;
}

function textoDeTrechos(trechos: TrechoTexto[]): string {
  return trechos.map((t) => t.texto).join("");
}

interface InfoEstiloDocx {
  nivelTitulo?: 1 | 2 | 3 | 4 | 5 | 6;
  citacao?: boolean;
  codigo?: boolean;
}

function lerEstilosDocx(zip: ArquivoZipSeguro): Map<string, InfoEstiloDocx> {
  const mapa = new Map<string, InfoEstiloDocx>();
  const xml = zip.lerTexto("word/styles.xml");
  if (!xml) return mapa;
  const doc = analisarXml(xml);
  const styles = (doc["w:styles"] as Record<string, unknown> | undefined)?.["w:style"];

  for (const st of listaObjetos(styles)) {
    const id = String(st["@_w:styleId"] ?? "");
    if (!id) continue;
    const nome = String((st["w:name"] as Record<string, unknown> | undefined)?.["@_w:val"] ?? "").toLowerCase();
    const pPr = st["w:pPr"] as Record<string, unknown> | undefined;
    const outline = (pPr?.["w:outlineLvl"] as Record<string, unknown> | undefined)?.["@_w:val"];

    let nivel: 1 | 2 | 3 | 4 | 5 | 6 | undefined;
    if (outline !== undefined) {
      const n = Number.parseInt(String(outline), 10);
      if (Number.isFinite(n) && n >= 0 && n <= 5) nivel = (n + 1) as 1 | 2 | 3 | 4 | 5 | 6;
    }
    if (!nivel) {
      const m = /(?:heading|ttulo|titulo|título)\s*(\d)/i.exec(`${id} ${nome}`);
      if (m) {
        const n = Math.min(6, Math.max(1, Number.parseInt(m[1]!, 10)));
        nivel = n as 1 | 2 | 3 | 4 | 5 | 6;
      } else if (nome === "title" || id.toLowerCase() === "title") {
        nivel = 1;
      }
    }

    const citacao = /quote|cita/i.test(`${id} ${nome}`);
    const codigo = /code|c[oó]digo|mono/i.test(`${id} ${nome}`);
    if (nivel || citacao || codigo) {
      mapa.set(id.toLowerCase(), { nivelTitulo: nivel, citacao, codigo });
    }
  }
  return mapa;
}

/** Mapeia `numId:ilvl` -> ordenada (true) ou marcador (false). */
function lerNumeracaoDocx(zip: ArquivoZipSeguro): Map<string, boolean> {
  const mapa = new Map<string, boolean>();
  const xml = zip.lerTexto("word/numbering.xml");
  if (!xml) return mapa;
  const doc = analisarXml(xml);
  const raiz = doc["w:numbering"] as Record<string, unknown> | undefined;
  if (!raiz) return mapa;

  const abstratos = new Map<string, Map<string, boolean>>();
  for (const abs of listaObjetos(raiz["w:abstractNum"])) {
    const absId = String(abs["@_w:abstractNumId"] ?? "");
    if (!absId) continue;
    const niveis = new Map<string, boolean>();
    for (const lvl of listaObjetos(abs["w:lvl"])) {
      const ilvl = String(lvl["@_w:ilvl"] ?? "0");
      const fmt = String((lvl["w:numFmt"] as Record<string, unknown> | undefined)?.["@_w:val"] ?? "bullet").toLowerCase();
      niveis.set(ilvl, fmt !== "bullet" && fmt !== "none");
    }
    abstratos.set(absId, niveis);
  }

  for (const num of listaObjetos(raiz["w:num"])) {
    const numId = String(num["@_w:numId"] ?? "");
    const absId = String((num["w:abstractNumId"] as Record<string, unknown> | undefined)?.["@_w:val"] ?? "");
    const niveis = abstratos.get(absId);
    if (!numId || !niveis) continue;
    for (const [ilvl, ordenada] of niveis) {
      mapa.set(`${numId}:${ilvl}`, ordenada);
    }
  }
  return mapa;
}

function procurarFilho(nos: NoXmlOrdenado[], tag: string): NoXmlOrdenado | undefined {
  return nos.find((n) => nomeTagOrdenada(n) === tag);
}

function encontrarBlips(nos: NoXmlOrdenado[], saida: string[]): void {
  for (const no of nos) {
    const tag = nomeTagOrdenada(no);
    if (!tag) continue;
    if (tag === "a:blip") {
      const attrs = atributosOrdenados(no);
      const embed = attrs["@_r:embed"];
      if (embed) saida.push(embed);
    } else {
      encontrarBlips(filhosOrdenados(no, tag), saida);
    }
  }
}

function alinhamentoWord(val: string | undefined): AlinhamentoHorizontal | undefined {
  const v = (val ?? "").toLowerCase();
  if (v === "center") return "centro";
  if (v === "right" || v === "end") return "direita";
  if (v === "left" || v === "start") return "esquerda";
  return undefined;
}

function extrairImagemRel(
  zip: ArquivoZipSeguro,
  rel: RelacaoOoxml | undefined,
  contador: { usadas: number; omitidas: number },
): { dadosUri: string } | null {
  if (!rel || rel.externo) return null;
  const caminho = resolverDestinoRelacao("word", rel.destino);
  if (!caminho) return null;
  const mime = mimePorExtensao(caminho);
  if (!mime) return null;
  const bytes = zip.lerBytes(caminho);
  if (!bytes) return null;
  if (bytes.byteLength > MAX_IMAGEM_BYTES || contador.usadas >= MAX_IMAGENS_TOTAL) {
    contador.omitidas++;
    return null;
  }
  contador.usadas++;
  const b64 = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
  return { dadosUri: `data:${mime};base64,${b64}` };
}

function lerTrechosRun(run: NoXmlOrdenado, link?: string): { trechos: TrechoTexto[]; quebraPagina: boolean; blips: string[] } {
  const filhos = filhosOrdenados(run, "w:r");
  const rPr = procurarFilho(filhos, "w:rPr");
  const rPrFilhos = rPr ? filhosOrdenados(rPr, "w:rPr") : [];

  const flagAtiva = (tag: string): boolean => {
    const no = procurarFilho(rPrFilhos, tag);
    if (!no) return false;
    const val = atributosOrdenados(no)["@_w:val"];
    return val === undefined || (val !== "0" && val.toLowerCase() !== "false" && val.toLowerCase() !== "none");
  };

  const negrito = flagAtiva("w:b");
  const italico = flagAtiva("w:i");
  const sublinhado = flagAtiva("w:u");
  const rFonts = procurarFilho(rPrFilhos, "w:rFonts");
  const fonte = String(atributosOrdenados(rFonts ?? {})["@_w:ascii"] ?? "").toLowerCase();
  const codigo = /mono|consolas|courier|menlo/i.test(fonte);

  let texto = "";
  let quebraPagina = false;
  const blips: string[] = [];

  for (const f of filhos) {
    const tag = nomeTagOrdenada(f);
    if (tag === "w:t" || tag === "w:delText") {
      texto += textoOrdenado(filhosOrdenados(f, tag));
    } else if (tag === "w:tab") {
      texto += "    ";
    } else if (tag === "w:br") {
      const tipo = atributosOrdenados(f)["@_w:type"];
      if (tipo === "page") quebraPagina = true;
      else texto += "\n";
    } else if (tag === "w:drawing" || tag === "w:pict") {
      encontrarBlips(filhosOrdenados(f, tag), blips);
    }
  }

  const trechos: TrechoTexto[] = texto
    ? [
        {
          texto,
          ...(negrito ? { negrito: true } : {}),
          ...(italico ? { italico: true } : {}),
          ...(sublinhado ? { sublinhado: true } : {}),
          ...(codigo ? { codigo: true } : {}),
          ...(link ? { link } : {}),
        },
      ]
    : [];

  return { trechos, quebraPagina, blips };
}

function lerParagrafo(
  pNo: NoXmlOrdenado,
  estilos: Map<string, InfoEstiloDocx>,
  numeracao: Map<string, boolean>,
  rels: Map<string, RelacaoOoxml>,
): {
  trechos: TrechoTexto[];
  nivelTitulo?: 1 | 2 | 3 | 4 | 5 | 6;
  lista?: { nivel: number; ordenada: boolean };
  citacao: boolean;
  codigo: boolean;
  alinhar?: AlinhamentoHorizontal;
  quebraAntes: boolean;
  quebraDepois: boolean;
  blips: string[];
} {
  const filhos = filhosOrdenados(pNo, "w:p");
  const pPr = procurarFilho(filhos, "w:pPr");
  const pPrFilhos = pPr ? filhosOrdenados(pPr, "w:pPr") : [];

  const pStyleNo = procurarFilho(pPrFilhos, "w:pStyle");
  const styleId = String(atributosOrdenados(pStyleNo ?? {})["@_w:val"] ?? "").toLowerCase();
  const infoEstilo = styleId ? estilos.get(styleId) : undefined;

  let nivelTitulo = infoEstilo?.nivelTitulo;
  if (!nivelTitulo) {
    const outNo = procurarFilho(pPrFilhos, "w:outlineLvl");
    const outVal = atributosOrdenados(outNo ?? {})["@_w:val"];
    if (outVal !== undefined) {
      const n = Number.parseInt(outVal, 10);
      if (Number.isFinite(n) && n >= 0 && n <= 5) nivelTitulo = (n + 1) as 1 | 2 | 3 | 4 | 5 | 6;
    }
  }
  if (!nivelTitulo && styleId) {
    const m = /^(?:heading|ttulo|titulo|título)(\d)$/i.exec(styleId);
    if (m) nivelTitulo = Math.min(6, Math.max(1, Number.parseInt(m[1]!, 10))) as 1 | 2 | 3 | 4 | 5 | 6;
  }

  let lista: { nivel: number; ordenada: boolean } | undefined;
  const numPr = procurarFilho(pPrFilhos, "w:numPr");
  if (numPr && !nivelTitulo) {
    const numFilhos = filhosOrdenados(numPr, "w:numPr");
    const ilvl = Number.parseInt(atributosOrdenados(procurarFilho(numFilhos, "w:ilvl") ?? {})["@_w:val"] ?? "0", 10) || 0;
    const numId = atributosOrdenados(procurarFilho(numFilhos, "w:numId") ?? {})["@_w:val"] ?? "";
    if (numId && numId !== "0") {
      const ordenada = numeracao.get(`${numId}:${ilvl}`) ?? false;
      lista = { nivel: Math.max(0, Math.min(5, ilvl)), ordenada };
    }
  }

  const jcNo = procurarFilho(pPrFilhos, "w:jc");
  const alinhar = alinhamentoWord(atributosOrdenados(jcNo ?? {})["@_w:val"]);
  const quebraAntes = Boolean(procurarFilho(pPrFilhos, "w:pageBreakBefore"));
  const pBdr = procurarFilho(pPrFilhos, "w:pBdr");
  const temBordaEsquerda = Boolean(pBdr && procurarFilho(filhosOrdenados(pBdr, "w:pBdr"), "w:left"));
  const pShd = procurarFilho(pPrFilhos, "w:shd");
  const temFundo = Boolean(pShd && atributosOrdenados(pShd)["@_w:fill"] && atributosOrdenados(pShd)["@_w:fill"] !== "auto");

  const trechos: TrechoTexto[] = [];
  const blips: string[] = [];
  let quebraDepois = false;

  for (const f of filhos) {
    const tag = nomeTagOrdenada(f);
    if (tag === "w:r") {
      const res = lerTrechosRun(f);
      trechos.push(...res.trechos);
      blips.push(...res.blips);
      if (res.quebraPagina) quebraDepois = true;
    } else if (tag === "w:hyperlink") {
      const rId = atributosOrdenados(f)["@_r:id"];
      const rel = rId ? rels.get(rId) : undefined;
      const link = sanitizarLink(rel?.destino);
      for (const hf of filhosOrdenados(f, "w:hyperlink")) {
        if (nomeTagOrdenada(hf) === "w:r") {
          const res = lerTrechosRun(hf, link);
          trechos.push(...res.trechos);
          blips.push(...res.blips);
        }
      }
    }
  }

  const fundidos = fundirTrechosTexto(trechos);
  const tudoCodigo = fundidos.length > 0 && fundidos.every((t) => Boolean(t.codigo) || !t.texto.trim());

  return {
    trechos: fundidos,
    nivelTitulo,
    lista,
    citacao: Boolean(infoEstilo?.citacao) || (temBordaEsquerda && !nivelTitulo && !lista),
    codigo: Boolean(infoEstilo?.codigo) || (tudoCodigo && temFundo && !nivelTitulo && !lista),
    alinhar,
    quebraAntes,
    quebraDepois,
    blips,
  };
}

function lerTabelaDocx(
  tblNo: NoXmlOrdenado,
  estilos: Map<string, InfoEstiloDocx>,
  numeracao: Map<string, boolean>,
  rels: Map<string, RelacaoOoxml>,
): BlocoDocumento {
  const linhas: LinhaTabelaDocumento[] = [];
  let cabecalho = false;

  for (const filho of filhosOrdenados(tblNo, "w:tbl")) {
    if (nomeTagOrdenada(filho) !== "w:tr") continue;
    const trFilhos = filhosOrdenados(filho, "w:tr");
    const trPr = procurarFilho(trFilhos, "w:trPr");
    if (linhas.length === 0 && trPr && procurarFilho(filhosOrdenados(trPr, "w:trPr"), "w:tblHeader")) {
      cabecalho = true;
    }

    const celulas: CelulaTabelaDocumento[] = [];
    for (const tc of trFilhos) {
      if (nomeTagOrdenada(tc) !== "w:tc") continue;
      const tcFilhos = filhosOrdenados(tc, "w:tc");
      const tcPr = procurarFilho(tcFilhos, "w:tcPr");
      const tcPrFilhos = tcPr ? filhosOrdenados(tcPr, "w:tcPr") : [];

      const spanNo = procurarFilho(tcPrFilhos, "w:gridSpan");
      const colSpan = Number.parseInt(atributosOrdenados(spanNo ?? {})["@_w:val"] ?? "1", 10);
      const shdNo = procurarFilho(tcPrFilhos, "w:shd");
      const fill = atributosOrdenados(shdNo ?? {})["@_w:fill"];
      const fundo =
        fill && /^[0-9a-fA-F]{6}$/.test(fill) && fill.toLowerCase() !== "ffffff" && fill.toLowerCase() !== "auto"
          ? `#${fill.toLowerCase()}`
          : undefined;

      const trechosCelula: TrechoTexto[] = [];
      let alinhar: AlinhamentoHorizontal | undefined;
      for (const p of tcFilhos) {
        if (nomeTagOrdenada(p) !== "w:p") continue;
        const parsed = lerParagrafo(p, estilos, numeracao, rels);
        if (!alinhar && parsed.alinhar) alinhar = parsed.alinhar;
        if (trechosCelula.length > 0 && parsed.trechos.length > 0) {
          trechosCelula.push({ texto: "\n" });
        }
        trechosCelula.push(...parsed.trechos);
      }

      const fundidos = fundirTrechosTexto(trechosCelula);
      const tudoNegrito = fundidos.length > 0 && fundidos.every((t) => t.negrito);
      celulas.push({
        trechos: fundidos,
        ...(tudoNegrito ? { negrito: true } : {}),
        ...(fundo ? { fundo } : {}),
        ...(alinhar ? { alinhar } : {}),
        ...(colSpan > 1 ? { colSpan } : {}),
      });
    }
    if (celulas.length > 0) linhas.push({ celulas });
  }

  return { tipo: "tabela", cabecalho: cabecalho || linhas.length > 1, linhas };
}

export function lerDocx(bytes: Uint8Array): PreviaTexto {
  const zip = abrirZipSeguro(bytes, { extensao: ".docx" });
  const docXml = zip.lerTexto("word/document.xml");
  if (!docXml) {
    throw new ErroDocumento("invalido", "Este arquivo não parece ser um documento Word (.docx) válido.");
  }

  const estilos = lerEstilosDocx(zip);
  const numeracao = lerNumeracaoDocx(zip);
  const rels = lerRelacoes(zip, "word/_rels/document.xml.rels");

  const arvore = analisarXmlOrdenado(docXml);
  const docNo = arvore.find((n) => nomeTagOrdenada(n) === "w:document");
  const bodyNo = docNo ? procurarFilho(filhosOrdenados(docNo, "w:document"), "w:body") : undefined;
  if (!bodyNo) {
    throw new ErroDocumento("invalido", "O conteúdo do documento Word está vazio ou corrompido.");
  }

  const blocos: BlocoDocumento[] = [];
  const contadorImagens = { usadas: 0, omitidas: 0 };
  let tituloDoc: string | undefined;
  let contadorTitulos = 0;

  let listaAtual: { ordenada: boolean; itens: ItemListaDocumento[] } | null = null;
  let codigoAtual: string[] | null = null;
  const fecharLista = () => {
    if (listaAtual) {
      blocos.push({ tipo: "lista", ordenada: listaAtual.ordenada, itens: listaAtual.itens });
      listaAtual = null;
    }
  };
  const fecharCodigo = () => {
    if (codigoAtual) {
      blocos.push({ tipo: "codigo", texto: codigoAtual.join("\n") });
      codigoAtual = null;
    }
  };

  for (const no of filhosOrdenados(bodyNo, "w:body")) {
    const tag = nomeTagOrdenada(no);
    if (tag === "w:p") {
      const p = lerParagrafo(no, estilos, numeracao, rels);
      if (p.quebraAntes) {
        fecharLista();
        fecharCodigo();
        blocos.push({ tipo: "quebra_pagina" });
      }

      if (p.lista && p.trechos.length > 0) {
        fecharCodigo();
        if (!listaAtual || listaAtual.ordenada !== p.lista.ordenada) {
          fecharLista();
          listaAtual = { ordenada: p.lista.ordenada, itens: [] };
        }
        listaAtual.itens.push({ nivel: p.lista.nivel, trechos: p.trechos });
      } else if (p.codigo && p.trechos.length > 0) {
        fecharLista();
        if (!codigoAtual) codigoAtual = [];
        codigoAtual.push(textoDeTrechos(p.trechos));
      } else {
        fecharLista();
        fecharCodigo();
        if (p.nivelTitulo && p.trechos.length > 0) {
          contadorTitulos++;
          const texto = textoDeTrechos(p.trechos).trim();
          if (!tituloDoc && p.nivelTitulo === 1) tituloDoc = texto;
          blocos.push({
            tipo: "titulo",
            nivel: p.nivelTitulo,
            id: slugTituloDocumento(texto, contadorTitulos),
            trechos: p.trechos,
          });
        } else if (p.citacao && p.trechos.length > 0) {
          blocos.push({ tipo: "citacao", trechos: p.trechos });
        } else if (p.trechos.length > 0) {
          blocos.push({
            tipo: "paragrafo",
            ...(p.alinhar ? { alinhar: p.alinhar } : {}),
            trechos: p.trechos,
          });
        }
      }

      for (const rId of p.blips) {
        fecharLista();
        fecharCodigo();
        const img = extrairImagemRel(zip, rels.get(rId), contadorImagens);
        if (img) blocos.push({ tipo: "imagem", dadosUri: img.dadosUri });
      }

      if (p.quebraDepois) {
        fecharLista();
        fecharCodigo();
        blocos.push({ tipo: "quebra_pagina" });
      }
    } else if (tag === "w:tbl") {
      fecharLista();
      fecharCodigo();
      blocos.push(lerTabelaDocx(no, estilos, numeracao, rels));
    }
  }
  fecharLista();
  fecharCodigo();

  return {
    tipo: "texto",
    ...(tituloDoc ? { titulo: tituloDoc } : {}),
    blocos,
    ...(contadorImagens.omitidas > 0 ? { imagensOmitidas: contadorImagens.omitidas } : {}),
  };
}
