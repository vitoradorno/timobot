import type { Page } from "playwright-core";
import type { ResumoComputador } from "../../compartilhado/tipos.ts";
import { type ConfigServidor, pastaDoBot } from "../config.ts";
import { CABECALHO_DO_FILTRO, MENSAGEM_BLOQUEIO } from "./filtro.ts";
import {
  ALTURA_TELA,
  type AreaDaTela,
  type FimDoLogin,
  LARGURA_TELA,
  capturarTelaPagina,
  comTimeout,
  esperar,
  extrairLeituraPagina,
  fotoDaPaginaMascarada,
  fotoDoPedidoNaPagina,
  normalizarEndereco,
  pontoDoElementoNaTela,
  preencherLoginNaPagina,
  telaDeLoginNaPagina,
} from "./pagina.ts";
import {
  type GanchosPartida,
  iniciarScreencast,
  pararScreencast,
  reconectarChromeNaCaixa,
  sincronizarMetadadosPagina,
} from "./partida.ts";
import {
  type EventoEntradaComputador,
  type SessaoComputador,
  executarEntradaNaPagina,
  listarDownloads,
} from "./sessao.ts";

const ERRO_REF_VELHA =
  "Referência inválida ou desatualizada. Chame computador_ler de novo para ver os elementos atuais.";

export interface ContextoAcoesNavegador {
  readonly config: ConfigServidor;
  readonly liberados: string[];
  readonly ganchos: GanchosPartida;
  readonly sessoes: Map<string, SessaoComputador>;
  readonly miniaturasEmMemoria: Map<string, Buffer>;
  readonly capturasEmCurso: Map<string, Promise<Buffer | null>>;
  readonly temOuvintePonteiro: boolean;
  ligar(
    botId: string,
    opcoes?: { fuso?: string; aguardarVaga?: boolean; sinal?: AbortSignal; semNavegador?: boolean },
  ): Promise<ResumoComputador>;
  garantirSessao(botId: string): SessaoComputador;
  garantirControleBot(sessao: SessaoComputador): void;
  marcarUso(sessao: SessaoComputador): void;
  limparTimerOcioso(sessao: SessaoComputador): void;
  agendarOcioso(sessao: SessaoComputador): void;
  atualizarResumo(
    sessao: SessaoComputador,
    mudancas: Partial<Pick<SessaoComputador, "estado" | "controle" | "noControle" | "gravando" | "titulo" | "endereco" | "erro">>,
  ): void;
  montarResumo(sessao: SessaoComputador): ResumoComputador;
  emitirPonteiro(botId: string, x: number, y: number, acao: "mover" | "clicar" | "digitar" | "rolar"): void;
}

function obterPaginaAtiva(sessao: SessaoComputador): Page {
  if (!sessao.paginaAtiva || sessao.paginaAtiva.isClosed()) {
    throw new Error("A aba do computador não está disponível.");
  }
  return sessao.paginaAtiva;
}

async function garantirPaginaAtiva(ctx: ContextoAcoesNavegador, sessao: SessaoComputador): Promise<Page> {
  if (sessao.paginaAtiva && !sessao.paginaAtiva.isClosed()) return sessao.paginaAtiva;
  if (sessao.modoLigado === "completo" && sessao.caixa) {
    await reconectarChromeNaCaixa(sessao, ctx.ganchos);
    return obterPaginaAtiva(sessao);
  }
  throw new Error("A aba do computador não está disponível.");
}

async function comReconexaoCdp<T>(
  ctx: ContextoAcoesNavegador,
  sessao: SessaoComputador,
  acao: (pagina: Page) => Promise<T>,
): Promise<T> {
  try {
    return await acao(await garantirPaginaAtiva(ctx, sessao));
  } catch (erro) {
    if (sessao.modoLigado !== "completo" || !sessao.caixa || sessao.desligando) throw erro;
    const msg = erro instanceof Error ? erro.message : String(erro);
    if (!/Target page, context or browser has been closed|Session closed|Connection closed|Protocol error/i.test(msg)) {
      throw erro;
    }
    await reconectarChromeNaCaixa(sessao, ctx.ganchos);
    return await acao(obterPaginaAtiva(sessao));
  }
}

