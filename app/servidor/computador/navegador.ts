import path from "node:path";
import { apagarPasta } from "../apagar.ts";
import type { Page } from "playwright-core";
import type { EstadoDaCaixa, TipoComputador } from "../../compartilhado/computador.ts";
import { papelDeParede } from "../../compartilhado/papelDeParede.ts";
import type { Bot, Preferencias, ResumoComputador } from "../../compartilhado/tipos.ts";
import { type ConfigServidor, pastaDoBot } from "../config.ts";
import type {
  AcaoDeMouse,
  AcaoDeTeclado,
  AlvoDaMesa,
  CaixaDoBot,
  FotoDaTela,
  GerenciadorDeCaixas,
  JanelaAberta,
  JanelaNoPonto,
  OpcoesInternetCaixa,
  PedidoDeCaixa,
  TelaDaCaixa,
  TerminalDaCaixa,
} from "./caixa/tipos.ts";
import {
  type ContextoMesaSessao,
  abrirNaMesaSessao,
  abrirTelaRfbSessao,
  abrirTerminalPessoaSessao,
  aguardarDevolverControle,
  conferirMembrosNasSessoes,
  encerrarPessoaNasSessoes,
  escreverTransferenciaSessao,
  focarJanelaSessao,
  fotoDaMesaSessao,
  janelaNoPontoSessao,
  janelasDaMesaSessao,
  lerTransferenciaSessao,
  mouseNaMesaSessao,
  tecladoNaMesaSessao,
} from "./mesa-sessao.ts";
import {
  type ContextoAcoesNavegador,
  abrirPagina,
  aguardarPaginaAssentar,
  assistirSessao,
  clicarNaPagina,
  digitarNaPagina,
  entradaNaSessao,
  escolherNaPagina,
  fotoDaPagina,
  fotoDoPedidoSessao,
  lerPagina,
  miniaturaDaSessao,
  preencherLoginSessao,
  rolarNaPagina,
  siteAbertoSessao,
  telaDeLoginSessao,
  voltarNaPagina,
} from "./navegador-acoes.ts";
import type { AreaDaTela, FimDoLogin, InfoRef } from "./pagina.ts";
import {
  type GanchosPartida,
  desligarSessao,
  iniciarCaixaNaSessao,
  iniciarNavegadorLocalNaSessao,
} from "./partida.ts";
import { DadosDasPastas } from "./pasta-dados.ts";
import { siteDoTexto } from "./sites.ts";
import {
  ErroSemVaga,
  type EventoEntradaComputador,
  PessoaNoControle,
  type SessaoComputador,
  criarSessaoVazia,
  podeDescansar,
} from "./sessao.ts";

export { normalizarEndereco, type AreaDaTela, type FimDoLogin, type InfoRef } from "./pagina.ts";
export { ErroSemVaga, PessoaNoControle, type EventoEntradaComputador } from "./sessao.ts";

const MAX_COMPUTADORES = 3;
const OCIOSO_PADRAO_MS = 10 * 60 * 1000;
const ESPERA_DEVOLVER_MS = 30 * 60 * 1000;
const ESPERA_VAGA_PADRAO_MS = 2 * 60 * 1000;
const INTERVALO_PONTEIRO_MS = 65;

const SEM_CAIXA: EstadoDaCaixa = {
  situacao: "sem_docker",
  texto: "Instale ou ligue o Docker para usar o computador completo. O navegador continua disponível.",
  andamento: null,
  passo: null,
  versaoDaImagem: null,
  vagas: { usadas: 0, total: 3 },
};

export interface EventoPonteiro {
  botId: string;
  x: number;
  y: number;
  acao: "mover" | "clicar" | "digitar" | "rolar";
}

export interface OpcoesComputadores {
  aoMudar(resumo: ResumoComputador): void;
  liberados?: string[];
  ociosoMs?: number;
  resolverDns?: (host: string) => Promise<string[]>;
  espacoId?: string;
  caixas?: GerenciadorDeCaixas | null;
  obterBot?: (botId: string) => Pick<Bot, "id" | "cor" | "computador"> | null;
  obterPreferencias?: () => Pick<Preferencias, "tema" | "fuso">;
  aoPonteiro?: (evento: EventoPonteiro) => void;
  aoTrocarControle?: (dados: { botId: string; anterior: string; novo: string }) => void;
  esperaVagaMs?: number;
}

