import { XMLParser } from "fast-xml-parser";
import { ErroDocumento } from "./erros.ts";
import { validarCaminhoZip, type ArquivoZipSeguro } from "./zip.ts";

/** Recusa qualquer XML que declare entidades (bloqueia XXE e expansão exponencial). */
export function validarXmlSeguro(xml: string): void {
  if (/<!ENTITY\b/i.test(xml)) {
    throw new ErroDocumento("seguranca", "Este arquivo contém declarações XML bloqueadas por segurança.");
  }
}

const parserObjeto = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  processEntities: false,
  htmlEntities: false,
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  allowBooleanAttributes: true,
});

const parserOrdenado = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  preserveOrder: true,
  processEntities: false,
  htmlEntities: false,
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  allowBooleanAttributes: true,
});

export type NoXmlOrdenado = {
  ":@"?: Record<string, string>;
  [chave: string]: unknown;
};

/** Decodifica apenas as 5 entidades básicas do XML e referências numéricas simples, sem expansão customizada. */
export function decodificarEntidadesBasicas(texto: string): string {
  if (!texto.includes("&")) return texto;
  return texto.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_m, ent: string) => {
    switch (ent) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      default: {
        if (ent.startsWith("#x")) {
          const cp = Number.parseInt(ent.slice(2), 16);
          return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
        }
        if (ent.startsWith("#")) {
          const cp = Number.parseInt(ent.slice(1), 10);
          return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
        }
        return "";
      }
    }
  });
}

export function analisarXml(xml: string): Record<string, unknown> {
  validarXmlSeguro(xml);
  try {
    return parserObjeto.parse(xml) as Record<string, unknown>;
  } catch {
    throw new ErroDocumento("invalido", "O conteúdo XML do arquivo está corrompido.");
  }
}

export function analisarXmlOrdenado(xml: string): NoXmlOrdenado[] {
  validarXmlSeguro(xml);
  try {
    const res = parserOrdenado.parse(xml);
    return Array.isArray(res) ? (res as NoXmlOrdenado[]) : [];
  } catch {
    throw new ErroDocumento("invalido", "O conteúdo XML do arquivo está corrompido.");
  }
}

export function comoLista<T>(valor: T | T[] | undefined | null): T[] {
  if (valor === undefined || valor === null) return [];
  return Array.isArray(valor) ? valor : [valor];
}

export function listaObjetos(valor: unknown): Record<string, unknown>[] {
  if (!valor) return [];
  const arr = Array.isArray(valor) ? valor : [valor];
  return arr.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
}

export function nomeTagOrdenada(no: NoXmlOrdenado): string | null {
  for (const chave of Object.keys(no)) {
    if (chave !== ":@" && chave !== "#text") return chave;
  }
  return null;
}

export function filhosOrdenados(no: NoXmlOrdenado, tag?: string): NoXmlOrdenado[] {
  const nome = tag ?? nomeTagOrdenada(no);
  if (!nome) return [];
  const valor = no[nome];
  return Array.isArray(valor) ? (valor as NoXmlOrdenado[]) : [];
}

export function atributosOrdenados(no: NoXmlOrdenado): Record<string, string> {
  return no[":@"] ?? {};
}

export function textoOrdenado(nos: NoXmlOrdenado[]): string {
  let out = "";
  for (const no of nos) {
    if (typeof no["#text"] === "string") {
      out += decodificarEntidadesBasicas(no["#text"]);
    }
  }
  return out;
}

export interface RelacaoOoxml {
  id: string;
  tipo: string;
  destino: string;
  externo: boolean;
}

/** Lê um arquivo `.rels` do OOXML. Relações externas nunca são buscadas na rede. */
export function lerRelacoes(zip: ArquivoZipSeguro, caminhoRels: string): Map<string, RelacaoOoxml> {
  const mapa = new Map<string, RelacaoOoxml>();
  const texto = zip.lerTexto(caminhoRels);
  if (!texto) return mapa;

  const doc = analisarXml(texto);
  const raiz = doc["Relationships"] as Record<string, unknown> | undefined;
  const itens = comoLista(raiz?.["Relationship"] as Record<string, unknown> | Record<string, unknown>[] | undefined);

  for (const rel of itens) {
    const id = String(rel["@_Id"] ?? "");
    const tipo = String(rel["@_Type"] ?? "");
    const destino = decodificarEntidadesBasicas(String(rel["@_Target"] ?? ""));
    const externo = String(rel["@_TargetMode"] ?? "").toLowerCase() === "external";
    if (id && destino) {
      mapa.set(id, { id, tipo, destino, externo });
    }
  }
  return mapa;
}

/** Resolve um destino interno de relação relativa à pasta base do arquivo XML dono da relação. */
export function resolverDestinoRelacao(pastaBase: string, destino: string): string | null {
  if (!destino || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(destino)) return null;
  const limpo = destino.replace(/\\/g, "/");
  const partes = (limpo.startsWith("/") ? limpo.slice(1) : `${pastaBase}/${limpo}`).split("/");
  const pilha: string[] = [];
  for (const p of partes) {
    if (!p || p === ".") continue;
    if (p === "..") {
      if (pilha.length === 0) return null;
      pilha.pop();
    } else {
      pilha.push(p);
    }
  }
  const caminho = pilha.join("/");
  try {
    return validarCaminhoZip(caminho);
  } catch {
    return null;
  }
}

/** Só aceita links seguros (http, https, mailto). Bloqueia javascript:, data:, file:, etc. */
export function sanitizarLink(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const limpo = url.trim();
  if (/^(https?:|mailto:)/i.test(limpo)) return limpo;
  return undefined;
}
