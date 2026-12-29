import { Cron } from "croner";
import type { Conferencia, ExecucaoDaRotina, ResultadoTesteConferencia } from "../compartilhado/rotina.ts";
import type { Rotina } from "../compartilhado/tipos.ts";
import type { Barramento } from "./barramento.ts";
import { agoraIso } from "./dados/banco.ts";
import type { RepoConhecimento } from "./dados/conhecimento.ts";
import { RepoRotinas } from "./dados/rotinas.ts";
import { ESPERA_SOSSEGO_ARQUIVO_MS, VigiaDeArquivos } from "./gatilhos/arquivo.ts";
import { montarContextoCanal, rotinaCasaComMensagemCanal } from "./gatilhos/canal.ts";
import { type PedidoChamadaExterna, RecebedorDeChamadas, type ResultadoChamadaExterna } from "./gatilhos/chamada.ts";
import { ExecutorDeConferencia } from "./gatilhos/conferencia.ts";
import { envolverDadoExterno, type EventoMensagemCanal, type ServicosDeRotinas } from "./gatilhos/contratos.ts";
import { ControleDeCotaRotinas, FOLGA_RETORNO_COTA_MS } from "./gatilhos/cota.ts";
import { montarContextoRotinaAnterior } from "./gatilhos/encadeamento.ts";
import { ConsumidorFilaRotinas, FilaDeEntregas, type PedidoEnfileirar, type ResultadoEnfileirar } from "./gatilhos/fila.ts";
import { calcularProximaExecucao, detectarAtrasoNaPartida, JANELA_ATRASO_PARTIDA_MS } from "./gatilhos/horario.ts";

export {
  calcularProximaExecucao, cronParaFrase, detectarAtrasoNaPartida, fraseParaCron, fusoValido,
  JANELA_ATRASO_PARTIDA_MS, JANELA_ROTINA_PERDIDA_MS, proximasExecucoes, rotinaPerdida, validarCron,
} from "./gatilhos/horario.ts";
export type {
  AvisoParaVoceRotina, EstadoCotaBot, EventoMensagemCanal, ResultadoAcionamentoRotina,
  ResultadoComandoComputador, ServicosDeRotinas,
} from "./gatilhos/contratos.ts";

export const FALHAS_PARA_PAUSAR = 3;
export const ERROS_CONFERENCIA_PARA_AVISAR = 3;
const LIMITE_PENDENTE = 40_000;
const AVISO_DE_RETOMADA =
  "Aviso: esta tarefa já tinha começado quando o Timobot foi desligado. Confira o que já foi feito antes de repetir um envio ou uma mudança.";

export interface OpcoesAgendadorRotinas {
  /** Tempo de sossego do gatilho de arquivo (padrão: 5 s). Útil reduzir em testes. */
  esperaArquivoMs?: number;
  /** Folga após o retorno informado da cota (padrão: 60 s). */
  folgaCotaMs?: number;
  /** Relógio injetável para testes determinísticos. */
  agora?: () => Date;
  /** Esperas entre as tentativas de uma entrega que falhou antes da conversa. */
  esperasDaFilaMs?: number[];
}

export interface OpcoesExecucaoRotina {
  manual?: boolean;
  motivoAtraso?: string | null;
  contextoExterno?: string | null;
  visitadas?: Set<string>;
  idsFila?: number[];
  retomada?: boolean;
}

export interface PonteEmailAgendador {
  sincronizar(): void;
  pararTudo(): void;
  listarContas(): Array<{ id: string; endereco: string; estado: string }>;
}

export class AgendadorRotinas {
  readonly repo: RepoRotinas;
  readonly fila: FilaDeEntregas;
  private readonly tarefas = new Map<string, Cron>();
  private readonly emExecucao = new Set<string>();
  private readonly consumidor: ConsumidorFilaRotinas;
  private readonly chamadas: RecebedorDeChamadas;
  private readonly vigiaArquivos: VigiaDeArquivos;
  private readonly cota: ControleDeCotaRotinas;
  private readonly conferencia: ExecutorDeConferencia;
  private readonly agora: () => Date;
  private servicos: ServicosDeRotinas | null = null;
  private ponteEmail: PonteEmailAgendador | null = null;
  private modoLegado = false;
  private parado = false;