export interface ComandoAtivoTerminal {
  numero: number;
  comSegredo: boolean;
  rodadaId: string;
}

export class ComputadoresDosBots {
  private readonly sessoes = new Map<string, SessaoComputador>();
  private readonly miniaturasEmMemoria = new Map<string, Buffer>();
  private readonly semInternetNoTerminal = new Set<string>();
  private readonly hostsInternetTerminal = new Map<string, string[]>();
  private readonly comandosAtivosTerminal = new Map<string, Set<ComandoAtivoTerminal>>();
  private readonly contadorComandosTerminal = new Map<string, number>();
  private readonly capturasEmCurso = new Map<string, Promise<Buffer | null>>();
  private readonly ultimoPonteiro = new Map<string, number>();
  private readonly ociosoMs: number;
  private readonly esperaVagaMs: number;
  private readonly liberados: string[];
  private readonly espacoId: string;
  private caixas: GerenciadorDeCaixas | null;
  private caixasConferidasEm = 0;
  private readonly ganchos: GanchosPartida;
  private readonly ctxAcoes: ContextoAcoesNavegador;
  private readonly ctxMesa: ContextoMesaSessao;

  constructor(
    private readonly config: ConfigServidor,
    private readonly opcoes: OpcoesComputadores,
  ) {
    this.ociosoMs = opcoes.ociosoMs ?? OCIOSO_PADRAO_MS;
    this.esperaVagaMs = opcoes.esperaVagaMs ?? ESPERA_VAGA_PADRAO_MS;
    this.liberados = opcoes.liberados ?? [];
    this.espacoId = opcoes.espacoId ?? "e_pessoal";
    this.caixas = opcoes.caixas ?? null;
    this.ganchos = {
      atualizarResumo: (s, m) => this.atualizarResumo(s, m),
      montarResumo: (s) => this.montarResumo(s),
      agendarOcioso: (s) => this.agendarOcioso(s),
      limparTimerOcioso: (s) => this.limparTimerOcioso(s),
      fecharConexoesAoVivo: (s, cod) => this.fecharConexoesAoVivo(s, cod),
      sincronizarPrisaoCaixa: (s) => this.sincronizarPrisaoCaixa(s),
      capturarMiniaturaSilenciosa: (s) => {
        if (s.estado === "ativo") void this.miniatura(s.botId).catch(() => null);
      },
      liberarVagaLocalSeCheio: (id) => this.liberarVagaLocalSeCheio(id),
      pastaDoPerfil: (id) => this.pastaDoPerfil(id),
      liberados: this.liberados,
      resolverDns: opcoes.resolverDns,
      esperaVagaMs: this.esperaVagaMs,
    };
    this.ctxAcoes = {
      config: this.config,
      liberados: this.liberados,
      ganchos: this.ganchos,
      sessoes: this.sessoes,
      miniaturasEmMemoria: this.miniaturasEmMemoria,
      capturasEmCurso: this.capturasEmCurso,
      temOuvintePonteiro: Boolean(opcoes.aoPonteiro),
      ligar: (id, op) => this.ligar(id, op),
      garantirSessao: (id) => this.garantirSessao(id),
      garantirControleBot: (s) => this.garantirControleBot(s),
      marcarUso: (s) => this.marcarUso(s),
      limparTimerOcioso: (s) => this.limparTimerOcioso(s),
      agendarOcioso: (s) => this.agendarOcioso(s),
      atualizarResumo: (s, m) => this.atualizarResumo(s, m),
      montarResumo: (s) => this.montarResumo(s),
      emitirPonteiro: (id, x, y, acao) => this.emitirPonteiro(id, x, y, acao),
    };
    this.ctxMesa = {
      sessoes: this.sessoes,
      garantirSessao: (id) => this.garantirSessao(id),
      garantirCaixa: (id, op) => this.garantirCaixa(id, op),
      garantirControleBot: (s) => this.garantirControleBot(s),
      contaPodeControlar: (s, conta) => this.contaPodeControlar(s, conta),
      marcarUso: (s) => this.marcarUso(s),
      sincronizarPrisaoCaixa: (s) => this.sincronizarPrisaoCaixa(s),
      soltarControle: (id, conta) => {
        this.soltarControle(id, conta);
      },
      emitirPonteiro: (id, x, y, acao) => this.emitirPonteiro(id, x, y, acao),
    };
  }

