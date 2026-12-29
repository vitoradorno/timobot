import fs from "node:fs";
import type { BrowserContext, Page } from "playwright-core";
import type { ResumoComputador } from "../../compartilhado/tipos.ts";
import type { CaixaDoBot, GerenciadorDeCaixas, PedidoDeCaixa } from "./caixa/tipos.ts";
import { type FiltroRede, iniciarFiltro } from "./filtro.ts";
import { ALTURA_TELA, LARGURA_TELA, esperar } from "./pagina.ts";
import {
  ERRO_CHROME_AUSENTE,
  ErroSemVaga,
  MAX_ABAS,
  type SessaoComputador,
  conectarChromeNaCaixa,
  encerrarProcessoSeVivo,
  lancarContextoLocal,
} from "./sessao.ts";

export const FRASE_SEM_VAGA = "Três computadores já estão ligados. Desligue um para ligar este.";

export function pareceSemVaga(erro: unknown): boolean {
  if (erro instanceof ErroSemVaga) return true;
  const msg = erro instanceof Error ? erro.message : String(erro);
  return /três computadores|3 computadores|sem vaga|vagas? ocupad|em uso/i.test(msg);
}

export interface GanchosPartida {
  atualizarResumo(
    sessao: SessaoComputador,
    mudancas: Partial<Pick<SessaoComputador, "estado" | "controle" | "noControle" | "gravando" | "titulo" | "endereco" | "erro">>,
  ): void;
  montarResumo(sessao: SessaoComputador): ResumoComputador;
  agendarOcioso(sessao: SessaoComputador): void;
  limparTimerOcioso(sessao: SessaoComputador): void;
  fecharConexoesAoVivo(sessao: SessaoComputador, codigoTerminal: number): void;
  sincronizarPrisaoCaixa(sessao: SessaoComputador): void;
  capturarMiniaturaSilenciosa(sessao: SessaoComputador): void;
  liberarVagaLocalSeCheio(botId: string): Promise<void>;
  pastaDoPerfil(botId: string): string;
  liberados: string[];
  resolverDns?: (host: string) => Promise<string[]>;
  esperaVagaMs: number;
}

export function vincularContexto(sessao: SessaoComputador, contexto: BrowserContext, paginaInicial: Page, g: GanchosPartida): void {
  contexto.on("page", (novaPagina) => {
    void tratarNovaPagina(sessao, novaPagina, g);
  });
  vincularPagina(sessao, paginaInicial, g);
  sessao.paginaAtiva = paginaInicial;
}

export function vincularPagina(sessao: SessaoComputador, pagina: Page, g: GanchosPartida): void {
  if (sessao.paginasComOuvinte.has(pagina)) return;
  sessao.paginasComOuvinte.add(pagina);

  pagina.on("dialog", (dialogo) => {
    const texto = `${dialogo.type()}: ${dialogo.message()}`.trim();
    sessao.avisosDialogo.push(texto);
    if (sessao.avisosDialogo.length > 10) sessao.avisosDialogo.shift();
    void dialogo.dismiss().catch(() => {});
  });

  pagina.on("download", (dl) => {
    const nome = dl.suggestedFilename();
    if (nome && !sessao.downloadsPendentes.includes(nome)) sessao.downloadsPendentes.push(nome);
  });

  pagina.on("framenavigated", (frame) => {
    if (frame !== pagina.mainFrame() || sessao.paginaAtiva !== pagina) return;
    sessao.leituraAtual = null;
    const url = pagina.url();
    g.atualizarResumo(sessao, { endereco: url === "about:blank" ? "" : url });
  });

  pagina.on("load", () => {
    if (sessao.paginaAtiva !== pagina) return;
    void sincronizarMetadadosPagina(sessao, pagina, g);
  });

  pagina.on("close", () => {
    if (sessao.desligando || sessao.paginaAtiva !== pagina) return;
    void trocarParaAbaRestante(sessao, g);
  });

  for (const fn of sessao.ouvintesDePagina) fn(pagina);
}

async function tratarNovaPagina(sessao: SessaoComputador, novaPagina: Page, g: GanchosPartida): Promise<void> {
  if (sessao.desligando || !sessao.contexto) return;
  vincularPagina(sessao, novaPagina, g);
  const paginas = sessao.contexto.pages().filter((p) => !p.isClosed());
  if (paginas.length > MAX_ABAS) {
    const maisAntiga = paginas.find((p) => p !== novaPagina);
    if (maisAntiga) await maisAntiga.close().catch(() => {});
  }
  await trocarPaginaAtiva(sessao, novaPagina, g);
}

