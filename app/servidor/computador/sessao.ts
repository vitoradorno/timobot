import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type CDPSession, type Page } from "playwright-core";
import type { TipoComputador } from "../../compartilhado/computador.ts";
import type { EstadoComputador } from "../../compartilhado/tipos.ts";
import type { CaixaDoBot, FotoDaTela, TelaDaCaixa } from "./caixa/tipos.ts";
import type { FiltroRede } from "./filtro.ts";
import { DO_WINDOWS } from "../ia/ambiente.ts";
import { acharChrome } from "./achar-chrome.ts";
import { ALTURA_TELA, LARGURA_TELA, type LeituraAtual, esperar, limitar, normalizarEndereco } from "./pagina.ts";

export const MAX_ABAS = 5;
export const ERRO_CHROME_AUSENTE =
  "Não encontrei o Chrome nesta máquina. Instale o Google Chrome para o bot ter um computador.";

const CANAIS_CHROME: Array<"chrome" | "msedge" | "chromium"> = ["chrome", "msedge", "chromium"];

/** A pessoa assumiu o computador: quem estava agindo por ele precisa esperar. */
export class PessoaNoControle extends Error {
  constructor() {
    super("A pessoa está no controle do computador agora. Avise que você espera ela devolver.");
  }
}

/** Todas as vagas de computadores ligados estão ocupadas. */
export class ErroSemVaga extends Error {
  readonly status = 409;
  constructor(mensagem = "Três computadores já estão ligados. Desligue um para ligar este.") {
    super(mensagem);
  }
}

export type EventoEntradaComputador =
  | {
      tipo: "mouse";
      acao: "mover" | "apertar" | "soltar";
      x: number;
      y: number;
      botao?: "left" | "right" | "middle";
      cliques?: number;
    }
  | { tipo: "rolagem"; x: number; y: number; dx: number; dy: number }
  | { tipo: "tecla"; acao: "apertar" | "soltar"; tecla: string }
  | { tipo: "texto"; texto: string }
  | { tipo: "ir"; endereco: string }
  | { tipo: "voltar" }
  | { tipo: "avancar" }
  | { tipo: "recarregar" };

export interface TelaAberta {
  contaId: string | null;
  tela: TelaDaCaixa;
  fecharWs?: () => void;
}

export interface SessaoComputador {
  botId: string;
  modoLigado: TipoComputador | null;
  estado: EstadoComputador;
  gravando: boolean;
  controle: "bot" | "voce";
  noControle: string | null;
  titulo: string;
  endereco: string;
  erro: string | null;
  atualizadoEm: string;
  ultimoUsoEm: number;
  /** ações em curso, contando a que está parada esperando a pessoa */
  emUso: number;
  partida: Promise<unknown> | null;
  // Modo "completo" (Docker caixa)
  caixa: CaixaDoBot | null;
  soltarCaixa: (() => void) | null;
  desligarOuvinteQueda: (() => void) | null;
  navegadorCdp: Browser | null;
  telasRfb: Set<TelaAberta>;
  terminaisAbertos: Set<{ contaId: string | null; fechar: (codigo: number) => void }>;
  ultimaFotoMesa: (FotoDaTela & { larguraTela: number; alturaTela: number }) | null;
  larguraTela: number;
  alturaTela: number;
  downloadsPendentes: string[];
  // Modo "navegador" (Chrome local) + compartilhado via Playwright
  contexto: BrowserContext | null;
  paginaAtiva: Page | null;
  filtro: FiltroRede | null;
  pid: number | null;
  desligando: boolean;
  contadorRef: number;
  leituraAtual: LeituraAtual | null;
  avisosDialogo: string[];
  timerOcioso: NodeJS.Timeout | null;
  espectadores: Set<(jpeg: Buffer) => void>;
  cdpScreencast: CDPSession | null;
  screencastAtivo: boolean;
  ultimoQuadro: Buffer | null;
  filaEntrada: Promise<void>;
  paginasComOuvinte: WeakSet<Page>;
  esperandoDevolver: Set<() => void>;
  segredosDigitados: Set<string>;
  /** ganchos de observação de novas páginas (usado por gravações) */
  ouvintesDePagina: Set<(pagina: Page) => void>;
}

