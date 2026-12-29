import type { OrigemRodada, Rodada, Rotina } from "../../compartilhado/tipos.ts";
import type { Barramento } from "../barramento.ts";
import { type ConfigServidor } from "../config.ts";
import { agoraIso } from "../dados/banco.ts";
import type { RepoBots } from "../dados/bots.ts";
import type { RepoConhecimento } from "../dados/conhecimento.ts";
import type { RepoMensagens } from "../dados/mensagens.ts";
import type { RepoRodadas } from "../dados/rodadas.ts";
import type { ServidorMcp } from "../mcp.ts";
import type { RegistroMotores } from "../motores/detectar.ts";
import type { OpcoesEspaco } from "../espaco.ts";
import { atendendo, quemPede } from "../dados/leitura.ts";
import type { GerenciadorAprovacoes } from "./aprovacoes.ts";
import { FECHANDO, OUVINDO } from "./paradas.ts";
import type { QuemManda } from "./quem-manda.ts";
import type { DadosDaTarefa, FonteDeDados } from "./trava.ts";

import { Recados } from "./recados.ts";
import { naConversa } from "./estado-vivo.ts";
import { Pausas } from "./reservas.ts";
import { extrairAnexosCaminhos, correPorFora, executarTarefa, type ServicosRodada } from "./executar.ts";
import { AvisosRodada } from "./avisos-rodada.ts";
export { trazerAnexosParaPasta, extrairAnexosCaminhos } from "./executar.ts";
export { explicarErroDoMotor } from "./avisos-rodada.ts";
export { nomeDoServidorMcp } from "./passos.ts";

// O destino externo só interessa ao roteador local. Não sai no JSON do tempo real.
export const CONTATO_DA_RODADA = Symbol("contato do canal");

export interface TarefaRodada {
  rodadaId: string;
  recados?: Recados;
  contatoId?: string;
  devolvida?: boolean;
  pessoaId: string | null;
  mensagens: string[];
  conversaId: string;
  botId: string;
  origem: OrigemRodada;
  rotinaId: string | null;
  rotina?: Rotina | null;
  mensagem: string;
  citacao?: { mensagemId: string | null; texto: string } | null;
  anexos?: Array<{ nome: string; caminho: string }>;
  profundidade: number;
  silenciosaNoChat?: boolean;
  /** primeira fala de um bot recém-criado */
  nascimento?: boolean;
  /** o que já foi lido na tarefa do bot que chamou este */
  dadosDeQuemChamou?: DadosDaTarefa;
  /** quem mandou no bot que chamou este */
  quemManda?: QuemManda;
  /** o que a pessoa escreveu, quando `mensagem` traz mais do que isso; vazio quando quem escreveu não manda no bot */
  pedidoDaPessoa?: string;
  /** a mensagem traz texto escrito por outra pessoa: página conferida, chamada externa, contato de canal */
  deFora?: boolean;
  /** o que a mensagem já traz da pessoa, como o e-mail que disparou a rotina */
  fontes?: FonteDeDados[];
  /** pedidos que a pessoa deixou sem resposta ao escrever esta mensagem */
  pedidosSemResposta?: string[];
  aoTerminar?: (resposta: string) => void;
}

export type EntradaRodada = Omit<TarefaRodada, "mensagens" | "rodadaId" | "pessoaId" | "profundidade" | "rotinaId" | "recados"> & {
  pessoaId?: string | null;
  mensagemId?: string;
  profundidade?: number;
  rotinaId?: string | null;
};

function faixa(t: Pick<TarefaRodada, "botId" | "conversaId" | "origem">): string {
  return t.botId + ":" + (correPorFora(t.origem) ? "externa" : t.conversaId);
}

export class GerenciadorRodadas {
  readonly pausas = new Pausas();
  private readonly filas = new Map<string, TarefaRodada[]>();
  private readonly ativas = new Map<string, { tarefa: TarefaRodada; abortar: AbortController; cancelada: boolean }>();
  private portaAtual: number;
  private fechando = false;

