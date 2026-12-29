import type {
  AcaoDeMouse,
  AcaoDeTeclado,
  AlvoDaMesa,
  CaixaDoBot,
  FotoDaTela,
  JanelaAberta,
  JanelaNoPonto,
  TelaDaCaixa,
  TerminalDaCaixa,
} from "./caixa/tipos.ts";
import type { SessaoComputador, TelaAberta } from "./sessao.ts";

export interface ContextoMesaSessao {
  readonly sessoes: Map<string, SessaoComputador>;
  garantirSessao(botId: string): SessaoComputador;
  garantirCaixa(botId: string, opcoes?: { fuso?: string; aguardarVaga?: boolean; sinal?: AbortSignal }): Promise<CaixaDoBot>;
  garantirControleBot(sessao: SessaoComputador): void;
  contaPodeControlar(sessao: SessaoComputador, contaId: string | null): boolean;
  marcarUso(sessao: SessaoComputador): void;
  sincronizarPrisaoCaixa(sessao: SessaoComputador): void;
  soltarControle(botId: string, contaId?: string | null): void;
  emitirPonteiro(botId: string, x: number, y: number, acao: "mover" | "clicar" | "digitar" | "rolar"): void;
}

export async function abrirTelaRfbSessao(
  ctx: ContextoMesaSessao,
  botId: string,
  contaId: string | null,
  fecharWs?: () => void,
): Promise<TelaDaCaixa> {
  const caixa = await ctx.garantirCaixa(botId);
  const sessao = ctx.garantirSessao(botId);
  const tela = await caixa.abrirTela({ controle: ctx.contaPodeControlar(sessao, contaId) });
  const reg: TelaAberta = { contaId, tela, fecharWs };
  sessao.telasRfb.add(reg);
  ctx.sincronizarPrisaoCaixa(sessao);
  const fecharOrig = tela.fechar.bind(tela);
  tela.fechar = () => {
    sessao.telasRfb.delete(reg);
    fecharOrig();
    ctx.sincronizarPrisaoCaixa(sessao);
    ctx.marcarUso(sessao);
  };
  return tela;
}

export async function abrirTerminalPessoaSessao(
  ctx: ContextoMesaSessao,
  botId: string,
  contaId: string | null,
  opcoes: { colunas: number; linhas: number; fecharWs?: (codigo: number) => void },
): Promise<TerminalDaCaixa> {
  const caixa = await ctx.garantirCaixa(botId);
  const sessao = ctx.garantirSessao(botId);
  const terminal = await caixa.abrirTerminal({ colunas: opcoes.colunas, linhas: opcoes.linhas });
  const reg = { contaId, fechar: (codigo: number) => opcoes.fecharWs?.(codigo) };
  sessao.terminaisAbertos.add(reg);
  ctx.sincronizarPrisaoCaixa(sessao);
  const fecharOrig = terminal.fechar.bind(terminal);
  terminal.fechar = () => {
    sessao.terminaisAbertos.delete(reg);
    fecharOrig();
    ctx.sincronizarPrisaoCaixa(sessao);
    ctx.marcarUso(sessao);
  };
  return terminal;
}

export async function lerTransferenciaSessao(ctx: ContextoMesaSessao, botId: string): Promise<string> {
  return (await ctx.garantirCaixa(botId)).lerTransferencia();
}

export async function escreverTransferenciaSessao(
  ctx: ContextoMesaSessao,
  botId: string,
  texto: string,
  contaId: string | null,
): Promise<void> {
  const sessao = ctx.sessoes.get(botId);
  if (!sessao || !ctx.contaPodeControlar(sessao, contaId)) {
    throw new Error("Assuma o controle antes de colar texto na tela.");
  }
  await (await ctx.garantirCaixa(botId)).escreverTransferencia(texto);
}

export async function fotoDaMesaSessao(
  ctx: ContextoMesaSessao,
  botId: string,
  opcoes?: { lado?: number; qualidade?: number; aguardarVaga?: boolean; sinal?: AbortSignal },
): Promise<FotoDaTela & { larguraTela: number; alturaTela: number }> {
  const caixa = await ctx.garantirCaixa(botId, opcoes);
  const sessao = ctx.garantirSessao(botId);
  ctx.marcarUso(sessao);
  const foto = await caixa.foto({ lado: opcoes?.lado ?? 1280, qualidade: opcoes?.qualidade ?? 75 });
  const larguraTela = Math.max(1, Math.round(foto.largura * foto.escala));
  const alturaTela = Math.max(1, Math.round(foto.altura * foto.escala));
  sessao.larguraTela = larguraTela;
  sessao.alturaTela = alturaTela;
  const completa = { ...foto, larguraTela, alturaTela };
  sessao.ultimaFotoMesa = completa;
  return completa;
}

export async function janelasDaMesaSessao(
  ctx: ContextoMesaSessao,
  botId: string,
  opcoes?: { aguardarVaga?: boolean; sinal?: AbortSignal },
): Promise<JanelaAberta[]> {
  return (await ctx.garantirCaixa(botId, opcoes)).janelas();
}

