import crypto from "node:crypto";
import type { Page } from "playwright-core";
import { mascararSegredos } from "./segredos.ts";

export { preencherLoginNaPagina, telaDeLoginNaPagina, type FimDoLogin } from "./login-pagina.ts";

export const LARGURA_TELA = 1280;
export const ALTURA_TELA = 800;
const MAX_ELEMENTOS_LEITURA = 80;
const LIMITE_TEXTO_PADRAO = 9000;

export interface InfoRef {
  ref: string;
  papel: string;
  tag: string;
  tipoInput: string;
  nome: string;
  placeholder: string;
  autocomplete: string;
  ehEnvioForm: boolean;
  ehBusca: boolean;
  endereco: string;
  titulo: string;
  /** para onde o link leva */
  destino?: string;
}

/** Pedaço da tela em fração de 0 a 1, para a interface marcar sobre a foto de qualquer tamanho. */
export interface AreaDaTela {
  x: number;
  y: number;
  largura: number;
  altura: number;
}

export interface LeituraAtual {
  id: string;
  refs: Map<string, InfoRef>;
  endereco: string;
  titulo: string;
}

type ResultadoLeituraBruta = {
  titulo: string;
  endereco: string;
  elementos: Array<{
    ref: string;
    papel: string;
    tag: string;
    tipoInput: string;
    nome: string;
    placeholder: string;
    autocomplete: string;
    valor: string | null;
    opcoes: string[];
    desabilitado: boolean;
    ehEnvioForm: boolean;
    ehBusca: boolean;
    destino: string;
  }>;
  ultimoContador: number;
  texto: string;
};

export function limitar(valor: number, min: number, max: number): number {
  if (!Number.isFinite(valor)) return min;
  return Math.max(min, Math.min(max, valor));
}

