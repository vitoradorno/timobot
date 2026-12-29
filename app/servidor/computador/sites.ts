/** Contas sobre endereços de site, usadas pelo cofre e pela trava de dados. */

/** Finais que muita gente divide: ter "com.br" no cofre não pode abrir a senha em qualquer site brasileiro. */
const FINAIS_DIVIDIDOS = new Set([
  "com.br", "net.br", "org.br", "gov.br", "edu.br", "app.br", "blog.br", "art.br", "ind.br", "adv.br", "eco.br", "tv.br",
  "com.pt", "co.uk", "org.uk", "com.ar", "com.mx", "com.co", "com.au", "co.jp",
  "github.io", "gitlab.io", "vercel.app", "netlify.app", "pages.dev", "workers.dev", "web.app", "firebaseapp.com",
  "herokuapp.com", "blogspot.com", "wordpress.com", "wixsite.com", "myshopify.com", "webflow.io", "framer.website",
]);

/** "https://www.loja.com.br/entrar?x=1" ou "loja.com.br" viram "loja.com.br". Devolve null se não for um site. */
export function siteDoTexto(texto: string): string | null {
  const limpo = texto.trim();
  if (!limpo || /\s/.test(limpo)) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(limpo) ? limpo : `https://${limpo}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  // `host` e não `hostname`: a porta faz parte do endereço quando ela aparece.
  const host = url.host.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  if (!host.includes(".") || FINAIS_DIVIDIDOS.has(host)) return null;
  return host;
}

/** Endereço para a pessoa conferir num cartão: inteiro, ou com o começo, o fim e o tamanho quando é enorme. */
export function enderecoParaMostrar(endereco: string): string {
  const limpo = endereco.replace(/^https?:\/\//, "").replace(/\/$/, "");
  return limpo.length <= 600 ? limpo : `${limpo.slice(0, 300)} … ${limpo.slice(-260)} (${limpo.length} letras no total)`;
}

/** A página é deste site? Vale o próprio endereço e o que vem antes dele: "conta.loja.com" é de "loja.com". */
export function pertenceAoSite(host: string, site: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, "");
  return h === site || h.endsWith(`.${site}`);
}

/** Os dois endereços são do mesmo dono, até onde dá para saber pelo nome? */
export function mesmoSite(a: string, b: string): boolean {
  return pertenceAoSite(a, b) || pertenceAoSite(b, a);
}

/**
 * Sites que a própria pessoa escreveu no pedido: abrir um deles é vontade dela, não ideia do bot.
 * Mensagem longa costuma ser texto colado de outro lugar, e aí o endereço pode não ser dela.
 */
export function sitesCitados(mensagem: string): string[] {
  if (mensagem.length > 400) return [];
  const texto = mensagem.replace(/[^\s@]+@[^\s@]+/g, " ");
  const achados = texto.match(/(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s<>"')\]]*)?/gi) ?? [];
  const sites = achados.map((t) => siteDoTexto(t)).filter((s): s is string => s !== null);
  return [...new Set(sites)];
}