  obterConfig(): ConfigServidor {
    return this.config;
  }

  definirCaixas(caixas: GerenciadorDeCaixas | null): void {
    this.caixas = caixas;
  }

  estadoDaCaixa(): EstadoDaCaixa {
    return this.caixas?.estado() ?? SEM_CAIXA;
  }

  tipoDoBot(botId: string): TipoComputador {
    const bot = this.opcoes.obterBot?.(botId);
    if (this.config.computador === "desligado" || bot?.computador === "desligado") return "desligado";
    if (this.config.computador === "navegador" || bot?.computador === "navegador") return "navegador";
    const sessao = this.sessoes.get(botId);
    if (sessao?.estado === "ativo" && sessao.modoLigado) return sessao.modoLigado;
    return this.caixas && this.caixas.estado().situacao !== "sem_docker" ? "completo" : "navegador";
  }

  /** A imagem pode ter sido montada pelo terminal depois que o servidor começou. */
  private conferirCaixas(): void {
    if (Date.now() - this.caixasConferidasEm < 30_000) return;
    this.caixasConferidasEm = Date.now();
    void this.caixas?.verificar().catch(() => {});
  }

  motivoIndisponivel(botId: string): string | null {
    const tipo = this.tipoDoBot(botId);
    if (tipo === "desligado") return "O computador deste bot está desligado nas configurações. Ative para usar.";
    if (tipo === "navegador") return null;
    const est = this.caixas?.estado();
    if (!est || est.situacao === "pronta") return null;
    this.conferirCaixas();
    if (est.situacao === "preparando") {
      return "O computador completo está sendo preparado agora. Siga com o que dá para fazer sem ele e tente de novo quando terminar.";
    }
    if (est.situacao === "falta_preparar") {
      return "O computador completo ainda não foi preparado nesta máquina. Quem administra a instalação prepara em Configurações, aba Instalação. Siga com o que dá para fazer sem ele.";
    }
    return est.texto || "O computador completo não está disponível agora.";
  }

  resumo(botId: string): ResumoComputador {
    const sessao = this.sessoes.get(botId);
    if (!sessao) {
      return {
        botId,
        tipo: this.tipoDoBot(botId),
        estado: "repouso",
        gravando: false,
        controle: "bot",
        noControle: null,
        titulo: "",
        endereco: "",
        erro: null,
        atualizadoEm: new Date().toISOString(),
      };
    }
    return this.montarResumo(sessao);
  }