  constructor(
    repo: RepoConhecimento | RepoRotinas,
    private readonly barramento: Barramento,
    opcoes?: OpcoesAgendadorRotinas,
  ) {
    this.repo = repo instanceof RepoRotinas ? repo : repo.rotinas;
    this.fila = new FilaDeEntregas(this.repo.banco());
    this.chamadas = new RecebedorDeChamadas(this.repo, this.fila);
    this.vigiaArquivos = new VigiaDeArquivos(opcoes?.esperaArquivoMs ?? ESPERA_SOSSEGO_ARQUIVO_MS);
    this.cota = new ControleDeCotaRotinas(this.repo, opcoes?.folgaCotaMs ?? FOLGA_RETORNO_COTA_MS);
    this.conferencia = new ExecutorDeConferencia(() => this.servicos);
    this.agora = opcoes?.agora ?? (() => new Date());
    this.consumidor = new ConsumidorFilaRotinas(
      this.fila,
      this.agora,
      () => this.parado,
      (id) => this.emExecucao.has(id),
      (id) => Boolean(this.repo.buscar(id)?.ativa),
      (id, lote) => this.executarRotina(id, lote),
      opcoes?.esperasDaFilaMs,
    );
  }

  definirEmail(ponte: PonteEmailAgendador | null): void {
    this.ponteEmail = ponte;
  }

  email(): PonteEmailAgendador | null {
    return this.ponteEmail;
  }

  temServicos(): boolean {
    return this.servicos !== null && !this.modoLegado;
  }

  /** Os testes usam para liberar no filtro de rede um endereço desta máquina. */
  servicosAtuais(): ServicosDeRotinas | null {
    return this.servicos;
  }

  definirServicos(servicos: ServicosDeRotinas): void {
    this.servicos = servicos;
    this.modoLegado = false;
  }

  /**
   * Inicia agendamento de todas as rotinas e recupera o que perdeu nas últimas 12 horas
   * enquanto a máquina esteve desligada (uma única vez por rotina, avisando do atraso).
   * Aceita tanto `ServicosDeRotinas` (1.0) quanto o retorno simples legado `(rotina) => void`.
   */
  iniciar(entrada: ServicosDeRotinas | ((rotina: Rotina) => void)): void {
    if (typeof entrada === "function") {
      this.modoLegado = true;
      this.servicos = {
        acionarRotina: async ({ rotina }) => {
          entrada(rotina);
          return { rodadaId: null, resultado: "concluida", texto: "", mensagemId: null };
        },
      };
    } else {
      this.modoLegado = false;
      this.servicos = entrada;
    }

    const agora = this.agora();
    const todas = this.repo.listar();

    for (const rotina of todas) {
      if (!rotina.ativa) {
        if (rotina.proximaEm !== null) {
          this.repo.atualizar(rotina.id, { proximaEm: null });
        }
        continue;
      }

      const atraso =
        rotina.gatilho.tipo === "horario"
          ? detectarAtrasoNaPartida(rotina, agora, JANELA_ATRASO_PARTIDA_MS)
          : null;
      const adiadaAntes = this.cota.estaAdiada(rotina.id);
      const temNaFila = this.fila.contarPendentes(rotina.id) > 0;

      this.agendar(rotina);

      if (adiadaAntes) {
        queueMicrotask(() => void this.tentarRetomarAdiada(rotina.id));
      } else if (temNaFila) {
        queueMicrotask(() => void this.drenarFila(rotina.id));
      } else if (atraso) {
        queueMicrotask(() => {
          const atual = this.repo.buscar(rotina.id);
          if (atual?.ativa) {
            void this.executarRotina(atual.id, { motivoAtraso: atraso.aviso });
          }
        });
      }
    }
    this.ponteEmail?.sincronizar();
  }