  constructor(
    private readonly config: ConfigServidor,
    private readonly repoBots: RepoBots,
    private readonly repoMensagens: RepoMensagens,
    private readonly repoRodadas: RepoRodadas,
    private readonly repoConhecimento: RepoConhecimento,
    private readonly mcp: ServidorMcp,
    private readonly aprovacoes: GerenciadorAprovacoes,
    private readonly barramento: Barramento,
    private readonly motores: RegistroMotores,
    private readonly espaco: Pick<OpcoesEspaco, "pessoa" | "pessoas" | "verComo" | "tipo">,
  ) {
    this.portaAtual = config.porta;
    const extras = repoBots.conversas;
    extras.pastaAnexos = config.pastaAnexos;
    extras.aoMudar = (conversa) => barramento.emitir({ tipo: "conversa", conversa });
    extras.aoRemover = (id, botId) => {
      mcp.esquecerBot(id);
      barramento.emitir({ tipo: "conversa.removida", id, botId });
    };
    barramento.ouvir((evento) => {
      const id = evento.tipo === "mensagem" ? evento.mensagem.conversaId :
        evento.tipo === "mensagem.removida" ? evento.conversaId : null;
      if (id?.startsWith("c_")) extras.avisar(id);
    });
  }

  recuperarRecados(): void {
    for (const { mensagem: m, pessoaId, canal } of this.repoMensagens.recadosPendentes()) {
      const bot = this.repoBots.botDaConversa(m.conversaId);
      if (!bot || this.ocupadaPorMensagem(m.id)) continue;
      this.repoMensagens.marcarRecado(m.id, "pendente");
      this.enfileirar({
        botId: bot.id, conversaId: m.conversaId, pessoaId, mensagemId: m.id, origem: "conversa",
        mensagem: canal?.textoMarcado || m.texto || "(enviou anexos)", citacao: m.citacao,
        devolvida: true, contatoId: canal?.contatoId,
        ...(m.canal ? { deFora: true, pedidoDaPessoa: "" } : {}),
        anexos: extrairAnexosCaminhos(m.anexos, (id) => this.repoMensagens.buscarAnexo(id), this.config.pastaAnexos),
      });
    }
  }

  private ocupadaPorMensagem(id: string): boolean {
    return [...this.ativas.values()].some(({ tarefa }) => tarefa.mensagens.includes(id) || tarefa.recados?.ids().includes(id)) ||
      [...this.filas.values()].some((fila) => fila.some((t) => t.mensagens.includes(id)));
  }

  definirPorta(porta: number): void {
    this.portaAtual = porta;
  }

