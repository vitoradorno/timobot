/** O que vai para a área de transferência: o texto da resposta sem a marcação. Código fica exatamente como veio. */
export function textoLimpo(markdown: string): string {
  const partes = markdown.replace(/\r\n/g, "\n").split(/^\s*(?:```|~~~)[^\n]*$/m);
  return partes
    .map((parte, i) => (i % 2 ? parte.replace(/^\n|\n$/g, "") : limparProsa(parte)))
    .filter((parte) => parte.trim())
    .join("\n\n")
    .trim();
}

function limparProsa(texto: string): string {
  return texto
    .replace(/\[\[item:[^|\]]+\|([^\]]+)\]\]/g, "$1")
    .replace(/\[\[biblioteca\|([^\]]+)\]\]/g, "$1")
    .replace(/!\[([^\]]*)\]\((\S+?)\)/g, (_, alt: string, url: string) => alt || url)
    .replace(/\[([^\]]+)\]\((\S+?)\)/g, (_, rotulo: string, url: string) =>
      rotulo === url || !/^https?:/.test(url) ? rotulo : `${rotulo} (${url})`,
    )
    .split("\n")
    .filter((linha) => !/^\s*\|?\s*:?-{2,}:?\s*(\|[\s|:-]*)?$/.test(linha))
    .map((linha) => {
      if (/^\s*\|.*\|\s*$/.test(linha)) {
        return linha.trim().slice(1, -1).split("|").map((c) => c.trim()).join("\t");
      }
      return linha.replace(/^(\s*)#{1,6}\s+/, "$1").replace(/^(\s*)>\s?/, "$1");
    })
    .join("\n")
    .replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, "$2")
    .replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?!\w)/g, "$1$2")
    .replace(/~~(?=\S)([^\n]*?\S)~~/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** "exemplo.com.br", para a pessoa saber onde um link vai dar antes de clicar. */
export function dominioDe(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}