  agendar(rotina: Rotina): Rotina {
    this.desagendar(rotina.id);

    if (!rotina.ativa) {
      const atualizada = this.repo.atualizar(rotina.id, { proximaEm: null }) ?? rotina;
      return preservaEnderecoChamada(atualizada, rotina);
    }

    if (rotina.gatilho.tipo === "horario") {
      const proximaEm = calcularProximaExecucao(rotina.cron, rotina.fuso, this.agora());
      const atualizada = this.repo.atualizar(rotina.id, { proximaEm }) ?? rotina;

      try {
        const job = new Cron(
          atualizada.cron.trim(),
          { timezone: atualizada.fuso, mode: "5-part", protect: true },
          () => {
            const corrente = this.repo.buscar(atualizada.id);
            if (!corrente || !corrente.ativa || corrente.gatilho.tipo !== "horario") return;
            const prox = calcularProximaExecucao(
              corrente.cron,
              corrente.fuso,
              new Date(this.agora().getTime() + 1000),
            );
            const salva = this.repo.atualizar(corrente.id, { proximaEm: prox });
            if (salva) {
              this.barramento.emitir({ tipo: "rotina", rotina: salva });
              void this.executarRotina(salva.id);
            }
          },
        );
        this.tarefas.set(atualizada.id, job);
      } catch {
        // Cron inválido legado: mantém desagendada sem derrubar o servidor.
      }
      return preservaEnderecoChamada(atualizada, rotina);
    }

    // Gatilhos por acontecimento não têm próxima data marcada.
    const atualizada =
      rotina.proximaEm !== null ? (this.repo.atualizar(rotina.id, { proximaEm: null }) ?? rotina) : rotina;

    if (atualizada.gatilho.tipo === "arquivo") {
      const pastaBot = this.servicos?.pastaDoBot?.(atualizada.botId);
      if (pastaBot) {
        this.vigiaArquivos.vigiar(atualizada, pastaBot, (rotinaId, _arquivos, contextoExterno) => {
          void this.executarRotina(rotinaId, { contextoExterno });
        });
      }
    }

    if (atualizada.gatilho.tipo === "email") {
      this.ponteEmail?.sincronizar();
    }
    if (this.servicos && this.fila.contarPendentes(atualizada.id) > 0) {
      queueMicrotask(() => void this.drenarFila(atualizada.id));
    }

    return preservaEnderecoChamada(atualizada, rotina);
  }

  desagendar(rotinaId: string): void {
    const job = this.tarefas.get(rotinaId);
    if (job) {
      job.stop();
      this.tarefas.delete(rotinaId);
    }
    this.vigiaArquivos.parar(rotinaId);
    this.cota.cancelarTimer(rotinaId);
    this.consumidor.cancelarNovaTentativa(rotinaId);
    this.chamadas.limparRotina(rotinaId);
    this.ponteEmail?.sincronizar();
  }

  desagendarDoBot(botId: string): void {
    for (const r of this.repo.listar(botId)) {
      this.desagendar(r.id);
    }
  }

  estaRodando(rotinaId: string): boolean {
    return this.emExecucao.has(rotinaId);
  }

  /** Enquanto o bot roda, nada do que aparece na pasta dele conta para o gatilho de arquivo. */
  marcarBotTrabalhando(botId: string, ativo: boolean): void {
    this.vigiaArquivos.definirBotAtivo(botId, ativo);
  }

  /** Registra que o próprio bot escreveu na pasta dele, para o gatilho de arquivo ignorar. */
  registrarEscritaDoBot(botId: string, caminhoRelativo = "*"): void {
    this.vigiaArquivos.registrarEscritaDoBot(botId, caminhoRelativo);
  }

