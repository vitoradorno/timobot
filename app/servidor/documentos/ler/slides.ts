import type {
  AlinhamentoHorizontal,
  CaixaSlide,
  CelulaTabelaSlide,
  ParagrafoSlide,
  PreviaSlides,
  SlidePrevia,
  TrechoSlide,
} from "../../../compartilhado/documento.ts";
import { ErroDocumento } from "./erros.ts";
import {
  analisarXml,
  analisarXmlOrdenado,
  atributosOrdenados,
  filhosOrdenados,
  lerRelacoes,
  listaObjetos,
  nomeTagOrdenada,
  resolverDestinoRelacao,
  textoOrdenado,
  type NoXmlOrdenado,
  type RelacaoOoxml,
} from "./xml.ts";
import { abrirZipSeguro, type ArquivoZipSeguro } from "./zip.ts";

const MAX_IMAGEM_BYTES = 2 * 1024 * 1024;
const MAX_IMAGENS_TOTAL = 20;
const EMU_LARGURA_PADRAO = 12_192_000; // 16:9 widescreen (13.333 in)
const EMU_ALTURA_PADRAO = 6_858_000; // 7.5 in

const MIME_IMAGEM: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
};

function limitar01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function procurarFilho(nos: NoXmlOrdenado[], tag: string): NoXmlOrdenado | undefined {
  return nos.find((n) => nomeTagOrdenada(n) === tag);
}

function lerTemaPptx(zip: ArquivoZipSeguro): Map<string, string> {
  const cores = new Map<string, string>([
    ["dk1", "#1c1c1c"],
    ["lt1", "#ffffff"],
    ["dk2", "#334155"],
    ["lt2", "#f5f5f5"],
    ["tx1", "#1c1c1c"],
    ["bg1", "#ffffff"],
    ["accent1", "#016ee4"],
    ["accent2", "#fe9301"],
  ]);
  const xml = zip.lerTexto("ppt/theme/theme1.xml");
  if (!xml) return cores;
  try {
    const doc = analisarXml(xml);
    const theme = doc["a:theme"] as Record<string, unknown> | undefined;
    const clr = (theme?.["a:themeElements"] as Record<string, unknown> | undefined)?.["a:clrScheme"] as
      | Record<string, unknown>
      | undefined;
    if (!clr) return cores;
    for (const chave of ["dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6"]) {
      const no = clr[`a:${chave}`] as Record<string, unknown> | undefined;
      const srgb = (no?.["a:srgbClr"] as Record<string, unknown> | undefined)?.["@_val"];
      const sys = (no?.["a:sysClr"] as Record<string, unknown> | undefined)?.["@_lastClr"];
      const val = typeof srgb === "string" ? srgb : typeof sys === "string" ? sys : null;
      if (val && /^[0-9a-fA-F]{6}$/.test(val)) {
        cores.set(chave, `#${val.toLowerCase()}`);
      }
    }
    cores.set("tx1", cores.get("dk1") ?? "#1c1c1c");
    cores.set("bg1", cores.get("lt1") ?? "#ffffff");
  } catch {
    // Usa cores padrão do tema.
  }
  return cores;
}

function extrairCorFillOrdenado(nos: NoXmlOrdenado[], tema: Map<string, string>): string | undefined {
  const solid = procurarFilho(nos, "a:solidFill");
  if (!solid) return undefined;
  const filhos = filhosOrdenados(solid, "a:solidFill");
  const srgb = procurarFilho(filhos, "a:srgbClr");
  if (srgb) {
    const val = atributosOrdenados(srgb)["@_val"];
    if (val && /^[0-9a-fA-F]{6}$/.test(val)) return `#${val.toLowerCase()}`;
  }
  const scheme = procurarFilho(filhos, "a:schemeClr");
  if (scheme) {
    const val = atributosOrdenados(scheme)["@_val"];
    if (val && tema.has(val)) return tema.get(val);
  }
  return undefined;
}