async function emitirPonteiroDaPagina(
  ctx: ContextoAcoesNavegador,
  sessao: SessaoComputador,
  pagina: Page,
  seletor: string | null,
  acao: "mover" | "clicar" | "digitar" | "rolar",
): Promise<void> {
  if (!ctx.temOuvintePonteiro) return;
  const ponto = await pontoDoElementoNaTela(pagina, seletor, {
    largura: sessao.larguraTela,
    altura: sessao.alturaTela,
    somarJanela: sessao.modoLigado === "completo",
  });
  if (ponto) ctx.emitirPonteiro(sessao.botId, ponto.x, ponto.y, acao);
}

function registrarNovosDownloads(ctx: ContextoAcoesNavegador, sessao: SessaoComputador, antes: Set<string> | null): void {
  if (!antes) return;
  for (const nome of listarDownloads(pastaDoBot(ctx.config, sessao.botId))) {
    if (!antes.has(nome) && !sessao.downloadsPendentes.includes(nome)) sessao.downloadsPendentes.push(nome);
  }
}

function ultimaRecusaNavegador(sessao: SessaoComputador): string | null {
  return sessao.modoLigado === "completo"
    ? (sessao.caixa?.ultimaRecusa("navegador") ?? null)
    : (sessao.filtro?.ultimaRecusa() ?? null);
}

async function prepararAcaoRef(
  ctx: ContextoAcoesNavegador,
  botId: string,
  refBruta: string,
): Promise<{ sessao: SessaoComputador; pagina: Page; seletor: string }> {
  const sessao = ctx.garantirSessao(botId);
  ctx.garantirControleBot(sessao);
  if (sessao.estado !== "ativo") throw new Error(ERRO_REF_VELHA);
  const ref = refBruta.trim();
  const leitura = sessao.leituraAtual;
  if (!leitura || !leitura.refs.has(ref)) throw new Error(ERRO_REF_VELHA);
  const pagina = obterPaginaAtiva(sessao);
  ctx.marcarUso(sessao);
  const seletor = `[data-tb-ref="${leitura.id}:${ref}"]`;
  if ((await pagina.locator(seletor).count()) === 0) throw new Error(ERRO_REF_VELHA);
  return { sessao, pagina, seletor };
}

export async function abrirPagina(
  ctx: ContextoAcoesNavegador,
  botId: string,
  endereco: string,
  opcoes?: { fuso?: string; aguardarVaga?: boolean; sinal?: AbortSignal },
): Promise<ResumoComputador> {
  const sessao = ctx.garantirSessao(botId);
  ctx.garantirControleBot(sessao);
  const url = normalizarEndereco(endereco);
  await ctx.ligar(botId, opcoes);
  ctx.garantirControleBot(sessao);
  ctx.marcarUso(sessao);
  sessao.leituraAtual = null;

  const antes = sessao.modoLigado === "completo" ? listarDownloads(pastaDoBot(ctx.config, botId)) : null;
  let doFiltro = false;
  try {
    const resposta = await comReconexaoCdp(ctx, sessao, (pag) =>
      pag.goto(url, { timeout: 20_000, waitUntil: "domcontentloaded" }),
    );
    doFiltro = resposta?.headers()[CABECALHO_DO_FILTRO] !== undefined;
  } catch (erro) {
    const [linha] = (erro instanceof Error ? erro.message : String(erro)).split("\n");
    const msg = linha.replace(/^page\.goto:\s*/, "");
    const recusa = msg.includes("ERR_TUNNEL_CONNECTION_FAILED") ? ultimaRecusaNavegador(sessao) : null;
    throw new Error(recusa ?? `Não foi possível abrir o endereço: ${msg}`);
  }
  if (doFiltro) throw new Error(ultimaRecusaNavegador(sessao) ?? MENSAGEM_BLOQUEIO);
  registrarNovosDownloads(ctx, sessao, antes);
  await sincronizarMetadadosPagina(sessao, obterPaginaAtiva(sessao), ctx.ganchos);
  ctx.ganchos.capturarMiniaturaSilenciosa(sessao);
  return ctx.montarResumo(sessao);
}