  /** Grava uma entrega de gatilho (e-mail ou chamada) em SQLite e aciona o consumidor único da rotina. */
  enfileirarEntrega(pedido: Omit<PedidoEnfileirar, "agoraIso"> & { agoraIso?: string }): ResultadoEnfileirar {
    const agora = pedido.agoraIso ?? this.agora().toISOString();
    const res = this.fila.enfileirar({ ...pedido, agoraIso: agora });
    if (!res.duplicada && !this.parado) {
      queueMicrotask(() => void this.drenarFila(pedido.rotinaId));
    }
    return res;
  }

  /** Consumidor único por rotina: tira entregas gravadas em ordem e junta rajadas de e-mail. */
  drenarFila(rotinaId: string): Promise<void> {
    return this.consumidor.drenar(rotinaId);
  }

  /** Recebe uma chamada externa (`POST /gatilhos/:codigo`), valida, persiste e dispara em segundo plano. */
  receberChamadaExterna(pedido: PedidoChamadaExterna): ResultadoChamadaExterna {
    const resultado = this.chamadas.receber(pedido);
    if (!resultado.ok || resultado.duplicada) return resultado;

    const estado = this.repo.obterEstadoInterno(resultado.rotina.id);
    const agora = new Date(pedido.agoraMs ?? this.agora().getTime()).toISOString();
    this.repo.salvarEstadoInterno(resultado.rotina.id, { ...estado, ultimaChamadaEm: agora });
    const atualizada = this.repo.atualizar(resultado.rotina.id, { ultimaEm: agora }) ?? resultado.rotina;
    this.barramento.emitir({ tipo: "rotina", rotina: atualizada });

    queueMicrotask(() => void this.drenarFila(resultado.rotina.id));
    return resultado;
  }

  /** Chamado quando chega uma mensagem permitida num canal (Telegram/WhatsApp). */
  aoReceberMensagemCanal(evento: EventoMensagemCanal): Rotina[] {
    const disparadas: Rotina[] = [];
    const contexto = montarContextoCanal(evento);
    for (const rotina of this.repo.listarPorGatilho("canal")) {
      if (!rotinaCasaComMensagemCanal(rotina, evento)) continue;
      disparadas.push(rotina);
      void this.executarRotina(rotina.id, { contextoExterno: contexto });
    }
    return disparadas;
  }

  /**
   * Chamado quando a cota de um bot (ou de todos os bots) volta do molho.
   * Roda cada rotina adiada uma única vez, mesmo que tenha perdido vários horários.
   */
  async aoVoltarCota(botId?: string): Promise<string[]> {
    const adiadas = this.cota.listarAdiadas(botId);
    const retomadas: string[] = [];
    for (const id of adiadas) {
      const rotina = this.repo.buscar(id);
      if (!rotina || !rotina.ativa) continue;
      const estadoCota = this.servicos?.consultarCota?.(rotina.botId);
      if (estadoCota?.deMolho) continue;
      if (this.cota.consumirAdiada(id)) {
        retomadas.push(id);
        if (this.fila.contarPendentes(id) > 0) {
          await this.drenarFila(id);
        } else {
          await this.executarRotina(id, {
            motivoAtraso: "Aviso: esta rotina tinha sido adiada enquanto a IA estava no limite e rodou assim que a cota voltou.",
          });
        }
      }
    }
    return retomadas;
  }

  async testarConferencia(botId: string, conferencia: Conferencia, rotinaId?: string): Promise<ResultadoTesteConferencia> {
    const estado = rotinaId ? this.repo.obterEstadoInterno(rotinaId) : {};
    const res = await this.conferencia.executar(botId, conferencia, {
      hash: estado.conferenciaHash ?? null,
      texto: estado.conferenciaTexto ?? null,
    });
    return { ok: res.ok, situacao: res.situacao, texto: res.texto, diferenca: res.diferenca, duracaoMs: res.duracaoMs, ...(res.erro ? { erro: res.erro } : {}) };
  }