  enfileirar(dados: EntradaRodada): Rodada {
    const bot = this.repoBots.buscar(dados.botId);
    if (!bot) throw new Error("Bot não encontrado.");

    const pessoaId = dados.pessoaId === undefined ? quemPede() : dados.pessoaId;
    const fila = this.filas.get(bot.id) ?? [];
    const ultima = fila.findLast((t) => faixa(t) === faixa(dados));
    const ativa = this.ativas.get(faixa(dados));
    // Os roteiros de demonstração executam um comando por rodada. Um recado só alteraria o texto da resposta.
    const roteiro = bot.motor === "simulado" && /(?:^|\n)\/(?:usar|pergunta|pagina|rotina|lembrar|aprovacao|erro|computador|demorar)\b/i.test(dados.mensagem);
    if (dados.origem === "conversa" && dados.mensagemId && !dados.devolvida && !roteiro && ativa &&
        (!ativa.abortar.signal.aborted || (ativa.abortar.signal.reason === OUVINDO && !ativa.cancelada)) &&
        !ativa.tarefa.nascimento && !ultima &&
        ativa.tarefa.pessoaId === pessoaId && ativa.tarefa.contatoId === dados.contatoId &&
        !!ativa.tarefa.deFora === !!dados.deFora &&
        this.repoMensagens.buscar(dados.mensagemId)?.autor === "voce") {
      ativa.tarefa.recados!.receber({ ...dados, pessoaId, mensagemId: dados.mensagemId });
      return this.repoRodadas.buscar(ativa.tarefa.rodadaId)!;
    }
    const recente = !correPorFora(dados.origem) && !dados.nascimento
      ? this.repoMensagens.listar(dados.conversaId, { limite: 1 }).mensagens[0] : null;
    const atual = dados.mensagemId ?? (recente?.autor === "voce" &&
      (dados.mensagem === recente.texto || dados.mensagem.endsWith("] " + recente.texto) ||
       (!recente.texto && dados.mensagem.endsWith("(enviou anexos)"))) ? recente.id : null);
    if (ultima && !correPorFora(dados.origem) && !ultima.nascimento && !dados.nascimento &&
        ultima.origem === dados.origem && ultima.conversaId === dados.conversaId && ultima.pessoaId === pessoaId &&
        !dados.mensagem.startsWith("Resposta à pergunta ") && !ultima.mensagem.startsWith("Resposta à pergunta ") &&
        !ultima.silenciosaNoChat && !dados.silenciosaNoChat && !recente?.canal && !ultima.contatoId && !dados.contatoId) {
      ultima.mensagem += "\n" + (dados.citacao ? "Sobre “" + dados.citacao.texto + "”\n" : "") + dados.mensagem;
      if (atual) ultima.mensagens.push(atual);
      if (dados.pedidoDaPessoa !== undefined) {
        ultima.pedidoDaPessoa = [ultima.pedidoDaPessoa, dados.pedidoDaPessoa].filter(Boolean).join("\n");
      }
      ultima.deFora ||= dados.deFora;
      ultima.devolvida ||= dados.devolvida;
      ultima.anexos = [...ultima.anexos ?? [], ...dados.anexos ?? []];
      ultima.pedidosSemResposta = [...ultima.pedidosSemResposta ?? [], ...dados.pedidosSemResposta ?? []];
      const antes = ultima.aoTerminar;
      ultima.aoTerminar = (r) => { antes?.(r); dados.aoTerminar?.(r); };
      return this.repoRodadas.buscar(ultima.rodadaId)!;
    }
    const rodada = this.repoRodadas.criar({
      pessoaId,
      fonte: this.motores.estadosAtuais().find((m) => m.id === bot.motor)?.fonte ??
        (bot.motor === "api" || (!this.config.contaDaMaquina && bot.motor !== "simulado") ? "chave" : "conta"),
      conversaId: dados.conversaId,
      botId: bot.id,
      origem: dados.origem,
      rotinaId: dados.rotinaId ?? null,
      estado: "fila",
      motor: bot.motor,
      modelo: bot.modelo,
    });
    const inicio = { ...rodada, [CONTATO_DA_RODADA]: dados.contatoId };
    this.barramento.emitir({ tipo: "rodada", rodada: inicio });

    const tarefa: TarefaRodada = {
      pessoaId,
      contatoId: dados.contatoId, devolvida: dados.devolvida,
      mensagens: atual ? [atual] : [],
      rodadaId: rodada.id,
      conversaId: dados.conversaId,
      botId: bot.id,
      origem: dados.origem,
      rotinaId: dados.rotinaId ?? null,
      rotina: dados.rotina ?? null,
      mensagem: dados.mensagem,
      citacao: dados.citacao,
      anexos: dados.anexos,
      profundidade: dados.profundidade ?? 0,
      silenciosaNoChat: dados.silenciosaNoChat,
      nascimento: dados.nascimento,
      dadosDeQuemChamou: dados.dadosDeQuemChamou,
      quemManda: dados.quemManda,
      pedidoDaPessoa: dados.pedidoDaPessoa,
      deFora: dados.deFora,
      fontes: dados.fontes,
      pedidosSemResposta: dados.pedidosSemResposta,
      aoTerminar: dados.aoTerminar,
    };

    fila.push(tarefa);
    this.filas.set(bot.id, fila);

    void this.drenarFila(bot.id);
    return rodada;
  }

  /** Um bot recém-criado puxa a primeira conversa sozinho. */
  apresentar(botId: string): void {
    const bot = this.repoBots.buscar(botId);
    if (!bot) return;
    const nome = this.repoBots.obterPreferencias().nome;
    this.enfileirar({
      conversaId: bot.id,
      botId: bot.id,
      origem: "conversa",
      nascimento: true,
      mensagem: [
        "Você acabou de ser criado e esta é a sua primeira fala. Ninguém escreveu nada ainda.",
        nome ? `Cumprimente ${nome} pelo nome, com simpatia.` : "Cumprimente a pessoa com simpatia.",
        bot.resumo || bot.instrucoes
          ? "Diga em uma frase simples no que você ajuda e pergunte por onde começar."
          : "Pergunte no que a pessoa gostaria da sua ajuda no dia a dia, para você começar a ser útil de verdade.",
        "Um balão só, no máximo três frases curtas. Não use ferramenta nenhuma e não comente estas instruções.",
      ].join(" "),
    });
  }

  ocupadaPorFora(botId: string): boolean {
    return this.ativas.has(botId + ":externa") || !!this.filas.get(botId)?.some(t => correPorFora(t.origem));
  }

  ocupada(id: string): boolean {
    return [...this.ativas.values()].some((a) => a.tarefa.conversaId === id) ||
      [...this.filas.values()].some((fila) => fila.some((t) => t.conversaId === id));
  }