export function esperar(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function comTimeout<T>(promessa: Promise<T>, ms: number, mensagem: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promessa,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(mensagem)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Retira atalhos de redirecionamento do DuckDuckGo (`!g`, `\termo`) antes de pesquisar. */
export function limparTermosDeBusca(texto: string): string {
  return texto
    .trim()
    .replace(/^\\+/, "")
    .replace(/(^|\s)![^\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\\+/, "")
    .trim();
}

export function normalizarEndereco(entrada: string): string {
  const texto = entrada.trim();
  if (!texto) throw new Error("Informe um endereço ou termo de busca.");

  const protocoloMatch = texto.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$/);
  if (protocoloMatch) {
    const esquema = protocoloMatch[1].toLowerCase();
    const resto = protocoloMatch[2];
    if (esquema === "http" || esquema === "https") {
      try {
        return new URL(texto).toString();
      } catch {
        throw new Error("Endereço inválido.");
      }
    }
    if (esquema === "localhost" && /^\d+(\/.*)?$/.test(resto)) {
      return new URL(`https://${texto}`).toString();
    }
    throw new Error("O computador do bot só abre endereços http e https.");
  }

  const semEspacos = !/\s/.test(texto);
  const pareceIpv4 = /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/.*)?$/.test(texto);
  const pareceDominio = /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+(:\d+)?(\/.*)?$/.test(texto);
  const pareceLocalhost = /^localhost(:\d+)?(\/.*)?$/i.test(texto);

  if (semEspacos && (pareceIpv4 || pareceDominio || pareceLocalhost)) {
    try {
      return new URL(`https://${texto}`).toString();
    } catch {
      // Cai na busca se o formato não fechar como URL válida.
    }
  }
  const limpo = limparTermosDeBusca(texto);
  if (!limpo) throw new Error("Informe um endereço ou termo de busca.");
  return `https://duckduckgo.com/?q=${encodeURIComponent(limpo)}`;
}

function montarScriptLeitura(payloadArgs: string): string {
  return `((cfg) => {
    const { idLeitura, inicioRef, maxElementos } = cfg;
    const seletor = [
      "a[href]", "button", 'input:not([type="hidden"])', "textarea", "select",
      '[role="button"]', '[role="link"]', '[role="textbox"]', '[role="searchbox"]',
      '[role="combobox"]', '[role="checkbox"]', '[role="radio"]', '[role="switch"]',
      '[role="tab"]', '[role="menuitem"]', '[contenteditable="true"]', '[contenteditable=""]'
    ].join(",");

    function limpar(s, max = 80) {
      const t = String(s || "").replace(/\\s+/g, " ").trim();
      return t.length <= max ? t : t.slice(0, max - 1).trimEnd() + "…";
    }
    function estaVisivel(el) {
      if (!(el instanceof HTMLElement)) return false;
      if (el.hasAttribute("hidden") || el.closest('[aria-hidden="true"]')) return false;
      const estilo = window.getComputedStyle(el);
      if (estilo.display === "none" || estilo.visibility === "hidden" || estilo.opacity === "0") return false;
      const rect = el.getBoundingClientRect();
      return rect.width >= 1 && rect.height >= 1;
    }
    function nomeAcessivel(el) {
      const ariaLabel = el.getAttribute("aria-label");
      if (ariaLabel && ariaLabel.trim()) return limpar(ariaLabel);
      const labelledBy = el.getAttribute("aria-labelledby");
      if (labelledBy) {
        const partes = labelledBy.split(/\\s+/).map((id) => (document.getElementById(id)?.textContent ?? "")).join(" ");
        if (partes.trim()) return limpar(partes);
      }
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
        if (el.labels && el.labels.length > 0) {
          const rotulo = Array.from(el.labels).map((l) => l.innerText || l.textContent || "").join(" ");
          if (rotulo.trim()) return limpar(rotulo);
        }
        const wrapping = el.closest("label");
        if (wrapping && wrapping.textContent && wrapping.textContent.trim()) return limpar(wrapping.textContent);
      }
      const texto = el.innerText || el.textContent;
      if (texto && texto.trim()) return limpar(texto);
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        if (el.placeholder && el.placeholder.trim()) return limpar(el.placeholder);
        if (el instanceof HTMLInputElement && (el.type === "submit" || el.type === "button" || el.type === "reset") && el.value && el.value.trim()) {
          return limpar(el.value);
        }
      }
      const imgAlt = el.querySelector("img[alt]")?.getAttribute("alt");
      if (imgAlt && imgAlt.trim()) return limpar(imgAlt);
      const title = el.getAttribute("title");
      if (title && title.trim()) return limpar(title);
      const attrName = el.getAttribute("name");
      if (attrName && attrName.trim()) return limpar(attrName);
      return "";
    }
    function papelDe(el) {
      const role = (el.getAttribute("role") || "").toLowerCase();
      const tag = el.tagName.toLowerCase();
      if (role === "link" || tag === "a") return "link";
      if (role === "button" || tag === "button") return "botão";
      if (tag === "input") {
        const tipo = el.type.toLowerCase();
        if (tipo === "submit" || tipo === "button" || tipo === "reset" || tipo === "image") return "botão";
        if (tipo === "checkbox") return "caixa";
        if (tipo === "radio") return "opção";
        return "campo";
      }
      if (tag === "select" || role === "combobox") return "seletor";
      if (role === "checkbox") return "caixa";
      if (role === "radio") return "opção";
      if (role === "switch") return "chave";
      if (role === "tab") return "aba";
      if (role === "menuitem") return "item";
      return "campo";
    }
    function ehBuscaElemento(el, nome, tipoInput) {
      if (tipoInput === "search" || (el.getAttribute("role") || "").toLowerCase() === "searchbox" || el.closest('[role="search"]')) return true;
      const pistaBusca = /(busca|buscar|pesquis|search|query|^q$)/i;
      const attrTexto = [el.getAttribute("name") || "", el.id || "", el.getAttribute("placeholder") || "", el.getAttribute("aria-label") || "", nome].join(" ");
      if (pistaBusca.test(attrTexto)) return true;
      const form = el.closest("form");
      if (form) {
        if ((form.getAttribute("role") || "").toLowerCase() === "search") return true;
        const camposForm = form.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea');
        if (camposForm.length === 1) {
          const unico = camposForm[0];
          const tipoUnico = unico instanceof HTMLInputElement ? unico.type.toLowerCase() : "";
          const pistaUnico = [unico.getAttribute("name") || "", unico.id || "", unico.getAttribute("placeholder") || "", unico.getAttribute("aria-label") || ""].join(" ");
          if (tipoUnico === "search" || pistaBusca.test(pistaUnico)) return true;
        }
      }
      return false;
    }

    const elementos = [];
    let contador = inicioRef;
    for (const nodo of Array.from(document.querySelectorAll(seletor))) {
      if (elementos.length >= maxElementos) break;
      if (!estaVisivel(nodo)) continue;
      const el = nodo;
      const tag = el.tagName.toLowerCase();
      const tipoInput = el instanceof HTMLInputElement ? el.type.toLowerCase() : tag === "textarea" ? "textarea" : tag === "select" ? "select" : "";
      const nome = nomeAcessivel(el);
      const papel = papelDe(el);
      const placeholder = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.placeholder || "" : "";
      const autocomplete = el.getAttribute("autocomplete") || "";
      const desabilitado = (el instanceof HTMLButtonElement || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) && el.disabled;

      let valor = null;
      let opcoes = [];
      if (el instanceof HTMLInputElement) {
        if (tipoInput === "password") valor = null;
        else if (tipoInput === "checkbox" || tipoInput === "radio") valor = el.checked ? "marcado" : "desmarcado";
        else if (tipoInput !== "submit" && tipoInput !== "button" && tipoInput !== "reset") valor = limpar(el.value, 80);
      } else if (el instanceof HTMLTextAreaElement) valor = limpar(el.value, 80);
      else if (el instanceof HTMLSelectElement) {
        const sel = el.selectedOptions[0];
        valor = sel ? limpar(sel.textContent, 80) : "";
        opcoes = Array.from(el.options).slice(0, 12).map((o) => limpar(o.textContent || o.value, 40));
      } else if (el.isContentEditable) valor = limpar(el.innerText, 80);

      let ehEnvioForm = false;
      if (el instanceof HTMLInputElement && (tipoInput === "submit" || tipoInput === "image")) ehEnvioForm = true;
      else if (el instanceof HTMLButtonElement) {
        const tipoAttr = (el.getAttribute("type") || "").toLowerCase();
        const dentroForm = Boolean(el.closest("form") || el.getAttribute("form"));
        if (tipoAttr === "submit" || (dentroForm && tipoAttr !== "button" && tipoAttr !== "reset")) ehEnvioForm = true;
      }

      const ref = "e" + (++contador);
      el.setAttribute("data-tb-ref", idLeitura + ":" + ref);
      elementos.push({
        ref, papel, tag, tipoInput, nome, placeholder: limpar(placeholder, 80),
        autocomplete: autocomplete.toLowerCase(), valor, opcoes, desabilitado, ehEnvioForm,
        ehBusca: ehBuscaElemento(el, nome, tipoInput), destino: el.closest("a[href]")?.href || ""
      });
    }

    function extrairTexto(raiz) {
      if (!raiz) return "";
      const ignorarTags = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "HEAD"]);
      const blocos = new Set(["P", "DIV", "SECTION", "ARTICLE", "MAIN", "HEADER", "FOOTER", "NAV", "ASIDE", "LI", "TR", "H1", "H2", "H3", "H4", "H5", "H6", "BR", "HR", "PRE", "BLOCKQUOTE"]);
      const partes = [];
      function andar(node) {
        if (node.nodeType === Node.TEXT_NODE) {
          const t = (node.textContent || "").replace(/\\s+/g, " ");
          if (t.trim()) partes.push(t);
          return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE || ignorarTags.has(node.tagName)) return;
        if (node instanceof HTMLElement) {
          if (node.hasAttribute("hidden")) return;
          const st = window.getComputedStyle(node);
          if (st.display === "none" || st.visibility === "hidden") return;
        }
        const ehBloco = blocos.has(node.tagName);
        if (ehBloco) partes.push("\\n");
        for (const filho of node.childNodes) andar(filho);
        if (ehBloco) partes.push("\\n");
      }
      andar(raiz);
      return partes.join("").replace(/[ \\t]+\\n/g, "\\n").replace(/\\n[ \\t]+/g, "\\n").replace(/\\n{3,}/g, "\\n\\n").trim();
    }

    const textoBody = extrairTexto(document.body);
    const principalEl = document.querySelector('main, article, [role="main"]');
    const textoPrincipal = principalEl ? extrairTexto(principalEl) : "";
    const textoFinal = textoPrincipal.length >= 200 && textoPrincipal.length >= textoBody.length * 0.4 ? textoPrincipal : textoBody;
    return { titulo: document.title || "", endereco: window.location.href || "", elementos, ultimoContador: contador, texto: textoFinal };
  })(${payloadArgs})`;
}

export async function extrairLeituraPagina(
  pagina: Page,
  opcoes: {
    baseContador: number;
    avisosDialogo: string[];
    segredosDigitados: Set<string>;
    inicio?: number;
    limiteTexto?: number;
  },
): Promise<{ leitura: LeituraAtual; ultimoContador: number; textoFormatado: string }> {
  const leituraId = crypto.randomBytes(6).toString("hex");
  const payloadArgs = JSON.stringify({
    idLeitura: leituraId,
    inicioRef: opcoes.baseContador,
    maxElementos: MAX_ELEMENTOS_LEITURA,
  });

  const dados = await comTimeout(
    pagina.evaluate(montarScriptLeitura(payloadArgs)) as Promise<ResultadoLeituraBruta>,
    15_000,
    "Tempo limite excedido ao ler a página.",
  );

  const refs = new Map<string, InfoRef>();
  for (const el of dados.elementos) {
    refs.set(el.ref, {
      ref: el.ref,
      papel: el.papel,
      tag: el.tag,
      tipoInput: el.tipoInput,
      nome: el.nome,
      placeholder: el.placeholder,
      autocomplete: el.autocomplete,
      ehEnvioForm: el.ehEnvioForm,
      ehBusca: el.ehBusca,
      endereco: dados.endereco,
      titulo: dados.titulo,
      destino: el.destino,
    });
  }

  const avisos = opcoes.avisosDialogo.splice(0);
  const limite = Math.max(200, opcoes.limiteTexto ?? LIMITE_TEXTO_PADRAO);
  const inicio = Math.max(0, Math.floor(opcoes.inicio ?? 0));
  const trecho = dados.texto.slice(inicio, inicio + limite);
  const proximo = inicio + trecho.length;

  const linhas: string[] = [`Título: ${dados.titulo || "(sem título)"}`, `Endereço: ${dados.endereco}`];
  if (avisos.length > 0) linhas.push(`Avisos de diálogo: ${avisos.join(" | ")}`);
  linhas.push("");

  if (dados.elementos.length === 0) {
    linhas.push("Elementos interativos: nenhum visível.");
  } else {
    linhas.push(`Elementos interativos (${dados.elementos.length}):`);
    dados.elementos.forEach((el, i) => {
      const tipoStr = el.papel === "campo" && el.tipoInput ? ` ${el.tipoInput}` : "";
      const nomeStr = el.nome ? ` "${el.nome}"` : "";
      let extra = "";
      if (el.papel === "campo" && el.tipoInput === "password") extra = " (senha)";
      else if (el.valor !== null && el.valor !== "") extra = ` valor="${el.valor}"`;
      else if (el.papel === "campo" && el.valor === "") extra = ' valor=""';
      if (el.opcoes.length > 0) extra += ` opções=[${el.opcoes.join(", ")}]`;
      if (el.desabilitado) extra += " [desabilitado]";
      linhas.push(`${i + 1}. ${el.ref} [${el.papel}${tipoStr}]${nomeStr}${extra}`);
    });
  }

  linhas.push("");
  linhas.push("Texto da página:");
  linhas.push(trecho || "(sem texto visível)");
  if (proximo < dados.texto.length) linhas.push(`\ncontinua: chame de novo com inicio=${proximo}`);

  return {
    leitura: { id: leituraId, refs, endereco: dados.endereco, titulo: dados.titulo },
    ultimoContador: dados.ultimoContador,
    textoFormatado: mascararSegredos(linhas.join("\n"), opcoes.segredosDigitados),
  };
}

export async function capturarTelaPagina(pagina: Page, qualidade: number): Promise<Buffer> {
  const cdp = await pagina.context().newCDPSession(pagina);
  try {
    const res = await comTimeout(
      cdp.send("Page.captureScreenshot", { format: "jpeg", quality: qualidade }),
      6_000,
      "Tempo limite ao capturar a tela.",
    );
    return Buffer.from(res.data, "base64");
  } finally {
    await cdp.detach().catch(() => {});
  }
}

/** Campo que a foto nunca mostra: senha, código de uso único e cartão, mesmo que o tipo seja texto. */
const CAMPOS_COBERTOS =
  'input[type="password"], [data-tb-segredo], [autocomplete="one-time-code" i], [autocomplete*="cc-" i], [autocomplete*="password" i]';

export async function fotoDaPaginaMascarada(pagina: Page): Promise<Buffer> {
  return comTimeout(
    pagina.screenshot({
      type: "jpeg",
      quality: 60,
      timeout: 10_000,
      // Quadro a quadro: formulário de pagamento costuma vir dentro de iframe.
      mask: pagina.frames().map((f) => f.locator(CAMPOS_COBERTOS)),
      maskColor: "#8e8e93",
    }),
    12_000,
    "Tempo limite excedido ao capturar foto da tela.",
  );
}

/** Posição do centro do elemento em fração da área de trabalho inteira (soma posição da janela no modo completo). */
export async function pontoDoElementoNaTela(
  pagina: Page,
  seletor: string | null,
  dimensoesTela: { largura: number; altura: number; somarJanela: boolean },
): Promise<{ x: number; y: number } | null> {
  try {
    const geom = (await pagina.evaluate(
      `({ sx: window.screenX || 0, sy: window.screenY || 0, ow: window.outerWidth || window.innerWidth, oh: window.outerHeight || window.innerHeight, iw: window.innerWidth || ${LARGURA_TELA}, ih: window.innerHeight || ${ALTURA_TELA} })`,
    )) as { sx: number; sy: number; ow: number; oh: number; iw: number; ih: number };

    let px = geom.iw / 2;
    let py = geom.ih / 2;
    if (seletor) {
      const caixa = await pagina.locator(seletor).first().boundingBox({ timeout: 1_500 }).catch(() => null);
      if (caixa) {
        px = caixa.x + caixa.width / 2;
        py = caixa.y + caixa.height / 2;
      }
    }
    const offX = dimensoesTela.somarJanela ? geom.sx + Math.max(0, Math.round((geom.ow - geom.iw) / 2)) : 0;
    const offY = dimensoesTela.somarJanela ? geom.sy + Math.max(0, geom.oh - geom.ih) : 0;
    return {
      x: limitar((offX + px) / Math.max(1, dimensoesTela.largura), 0, 1),
      y: limitar((offY + py) / Math.max(1, dimensoesTela.altura), 0, 1),
    };
  } catch {
    return null;
  }
}

export async function fotoDoPedidoNaPagina(
  pagina: Page,
  seletor?: string,
): Promise<{ jpeg: Buffer; alvo: AreaDaTela | null } | null> {
  try {
    let alvo: AreaDaTela | null = null;
    if (seletor) {
      const elemento = pagina.locator(seletor).first();
      await elemento.scrollIntoViewIfNeeded({ timeout: 2_000 }).catch(() => {});
      const caixa = await elemento.boundingBox({ timeout: 2_000 });
      const tam = pagina.viewportSize() ?? { width: LARGURA_TELA, height: ALTURA_TELA };
      if (caixa) {
        const x = limitar(caixa.x / Math.max(1, tam.width), 0, 1);
        const y = limitar(caixa.y / Math.max(1, tam.height), 0, 1);
        const largura = limitar(caixa.width / Math.max(1, tam.width), 0, 1 - x);
        const altura = limitar(caixa.height / Math.max(1, tam.height), 0, 1 - y);
        if (largura > 0 && altura > 0) alvo = { x, y, largura, altura };
      }
    }
    return { jpeg: await capturarTelaPagina(pagina, 62), alvo };
  } catch {
    return null;
  }
}