export async function janelaNoPontoSessao(
  ctx: ContextoMesaSessao,
  botId: string,
  ponto: { x: number; y: number },
  opcoes?: { sinal?: AbortSignal },
): Promise<JanelaNoPonto> {
  ctx.garantirControleBot(ctx.garantirSessao(botId));
  return (await ctx.garantirCaixa(botId, opcoes)).janelaNoPonto(ponto);
}

export async function focarJanelaSessao(ctx: ContextoMesaSessao, botId: string, janelaId: string): Promise<void> {
  await (await ctx.garantirCaixa(botId)).focar(janelaId);
}

export async function mouseNaMesaSessao(ctx: ContextoMesaSessao, botId: string, acao: AcaoDeMouse): Promise<void> {
  const sessao = ctx.garantirSessao(botId);
  ctx.garantirControleBot(sessao);
  const caixa = await ctx.garantirCaixa(botId);
  ctx.marcarUso(sessao);
  const ponto = acao.tipo === "arrastar" ? acao.ate : acao;
  const tipo = acao.tipo === "mover" ? "mover" : acao.tipo === "rolar" ? "rolar" : "clicar";
  ctx.emitirPonteiro(botId, ponto.x / Math.max(1, sessao.larguraTela), ponto.y / Math.max(1, sessao.alturaTela), tipo);
  await caixa.mouse(acao);
}

export async function tecladoNaMesaSessao(ctx: ContextoMesaSessao, botId: string, acao: AcaoDeTeclado): Promise<void> {
  const sessao = ctx.garantirSessao(botId);
  ctx.garantirControleBot(sessao);
  const caixa = await ctx.garantirCaixa(botId);
  ctx.marcarUso(sessao);
  ctx.emitirPonteiro(botId, 0.5, 0.5, "digitar");
  await caixa.teclado(acao);
}

export async function abrirNaMesaSessao(
  ctx: ContextoMesaSessao,
  botId: string,
  alvo: AlvoDaMesa,
): Promise<void> {
  const caixa = await ctx.garantirCaixa(botId);
  ctx.marcarUso(ctx.garantirSessao(botId));
  if (typeof caixa.abrirNaMesa === "function") {
    await caixa.abrirNaMesa(alvo);
    return;
  }
  if ("caminho" in alvo) {
    const seguro = alvo.caminho.replace(/'/g, "'\\''");
    await caixa.executar({ comando: `setsid xdg-open '/trabalho/${seguro}' >/dev/null 2>&1 </dev/null &`, limiteMs: 5_000 });
  }
}

export function encerrarPessoaNasSessoes(ctx: ContextoMesaSessao, contaId: string): void {
  for (const sessao of ctx.sessoes.values()) {
    for (const t of [...sessao.telasRfb]) {
      if (t.contaId === contaId) {
        sessao.telasRfb.delete(t);
        t.fecharWs?.();
        t.tela.fechar();
      }
    }
    for (const term of [...sessao.terminaisAbertos]) {
      if (term.contaId === contaId) {
        sessao.terminaisAbertos.delete(term);
        term.fechar(4401);
      }
    }
    if (sessao.controle === "voce" && sessao.noControle === contaId) {
      ctx.soltarControle(sessao.botId, contaId);
    } else {
      ctx.sincronizarPrisaoCaixa(sessao);
    }
  }
}

export function conferirMembrosNasSessoes(ctx: ContextoMesaSessao, membros: ReadonlySet<string>): void {
  const expulsos = new Set<string>();
  for (const sessao of ctx.sessoes.values()) {
    if (sessao.noControle && !membros.has(sessao.noControle)) expulsos.add(sessao.noControle);
    for (const t of sessao.telasRfb) if (t.contaId && !membros.has(t.contaId)) expulsos.add(t.contaId);
    for (const term of sessao.terminaisAbertos) if (term.contaId && !membros.has(term.contaId)) expulsos.add(term.contaId);
  }
  for (const contaId of expulsos) encerrarPessoaNasSessoes(ctx, contaId);
}

export function aguardarDevolverControle(
  sessao: SessaoComputador | undefined,
  sinal: AbortSignal,
  limiteMs: number,
): Promise<boolean> {
  if (!sessao || sessao.controle !== "voce") return Promise.resolve(true);
  if (sinal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const terminar = (devolveu: boolean) => {
      clearTimeout(timer);
      sinal.removeEventListener("abort", aoAbortar);
      sessao.esperandoDevolver.delete(aoDevolver);
      resolve(devolveu);
    };
    const aoDevolver = () => terminar(true);
    const aoAbortar = () => terminar(false);
    const timer = setTimeout(() => terminar(false), limiteMs);
    sinal.addEventListener("abort", aoAbortar, { once: true });
    sessao.esperandoDevolver.add(aoDevolver);
  });
}