  pararConversa(conversaId: string): void {
    // Limpa tarefas enfileiradas para esta conversa.
    for (const [botId, fila] of this.filas.entries()) {
      const restantes: TarefaRodada[] = [];
      for (const t of fila) {
        if (t.conversaId === conversaId) this.descartarDaFila(t);
        else restantes.push(t);
      }
      this.filas.set(botId, restantes);
    }

    // Interrompe rodadas ativas nesta conversa.
    for (const ativo of this.ativas.values()) {
      if (ativo.tarefa.conversaId === conversaId) {
        ativo.cancelada = true;
        ativo.tarefa.recados?.concluir(true);
        ativo.abortar.abort();
      }
    }
  }

  /** Interrompe só o que o bot está fazendo agora. O que estiver na fila dele continua valendo. */
  pararAtual(botId: string): boolean {
    const ativo = this.ativas.get(botId + ":" + botId) ??
      [...this.ativas.values()].find((a) => a.tarefa.botId === botId);
    if (ativo) ativo.cancelada = true;
    ativo?.abortar.abort();
    return ativo !== undefined;
  }

  /**
   * A pessoa escreveu com um pedido do bot aberto. Se quem espera é a própria conversa, a vez para ali e o bot lê a
   * mensagem; o que corre por fora dela continua esperando. Devolve os pedidos que ficaram sem resposta.
   */
  pararParaOuvir(botId: string, conversaId: string): string[] {
    const ativa = this.ativas.get(botId + ":" + conversaId);
    if (!ativa || ativa.tarefa.conversaId !== conversaId || correPorFora(ativa.tarefa.origem)) return [];
    const pedidos = this.aprovacoes.pedidosAbertos(ativa.tarefa.rodadaId);
    if (pedidos.length > 0) {
      ativa.abortar.abort(OUVINDO);
      const bot = this.repoBots.definirEstadoVivo(botId, "trabalhando", "Lendo a sua mensagem", conversaId);
      if (bot) this.barramento.emitir({ tipo: "bot", bot });
    }
    return pedidos;
  }

  pararBot(botId: string, motivo?: string): void {
    for (const t of this.filas.get(botId) ?? []) this.descartarDaFila(t, motivo === FECHANDO);
    this.filas.delete(botId);

    for (const ativa of this.ativas.values()) {
      if (ativa.tarefa.botId !== botId) continue;
      ativa.cancelada = true;
      ativa.abortar.abort(motivo);
    }
  }

  /** O aplicativo está fechando. */
  pararTudo(): void {
    this.fechando = true;
    for (const botId of new Set([...this.filas.keys(), ...[...this.ativas.values()].map((a) => a.tarefa.botId)])) {
      this.pararBot(botId, FECHANDO);
    }
  }

  /** Interrompe uma tarefa específica, na fila ou em andamento. */
  private pararTarefa(botId: string, rodadaId: string): void {
    const ativa = [...this.ativas.values()].find((a) => a.tarefa.rodadaId === rodadaId);
    if (ativa?.tarefa.rodadaId === rodadaId) return ativa.abortar.abort();
    const fila = this.filas.get(botId) ?? [];
    const naFila = fila.find((t) => t.rodadaId === rodadaId);
    if (!naFila) return;
    this.filas.set(botId, fila.filter((t) => t !== naFila));
    this.descartarDaFila(naFila);
  }

  private descartarDaFila(tarefa: TarefaRodada, fechando = false): void {
    if (tarefa.devolvida && !fechando) for (const id of tarefa.mensagens) this.repoMensagens.marcarRecado(id, null);
    const r = this.repoRodadas.atualizar(tarefa.rodadaId, { estado: "interrompida", terminadaEm: agoraIso() });
    if (r) this.barramento.emitir({ tipo: "rodada", rodada: r });
    tarefa.aoTerminar?.("");
  }

  private drenarFila(botId: string): void {
    const fila = this.filas.get(botId);
    if (!fila) return;
    // A primeira vaga vai para a conversa mais antiga que ainda não tem uma rodada em execução.
    while (fila.length && [...this.ativas.values()].filter((a) => a.tarefa.botId === botId).length < 3) {
      const i = fila.findIndex((t) => !this.ativas.has(faixa(t)));
      if (i < 0) break;
      const [tarefa] = fila.splice(i, 1);
      void this.executar(tarefa);
    }
    if (!fila.length) this.filas.delete(botId);
  }

