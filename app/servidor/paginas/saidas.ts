const CONEXAO = /(?:webkit)?RTCPeerConnection|RTCDataChannel|WebTransport/i;
const ANTECIPACAO = /^(?:prerender|prefetch|preconnect|dns-prefetch|modulepreload)$/i;

function recusaScript(codigo: string): string | null {
  const junto = codigo.replace(/["'`]\s*\+\s*["'`]/g, "");
  const nome = CONEXAO.exec(junto)?.[0] ?? (/["'`]RTC["'`]\s*\+\s*["'`]Peer/i.test(codigo) ? "WebRTC" : null);
  return nome ? `Refaça a página sem ${nome}. Esse recurso permite enviar dados para fora do app.` : null;
}

function decodificar(valor: string): string {
  return valor.replace(/&#(x[\da-f]+|\d+);?/gi, (_, num: string) => {
    const n = Number(num.replace(/^x/i, "0x"));
    return n <= 0x10ffff ? String.fromCodePoint(n) : "�";
  }).replaceAll("&colon;", ":").replaceAll("&sol;", "/").replaceAll("&Tab;", "\t").replaceAll("&NewLine;", "\n");
}

function externo(href: string): boolean {
  return /^(?:[a-z][\w+.\-]*:|[\\/]{2})/i.test(href.replace(/[\t\r\n]/g, "").trim());
}

/** Complementa o cabeçalho em navegadores que ainda não limitam as conexões. */
export function motivoRecusaPagina(html: string): string | null {
  const marcas = /<!--|<([a-z][^\s/>]*)/gi;
  const fimComentario = /--!?>/g;
  const atributo = /([^\s"'<>=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y;
  const fimScript = /<\/script(?=[\s/>])/gi;
  let marca;
  while ((marca = marcas.exec(html))) {
    if (!marca[1]) {
      fimComentario.lastIndex = marcas.lastIndex - 2;
      if (!fimComentario.exec(html)) return null;
      marcas.lastIndex = fimComentario.lastIndex;
      continue;
    }
    const tag = marca[1].toLowerCase();
    const attrs = new Map<string, string>();
    let i = marcas.lastIndex;
    while (i < html.length && html[i] !== ">") {
      atributo.lastIndex = i;
      const m = atributo.exec(html);
      if (!m) {
        i++;
        continue;
      }
      i = atributo.lastIndex;
      const nome = m[1].toLowerCase();
      const valor = decodificar(m[2] ?? m[3] ?? m[4] ?? "");
      if (!attrs.has(nome)) attrs.set(nome, valor);
      if (nome.startsWith("on")) {
        const motivo = recusaScript(valor);
        if (motivo) return motivo;
      }
    }
    marcas.lastIndex = i + 1;
    if (tag === "script") {
      if (attrs.get("type")?.trim().toLowerCase() === "speculationrules") {
        return "Refaça a página sem regras de especulação. Elas podem abrir outros endereços.";
      }
      fimScript.lastIndex = marcas.lastIndex;
      const fim = fimScript.exec(html)?.index ?? html.length;
      const motivo = recusaScript(html.slice(marcas.lastIndex, fim));
      if (motivo) return motivo;
      marcas.lastIndex = fim;
    }
    if (tag === "iframe" && attrs.has("srcdoc")) return "Refaça a página sem quadros com srcdoc.";
    if (tag === "meta" && attrs.get("http-equiv")?.trim().toLowerCase() === "refresh") {
      return "Refaça a página sem redirecionamento automático por meta refresh.";
    }
    if (tag === "link" && externo(attrs.get("href") ?? "") &&
        attrs.get("rel")?.split(/\s+/).some((rel) => ANTECIPACAO.test(rel))) {
      return "Remova o link que antecipa a conexão com outro site. Use arquivos locais.";
    }
  }
  return null;
}