export async function aguardarPaginaAssentar(
  ctx: ContextoAcoesNavegador,
  botId: string,
  limiteMs = 4000,
): Promise<void> {
  const sessao = ctx.sessoes.get(botId);
  const pagina = sessao?.estado === "ativo" ? sessao.paginaAtiva : null;
  if (!sessao || !pagina || pagina.isClosed()) return;
  const inicio = Date.now();
  await pagina.waitForLoadState("networkidle", { timeout: Math.min(limiteMs, 2500) }).catch(() => {});
  const restante = limiteMs - (Date.now() - inicio);
  if (restante > 0) await esperar(Math.min(200, restante));
  if (!pagina.isClosed()) await sincronizarMetadadosPagina(sessao, pagina, ctx.ganchos);
}

export async function lerPagina(
  ctx: ContextoAcoesNavegador,
  botId: string,
  opcoes?: { inicio?: number; limiteTexto?: number; fuso?: string; aguardarVaga?: boolean; sinal?: AbortSignal },
): Promise<string> {
  const sessao = ctx.garantirSessao(botId);
  ctx.garantirControleBot(sessao);
  await ctx.ligar(botId, { fuso: opcoes?.fuso, aguardarVaga: opcoes?.aguardarVaga, sinal: opcoes?.sinal });
  ctx.garantirControleBot(sessao);
  ctx.marcarUso(sessao);
  const res = await comReconexaoCdp(ctx, sessao, (pag) =>
    extrairLeituraPagina(pag, {
      baseContador: sessao.contadorRef,
      avisosDialogo: sessao.avisosDialogo,
      segredosDigitados: sessao.segredosDigitados,
      inicio: opcoes?.inicio,
      limiteTexto: opcoes?.limiteTexto,
    }),
  );
  sessao.contadorRef = res.ultimoContador;
  sessao.leituraAtual = res.leitura;
  ctx.atualizarResumo(sessao, { titulo: res.leitura.titulo, endereco: res.leitura.endereco });
  return res.textoFormatado;
}

export async function clicarNaPagina(ctx: ContextoAcoesNavegador, botId: string, ref: string): Promise<void> {
  const { sessao, pagina, seletor } = await prepararAcaoRef(ctx, botId, ref);
  const antes = sessao.modoLigado === "completo" ? listarDownloads(pastaDoBot(ctx.config, botId)) : null;
  await emitirPonteiroDaPagina(ctx, sessao, pagina, seletor, "clicar");
  await comTimeout(
    pagina.locator(seletor).first().click({ timeout: 10_000 }),
    12_000,
    "Tempo limite excedido ao clicar no elemento.",
  );
  await esperar(120);
  registrarNovosDownloads(ctx, sessao, antes);
  await sincronizarMetadadosPagina(sessao, obterPaginaAtiva(sessao), ctx.ganchos);
}

export async function digitarNaPagina(
  ctx: ContextoAcoesNavegador,
  botId: string,
  ref: string,
  texto: string,
  opcoes?: { enviar?: boolean },
): Promise<void> {
  const { sessao, pagina, seletor } = await prepararAcaoRef(ctx, botId, ref);
  await emitirPonteiroDaPagina(ctx, sessao, pagina, seletor, "digitar");
  const loc = pagina.locator(seletor).first();
  await comTimeout(loc.fill(texto, { timeout: 10_000 }), 12_000, "Tempo limite excedido ao digitar no campo.");
  if (opcoes?.enviar) {
    await comTimeout(loc.press("Enter", { timeout: 5_000 }), 7_000, "Tempo limite excedido ao enviar o campo.");
  }
  await sincronizarMetadadosPagina(sessao, obterPaginaAtiva(sessao), ctx.ganchos);
}