function extrairXfrm(nos: NoXmlOrdenado[]): { x: number; y: number; cx: number; cy: number } | null {
  const xfrm = procurarFilho(nos, "a:xfrm") ?? procurarFilho(nos, "p:xfrm");
  if (!xfrm) return null;
  const tag = nomeTagOrdenada(xfrm)!;
  const filhos = filhosOrdenados(xfrm, tag);
  const off = procurarFilho(filhos, "a:off");
  const ext = procurarFilho(filhos, "a:ext");
  if (!off || !ext) return null;
  const x = Number.parseFloat(atributosOrdenados(off)["@_x"] ?? "0");
  const y = Number.parseFloat(atributosOrdenados(off)["@_y"] ?? "0");
  const cx = Number.parseFloat(atributosOrdenados(ext)["@_cx"] ?? "0");
  const cy = Number.parseFloat(atributosOrdenados(ext)["@_cy"] ?? "0");
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || cx <= 0 || cy <= 0) return null;
  return { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0, cx, cy };
}

function alinhamentoPptx(val: string | undefined): AlinhamentoHorizontal | undefined {
  if (val === "ctr") return "centro";
  if (val === "r") return "direita";
  if (val === "l") return "esquerda";
  return undefined;
}

function extrairParagrafosTxBody(txBody: NoXmlOrdenado, tema: Map<string, string>): ParagrafoSlide[] {
  const paragrafos: ParagrafoSlide[] = [];
  const tagCorpo = nomeTagOrdenada(txBody)!;
  for (const filho of filhosOrdenados(txBody, tagCorpo)) {
    if (nomeTagOrdenada(filho) !== "a:p") continue;
    const pFilhos = filhosOrdenados(filho, "a:p");
    const pPr = procurarFilho(pFilhos, "a:pPr");
    const pPrAttrs = atributosOrdenados(pPr ?? {});
    const pPrFilhos = pPr ? filhosOrdenados(pPr, "a:pPr") : [];
    const alinhar = alinhamentoPptx(pPrAttrs["@_algn"]);
    const marcador = Boolean(
      procurarFilho(pPrFilhos, "a:buChar") || procurarFilho(pPrFilhos, "a:buAutoNum"),
    );

    const trechos: TrechoSlide[] = [];
    for (const r of pFilhos) {
      const rTag = nomeTagOrdenada(r);
      if (rTag === "a:r") {
        const rFilhos = filhosOrdenados(r, "a:r");
        const tNo = procurarFilho(rFilhos, "a:t");
        if (!tNo) continue;
        const texto = textoOrdenado(filhosOrdenados(tNo, "a:t"));
        if (!texto) continue;
        const rPr = procurarFilho(rFilhos, "a:rPr");
        const rAttrs = atributosOrdenados(rPr ?? {});
        const rPrFilhos = rPr ? filhosOrdenados(rPr, "a:rPr") : [];
        const szBruto = Number.parseInt(rAttrs["@_sz"] ?? "", 10);
        const tamanhoPt = Number.isFinite(szBruto) && szBruto > 0 ? Math.round(szBruto / 100) : undefined;
        const negrito = rAttrs["@_b"] === "1" || rAttrs["@_b"] === "true";
        const italico = rAttrs["@_i"] === "1" || rAttrs["@_i"] === "true";
        const cor = extrairCorFillOrdenado(rPrFilhos, tema);
        trechos.push({
          texto,
          ...(tamanhoPt ? { tamanhoPt } : {}),
          ...(negrito ? { negrito: true } : {}),
          ...(italico ? { italico: true } : {}),
          ...(cor ? { cor } : {}),
        });
      } else if (rTag === "a:br") {
        trechos.push({ texto: "\n" });
      }
    }

    if (trechos.length > 0) {
      paragrafos.push({
        ...(alinhar ? { alinhar } : {}),
        ...(marcador ? { marcador: true } : {}),
        trechos,
      });
    }
  }
  return paragrafos;
}