async function trocarParaAbaRestante(sessao: SessaoComputador, g: GanchosPartida): Promise<void> {
  if (sessao.desligando || !sessao.contexto) return;
  const restantes = sessao.contexto.pages().filter((p) => !p.isClosed());
  if (restantes.length > 0) {
    await trocarPaginaAtiva(sessao, restantes[restantes.length - 1], g);
    return;
  }
  try {
    const nova = await sessao.contexto.newPage();
    vincularPagina(sessao, nova, g);
    await trocarPaginaAtiva(sessao, nova, g);
  } catch {
    // Contexto provavelmente fechou.
  }
}

async function trocarPaginaAtiva(sessao: SessaoComputador, pagina: Page, g: GanchosPartida): Promise<void> {
  sessao.paginaAtiva = pagina;
  sessao.leituraAtual = null;
  await sincronizarMetadadosPagina(sessao, pagina, g);
  if (sessao.espectadores.size > 0 && sessao.modoLigado !== "completo") {
    await pararScreencast(sessao);
    await iniciarScreencast(sessao);
  }
}

export async function sincronizarMetadadosPagina(sessao: SessaoComputador, pagina: Page, g: GanchosPartida): Promise<void> {
  if (pagina.isClosed() || sessao.paginaAtiva !== pagina) return;
  const titulo = await pagina.title().catch(() => sessao.titulo);
  const url = pagina.url();
  g.atualizarResumo(sessao, { titulo, endereco: url === "about:blank" ? "" : url });
}

export async function reconectarChromeNaCaixa(sessao: SessaoComputador, g: GanchosPartida): Promise<void> {
  if (!sessao.caixa) throw new Error("O computador do bot não está ligado.");
  if (sessao.navegadorCdp) {
    await sessao.navegadorCdp.close().catch(() => {});
    sessao.navegadorCdp = null;
  }
  sessao.contexto = null;
  sessao.paginaAtiva = null;
  sessao.leituraAtual = null;

  const { navegador, contexto, pagina } = await conectarChromeNaCaixa(sessao.caixa);
  sessao.navegadorCdp = navegador;
  sessao.contexto = contexto;
  sessao.paginaAtiva = pagina;
  vincularContexto(sessao, contexto, pagina, g);
}

function esperarLiberarVaga(caixas: GerenciadorDeCaixas, limiteMs: number, sinal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    let pronto = false;
    const concluir = () => {
      if (pronto) return;
      pronto = true;
      clearTimeout(timer);
      desligarOuvinte();
      sinal?.removeEventListener("abort", concluir);
      resolve();
    };
    const desligarOuvinte = caixas.aoMudar((est) => {
      if (est.vagas.usadas < est.vagas.total) concluir();
    });
    const timer = setTimeout(concluir, limiteMs);
    sinal?.addEventListener("abort", concluir, { once: true });
  });
}

async function ligarCaixaComEspera(
  caixas: GerenciadorDeCaixas,
  pedido: PedidoDeCaixa,
  esperaVagaMs: number,
  aguardarVaga: boolean,
  sinal?: AbortSignal,
): Promise<CaixaDoBot> {
  const fim = Date.now() + (aguardarVaga ? esperaVagaMs : 0);
  for (;;) {
    if (sinal?.aborted) throw new Error("Execução cancelada.");
    try {
      return await caixas.ligar(pedido);
    } catch (erro) {
      if (!aguardarVaga || !pareceSemVaga(erro) || Date.now() >= fim) throw erro;
      await esperarLiberarVaga(caixas, Math.min(1_000, Math.max(50, fim - Date.now())), sinal);
    }
  }
}