  private async executar(tarefa: TarefaRodada): Promise<void> {
    const { botId } = tarefa;
    const abortar = new AbortController();
    const ativa = { tarefa, abortar, cancelada: false };
    this.ativas.set(faixa(tarefa), ativa);
    const recados = new Recados(tarefa.rodadaId, abortar, this.repoMensagens, this.barramento);
    tarefa.recados = recados;
    // Quem espera a resposta é avisado uma vez só, mesmo que a tarefa quebre depois de avisar.
    const avisar = tarefa.aoTerminar;
    tarefa.aoTerminar = (r) => {
      tarefa.aoTerminar = undefined;
      avisar?.(r);
    };
    const servicos: ServicosRodada = {
      config: this.config,
      repoBots: this.repoBots,
      repoMensagens: this.repoMensagens,
      repoRodadas: this.repoRodadas,
      repoConhecimento: this.repoConhecimento,
      mcp: this.mcp,
      barramento: this.barramento,
      portaAtual: this.portaAtual,
      motores: this.motores,
      pausas: this.pausas,
      espaco: this.espaco,
      sessoes: this.repoRodadas.sessoes,
      naFila: () => [...recados.ids(), ...(this.filas.get(botId) ?? [])
        .filter((t) => t.conversaId === tarefa.conversaId).flatMap((t) => t.mensagens)],
      falarComOutroBot: this.falarComOutroBot.bind(this),
    };

    try {
      await naConversa(botId, tarefa.conversaId, correPorFora(tarefa.origem), () =>
        atendendo(tarefa.pessoaId, () => executarTarefa(servicos, tarefa, abortar.signal)));
    } catch (erro) {
      // Quebrou fora do motor (disco cheio, banco): só esta tarefa acaba, o servidor e o bot continuam.
      naConversa(botId, tarefa.conversaId, correPorFora(tarefa.origem), () =>
        this.encerrarComFalha(servicos, tarefa, erro));
    } finally {
      // O sinal pode já ter sido interrompido para ouvir um recado quando o servidor fecha.
      if (!this.fechando && tarefa.devolvida) {
        for (const id of tarefa.mensagens) this.repoMensagens.marcarRecado(id, null);
      }
      const devolver = recados.concluir(ativa.cancelada, this.fechando);
      for (const entrada of devolver) this.enfileirar({ ...entrada, devolvida: true });
      this.ativas.delete(faixa(tarefa));
      this.drenarFila(botId);
    }
  }

  private encerrarComFalha(servicos: ServicosRodada, tarefa: TarefaRodada, erro: unknown): void {
    console.error("A tarefa do bot quebrou:", erro);
    try {
      const bot = this.repoBots.buscar(tarefa.botId);
      if (bot) {
        const avisos = new AvisosRodada(servicos);
        avisos.concluirComErro(tarefa, bot, "Algo falhou aqui e não consegui terminar essa tarefa. Tente de novo.");
        avisos.atualizarEstadoRotina(tarefa.rotinaId, "erro", agoraIso());
      }
    } catch (falha) {
      // Sem como anotar o erro: pelo menos o bot não fica preso em "trabalhando".
      console.error("Não consegui anotar a falha da tarefa:", falha);
      try {
        this.repoBots.definirEstadoVivo(tarefa.botId, "parado", null, tarefa.conversaId);
      } catch {
        // O estado já foi trocado na memória; só a leitura do bot falhou.
      }
    }
    try {
      tarefa.aoTerminar?.("");
    } catch (falha) {
      console.error("Quem esperava a resposta falhou:", falha);
    }
  }

  private falarComOutroBot(
    alvoBotId: string,
    mensagem: string,
    profundidade: number,
    dados: DadosDaTarefa,
    manda: QuemManda,
    sinal: AbortSignal,
  ): Promise<string> {
    return new Promise((resolve) => {
      let rodadaId = "";
      // Quem pediu parou: o que o outro bot estava fazendo por causa dele para junto.
      const desistir = () => this.pararTarefa(alvoBotId, rodadaId);
      sinal.addEventListener("abort", desistir, { once: true });
      try {
        rodadaId = this.enfileirar({
          conversaId: alvoBotId,
          botId: alvoBotId,
          origem: "bot",
          mensagem,
          profundidade,
          silenciosaNoChat: true,
          dadosDeQuemChamou: dados,
          quemManda: manda,
          aoTerminar: (resp) => {
            sinal.removeEventListener("abort", desistir);
            resolve(resp);
          },
        }).id;
      } catch (erro) {
        resolve(erro instanceof Error ? erro.message : "Erro ao chamar outro bot.");
      }
    });
  }

}
