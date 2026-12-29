import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { acharChrome } from "../computador/achar-chrome.ts";

export interface ResultadoConferencia {
  conferida: boolean;
  motivo?: string;
  errosConsole: string[];
  rolagemHorizontal390: boolean;
  elementosLargos390: string[];
  textosCortados: string[];
  miniaturaSalva: boolean;
}

export interface OpcoesConferencia {
  htmlFinal: string;
  pastaItem?: string;
  gerarMiniatura?: boolean;
  timeoutMs?: number;
}

const NAO_ABRE = "Não foi possível abrir o Chrome com isolamento nesta máquina.";
/** Se ele não abriu, cada página nova não paga o prazo de novo. Volta a tentar: pode ter sido só a máquina cheia. */
const ESPERA_DEPOIS_DE_FALHAR_MS = 10 * 60_000;
let naoAbreAte = 0;

interface InspecaoDom {
  rolagemHorizontal: boolean;
  largos: string[];
  cortados: string[];
}

/**
 * Abre a página já com o Kit no Chrome da máquina, sem rede, gera a miniatura real (se pedido)
 * e confere erros de console, texto cortado e rolagem horizontal em 390 px.
 */
export async function conferirPagina(opcoes: OpcoesConferencia): Promise<ResultadoConferencia> {
  const executavel = acharChrome();
  const motivo = process.env.TIMOBOT_CONFERIR_PAGINA === "0" ? "Conferência desativada."
    : !executavel ? "Chrome não encontrado nesta máquina."
    : Date.now() < naoAbreAte ? NAO_ABRE
    : null;
  if (motivo || !executavel) {
    return {
      conferida: false,
      motivo: motivo ?? undefined,
      errosConsole: [],
      rolagemHorizontal390: false,
      elementosLargos390: [],
      textosCortados: [],
      miniaturaSalva: false,
    };
  }

  const timeoutMs = opcoes.timeoutMs ?? 8000;
  const errosConsole: string[] = [];
  let miniaturaSalva = false;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;

  try {
    browser = await chromium.launch({
      executablePath: executavel,
      headless: true,
      chromiumSandbox: true,
      // O modo offline sozinho não cobre o tráfego do WebRTC.
      proxy: { server: "http://127.0.0.1:18549" },
      args: [
        "--disable-gpu", "--disable-dev-shm-usage", "--disable-quic",
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        "--host-resolver-rules=MAP * ~NOTFOUND",
      ],
      timeout: timeoutMs,
    });

    const context = await browser.newContext({
      viewport: { width: 1024, height: 640 },
      deviceScaleFactor: 1,
      locale: "pt-BR",
      timezoneId: "America/Sao_Paulo",
      offline: true,
    });

    // Página de bot nunca acessa rede externa nem interna na conferência.
    await context.route("**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith("data:") || url.startsWith("about:") || url.startsWith("blob:")) {
        return route.continue();
      }
      return route.abort();
    });

    const page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);

    page.on("pageerror", (err) => {
      errosConsole.push(err.message || String(err));
    });
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const txt = msg.text();
        if (txt && !txt.includes("ERR_FAILED")) errosConsole.push(txt);
      }
    });

    await page.setContent(opcoes.htmlFinal, { waitUntil: "load", timeout: timeoutMs });
    await page.waitForTimeout(160);

    if (opcoes.gerarMiniatura && opcoes.pastaItem) {
      fs.mkdirSync(opcoes.pastaItem, { recursive: true });
      await page.evaluate(`document.documentElement.dataset.tema = "claro"`);
      await page.waitForTimeout(80);
      await page.screenshot({
        path: path.join(opcoes.pastaItem, "miniatura.png"),
        clip: { x: 0, y: 0, width: 1024, height: 640 },
        type: "png",
      });
      await page.evaluate(`document.documentElement.dataset.tema = "escuro"`);
      await page.waitForTimeout(80);
      await page.screenshot({
        path: path.join(opcoes.pastaItem, "miniatura-escuro.png"),
        clip: { x: 0, y: 0, width: 1024, height: 640 },
        type: "png",
      });
      await page.evaluate(`document.documentElement.dataset.tema = "claro"`);
      miniaturaSalva = true;
    }

    // Conferência em largura de celular (390×844).
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(140);

    // String evita que o transpilador (tsx/esbuild) injete `__name` inexistente no navegador.
    const inspecao = (await page.evaluate(`(() => {
      const larguraJanela = document.documentElement.clientWidth;
      let rolagemHorizontal =
        document.documentElement.scrollWidth > larguraJanela + 2 ||
        document.body.scrollWidth > larguraJanela + 2;
      const largos = [];
      const cortados = [];

      function dentroDeRolavel(el) {
        let cur = el.parentElement;
        while (cur && cur !== document.body) {
          const st = getComputedStyle(cur);
          if (st.overflowX === "auto" || st.overflowX === "scroll") return true;
          cur = cur.parentElement;
        }
        return false;
      }

      function descrever(el) {
        const tag = el.tagName.toLowerCase();
        const cls = typeof el.className === "string" && el.className.trim()
          ? "." + el.className.trim().split(/\\s+/).slice(0, 2).join(".")
          : "";
        const txt = (el.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 36);
        return txt ? tag + cls + ' ("' + txt + '")' : tag + cls;
      }

      const todos = document.querySelectorAll("body *");
      for (const el of todos) {
        if (!(el instanceof HTMLElement)) continue;
        const st = getComputedStyle(el);
        if (st.display === "none" || st.visibility === "hidden") continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;

        if (rect.right > larguraJanela + 3 && !dentroDeRolavel(el)) {
          rolagemHorizontal = true;
          if (largos.length < 6) largos.push(descrever(el));
        }

        const ehFolhaTexto =
          el.childElementCount === 0 &&
          (el.textContent || "").trim().length > 0 &&
          el.tagName !== "SCRIPT" &&
          el.tagName !== "STYLE";

        if (ehFolhaTexto) {
          const corteHorizontal =
            el.scrollWidth > el.clientWidth + 3 &&
            (st.overflowX === "hidden" || st.overflowX === "clip") &&
            st.textOverflow !== "ellipsis";
          const temLineClamp = st.webkitLineClamp && st.webkitLineClamp !== "none";
          const corteVertical =
            el.scrollHeight > el.clientHeight + 4 &&
            (st.overflowY === "hidden" || st.overflowY === "clip") &&
            !temLineClamp;
          if ((corteHorizontal || corteVertical) && cortados.length < 6) {
            cortados.push(descrever(el));
          }
        }
      }

      return { rolagemHorizontal, largos, cortados };
    })()`)) as InspecaoDom;

    await context.close();
    return {
      conferida: true,
      errosConsole: [...new Set(errosConsole)].slice(0, 8),
      rolagemHorizontal390: inspecao.rolagemHorizontal,
      elementosLargos390: inspecao.largos,
      textosCortados: inspecao.cortados,
      miniaturaSalva,
    };
  } catch (erro) {
    if (!browser) naoAbreAte = Date.now() + ESPERA_DEPOIS_DE_FALHAR_MS;
    return {
      conferida: false,
      motivo: !browser ? NAO_ABRE : erro instanceof Error ? erro.message : String(erro),
      errosConsole,
      rolagemHorizontal390: false,
      elementosLargos390: [],
      textosCortados: [],
      miniaturaSalva,
    };
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

export function formatarAvisosConferencia(res: ResultadoConferencia): string[] {
  const avisos: string[] = [];
  if (res.errosConsole.length > 0) {
    avisos.push(`Erros de JavaScript no console: ${res.errosConsole.join(" | ")}`);
  }
  if (res.rolagemHorizontal390) {
    const onde = res.elementosLargos390.length > 0 ? ` (${res.elementosLargos390.join(", ")})` : "";
    avisos.push(`Barra de rolagem horizontal em 390 px${onde}. Use .tabela-wrap ou quebre a linha.`);
  }
  if (res.textosCortados.length > 0) {
    avisos.push(`Textos cortados em 390 px: ${res.textosCortados.join(", ")}.`);
  }
  return avisos;
}