  emitirPonteiro(botId: string, x: number, y: number, acao: EventoPonteiro["acao"]): void {
    if (!this.opcoes.aoPonteiro) return;
    const agora = Date.now();
    if (acao === "mover" && agora - (this.ultimoPonteiro.get(botId) ?? 0) < INTERVALO_PONTEIRO_MS) return;
    this.ultimoPonteiro.set(botId, agora);
    this.opcoes.aoPonteiro({ botId, x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)), acao });
  }

  definirGravando(botId: string, gravando: boolean): void {
    const sessao = this.garantirSessao(botId);
    if (sessao.gravando === gravando) return;
    sessao.gravando = gravando;
    sessao.atualizadoEm = new Date().toISOString();
    this.notificar(sessao);
  }

  async ligar(
    botId: string,
    opcoes?: { fuso?: string; aguardarVaga?: boolean; sinal?: AbortSignal; semNavegador?: boolean },
  ): Promise<ResumoComputador> {
    const tipo = this.tipoDoBot(botId);
    if (tipo === "desligado") throw new Error("O computador deste bot está desligado nas configurações.");
    const sessao = this.garantirSessao(botId);

    if (tipo === "completo") {
      if (sessao.estado === "ativo" && sessao.caixa) {
        this.marcarUso(sessao);
        return this.montarResumo(sessao);
      }
      if (sessao.partida) return (await sessao.partida) as ResumoComputador;
      if (!this.caixas) throw new Error("O computador completo não está configurado.");
      const motivo = this.motivoIndisponivel(botId);
      if (motivo) throw new Error(motivo);
      const pedido: PedidoDeCaixa = {
        espacoId: this.espacoId,
        botId,
        pastaTrabalho: pastaDoBot(this.config, botId),
        fuso: opcoes?.fuso ?? this.opcoes.obterPreferencias?.().fuso ?? "America/Sao_Paulo",
        aparencia: this.aparenciaDoBot(botId),
      };
      const p = iniciarCaixaNaSessao(sessao, this.caixas, pedido, this.ganchos, opcoes);
      sessao.partida = p;
      try {
        return await p;
      } finally {
        if (sessao.partida === p) sessao.partida = null;
      }
    }

    if (sessao.estado === "ativo" && sessao.contexto && sessao.paginaAtiva && !sessao.paginaAtiva.isClosed()) {
      this.marcarUso(sessao);
      return this.montarResumo(sessao);
    }
    if (sessao.partida) return (await sessao.partida) as ResumoComputador;
    const p = iniciarNavegadorLocalNaSessao(sessao, this.ganchos, opcoes?.fuso);
    sessao.partida = p;
    try {
      return await p;
    } finally {
      if (sessao.partida === p) sessao.partida = null;
    }
  }

  async garantirCaixa(
    botId: string,
    opcoes?: { fuso?: string; aguardarVaga?: boolean; sinal?: AbortSignal },
  ): Promise<CaixaDoBot> {
    const motivo = this.motivoIndisponivel(botId);
    if (motivo) throw new Error(motivo);
    if (this.tipoDoBot(botId) !== "completo") throw new Error("Esta ação precisa do computador completo (Docker).");
    await this.ligar(botId, { ...opcoes, semNavegador: true });
    const caixa = this.sessoes.get(botId)?.caixa;
    if (!caixa) throw new Error("O computador do bot não conseguiu ligar. Tente de novo.");
    const so = this.hostsInternetTerminal.get(botId);
    caixa.definirInternet("terminal", this.internetTerminalLigada(botId), so ? { so } : undefined);
    return caixa;
  }

  async desligar(botId: string): Promise<void> {
    const sessao = this.sessoes.get(botId);
    if (sessao) await desligarSessao(sessao, this.ganchos);
  }

  async esquecer(botId: string): Promise<void> {
    await this.desligar(botId);
    this.sessoes.delete(botId);
    this.miniaturasEmMemoria.delete(botId);
    this.semInternetNoTerminal.delete(botId);
    this.hostsInternetTerminal.delete(botId);
    this.comandosAtivosTerminal.delete(botId);
    this.contadorComandosTerminal.delete(botId);
    new DadosDasPastas(this.config).esquecer(botId);
    apagarPasta(this.pastaDoPerfil(botId));
    if (this.caixas) await this.caixas.esquecer(this.espacoId, botId).catch(() => {});
  }

  async desligarTodos(): Promise<void> {
    await Promise.all(Array.from(this.sessoes.keys()).map((id) => this.desligar(id)));
  }

  segurar(botId: string): () => void {
    const sessao = this.garantirSessao(botId);
    sessao.emUso++;
    this.limparTimerOcioso(sessao);
    this.sincronizarPrisaoCaixa(sessao);
    let solto = false;
    return () => {
      if (solto) return;
      solto = true;
      sessao.emUso = Math.max(0, sessao.emUso - 1);
      this.sincronizarPrisaoCaixa(sessao);
      this.marcarUso(sessao);
    };
  }

  assumirControle(botId: string, contaId: string | null = null): ResumoComputador {
    const sessao = this.garantirSessao(botId);
    const anterior = sessao.noControle;
    this.limparTimerOcioso(sessao);
    sessao.ultimoUsoEm = Date.now();
    this.atualizarResumo(sessao, { controle: "voce", noControle: contaId });
    this.sincronizarControleRfb(sessao);
    this.sincronizarPrisaoCaixa(sessao);
    if (anterior && contaId && anterior !== contaId) {
      this.opcoes.aoTrocarControle?.({ botId, anterior, novo: contaId });
    }
    return this.montarResumo(sessao);
  }

  soltarControle(botId: string, contaId: string | null = null): ResumoComputador {
    const sessao = this.garantirSessao(botId);
    if (sessao.controle === "voce" && sessao.noControle && contaId && sessao.noControle !== contaId) {
      return this.montarResumo(sessao);
    }
    this.atualizarResumo(sessao, { controle: "bot", noControle: null });
    this.sincronizarControleRfb(sessao);
    this.sincronizarPrisaoCaixa(sessao);
    this.marcarUso(sessao);
    return this.montarResumo(sessao);
  }

  aoSairPessoa(contaId: string): void {
    encerrarPessoaNasSessoes(this.ctxMesa, contaId);
  }

  conferirMembrosAtivos(membros: ReadonlySet<string>): void {
    conferirMembrosNasSessoes(this.ctxMesa, membros);
  }

  aguardarControle(botId: string, sinal: AbortSignal, limiteMs = ESPERA_DEVOLVER_MS): Promise<boolean> {
    return aguardarDevolverControle(this.sessoes.get(botId), sinal, limiteMs);
  }

  /** Vale também para a área de trabalho, e fica guardado para o computador que ainda vai ligar. */
  definirInternetTerminal(botId: string, ligada: boolean, opcoes?: OpcoesInternetCaixa): void {
    if (ligada) {
      this.semInternetNoTerminal.delete(botId);
      if (opcoes?.so && opcoes.so.length > 0) this.hostsInternetTerminal.set(botId, [...opcoes.so]);
      else this.hostsInternetTerminal.delete(botId);
    } else {
      this.semInternetNoTerminal.add(botId);
      this.hostsInternetTerminal.delete(botId);
    }
    this.sessoes.get(botId)?.caixa?.definirInternet("terminal", ligada, opcoes);
  }

  internetTerminalLigada(botId: string): boolean {
    return !this.semInternetNoTerminal.has(botId);
  }

  hostsInternetTerminalPermitidos(botId: string): string[] | null {
    const so = this.hostsInternetTerminal.get(botId);
    return so ? [...so] : null;
  }

  proximoNumeroComandoTerminal(botId: string): number {
    const proximo = (this.contadorComandosTerminal.get(botId) ?? 0) + 1;
    this.contadorComandosTerminal.set(botId, proximo);
    return proximo;
  }

  comandosTerminalRodando(botId: string): ComandoAtivoTerminal[] {
    return [...(this.comandosAtivosTerminal.get(botId) ?? [])];
  }

  temSegredoNoTerminal(botId: string): boolean {
    return this.comandosTerminalRodando(botId).some((c) => c.comSegredo);
  }

  registrarComandoTerminal(botId: string, info: ComandoAtivoTerminal): () => void {
    let conjunto = this.comandosAtivosTerminal.get(botId);
    if (!conjunto) {
      conjunto = new Set();
      this.comandosAtivosTerminal.set(botId, conjunto);
    }
    conjunto.add(info);
    let solto = false;
    return () => {
      if (solto) return;
      solto = true;
      conjunto.delete(info);
      if (conjunto.size === 0) this.comandosAtivosTerminal.delete(botId);
    };
  }

  ultimaRecusaTerminal(botId: string): string | null {
    return this.sessoes.get(botId)?.caixa?.ultimaRecusa("terminal") ?? null;
  }

  observarPaginas(botId: string, fn: (pagina: Page) => void): () => void {
    const sessao = this.garantirSessao(botId);
    sessao.ouvintesDePagina.add(fn);
    if (sessao.contexto) {
      for (const p of sessao.contexto.pages()) if (!p.isClosed()) fn(p);
    }
    return () => sessao.ouvintesDePagina.delete(fn);
  }

  consumirDownloads(botId: string): string[] {
    const sessao = this.sessoes.get(botId);
    return sessao && sessao.downloadsPendentes.length > 0 ? sessao.downloadsPendentes.splice(0) : [];
  }

  // --- Fachada da caixa ao vivo (mesa-sessao.ts) e navegador (navegador-acoes.ts) ---

  abrirTelaRfb(botId: string, contaId: string | null, fecharWs?: () => void): Promise<TelaDaCaixa> { return abrirTelaRfbSessao(this.ctxMesa, botId, contaId, fecharWs); }
  abrirTerminalPessoa(botId: string, contaId: string | null, opcoes: { colunas: number; linhas: number; fecharWs?: (codigo: number) => void }): Promise<TerminalDaCaixa> { return abrirTerminalPessoaSessao(this.ctxMesa, botId, contaId, opcoes); }
  lerTransferencia(botId: string): Promise<string> { return lerTransferenciaSessao(this.ctxMesa, botId); }
  escreverTransferencia(botId: string, texto: string, contaId: string | null): Promise<void> { return escreverTransferenciaSessao(this.ctxMesa, botId, texto, contaId); }
  fotoDaMesa(botId: string, opcoes?: { lado?: number; qualidade?: number; aguardarVaga?: boolean; sinal?: AbortSignal }): Promise<FotoDaTela & { larguraTela: number; alturaTela: number }> { return fotoDaMesaSessao(this.ctxMesa, botId, opcoes); }
  ultimaFotoDaMesa(botId: string): (FotoDaTela & { larguraTela: number; alturaTela: number }) | null { return this.sessoes.get(botId)?.ultimaFotoMesa ?? null; }
  janelasDaMesa(botId: string, opcoes?: { aguardarVaga?: boolean; sinal?: AbortSignal }): Promise<JanelaAberta[]> { return janelasDaMesaSessao(this.ctxMesa, botId, opcoes); }
  janelaNoPonto(botId: string, ponto: { x: number; y: number }, opcoes?: { sinal?: AbortSignal }): Promise<JanelaNoPonto> { return janelaNoPontoSessao(this.ctxMesa, botId, ponto, opcoes); }
  focarJanela(botId: string, janelaId: string): Promise<void> { return focarJanelaSessao(this.ctxMesa, botId, janelaId); }
  mouseNaMesa(botId: string, acao: AcaoDeMouse): Promise<void> { return mouseNaMesaSessao(this.ctxMesa, botId, acao); }
  tecladoNaMesa(botId: string, acao: AcaoDeTeclado): Promise<void> { return tecladoNaMesaSessao(this.ctxMesa, botId, acao); }
  abrirNaMesa(botId: string, alvo: AlvoDaMesa): Promise<void> { return abrirNaMesaSessao(this.ctxMesa, botId, alvo); }

  abrir(botId: string, endereco: string, opcoes?: { fuso?: string; aguardarVaga?: boolean; sinal?: AbortSignal }): Promise<ResumoComputador> { return abrirPagina(this.ctxAcoes, botId, endereco, opcoes); }
  aguardarAssentar(botId: string, limiteMs = 4000): Promise<void> { return aguardarPaginaAssentar(this.ctxAcoes, botId, limiteMs); }
  ler(botId: string, opcoes?: { inicio?: number; limiteTexto?: number; fuso?: string; aguardarVaga?: boolean; sinal?: AbortSignal }): Promise<string> { return lerPagina(this.ctxAcoes, botId, opcoes); }
  inspecionarRef(botId: string, ref: string): InfoRef | null { return this.sessoes.get(botId)?.leituraAtual?.refs.get(ref.trim()) ?? null; }
  clicar(botId: string, ref: string): Promise<void> { return clicarNaPagina(this.ctxAcoes, botId, ref); }
  digitar(botId: string, ref: string, texto: string, opcoes?: { enviar?: boolean }): Promise<void> { return digitarNaPagina(this.ctxAcoes, botId, ref, texto, opcoes); }
  escolher(botId: string, ref: string, opcao: string): Promise<void> { return escolherNaPagina(this.ctxAcoes, botId, ref, opcao); }
  rolar(botId: string, direcao: "cima" | "baixo"): Promise<void> { return rolarNaPagina(this.ctxAcoes, botId, direcao); }
  voltar(botId: string): Promise<void> { return voltarNaPagina(this.ctxAcoes, botId); }
  foto(botId: string): Promise<Buffer> { return fotoDaPagina(this.ctxAcoes, botId); }
  miniatura(botId: string): Promise<Buffer | null> { return miniaturaDaSessao(this.ctxAcoes, botId); }
  fotoDoPedido(botId: string, ref?: string): Promise<{ jpeg: Buffer; alvo: AreaDaTela | null } | null> { return fotoDoPedidoSessao(this.ctxAcoes, botId, ref); }
  siteAberto(botId: string): { host: string; seguro: boolean } | null { return siteAbertoSessao(this.ctxAcoes, botId); }
  preencherLogin(botId: string, conta: { site: string; usuario: string; senha: string }): Promise<FimDoLogin> { return preencherLoginSessao(this.ctxAcoes, botId, conta); }
  telaDeLogin(botId: string, site: string): Promise<"entrar" | "cadastro" | "nenhuma"> { return telaDeLoginSessao(this.ctxAcoes, botId, site); }
  entrada(botId: string, evento: EventoEntradaComputador): Promise<void> { return entradaNaSessao(this.ctxAcoes, botId, evento); }
  assistir(botId: string, aoQuadro: (jpeg: Buffer) => void): () => void { return assistirSessao(this.ctxAcoes, botId, aoQuadro); }

  // --- Internos enxutos ---

  private garantirSessao(botId: string): SessaoComputador {
    let sessao = this.sessoes.get(botId);
    if (!sessao) {
      sessao = criarSessaoVazia(botId);
      this.sessoes.set(botId, sessao);
    }
    return sessao;
  }

  private pastaDoPerfil(botId: string): string {
    return path.join(this.config.pastaComputadores, path.basename(botId));
  }

  private aparenciaDoBot(botId: string): PedidoDeCaixa["aparencia"] {
    const cor = this.opcoes.obterBot?.(botId)?.cor ?? "preto";
    const escuro = this.opcoes.obterPreferencias?.().tema === "escuro";
    return { cor, escuro, papelDeParede: papelDeParede(cor, escuro) };
  }

  private contaPodeControlar(sessao: SessaoComputador, contaId: string | null): boolean {
    return sessao.controle === "voce" && (!sessao.noControle || !contaId || sessao.noControle === contaId);
  }

  private sincronizarControleRfb(sessao: SessaoComputador): void {
    for (const item of sessao.telasRfb) item.tela.definirControle(this.contaPodeControlar(sessao, item.contaId));
  }

  private sincronizarPrisaoCaixa(sessao: SessaoComputador): void {
    if (!this.caixas || !sessao.caixa) return;
    const precisa =
      sessao.emUso > 0 ||
      sessao.controle === "voce" ||
      sessao.telasRfb.size > 0 ||
      sessao.terminaisAbertos.size > 0;
    if (precisa && !sessao.soltarCaixa) {
      sessao.soltarCaixa = this.caixas.segurar(this.espacoId, sessao.botId);
    } else if (!precisa && sessao.soltarCaixa) {
      sessao.soltarCaixa();
      sessao.soltarCaixa = null;
    }
  }

  private fecharConexoesAoVivo(sessao: SessaoComputador, codigoTerminal: number): void {
    for (const t of [...sessao.telasRfb]) {
      sessao.telasRfb.delete(t);
      t.fecharWs?.();
      t.tela.fechar();
    }
    for (const term of [...sessao.terminaisAbertos]) {
      sessao.terminaisAbertos.delete(term);
      term.fechar(codigoTerminal);
    }
  }

  private montarResumo(sessao: SessaoComputador): ResumoComputador {
    return {
      botId: sessao.botId,
      tipo: this.tipoDoBot(sessao.botId),
      estado: sessao.estado,
      gravando: sessao.gravando,
      controle: sessao.controle,
      noControle: sessao.noControle,
      titulo: sessao.titulo,
      endereco: sessao.endereco,
      erro: sessao.erro,
      atualizadoEm: sessao.atualizadoEm,
    };
  }

  private notificar(sessao: SessaoComputador): void {
    try {
      this.opcoes.aoMudar(this.montarResumo(sessao));
    } catch {}
  }

  private atualizarResumo(
    sessao: SessaoComputador,
    mudancas: Partial<Pick<SessaoComputador, "estado" | "controle" | "noControle" | "gravando" | "titulo" | "endereco" | "erro">>,
  ): void {
    const next = {
      estado: mudancas.estado ?? sessao.estado,
      controle: mudancas.controle ?? sessao.controle,
      noControle: mudancas.noControle !== undefined ? mudancas.noControle : sessao.noControle,
      gravando: mudancas.gravando !== undefined ? mudancas.gravando : sessao.gravando,
      titulo: mudancas.titulo ?? sessao.titulo,
      endereco: mudancas.endereco ?? sessao.endereco,
      erro: mudancas.erro !== undefined ? mudancas.erro : sessao.erro,
    };
    if (
      next.estado === sessao.estado &&
      next.controle === sessao.controle &&
      next.noControle === sessao.noControle &&
      next.gravando === sessao.gravando &&
      next.titulo === sessao.titulo &&
      next.endereco === sessao.endereco &&
      next.erro === sessao.erro
    ) return;
    const devolveu = sessao.controle === "voce" && next.controle === "bot";
    // Ela pode ter entrado numa conta sem passar pelo cofre: o que aparecer nesse site depois é dela.
    if (sessao.controle === "voce" || next.controle === "voce") this.anotarSiteDaPessoa(sessao.botId, next.endereco);
    Object.assign(sessao, next, { atualizadoEm: new Date().toISOString() });
    this.notificar(sessao);
    if (devolveu) for (const avisar of [...sessao.esperandoDevolver]) avisar();
  }

  private anotarSiteDaPessoa(botId: string, endereco: string): void {
    const site = siteDoTexto(endereco);
    if (site) new DadosDasPastas(this.config).anotarSite(botId, site);
  }

  private garantirControleBot(sessao: SessaoComputador): void {
    if (sessao.controle === "voce") throw new PessoaNoControle();
  }

  private async liberarVagaLocalSeCheio(botIdAlvo: string): Promise<void> {
    const ativos = Array.from(this.sessoes.values()).filter(
      (s) => s.botId !== botIdAlvo && s.modoLigado !== "completo" && (s.estado === "ativo" || s.estado === "iniciando"),
    );
    if (ativos.length < MAX_COMPUTADORES) return;
    const candidatos = ativos.filter((s) => podeDescansar(s)).sort((a, b) => a.ultimoUsoEm - b.ultimoUsoEm);
    if (candidatos.length === 0) throw new ErroSemVaga("Já existem 3 computadores em uso agora. Feche um deles para ligar outro.");
    await this.desligar(candidatos[0].botId);
  }

  private marcarUso(sessao: SessaoComputador): void {
    sessao.ultimoUsoEm = Date.now();
    this.agendarOcioso(sessao);
  }

  private agendarOcioso(sessao: SessaoComputador): void {
    this.limparTimerOcioso(sessao);
    if (sessao.estado !== "ativo" || sessao.modoLigado === "completo" || !podeDescansar(sessao)) return;
    sessao.timerOcioso = setTimeout(() => {
      sessao.timerOcioso = null;
      if (podeDescansar(sessao)) void this.desligar(sessao.botId);
    }, this.ociosoMs);
    sessao.timerOcioso.unref();
  }

  private limparTimerOcioso(sessao: SessaoComputador): void {
    if (sessao.timerOcioso) {
      clearTimeout(sessao.timerOcioso);
      sessao.timerOcioso = null;
    }
  }
}