export function criarSessaoVazia(botId: string): SessaoComputador {
  return {
    botId,
    modoLigado: null,
    estado: "repouso",
    gravando: false,
    controle: "bot",
    noControle: null,
    titulo: "",
    endereco: "",
    erro: null,
    atualizadoEm: new Date().toISOString(),
    ultimoUsoEm: Date.now(),
    emUso: 0,
    partida: null,
    caixa: null,
    soltarCaixa: null,
    desligarOuvinteQueda: null,
    navegadorCdp: null,
    telasRfb: new Set(),
    terminaisAbertos: new Set(),
    ultimaFotoMesa: null,
    larguraTela: LARGURA_TELA,
    alturaTela: ALTURA_TELA,
    downloadsPendentes: [],
    contexto: null,
    paginaAtiva: null,
    filtro: null,
    pid: null,
    desligando: false,
    contadorRef: 0,
    leituraAtual: null,
    avisosDialogo: [],
    timerOcioso: null,
    espectadores: new Set(),
    cdpScreencast: null,
    screencastAtivo: false,
    ultimoQuadro: null,
    filaEntrada: Promise.resolve(),
    paginasComOuvinte: new WeakSet(),
    esperandoDevolver: new Set(),
    segredosDigitados: new Set(),
    ouvintesDePagina: new Set(),
  };
}

/** Ninguém assistindo, ninguém no controle e nenhuma ação em curso. */
export function podeDescansar(s: SessaoComputador): boolean {
  return (
    s.espectadores.size === 0 &&
    s.telasRfb.size === 0 &&
    s.terminaisAbertos.size === 0 &&
    s.controle !== "voce" &&
    s.emUso === 0
  );
}

function envMinimo(): Record<string, string> {
  const chaves = ["PATH", "HOME", "LANG", "TMPDIR", "XDG_RUNTIME_DIR", ...DO_WINDOWS];
  const env: Record<string, string> = {};
  for (const chave of chaves) {
    const valor = process.env[chave];
    if (valor) env[chave] = valor;
  }
  if (!env.LANG) env.LANG = "pt_BR.UTF-8";
  return env;
}

export async function lancarContextoLocal(
  pastaPerfil: string,
  portaFiltro: number,
  fuso?: string,
): Promise<BrowserContext> {
  const baseOpcoes = {
    headless: true,
    chromiumSandbox: true,
    viewport: { width: LARGURA_TELA, height: ALTURA_TELA },
    locale: "pt-BR",
    timezoneId: fuso || undefined,
    acceptDownloads: false,
    serviceWorkers: "block" as const,
    proxy: {
      server: `http://127.0.0.1:${portaFiltro}`,
      bypass: "<-loopback>",
    },
    args: [
      "--disable-quic",
      "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-sync",
      "--mute-audio",
      "--disable-background-networking",
    ],
    env: envMinimo(),
  };

  const executavel = acharChrome();
  if (executavel) {
    return chromium.launchPersistentContext(pastaPerfil, { ...baseOpcoes, executablePath: executavel });
  }
  for (const channel of CANAIS_CHROME) {
    try {
      return await chromium.launchPersistentContext(pastaPerfil, { ...baseOpcoes, channel });
    } catch {
      // Tenta o próximo canal instalado.
    }
  }
  throw new Error(ERRO_CHROME_AUSENTE);
}

function processoVivo(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function encerrarProcessoSeVivo(pid: number | null): Promise<void> {
  if (!pid || !processoVivo(pid)) return;
  for (let i = 0; i < 15; i++) {
    if (!processoVivo(pid)) return;
    await esperar(100);
  }
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return;
  }
  for (let i = 0; i < 15; i++) {
    if (!processoVivo(pid)) return;
    await esperar(100);
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // Processo já encerrou.
  }
}