export async function iniciarCaixaNaSessao(
  sessao: SessaoComputador,
  caixas: GerenciadorDeCaixas,
  pedido: PedidoDeCaixa,
  g: GanchosPartida,
  opcoes?: { aguardarVaga?: boolean; sinal?: AbortSignal; semNavegador?: boolean },
): Promise<ResumoComputador> {
  g.atualizarResumo(sessao, { estado: "iniciando", erro: null });
  try {
    const caixa = await ligarCaixaComEspera(caixas, pedido, g.esperaVagaMs, opcoes?.aguardarVaga === true, opcoes?.sinal);
    sessao.caixa = caixa;
    sessao.modoLigado = "completo";
    sessao.leituraAtual = null;
    sessao.avisosDialogo = [];
    sessao.downloadsPendentes = [];
    g.sincronizarPrisaoCaixa(sessao);

    sessao.desligarOuvinteQueda = caixa.aoCair((texto) => {
      if (sessao.desligando) return;
      g.limparTimerOcioso(sessao);
      const emUso =
        sessao.emUso > 0 ||
        sessao.controle === "voce" ||
        sessao.telasRfb.size > 0 ||
        sessao.terminaisAbertos.size > 0;
      const navAntigo = sessao.navegadorCdp;
      sessao.soltarCaixa?.();
      sessao.soltarCaixa = null;
      sessao.caixa = null;
      sessao.navegadorCdp = null;
      sessao.modoLigado = null;
      sessao.contexto = null;
      sessao.paginaAtiva = null;
      sessao.leituraAtual = null;
      sessao.desligarOuvinteQueda = null;
      sessao.segredosDigitados.clear();
      void navAntigo?.close().catch(() => {});
      g.fecharConexoesAoVivo(sessao, emUso ? 1011 : 1001);
      g.atualizarResumo(sessao, {
        estado: emUso ? "erro" : "repouso",
        controle: "bot",
        noControle: null,
        gravando: false,
        titulo: emUso ? sessao.titulo : "",
        endereco: emUso ? sessao.endereco : "",
        erro: emUso ? (texto || "O computador desligou no meio da tarefa. A próxima ação religa sozinha.") : null,
      });
    });

    if (!opcoes?.semNavegador) {
      await reconectarChromeNaCaixa(sessao, g).catch(() => {
        // Caixa segue ligada mesmo se o Chrome demorar; a próxima ação de navegador tenta de novo.
      });
    }

    const titulo = sessao.paginaAtiva ? await sessao.paginaAtiva.title().catch(() => "") : "";
    const url = sessao.paginaAtiva?.url() ?? "";
    sessao.ultimoUsoEm = Date.now();
    g.atualizarResumo(sessao, {
      estado: "ativo",
      titulo,
      endereco: url === "about:blank" ? "" : url,
      erro: null,
    });
    return g.montarResumo(sessao);
  } catch (erro) {
    const semVaga = pareceSemVaga(erro);
    const mensagem = semVaga
      ? FRASE_SEM_VAGA
      : erro instanceof Error
        ? erro.message
        : "Não foi possível ligar o computador.";
    g.atualizarResumo(sessao, { estado: "erro", controle: "bot", noControle: null, erro: mensagem });
    if (semVaga) throw new ErroSemVaga(FRASE_SEM_VAGA);
    throw new Error(mensagem);
  }
}

export async function iniciarNavegadorLocalNaSessao(
  sessao: SessaoComputador,
  g: GanchosPartida,
  fuso?: string,
): Promise<ResumoComputador> {
  await g.liberarVagaLocalSeCheio(sessao.botId);
  g.atualizarResumo(sessao, { estado: "iniciando", erro: null });

  let filtro: FiltroRede | null = null;
  try {
    filtro = await iniciarFiltro({ liberados: g.liberados, resolverDns: g.resolverDns });
    const pastaPerfil = g.pastaDoPerfil(sessao.botId);
    fs.mkdirSync(pastaPerfil, { recursive: true, mode: 0o700 });

    const contexto = await lancarContextoLocal(pastaPerfil, filtro.porta, fuso);
    const nav = contexto.browser() as (ReturnType<BrowserContext["browser"]> & {
      process?: () => { pid?: number } | null;
    }) | null;

    sessao.filtro = filtro;
    sessao.contexto = contexto;
    sessao.modoLigado = "navegador";
    sessao.pid = nav?.process?.()?.pid ?? null;
    sessao.leituraAtual = null;
    sessao.avisosDialogo = [];

    contexto.on("close", () => {
      if (sessao.desligando) return;
      g.limparTimerOcioso(sessao);
      const filtroAntigo = sessao.filtro;
      sessao.contexto = null;
      sessao.paginaAtiva = null;
      sessao.filtro = null;
      sessao.modoLigado = null;
      sessao.pid = null;
      sessao.leituraAtual = null;
      sessao.cdpScreencast = null;
      sessao.screencastAtivo = false;
      sessao.ultimoQuadro = null;
      sessao.segredosDigitados.clear();
      if (filtroAntigo) void filtroAntigo.fechar().catch(() => {});
      g.atualizarResumo(sessao, {
        estado: "repouso",
        controle: "bot",
        noControle: null,
        titulo: "",
        endereco: "",
        erro: null,
      });
    });

    const paginas = contexto.pages();
    const pagina = paginas[0] ?? (await contexto.newPage());
    vincularContexto(sessao, contexto, pagina, g);

    const titulo = await pagina.title().catch(() => "");
    const endereco = pagina.url() === "about:blank" ? "" : pagina.url();
    sessao.ultimoUsoEm = Date.now();
    g.atualizarResumo(sessao, { estado: "ativo", titulo, endereco, erro: null });
    g.agendarOcioso(sessao);
    if (sessao.espectadores.size > 0) void iniciarScreencast(sessao);
    return g.montarResumo(sessao);
  } catch (erro) {
    if (filtro) await filtro.fechar().catch(() => {});
    const msgOriginal = erro instanceof Error ? erro.message : String(erro);
    const ehFaltaChrome =
      msgOriginal === ERRO_CHROME_AUSENTE ||
      /executable doesn't exist|ENOENT|cannot find|not found|chrome/i.test(msgOriginal);
    const mensagem = ehFaltaChrome ? ERRO_CHROME_AUSENTE : `Não foi possível iniciar o computador: ${msgOriginal}`;
    g.atualizarResumo(sessao, { estado: "erro", controle: "bot", noControle: null, erro: mensagem });
    return g.montarResumo(sessao);
  }
}

