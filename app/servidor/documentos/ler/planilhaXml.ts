/**
 * Atalhos para as duas partes de um .xlsx que crescem com a planilha: as linhas e os textos.
 * Transformar tudo em objetos custa segundos numa planilha grande e encosta no tempo limite da leitura,
 * então só vira objeto o que vai aparecer na janela pedida. O resto é só percorrido.
 */
import { analisarXml, decodificarEntidadesBasicas, listaObjetos, validarXmlSeguro } from "./xml.ts";

export const ATRIBUTO_LINHA = "timobotLinha";

/** Separa `<sheetData>` do resto da aba (colunas, painéis, junções), que continua pequeno. */
export function separarDadosDaAba(xml: string): { resto: string; dados: string } {
  validarXmlSeguro(xml);
  const abre = /<sheetData(?:\s[^>]*)?>/.exec(xml);
  const fim = xml.lastIndexOf("</sheetData>");
  if (!abre || fim < abre.index) return { resto: xml, dados: "" };
  const inicio = abre.index + abre[0].length;
  return { resto: xml.slice(0, abre.index) + xml.slice(fim + "</sheetData>".length), dados: xml.slice(inicio, fim) };
}

function colunaDaRef(letras: string): number {
  let col = 0;
  for (const letra of letras.toUpperCase()) col = col * 26 + (letra.charCodeAt(0) - 64);
  return col - 1;
}

/** Última coluna usada na linha (0-based), sem abrir as células: elas vêm em ordem de coluna. */
function ultimaColuna(linha: string): number {
  const ultima = Math.max(linha.lastIndexOf("<c "), linha.lastIndexOf("<c>"), linha.lastIndexOf("<c/>"));
  if (ultima < 0) return -1;
  const ref = /^<c\b[^>]*?\sr=["']([A-Za-z]+)\d+["']/.exec(linha.slice(ultima, ultima + 200));
  if (ref) return colunaDaRef(ref[1]!);
  return (linha.match(/<c[\s/>]/g)?.length ?? 0) - 1;
}

/**
 * Percorre todas as linhas para saber o tamanho real da aba e devolve como objetos só as da janela,
 * cada uma com o índice em `@_timobotLinha`.
 */
export function lerLinhasDaAba(
  dados: string,
  inicioLinha: number,
  fimLinha: number,
): { linhas: Record<string, unknown>[]; totalLinhas: number; totalColunas: number } {
  const marcas = [...dados.matchAll(/<row(?=[\s/>])/g)].map((m) => m.index);
  const dentro: string[] = [];
  let totalLinhas = 0;
  let totalColunas = 0;

  for (let i = 0; i < marcas.length; i++) {
    const trecho = dados.slice(marcas[i], marcas[i + 1] ?? dados.length);
    const r = Number.parseInt(/^<row\b[^>]*?\sr=["'](\d+)["']/.exec(trecho)?.[1] ?? "", 10);
    const indice = r > 0 ? r - 1 : i;
    totalLinhas = Math.max(totalLinhas, indice + 1);
    totalColunas = Math.max(totalColunas, ultimaColuna(trecho) + 1);
    if (indice >= inicioLinha && indice <= fimLinha) {
      dentro.push(`<row ${ATRIBUTO_LINHA}="${indice}"${trecho.slice("<row".length)}`);
    }
  }

  const doc = dentro.length ? analisarXml(`<sheetData>${dentro.join("")}</sheetData>`) : {};
  const sheetData = doc["sheetData"] as Record<string, unknown> | undefined;
  return { linhas: listaObjetos(sheetData?.["row"]), totalLinhas, totalColunas };
}

/** Textos compartilhados sob demanda: cada um só é decodificado quando uma célula da janela aponta para ele. */
export function textosCompartilhados(xml: string | null): (indice: number) => string {
  if (!xml) return () => "";
  validarXmlSeguro(xml);
  const marcas = [...xml.matchAll(/<si(?=[\s/>])/g)].map((m) => m.index);
  return (indice) => {
    const inicio = marcas[indice];
    if (inicio === undefined) return "";
    const item = xml.slice(inicio, marcas[indice + 1] ?? xml.length).replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
    let texto = "";
    for (const m of item.matchAll(/<t(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/t>)/g)) {
      const bruto = (m[1] ?? "").replace(/\r\n?/g, "\n");
      const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(bruto);
      texto += cdata ? cdata[1]! : decodificarEntidadesBasicas(bruto);
    }
    return texto;
  };
}