function extrairTabelaPptx(
  tblNo: NoXmlOrdenado,
  caixa: { x: number; y: number; largura: number; altura: number },
  tema: Map<string, string>,
): CaixaSlide | null {
  const linhas: Array<{ celulas: CelulaTabelaSlide[] }> = [];
  for (const tr of filhosOrdenados(tblNo, "a:tbl")) {
    if (nomeTagOrdenada(tr) !== "a:tr") continue;
    const celulas: CelulaTabelaSlide[] = [];
    for (const tc of filhosOrdenados(tr, "a:tr")) {
      if (nomeTagOrdenada(tc) !== "a:tc") continue;
      const tcFilhos = filhosOrdenados(tc, "a:tc");
      const txBody = procurarFilho(tcFilhos, "a:txBody");
      const tcPr = procurarFilho(tcFilhos, "a:tcPr");
      const fundo = tcPr ? extrairCorFillOrdenado(filhosOrdenados(tcPr, "a:tcPr"), tema) : undefined;

      const parags = txBody ? extrairParagrafosTxBody(txBody, tema) : [];
      const texto = parags.map((p) => p.trechos.map((t) => t.texto).join("")).join("\n").trim();
      const primeiroTrecho = parags[0]?.trechos[0];
      celulas.push({
        texto,
        ...(primeiroTrecho?.negrito ? { negrito: true } : {}),
        ...(fundo ? { fundo } : {}),
        ...(primeiroTrecho?.cor ? { cor: primeiroTrecho.cor } : {}),
        ...(parags[0]?.alinhar ? { alinhar: parags[0].alinhar } : {}),
      });
    }
    if (celulas.length > 0) linhas.push({ celulas });
  }
  if (linhas.length === 0) return null;
  return { tipo: "tabela", ...caixa, linhas };
}

function pastaDe(caminho: string): string {
  const i = caminho.lastIndexOf("/");
  return i >= 0 ? caminho.slice(0, i) : "";
}

function caminhoRelsDe(caminho: string): string {
  const i = caminho.lastIndexOf("/");
  if (i < 0) return `_rels/${caminho}.rels`;
  return `${caminho.slice(0, i)}/_rels/${caminho.slice(i + 1)}.rels`;
}

function extrairFundoSlide(raiz: NoXmlOrdenado, tema: Map<string, string>): string | undefined {
  const tagRaiz = nomeTagOrdenada(raiz);
  if (!tagRaiz) return undefined;
  const cSld = procurarFilho(filhosOrdenados(raiz, tagRaiz), "p:cSld");
  if (!cSld) return undefined;
  const bg = procurarFilho(filhosOrdenados(cSld, "p:cSld"), "p:bg");
  if (!bg) return undefined;
  const bgPr = procurarFilho(filhosOrdenados(bg, "p:bg"), "p:bgPr");
  if (!bgPr) return undefined;
  return extrairCorFillOrdenado(filhosOrdenados(bgPr, "p:bgPr"), tema);
}

function extrairNotas(zip: ArquivoZipSeguro, caminhoNotas: string): string | undefined {
  const xml = zip.lerTexto(caminhoNotas);
  if (!xml) return undefined;
  try {
    const arvore = analisarXmlOrdenado(xml);
    const textos: string[] = [];
    const andar = (nos: NoXmlOrdenado[]) => {
      for (const n of nos) {
        const tag = nomeTagOrdenada(n);
        if (!tag) continue;
        // Ignora campos automáticos de número de slide, data, hora, rodapé e cabeçalho dentro das notas.
        if (tag === "a:fld") {
          const tipoFld = (atributosOrdenados(n)["@_type"] ?? "").toLowerCase();
          if (
            tipoFld === "slidenum" ||
            tipoFld.startsWith("datetime") ||
            tipoFld === "footer" ||
            tipoFld === "header"
          ) {
            continue;
          }
        }
        if (tag === "p:sp") {
          const filhosSp = filhosOrdenados(n, tag);
          const nvSpPr = procurarFilho(filhosSp, "p:nvSpPr");
          const nvPr = nvSpPr ? procurarFilho(filhosOrdenados(nvSpPr, "p:nvSpPr"), "p:nvPr") : undefined;
          const ph = nvPr ? procurarFilho(filhosOrdenados(nvPr, "p:nvPr"), "p:ph") : undefined;
          const tipoPh = (atributosOrdenados(ph ?? {})["@_type"] ?? "").toLowerCase();
          if (tipoPh === "sldnum" || tipoPh === "dt" || tipoPh === "ftr" || tipoPh === "hdr") {
            continue;
          }
          andar(filhosSp);
        } else if (tag === "a:t") {
          const t = textoOrdenado(filhosOrdenados(n, tag));
          if (t) textos.push(t);
        } else if (tag === "a:p") {
          const antes = textos.length;
          andar(filhosOrdenados(n, tag));
          if (textos.length > antes) textos.push("\n");
        } else {
          andar(filhosOrdenados(n, tag));
        }
      }
    };
    andar(arvore);
    const limpo = textos.join("").replace(/\n{3,}/g, "\n\n").trim();
    // Ignora quando a nota só tem o número do slide solto
    if (!limpo || /^\d+$/.test(limpo)) return undefined;
    return limpo;
  } catch {
    return undefined;
  }
}