export async function desligarSessao(sessao: SessaoComputador, g: GanchosPartida): Promise<void> {
  if (sessao.partida) {
    try {
      await sessao.partida;
    } catch {
      // Segue limpeza mesmo se a partida falhou.
    }
  }
  sessao.desligando = true;
  g.limparTimerOcioso(sessao);

  // Contrato com a tela: emita "repouso" ANTES de fechar os WebSockets para mostrar "dormindo".
  g.atualizarResumo(sessao, {
    estado: "repouso",
    controle: "bot",
    noControle: null,
    gravando: false,
    titulo: "",
    endereco: "",
    erro: null,
  });

  g.fecharConexoesAoVivo(sessao, 1001);
  await pararScreencast(sessao);

  const { caixa, navegadorCdp, contexto, filtro, pid } = sessao;
  sessao.soltarCaixa?.();
  sessao.soltarCaixa = null;
  sessao.desligarOuvinteQueda?.();
  sessao.desligarOuvinteQueda = null;
  sessao.caixa = null;
  sessao.navegadorCdp = null;
  sessao.modoLigado = null;
  sessao.contexto = null;
  sessao.paginaAtiva = null;
  sessao.filtro = null;
  sessao.pid = null;
  sessao.leituraAtual = null;
  sessao.avisosDialogo = [];
  sessao.ultimoQuadro = null;
  sessao.ultimaFotoMesa = null;
  sessao.downloadsPendentes = [];
  sessao.segredosDigitados.clear();

  if (navegadorCdp) await Promise.race([navegadorCdp.close(), esperar(3_000)]).catch(() => {});
  else if (contexto) await Promise.race([contexto.close(), esperar(5_000)]).catch(() => {});
  await encerrarProcessoSeVivo(pid);
  if (filtro) await filtro.fechar().catch(() => {});
  if (caixa) await caixa.desligar().catch(() => {});
  sessao.desligando = false;
}

export async function iniciarScreencast(sessao: SessaoComputador): Promise<void> {
  if (sessao.screencastAtivo || sessao.estado !== "ativo" || sessao.modoLigado === "completo") return;
  const pagina = sessao.paginaAtiva;
  if (!pagina || pagina.isClosed() || !sessao.contexto) return;
  sessao.screencastAtivo = true;
  try {
    const cdp = await sessao.contexto.newCDPSession(pagina);
    const jaTem = sessao.cdpScreencast !== null;
    if (jaTem || sessao.espectadores.size === 0 || sessao.desligando || sessao.paginaAtiva !== pagina) {
      if (!jaTem) sessao.screencastAtivo = false;
      await cdp.detach().catch(() => {});
      return;
    }
    sessao.cdpScreencast = cdp;
    cdp.on("Page.screencastFrame", (params: { data: string; sessionId: number }) => {
      void cdp.send("Page.screencastFrameAck", { sessionId: params.sessionId }).catch(() => {});
      entregarQuadro(sessao, Buffer.from(params.data, "base64"));
    });
    await cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 60,
      maxWidth: LARGURA_TELA,
      maxHeight: ALTURA_TELA,
      everyNthFrame: 1,
    });
    if (!sessao.ultimoQuadro && !pagina.isClosed()) {
      const fotoInicial = await pagina.screenshot({ type: "jpeg", quality: 60, timeout: 5_000 }).catch(() => null);
      if (fotoInicial && !sessao.ultimoQuadro) entregarQuadro(sessao, fotoInicial);
    }
  } catch {
    sessao.screencastAtivo = false;
    sessao.cdpScreencast = null;
  }
}

function entregarQuadro(sessao: SessaoComputador, quadro: Buffer): void {
  if (sessao.espectadores.size === 0) return;
  sessao.ultimoQuadro = quadro;
  for (const fn of sessao.espectadores) {
    try {
      fn(quadro);
    } catch {
      // Não deixa um espectador travar os outros.
    }
  }
}

export async function pararScreencast(sessao: SessaoComputador): Promise<void> {
  const cdp = sessao.cdpScreencast;
  sessao.cdpScreencast = null;
  sessao.screencastAtivo = false;
  sessao.ultimoQuadro = null;
  if (!cdp) return;
  await cdp.send("Page.stopScreencast").catch(() => {});
  await cdp.detach().catch(() => {});
}