  /** Execução manual ("Executar agora"): devolve o resultado ou informa se já está rodando. */
  async executarAgora(rotinaId: string): Promise<{ ok: true; execucao: ExecucaoDaRotina } | { ok: false; status: 404 | 409; erro: string }> {
    const rotina = this.repo.buscar(rotinaId);
    if (!rotina) return { ok: false, status: 404, erro: "Rotina não encontrada." };
    if (this.emExecucao.has(rotinaId)) return { ok: false, status: 409, erro: "Esta rotina já está rodando agora." };
    const execucao = await this.executarRotina(rotinaId, { manual: true });
    return execucao ? { ok: true, execucao } : { ok: false, status: 409, erro: "Esta rotina já está rodando agora." };
  }

  /** Executa o ciclo completo da rotina: trava -> conferência -> cota -> IA -> histórico -> cadeia. */
  async executarRotina(rotinaId: string, opcoes: OpcoesExecucaoRotina = {}): Promise<ExecucaoDaRotina | null> {
    if (this.parado) return null;
    const rotina = this.repo.buscar(rotinaId);
    if (!rotina) return null;
    if (!opcoes.manual && !rotina.ativa) return null;
    if (this.emExecucao.has(rotina.id)) return null;

    this.emExecucao.add(rotina.id);
    const agora = this.agora().toISOString();

    try {
      let blocoConferencia: string | null = null;

      // 1. Conferência sem gastar IA (roda antes da cota).
      if (rotina.conferencia) {
        const estado = this.repo.obterEstadoInterno(rotina.id);
        const resConf = await this.conferencia.executar(rotina.botId, rotina.conferencia, {
          hash: estado.conferenciaHash ?? null,
          texto: estado.conferenciaTexto ?? null,
        });
        const semNada = resConf.situacao === "vazio" || resConf.situacao === "sem_novidade";
        if (semNada && !estado.novidadePendente) {
          this.repo.salvarEstadoInterno(rotina.id, { ...estado, conferenciaErrosSeguidos: 0 });
          // A entrega já serviu para o que veio: fez a conferência rodar.
          this.fila.remover(opcoes.idsFila ?? []);
          const texto = resConf.situacao === "vazio"
            ? "Conferência voltou vazia; a IA não foi chamada."
            : "Conferência sem novidade; a IA não foi chamada.";
          const exec = this.repo.registrarExecucao(rotina.id, { rodadaId: null, em: agora, resultado: "sem_novidade", texto, mensagemId: null });
          const salva = this.repo.atualizar(rotina.id, { ultimaEm: agora });
          if (salva) this.barramento.emitir({ tipo: "rotina", rotina: salva });
          return exec;
        }
        if (resConf.situacao === "erro") {
          const erros = (estado.conferenciaErrosSeguidos ?? 0) + 1;
          this.repo.salvarEstadoInterno(rotina.id, { ...estado, conferenciaErrosSeguidos: erros });
          const motivo = resConf.erro ?? "Erro ao rodar a conferência.";
          const exec = this.repo.registrarExecucao(rotina.id, { rodadaId: null, em: agora, resultado: "erro", texto: motivo, mensagemId: null });
          const salva = this.repo.atualizar(rotina.id, { ultimaEm: agora, ultimoEstado: "erro" });
          if (salva) this.barramento.emitir({ tipo: "rotina", rotina: salva });
          if (erros === ERROS_CONFERENCIA_PARA_AVISAR) {
            this.servicos?.avisarParaVoce?.({
              tipo: "falha", botId: rotina.botId, conversaId: rotina.botId, rotinaId: rotina.id,
              titulo: `Conferência da rotina "${rotina.nome}" falhou 3 vezes`,
              texto: `${motivo} Abra a rotina para conferir o endereço ou comando.`,
            });
          }
          return exec;
        }
        // Houve novidade, agora ou antes: a diferença fica guardada junto da marca até o bot receber.
        const novo = semNada ? null : resConf.diferenca ?? resConf.texto;
        const pendente = [estado.novidadePendente, novo].filter(Boolean).join("\n\n").slice(-LIMITE_PENDENTE);
        // Marcado como dado de fora só depois do corte, que não pode levar a marca embora.
        blocoConferencia = envolverDadoExterno("conferencia", pendente, { tipo: rotina.conferencia.tipo });
        this.repo.salvarEstadoInterno(rotina.id, {
          ...estado,
          ...(semNada ? {} : { conferenciaHash: resConf.novoHash ?? null, conferenciaTexto: resConf.textoSalvo ?? null }),
          novidadePendente: pendente,
          conferenciaErrosSeguidos: 0,
        });
      }

      const cota = this.servicos?.consultarCota?.(rotina.botId);
      if (cota?.deMolho) {
        this.cota.marcarAdiada(rotina.id, cota.voltaEm, (id) => void this.tentarRetomarAdiada(id), agora);
        const exec = this.repo.registrarExecucao(rotina.id, {
          rodadaId: null, em: agora, resultado: "adiada",
          texto: "Adiada porque a IA deste bot está no limite. Roda assim que a cota voltar.", mensagemId: null,
        });
        const salva = this.repo.buscar(rotina.id);
        if (salva) this.barramento.emitir({ tipo: "rotina", rotina: salva });
        return exec;
      }

      // 3. Chama a IA pelo contrato desacoplado.
      if (!this.servicos) return null;
      const partesMensagem = [`Execute a rotina "${rotina.nome}".`];
      if (opcoes.motivoAtraso) partesMensagem.push(opcoes.motivoAtraso);
      if (opcoes.retomada) partesMensagem.push(AVISO_DE_RETOMADA);
      if (rotina.instrucoes.trim()) partesMensagem.push(`Instruções:\n${rotina.instrucoes}`);
      if (opcoes.contextoExterno) partesMensagem.push(opcoes.contextoExterno);
      if (blocoConferencia) partesMensagem.push(`Mudança encontrada pela conferência:\n${blocoConferencia}`);

      const idsFila = opcoes.idsFila ?? [];
      this.fila.marcarRodada(idsFila, "iniciada");
      this.vigiaArquivos.definirBotAtivo(rotina.botId, true);
      let resultado;
      try {
        resultado = await this.servicos.acionarRotina({
          rotina,
          mensagem: partesMensagem.join("\n\n"),
          contextoExterno: opcoes.contextoExterno ?? blocoConferencia ?? null,
        });
      } catch (erro) {
        resultado = {
          rodadaId: null,
          resultado: "erro" as const,
          texto: erro instanceof Error ? erro.message : "Erro inesperado ao executar a rotina.",
          mensagemId: null,
        };
      } finally {
        this.vigiaArquivos.definirBotAtivo(rotina.botId, false);
      }

      if (this.parado) return null;
      // Falhou antes de virar conversa: ninguém viu, então a entrega fica na fila para outra tentativa.
      if (resultado.resultado === "erro" && resultado.rodadaId === null) this.fila.marcarRodada(idsFila, null);
      else this.fila.remover(idsFila);
      const fimIso = this.agora().toISOString();
      const exec = this.repo.registrarExecucao(rotina.id, {
        rodadaId: resultado.rodadaId,
        em: fimIso,
        resultado: resultado.resultado,
        texto: resultado.texto,
        mensagemId: resultado.mensagemId,
      });

      const estadoAtual = this.repo.obterEstadoInterno(rotina.id);

      if (resultado.resultado === "erro") {
        const falhas = (estadoAtual.falhasSeguidas ?? 0) + 1;
        this.repo.salvarEstadoInterno(rotina.id, { ...estadoAtual, falhasSeguidas: falhas });

        if (falhas >= FALHAS_PARA_PAUSAR) {
          const detalhe = resultado.texto.trim() || "A execução falhou.";
          const motivoPausa = `Pausada após ${FALHAS_PARA_PAUSAR} falhas seguidas. Último erro: ${detalhe}`;
          this.desagendar(rotina.id);
          const pausada = this.repo.atualizar(rotina.id, {
            ativa: false,
            proximaEm: null,
            ultimaEm: fimIso,
            ultimoEstado: "erro",
            pausadaPor: motivoPausa,
          });
          if (pausada) this.barramento.emitir({ tipo: "rotina", rotina: pausada });
          this.servicos.avisarParaVoce?.({
            tipo: "falha",
            botId: rotina.botId,
            conversaId: rotina.botId,
            rotinaId: rotina.id,
            titulo: `Rotina "${rotina.nome}" foi pausada`,
            texto: motivoPausa,
          });
        } else {
          const salva = this.repo.atualizar(rotina.id, { ultimaEm: fimIso, ultimoEstado: "erro" });
          if (salva) this.barramento.emitir({ tipo: "rotina", rotina: salva });
        }
        return exec;
      }

      if (resultado.resultado === "interrompida") {
        const salva = this.repo.atualizar(rotina.id, { ultimaEm: fimIso, ultimoEstado: "interrompida" });
        if (salva) this.barramento.emitir({ tipo: "rotina", rotina: salva });
        return exec;
      }

      // Concluída ou quieta: zera falhas seguidas e limpa qualquer adiamento anterior.
      this.repo.salvarEstadoInterno(rotina.id, {
        ...estadoAtual,
        falhasSeguidas: 0,
        novidadePendente: null,
        adiadaEm: null,
        adiadaVoltaEm: null,
      });
      const salva = this.repo.atualizar(rotina.id, { ultimaEm: fimIso, ultimoEstado: "concluida" });
      if (salva) this.barramento.emitir({ tipo: "rotina", rotina: salva });

      // Dispara rotinas encadeadas somente quando esta terminou bem ("concluida").
      if (resultado.resultado === "concluida") {
        const visitadas = new Set(opcoes.visitadas ?? []);
        visitadas.add(rotina.id);
        const dependentes = this.repo.listarDependentesDeRotina(rotina.id);
        const contextoFilha = montarContextoRotinaAnterior(rotina, resultado.texto);
        for (const filha of dependentes) {
          if (visitadas.has(filha.id)) continue;
          void this.executarRotina(filha.id, { contextoExterno: contextoFilha, visitadas });
        }
      }

      return exec;
    } finally {
      this.emExecucao.delete(rotina.id);
      if (!this.parado && !this.consumidor.estaDrenando(rotina.id) && !this.cota.estaAdiada(rotina.id)) {
        try {
          if (this.fila.contarPendentes(rotina.id) > 0) {
            queueMicrotask(() => void this.drenarFila(rotina.id));
          }
        } catch {
          // Banco fechado no encerramento.
        }
      }
    }
  }