export function lerPptx(bytes: Uint8Array): PreviaSlides {
  const zip = abrirZipSeguro(bytes, { extensao: ".pptx" });
  const presXml = zip.lerTexto("ppt/presentation.xml");
  if (!presXml) {
    throw new ErroDocumento("invalido", "Este arquivo não parece ser uma apresentação PowerPoint (.pptx) válida.");
  }

  const presDoc = analisarXml(presXml);
  const pres = presDoc["p:presentation"] as Record<string, unknown> | undefined;
  const sldSz = pres?.["p:sldSz"] as Record<string, unknown> | undefined;
  const larguraSlide = Number.parseFloat(String(sldSz?.["@_cx"] ?? EMU_LARGURA_PADRAO)) || EMU_LARGURA_PADRAO;
  const alturaSlide = Number.parseFloat(String(sldSz?.["@_cy"] ?? EMU_ALTURA_PADRAO)) || EMU_ALTURA_PADRAO;
  const proporcao = larguraSlide / alturaSlide;

  const presRels = lerRelacoes(zip, "ppt/_rels/presentation.xml.rels");
  const tema = lerTemaPptx(zip);
  const sldIds = listaObjetos(
    (pres?.["p:sldIdLst"] as Record<string, unknown> | undefined)?.["p:sldId"],
  );

  const slides: SlidePrevia[] = [];
  const contadorImagens = { usadas: 0 };

  const extrairCaixaImagem = (
    zipRef: ArquivoZipSeguro,
    relsSlide: Map<string, RelacaoOoxml>,
    pastaSlide: string,
    rId: string,
    box: { x: number; y: number; largura: number; altura: number },
  ): CaixaSlide | null => {
    const rel = relsSlide.get(rId);
    if (!rel || rel.externo) return null;
    const caminho = resolverDestinoRelacao(pastaSlide, rel.destino);
    if (!caminho) return null;
    const ext = caminho.slice(caminho.lastIndexOf(".")).toLowerCase();
    const mime = MIME_IMAGEM[ext];
    if (!mime) return null;
    const imgBytes = zipRef.lerBytes(caminho);
    if (!imgBytes || imgBytes.byteLength > MAX_IMAGEM_BYTES || contadorImagens.usadas >= MAX_IMAGENS_TOTAL) {
      return null;
    }
    contadorImagens.usadas++;
    const b64 = Buffer.from(imgBytes.buffer, imgBytes.byteOffset, imgBytes.byteLength).toString("base64");
    return { tipo: "imagem", ...box, dadosUri: `data:${mime};base64,${b64}` };
  };

  for (let idx = 0; idx < sldIds.length; idx++) {
    const meta = sldIds[idx]!;
    const rId = String(meta["@_r:id"] ?? "");
    const rel = presRels.get(rId);
    if (!rel || rel.externo) continue;
    const caminhoSlide = resolverDestinoRelacao("ppt", rel.destino);
    if (!caminhoSlide) continue;
    const slideXml = zip.lerTexto(caminhoSlide);
    if (!slideXml) continue;

    const slideRels = lerRelacoes(zip, caminhoRelsDe(caminhoSlide));
    const pastaSlide = pastaDe(caminhoSlide);

    const arvore = analisarXmlOrdenado(slideXml);
    const sldNo = arvore.find((n) => nomeTagOrdenada(n) === "p:sld");
    if (!sldNo) continue;

    let fundo = extrairFundoSlide(sldNo, tema);
    // Notas do apresentador e fallback de fundo pelo layout
    let notas: string | undefined;
    for (const r of slideRels.values()) {
      if (r.externo) continue;
      if (r.tipo.includes("notesSlide")) {
        const camNotas = resolverDestinoRelacao(pastaSlide, r.destino);
        if (camNotas) notas = extrairNotas(zip, camNotas);
      } else if (!fundo && r.tipo.includes("slideLayout")) {
        const camLayout = resolverDestinoRelacao(pastaSlide, r.destino);
        const layoutXml = camLayout ? zip.lerTexto(camLayout) : null;
        if (layoutXml) {
          const layArvore = analisarXmlOrdenado(layoutXml);
          const layNo = layArvore.find((n) => nomeTagOrdenada(n) === "p:sldLayout");
          if (layNo) fundo = extrairFundoSlide(layNo, tema);
        }
      }
    }

    const cSld = procurarFilho(filhosOrdenados(sldNo, "p:sld"), "p:cSld");
    const spTree = cSld ? procurarFilho(filhosOrdenados(cSld, "p:cSld"), "p:spTree") : undefined;
    const caixas: CaixaSlide[] = [];

    const processarArvore = (
      nos: NoXmlOrdenado[],
      escala: { ox: number; oy: number; sx: number; sy: number },
    ) => {
      for (const no of nos) {
        const tag = nomeTagOrdenada(no);
        if (tag === "p:sp") {
          const filhos = filhosOrdenados(no, "p:sp");
          const spPr = procurarFilho(filhos, "p:spPr");
          const spPrFilhos = spPr ? filhosOrdenados(spPr, "p:spPr") : [];
          const xfrm = extrairXfrm(spPrFilhos);
          if (!xfrm) continue;
          const x = limitar01((escala.ox + xfrm.x * escala.sx) / larguraSlide);
          const y = limitar01((escala.oy + xfrm.y * escala.sy) / alturaSlide);
          const largura = limitar01((xfrm.cx * escala.sx) / larguraSlide);
          const altura = limitar01((xfrm.cy * escala.sy) / alturaSlide);

          const fundoForma = extrairCorFillOrdenado(spPrFilhos, tema);
          const txBody = procurarFilho(filhos, "p:txBody");
          const paragrafos = txBody ? extrairParagrafosTxBody(txBody, tema) : [];
          if (paragrafos.length === 0 && !fundoForma) continue;

          const bodyPr = txBody ? procurarFilho(filhosOrdenados(txBody, "p:txBody"), "a:bodyPr") : undefined;
          const anchor = atributosOrdenados(bodyPr ?? {})["@_anchor"];
          const alinharVertical = anchor === "ctr" ? "meio" : anchor === "b" ? "base" : "topo";

          caixas.push({
            tipo: "texto",
            x,
            y,
            largura,
            altura,
            ...(fundoForma ? { fundo: fundoForma } : {}),
            alinharVertical,
            paragrafos,
          });
        } else if (tag === "p:pic") {
          const filhos = filhosOrdenados(no, "p:pic");
          const spPr = procurarFilho(filhos, "p:spPr");
          const xfrm = spPr ? extrairXfrm(filhosOrdenados(spPr, "p:spPr")) : null;
          const blipFill = procurarFilho(filhos, "p:blipFill");
          const blip = blipFill ? procurarFilho(filhosOrdenados(blipFill, "p:blipFill"), "a:blip") : undefined;
          const rIdImg = atributosOrdenados(blip ?? {})["@_r:embed"];
          if (!xfrm || !rIdImg) continue;

          const box = {
            x: limitar01((escala.ox + xfrm.x * escala.sx) / larguraSlide),
            y: limitar01((escala.oy + xfrm.y * escala.sy) / alturaSlide),
            largura: limitar01((xfrm.cx * escala.sx) / larguraSlide),
            altura: limitar01((xfrm.cy * escala.sy) / alturaSlide),
          };
          const caixaImg = extrairCaixaImagem(zip, slideRels, pastaSlide, rIdImg, box);
          if (caixaImg) caixas.push(caixaImg);
        } else if (tag === "p:graphicFrame") {
          const filhos = filhosOrdenados(no, "p:graphicFrame");
          const xfrm = extrairXfrm(filhos);
          const graphic = procurarFilho(filhos, "a:graphic");
          const gData = graphic ? procurarFilho(filhosOrdenados(graphic, "a:graphic"), "a:graphicData") : undefined;
          const tbl = gData ? procurarFilho(filhosOrdenados(gData, "a:graphicData"), "a:tbl") : undefined;
          if (!xfrm || !tbl) continue;

          const box = {
            x: limitar01((escala.ox + xfrm.x * escala.sx) / larguraSlide),
            y: limitar01((escala.oy + xfrm.y * escala.sy) / alturaSlide),
            largura: limitar01((xfrm.cx * escala.sx) / larguraSlide),
            altura: limitar01((xfrm.cy * escala.sy) / alturaSlide),
          };
          const caixaTab = extrairTabelaPptx(tbl, box, tema);
          if (caixaTab) caixas.push(caixaTab);
        } else if (tag === "p:grpSp") {
          const filhos = filhosOrdenados(no, "p:grpSp");
          const grpPr = procurarFilho(filhos, "p:grpSpPr");
          const xfrmNo = grpPr ? procurarFilho(filhosOrdenados(grpPr, "p:grpSpPr"), "a:xfrm") : undefined;
          if (!xfrmNo) {
            processarArvore(filhos, escala);
            continue;
          }
          const xfFilhos = filhosOrdenados(xfrmNo, "a:xfrm");
          const off = atributosOrdenados(procurarFilho(xfFilhos, "a:off") ?? {});
          const ext = atributosOrdenados(procurarFilho(xfFilhos, "a:ext") ?? {});
          const chOff = atributosOrdenados(procurarFilho(xfFilhos, "a:chOff") ?? {});
          const chExt = atributosOrdenados(procurarFilho(xfFilhos, "a:chExt") ?? {});

          const gx = Number.parseFloat(off["@_x"] ?? "0") || 0;
          const gy = Number.parseFloat(off["@_y"] ?? "0") || 0;
          const gcx = Number.parseFloat(ext["@_cx"] ?? "1") || 1;
          const gcy = Number.parseFloat(ext["@_cy"] ?? "1") || 1;
          const cx0 = Number.parseFloat(chOff["@_x"] ?? "0") || 0;
          const cy0 = Number.parseFloat(chOff["@_y"] ?? "0") || 0;
          const ccx = Number.parseFloat(chExt["@_cx"] ?? String(gcx)) || gcx;
          const ccy = Number.parseFloat(chExt["@_cy"] ?? String(gcy)) || gcy;

          const nsx = escala.sx * (gcx / ccx);
          const nsy = escala.sy * (gcy / ccy);
          processarArvore(filhos, {
            ox: escala.ox + gx * escala.sx - cx0 * nsx,
            oy: escala.oy + gy * escala.sy - cy0 * nsy,
            sx: nsx,
            sy: nsy,
          });
        }
      }
    };

    if (spTree) {
      processarArvore(filhosOrdenados(spTree, "p:spTree"), { ox: 0, oy: 0, sx: 1, sy: 1 });
    }

    slides.push({
      numero: slides.length + 1,
      fundo: fundo ?? "#ffffff",
      caixas,
      ...(notas ? { notas } : {}),
    });
  }

  return {
    tipo: "slides",
    proporcao: Number.isFinite(proporcao) && proporcao > 0.3 && proporcao < 4 ? proporcao : 16 / 9,
    slides,
  };
}