/** Conecta Playwright ao Chrome de dentro da caixa por CDP. */
export async function conectarChromeNaCaixa(
  caixa: CaixaDoBot,
): Promise<{ navegador: Browser; contexto: BrowserContext; pagina: Page }> {
  await caixa.garantirNavegador();
  const endereco = await caixa.enderecoCdp();
  const navegador = await chromium.connectOverCDP(endereco, { timeout: 15_000 });
  const contexto = navegador.contexts()[0];
  if (!contexto) {
    await navegador.close().catch(() => {});
    throw new Error("O navegador do computador não abriu nenhuma janela.");
  }
  const pagina = contexto.pages().find((p) => !p.isClosed()) ?? (await contexto.newPage());
  return { navegador, contexto, pagina };
}

/** Lista os arquivos concluídos em `/trabalho/Downloads` (ignora temporários do Chrome). */
export function listarDownloads(pastaTrabalho: string): Set<string> {
  const dir = path.join(pastaTrabalho, "Downloads");
  const nomes = new Set<string>();
  try {
    // Um atalho no lugar de Downloads listaria nomes de uma pasta da máquina.
    if (!fs.lstatSync(dir).isDirectory()) return nomes;
    for (const item of fs.readdirSync(dir)) {
      if (item.endsWith(".crdownload") || item.endsWith(".tmp") || item.startsWith(".")) continue;
      nomes.add(item);
    }
  } catch {
    // Pasta ainda não existe.
  }
  return nomes;
}

export async function executarEntradaNaPagina(
  pagina: Page,
  evento: EventoEntradaComputador,
  limparLeitura: () => void,
  sincronizar: () => Promise<void>,
  recusaDoFiltro?: () => string | null,
): Promise<void> {
  switch (evento.tipo) {
    case "mouse": {
      const x = limitar(evento.x, 0, LARGURA_TELA);
      const y = limitar(evento.y, 0, ALTURA_TELA);
      if (evento.acao === "mover") {
        await pagina.mouse.move(x, y);
      } else if (evento.acao === "apertar") {
        await pagina.mouse.move(x, y);
        await pagina.mouse.down({ button: evento.botao ?? "left", clickCount: evento.cliques ?? 1 });
      } else {
        await pagina.mouse.move(x, y);
        await pagina.mouse.up({ button: evento.botao ?? "left", clickCount: evento.cliques ?? 1 });
      }
      break;
    }
    case "rolagem": {
      const x = limitar(evento.x, 0, LARGURA_TELA);
      const y = limitar(evento.y, 0, ALTURA_TELA);
      await pagina.mouse.move(x, y);
      await pagina.mouse.wheel(evento.dx, evento.dy);
      break;
    }
    case "tecla": {
      if (evento.acao === "apertar") await pagina.keyboard.down(evento.tecla);
      else await pagina.keyboard.up(evento.tecla);
      break;
    }
    case "texto": {
      await pagina.keyboard.insertText(evento.texto);
      break;
    }
    case "ir": {
      const url = normalizarEndereco(evento.endereco);
      limparLeitura();
      try {
        await pagina.goto(url, { timeout: 20_000, waitUntil: "domcontentloaded" });
      } catch (erro) {
        // O erro do navegador é técnico; a pessoa lê só o que dá para fazer.
        const bloqueado = String(erro).includes("ERR_TUNNEL_CONNECTION_FAILED") ? recusaDoFiltro?.() : null;
        throw new Error(bloqueado ?? "O site não abriu. Confira o endereço e tente de novo.");
      }
      await sincronizar();
      break;
    }
    case "voltar": {
      limparLeitura();
      await pagina.goBack({ timeout: 10_000, waitUntil: "domcontentloaded" }).catch(() => null);
      await sincronizar();
      break;
    }
    case "avancar": {
      limparLeitura();
      await pagina.goForward({ timeout: 10_000, waitUntil: "domcontentloaded" }).catch(() => null);
      await sincronizar();
      break;
    }
    case "recarregar": {
      limparLeitura();
      await pagina.reload({ timeout: 20_000, waitUntil: "domcontentloaded" }).catch(() => null);
      await sincronizar();
      break;
    }
  }
}