export async function escolherNaPagina(
  ctx: ContextoAcoesNavegador,
  botId: string,
  ref: string,
  opcao: string,
): Promise<void> {
  const { sessao, pagina, seletor } = await prepararAcaoRef(ctx, botId, ref);
  await emitirPonteiroDaPagina(ctx, sessao, pagina, seletor, "clicar");
  const loc = pagina.locator(seletor).first();
  await comTimeout(
    (async () => {
      try {
        await loc.selectOption({ label: opcao }, { timeout: 5_000 });
        return;
      } catch {}
      try {
        await loc.selectOption({ value: opcao }, { timeout: 5_000 });
        return;
      } catch {}
      const alvo = opcao.trim().toLowerCase();
      const valor = await loc.evaluate((el, busca) => {
        if (!(el instanceof HTMLSelectElement)) return null;
        const ok = Array.from(el.options).find(
          (o) => o.text.trim().toLowerCase().includes(busca) || o.value.trim().toLowerCase() === busca,
        );
        return ok ? ok.value : null;
      }, alvo);
      if (valor === null) throw new Error(`Opção "${opcao}" não encontrada no seletor.`);
      await loc.selectOption({ value: valor }, { timeout: 5_000 });
    })(),
    12_000,
    "Tempo limite excedido ao escolher a opção.",
  );
  await sincronizarMetadadosPagina(sessao, obterPaginaAtiva(sessao), ctx.ganchos);
}

export async function rolarNaPagina(
  ctx: ContextoAcoesNavegador,
  botId: string,
  direcao: "cima" | "baixo",
): Promise<void> {
  const sessao = ctx.garantirSessao(botId);
  ctx.garantirControleBot(sessao);
  await ctx.ligar(botId);
  ctx.garantirControleBot(sessao);
  const pagina = await garantirPaginaAtiva(ctx, sessao);
  ctx.marcarUso(sessao);
  await emitirPonteiroDaPagina(ctx, sessao, pagina, null, "rolar");
  const delta = direcao === "baixo" ? 600 : -600;
  await comTimeout(
    pagina.mouse.move(LARGURA_TELA / 2, ALTURA_TELA / 2).then(() => pagina.mouse.wheel(0, delta)),
    8_000,
    "Tempo limite excedido ao rolar a página.",
  );
}

export async function voltarNaPagina(ctx: ContextoAcoesNavegador, botId: string): Promise<void> {
  const sessao = ctx.garantirSessao(botId);
  ctx.garantirControleBot(sessao);
  await ctx.ligar(botId);
  ctx.garantirControleBot(sessao);
  const pagina = await garantirPaginaAtiva(ctx, sessao);
  ctx.marcarUso(sessao);
  sessao.leituraAtual = null;
  await comTimeout(
    pagina.goBack({ timeout: 10_000, waitUntil: "domcontentloaded" }).catch(() => null),
    12_000,
    "Tempo limite excedido ao voltar na navegação.",
  );
  await sincronizarMetadadosPagina(sessao, pagina, ctx.ganchos);
}

export async function fotoDaPagina(ctx: ContextoAcoesNavegador, botId: string): Promise<Buffer> {
  const sessao = ctx.garantirSessao(botId);
  ctx.garantirControleBot(sessao);
  await ctx.ligar(botId);
  ctx.garantirControleBot(sessao);
  const pagina = await garantirPaginaAtiva(ctx, sessao);
  ctx.marcarUso(sessao);
  return fotoDaPaginaMascarada(pagina);
}

export async function miniaturaDaSessao(ctx: ContextoAcoesNavegador, botId: string): Promise<Buffer | null> {
  const sessao = ctx.sessoes.get(botId);
  if (!sessao || sessao.estado !== "ativo") return ctx.miniaturasEmMemoria.get(botId) ?? null;
  const buscar = () =>
    sessao.modoLigado === "completo" && sessao.caixa
      ? sessao.caixa.foto({ lado: 960, qualidade: 60 }).then((f) => f.jpeg).catch(() => null)
      : sessao.paginaAtiva && !sessao.paginaAtiva.isClosed() && sessao.paginaAtiva.url() !== "about:blank"
        ? capturarTelaPagina(sessao.paginaAtiva, 50).catch(() => null)
        : Promise.resolve(null);
  if (sessao.modoLigado !== "completo" && sessao.paginaAtiva?.url() === "about:blank") return null;

  let cap = ctx.capturasEmCurso.get(botId);
  if (!cap) {
    cap = buscar().finally(() => ctx.capturasEmCurso.delete(botId));
    ctx.capturasEmCurso.set(botId, cap);
  }
  const buf = await cap;
  if (buf) ctx.miniaturasEmMemoria.set(botId, buf);
  return buf ?? ctx.miniaturasEmMemoria.get(botId) ?? null;
}