  pararTudo(): void {
    this.parado = true;
    for (const job of this.tarefas.values()) {
      job.stop();
    }
    this.tarefas.clear();
    this.vigiaArquivos.pararTudo();
    this.cota.pararTudo();
    this.consumidor.pararTudo();
    this.ponteEmail?.pararTudo();
    void this.conferencia.fechar();
  }

  private async tentarRetomarAdiada(rotinaId: string): Promise<void> {
    const rotina = this.repo.buscar(rotinaId);
    if (!rotina || !rotina.ativa) return;
    if (!this.cota.estaAdiada(rotinaId)) return;
    const cota = this.servicos?.consultarCota?.(rotina.botId);
    if (cota?.deMolho) {
      if (cota.voltaEm) {
        this.cota.marcarAdiada(rotinaId, cota.voltaEm, (id) => void this.tentarRetomarAdiada(id), agoraIso());
      }
      return;
    }
    if (this.cota.consumirAdiada(rotinaId)) {
      if (this.fila.contarPendentes(rotinaId) > 0) {
        await this.drenarFila(rotinaId);
      } else {
        await this.executarRotina(rotinaId, {
          motivoAtraso: "Aviso: esta rotina tinha sido adiada enquanto a IA estava no limite e rodou assim que a cota voltou.",
        });
      }
    }
  }
}

function preservaEnderecoChamada(salva: Rotina, original: Rotina): Rotina {
  if (original.enderecoChamada && !salva.enderecoChamada) {
    return { ...salva, enderecoChamada: original.enderecoChamada };
  }
  return salva;
}