export async function fotoDoPedidoSessao(
  ctx: ContextoAcoesNavegador,
  botId: string,
  ref?: string,
): Promise<{ jpeg: Buffer; alvo: AreaDaTela | null } | null> {
  try {
    const seletor = ref ? (await prepararAcaoRef(ctx, botId, ref)).seletor : undefined;
    return await fotoDoPedidoNaPagina(obterPaginaAtiva(ctx.garantirSessao(botId)), seletor);
  } catch {
    return null;
  }
}

export function siteAbertoSessao(ctx: ContextoAcoesNavegador, botId: string): { host: string; seguro: boolean } | null {
  const pagina = ctx.sessoes.get(botId)?.paginaAtiva;
  if (!pagina || pagina.isClosed()) return null;
  try {
    const url = new URL(pagina.url());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return { host: url.host, seguro: url.protocol === "https:" || ctx.liberados.includes(url.host) };
  } catch {
    return null;
  }
}

export async function preencherLoginSessao(
  ctx: ContextoAcoesNavegador,
  botId: string,
  conta: { site: string; usuario: string; senha: string },
): Promise<FimDoLogin> {
  const sessao = ctx.garantirSessao(botId);
  ctx.garantirControleBot(sessao);
  const pagina = obterPaginaAtiva(sessao);
  ctx.marcarUso(sessao);
  sessao.segredosDigitados.add(conta.senha);
  return preencherLoginNaPagina(
    pagina,
    conta,
    ctx.liberados,
    () => ctx.garantirControleBot(sessao),
    () => aguardarPaginaAssentar(ctx, botId, 4_000),
  );
}

export async function telaDeLoginSessao(
  ctx: ContextoAcoesNavegador,
  botId: string,
  site: string,
): Promise<"entrar" | "cadastro" | "nenhuma"> {
  const sessao = ctx.garantirSessao(botId);
  ctx.garantirControleBot(sessao);
  return telaDeLoginNaPagina(obterPaginaAtiva(sessao), site, ctx.liberados);
}

export async function entradaNaSessao(
  ctx: ContextoAcoesNavegador,
  botId: string,
  evento: EventoEntradaComputador,
): Promise<void> {
  const sessao = ctx.sessoes.get(botId);
  if (!sessao || sessao.estado !== "ativo" || !sessao.paginaAtiva || sessao.paginaAtiva.isClosed()) {
    throw new Error("O computador do bot não está ativo.");
  }
  if (sessao.controle !== "voce") throw new Error("Assuma o controle antes de enviar comandos ao computador.");
  const tarefa = sessao.filaEntrada.then(async () => {
    if (sessao.controle !== "voce" || sessao.estado !== "ativo") {
      throw new Error("O controle humano não está mais ativo.");
    }
    const pagina = obterPaginaAtiva(sessao);
    sessao.ultimoUsoEm = Date.now();
    await executarEntradaNaPagina(
      pagina,
      evento,
      () => {
        sessao.leituraAtual = null;
      },
      () => sincronizarMetadadosPagina(sessao, pagina, ctx.ganchos),
      () => ultimaRecusaNavegador(sessao),
    );
  });
  sessao.filaEntrada = tarefa.catch(() => {});
  return tarefa;
}

export function assistirSessao(
  ctx: ContextoAcoesNavegador,
  botId: string,
  aoQuadro: (jpeg: Buffer) => void,
): () => void {
  const sessao = ctx.garantirSessao(botId);
  sessao.espectadores.add(aoQuadro);
  ctx.limparTimerOcioso(sessao);
  if (sessao.ultimoQuadro) {
    try {
      aoQuadro(sessao.ultimoQuadro);
    } catch {}
  }
  if (sessao.estado === "ativo" && sessao.modoLigado !== "completo" && !sessao.screencastAtivo) {
    void iniciarScreencast(sessao);
  }
  let removido = false;
  return () => {
    if (removido) return;
    removido = true;
    sessao.espectadores.delete(aoQuadro);
    if (sessao.espectadores.size === 0) {
      void pararScreencast(sessao);
      ctx.agendarOcioso(sessao);
    }
  };
}
