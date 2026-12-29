import { stripVTControlCharacters } from "node:util";
import type { CartaoTerminal } from "../../compartilhado/computador.ts";
import { type PedidoDeLicenca } from "../cerebro/aprovacoes.ts";
import { explicarLeitura, explicarTrava } from "../cerebro/trava.ts";
import type { ResultadoDeComando } from "./caixa/tipos.ts";
import type { ConteudoFerramentaComputador, ResultadoFerramentaComputador } from "./ferramentas.ts";
import { dadosEmRisco, type ServicosDaNavegacao, type TarefaNoNavegador } from "./navegacao.ts";
import { marcasDasPastas, prepararRede } from "./rede-da-tarefa.ts";
import { MascaradorDeFluxo, mascararSegredos } from "./segredos.ts";
import { classificarComandoSaida, extrairHostsDoComando, motivoDaFalha, nomeVariavelSegredo } from "./terminal-regras.ts";

const LIMITE_SAIDA_CARTAO = 4_000;
const SEGUNDOS_PADRAO = 120;
const SEGUNDOS_MAX = 1_800;
const INTERVALO_ATUALIZAR_CARTAO_MS = 350;
/** Segredo curto ("1234") aparece por acaso em qualquer saída: só o comprido é coberto em todos os comandos. */
const LETRAS_PARA_COBRIR_SEMPRE = 8;
/** O que fica na memória de um comando para o cartão e o acompanhamento; o resumo completo vem da caixa. */
const LIMITE_SAIDA_GUARDADA = 32_768;

/** Um cartão na conversa. Cada comando guarda o seu: abrir outro não muda onde o resultado dele vai parar. */
interface CartaoNaConversa {
  mensagemId: string;
  cartao: CartaoTerminal;
  ultimoEnvioMs: number;
  timerEnvio: NodeJS.Timeout | null;
}

interface ComandoSegundoPlano {
  numero: number;
  comando: string;
  titulo: string;
  cartao: CartaoNaConversa;
  indice: number;
  segredosValores: string[];
  saida: string;
  terminado: boolean;
  resultado: ResultadoDeComando | null;
  erro: string | null;
  abortar: AbortController;
  soltarCaixa: () => void;
  promessa: Promise<void>;
}

/** Só quem administra o espaço libera: o cofre é dele, e pelo terminal o valor pode ir para qualquer lugar. */
export const LICENCA_DE_SEGREDO = "cofre_terminal:";

const fonteDoSegredo = (nome: string) => `o segredo "${nome}"`;

function limparSaida(texto: string, segredos: string[]): string {
  return mascararSegredos(stripVTControlCharacters(texto), segredos);
}

function cortarFim(texto: string, limite = LIMITE_SAIDA_CARTAO): string {
  return texto.length <= limite ? texto : texto.slice(-limite);
}

function temRodando(cartao: CartaoTerminal): boolean {
  return cartao.comandos.some((c) => c.codigo === null && c.duracaoMs === null);
}

/** Vale o último: tentativa que falhou e foi refeita não é o resultado da tarefa. */
function ultimoFalhou(cartao: CartaoTerminal): boolean {
  const ultimo = cartao.comandos.at(-1);
  // Quem passou do tempo não tem código, só o motivo.
  return !!ultimo && (!!ultimo.motivo || (ultimo.codigo !== null && ultimo.codigo !== 0));
}

function comandoFalhou(res: ResultadoDeComando): boolean {
  return res.motivo === "tempo" || (res.codigo !== null && res.codigo !== 0);
}

function validarSubpasta(pasta: unknown): string | undefined {
  if (typeof pasta !== "string") return undefined;
  const limpa = pasta.trim().replace(/^\/trabalho\/?/, "").replace(/\/+$/, "");
  if (!limpa || limpa === ".") return undefined;
  if (limpa.startsWith("/") || limpa.includes("\0") || limpa.includes("\\")) {
    throw new Error("Pasta inválida. Use um caminho relativo dentro de /trabalho.");
  }
  if (limpa.split("/").some((p) => p === "..")) {
    throw new Error("A pasta do comando precisa ficar dentro de /trabalho.");
  }
  return limpa;
}

function erroTexto(texto: string): ResultadoFerramentaComputador {
  return { conteudo: [{ type: "text", text: texto }], erro: true };
}

function okTexto(texto: string): ResultadoFerramentaComputador {
  return { conteudo: [{ type: "text", text: texto }] };
}

/**
 * Execução de comandos no terminal da caixa durante uma tarefa:
 * controla licenças de saída, trava de rede pela caixa, persistência de dados em `/trabalho`,
 * segredos do cofre como variáveis de ambiente cobertas na saída, comandos longos em segundo plano
 * e o cartão vivo `CartaoTerminal` na conversa.
 */
export class TerminalDaTarefa {
  private readonly emSegundoPlano = new Map<number, ComandoSegundoPlano>();
  private atual: CartaoNaConversa | null = null;
  private readonly cartoes: CartaoNaConversa[] = [];
  private encerrada = false;
  /** valores já entregues a um comando: podem ter ido parar num arquivo, e a saída seguinte também é coberta */
  private readonly segredosUsados = new Set<string>();
  private readonly saidasLiberadasTarefa = new Set<string>();

  constructor(
    private readonly servicos: ServicosDaNavegacao & { config: import("../config.ts").ConfigServidor },
    private readonly tarefa: TarefaNoNavegador,
  ) {}

  async executar(
    args: Record<string, unknown>,
    desistencia?: AbortSignal,
  ): Promise<ResultadoFerramentaComputador> {
    if (this.tarefa.sinal.aborted || desistencia?.aborted) return erroTexto("Execução cancelada.");

    if (args.acompanhar !== undefined && args.acompanhar !== null) {
      return this.acompanhar(args, desistencia);
    }

    const comando = typeof args.comando === "string" ? args.comando.trim() : "";
    if (!comando) return erroTexto("Informe o comando a executar ou o número em acompanhar.");
    const tituloBruto = typeof args.titulo === "string" ? args.titulo.trim() : "";
    const titulo = (tituloBruto || "Usando o terminal").slice(0, 90);

    let subpasta: string | undefined;
    try {
      subpasta = validarSubpasta(args.pasta);
    } catch (erro) {
      return erroTexto(erro instanceof Error ? erro.message : "Pasta inválida.");
    }

    const segundosBruto = typeof args.segundos === "number" && Number.isFinite(args.segundos)
      ? Math.floor(args.segundos)
      : SEGUNDOS_PADRAO;
    const segundos = Math.max(1, Math.min(SEGUNDOS_MAX, segundosBruto));

    const motivoFora = this.servicos.computadores.motivoIndisponivel(this.tarefa.botId);
    if (motivoFora) return erroTexto(motivoFora);
    if (this.servicos.computadores.tipoDoBot(this.tarefa.botId) !== "completo") {
      return erroTexto("O terminal precisa do computador completo (Docker). Sem Docker, use as ferramentas do navegador.");
    }

    // 1) O que está marcado na pasta conta como lido antes de decidir licenças.
    const emRisco = prepararRede(this.servicos, this.tarefa);
    const travaAtiva = emRisco.length > 0 && !this.tarefa.dados.terminalLiberado();

    const nomesSegredos = Array.isArray(args.segredos)
      ? args.segredos.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((s) => s.trim())
      : [];

    const conflitoAntes = this.conflitoComComandosAtivos(nomesSegredos.length > 0);
    if (conflitoAntes) return erroTexto(conflitoAntes);

    // 2) Pedido explícito para religar a internet do terminal depois de ler dados da pessoa.
    // Com segredo junto, a licença dele já mostra o comando e libera a internet só para ele.
    if (args.internet === true && travaAtiva && nomesSegredos.length === 0) {
      const decisao = await this.servicos.aprovacoes.solicitar({
        ...this.tarefa,
        desistencia,
        ferramenta: "terminal:internet",
        entrada: { titulo, comando },
        descricao: {
          titulo: "Deixar o terminal usar a internet nesta tarefa?",
          detalhe: "O bot quer rodar o comando abaixo com a internet ligada, e ela continua ligada até o fim da tarefa.",
        },
        motivo: explicarTrava(emRisco),
        comDados: true,
        semRegra: true,
        alcances: [],
      });
      if (decisao.behavior === "deny") {
        return erroTexto(decisao.message || "A pessoa recusou ligar a internet do terminal.");
      }
      this.tarefa.dados.liberarTerminal();
    }

    // 3) Segredos do cofre solicitados para este comando. O valor vai como variável de ambiente, nunca no texto.
    const ambiente: Record<string, string> = {};
    const segredos: Array<{ id: string; nome: string }> = [];
    const disponiveis = this.servicos.cofre.listar();
    for (const pedidoNome of nomesSegredos) {
      const achado = disponiveis.find((s) => s.nome.toLowerCase() === pedidoNome.toLowerCase());
      if (!achado) {
        const lista = disponiveis.map((s) => s.nome).join(", ");
        return erroTexto(
          lista
            ? `Segredo "${pedidoNome}" não existe no cofre. Disponíveis: ${lista}.`
            : `Segredo "${pedidoNome}" não existe no cofre.`,
        );
      }
      segredos.push(achado);
    }

    const hosts = extrairHostsDoComando(comando);
    const saidaExterna = classificarComandoSaida(comando);

    for (const { id, nome } of segredos) {
      // O próprio segredo, já usado antes, não conta como outra leitura.
      const outros = emRisco.filter((f) => !segredos.some((s) => f.nome === fonteDoSegredo(s.nome)));
      const leuOutroDado = outros.length > 0;
      const leuDeFora = this.tarefa.dados.leuDeFora();
      const podeSempre =
        hosts.length > 0 && !leuOutroDado && (!leuDeFora || !saidaExterna) && this.tarefa.quemManda?.administra === true;
      const detalhe =
        hosts.length > 0
          ? `O comando abaixo recebe o valor do segredo. Com internet só para ${hosts.join(", ")}. Permita só se ele vai para onde você espera.`
          : "O comando abaixo recebe o valor do segredo. O comando não informa o destino, então a internet fica aberta enquanto ele roda. Permita só se você confia no comando inteiro.";
      const decisao = await this.servicos.aprovacoes.solicitar({
        ...this.tarefa,
        desistencia,
        ferramenta: hosts.length > 0 ? `${LICENCA_DE_SEGREDO}${nome}@${hosts.join(",")}` : `${LICENCA_DE_SEGREDO}${nome}`,
        entrada: {
          segredo: nome,
          variavel: nomeVariavelSegredo(nome),
          titulo,
          comando,
          ...(hosts.length > 0 ? { hosts } : {}),
        },
        descricao: {
          titulo: `Usar o segredo "${nome}" no terminal?`,
          detalhe,
        },
        motivo: leuOutroDado ? explicarTrava(outros) : leuDeFora && saidaExterna ? explicarLeitura([]) : undefined,
        comDados: leuOutroDado,
        semRegra: !podeSempre,
        alcances: podeSempre
          ? [
              {
                id: "sempre",
                rotulo: hosts.length === 1 ? `Sempre, só para ${hosts[0]}` : "Sempre, só para estes endereços",
              },
            ]
          : [],
      });
      if (decisao.behavior === "deny") {
        return erroTexto(decisao.message || `A pessoa recusou usar o segredo "${nome}" no terminal.`);
      }
      const valor = this.servicos.cofre.lerValorInterno(id);
      if (!valor) continue;
      ambiente[nomeVariavelSegredo(nome)] = valor;
      this.segredosUsados.add(valor);
    }
    const segredosValores = this.valoresParaCobrir(disponiveis);

    // 4) Comando que envia ou publica dados para fora pergunta mesmo antes de ler dado da pessoa.
    // A licença do segredo já cobre o que este comando manda para fora.
    if (saidaExterna && segredos.length === 0) {
      const jaLiberado = emRisco.length === 0 && this.saidasLiberadasTarefa.has(saidaExterna.categoria);
      if (!jaLiberado) {
        const pedido: PedidoDeLicenca = {
          ...this.tarefa,
          desistencia,
          ferramenta: `terminal:${saidaExterna.categoria}`,
          entrada: { titulo, comando, pasta: subpasta ?? "" },
          descricao: {
            titulo: tituloBruto ? `Confirmar: ${titulo}` : "Confirmar o envio pelo terminal",
            detalhe: `O comando abaixo envia dados para fora (${saidaExterna.categoria}): ${saidaExterna.motivo}`,
          },
          motivo: emRisco.length > 0 ? explicarTrava(emRisco) : undefined,
          comDados: emRisco.length > 0,
          alcances: emRisco.length > 0 ? [] : [{ id: "tarefa", rotulo: `Comandos ${saidaExterna.categoria}, nesta tarefa` }],
        };
        const decisao = await this.servicos.aprovacoes.solicitar(pedido);
        if (decisao.behavior === "deny") {
          return erroTexto(decisao.message || "A pessoa recusou executar este comando.");
        }
        if (decisao.alcance === "tarefa") this.saidasLiberadasTarefa.add(saidaExterna.categoria);
      }
    }

    // 5) Liga a caixa (aguardando até 2 min se sem vaga), aplica a trava de rede real e executa.
    const sinalExec = desistencia ? AbortSignal.any([this.tarefa.sinal, desistencia]) : this.tarefa.sinal;
    const soltar = this.servicos.computadores.segurar(this.tarefa.botId);
    let caixa: Awaited<ReturnType<typeof this.servicos.computadores.garantirCaixa>>;
    try {
      caixa = await this.servicos.computadores.garantirCaixa(this.tarefa.botId, {
        fuso: this.servicos.repoBots.obterPreferencias().fuso,
        aguardarVaga: true,
        sinal: sinalExec,
      });
    } catch (erro) {
      soltar();
      return erroTexto(erro instanceof Error ? erro.message : "Não foi possível ligar o computador.");
    }

    const conflitoAgora = this.conflitoComComandosAtivos(segredos.length > 0);
    if (conflitoAgora) {
      soltar();
      return erroTexto(conflitoAgora);
    }

    const numero = this.servicos.computadores.proximoNumeroComandoTerminal(this.tarefa.botId);
    const liberarComando = this.servicos.computadores.registrarComandoTerminal(this.tarefa.botId, {
      numero,
      comSegredo: segredos.length > 0,
      rodadaId: this.tarefa.rodadaId,
    });

    // A licença do segredo vale para este comando, com internet só para os hosts informados (ou aberta se não informou).
    if (segredos.length > 0) {
      this.servicos.computadores.definirInternetTerminal(
        this.tarefa.botId,
        true,
        hosts.length > 0 ? { so: hosts } : undefined,
      );
    } else {
      prepararRede(this.servicos, this.tarefa);
    }
    const conexoesAntes = caixa.conexoes("terminal");
    this.definirAtividadeBot(titulo);

    const { cartao, indice } = this.adicionarAoCartao(comando, titulo);
    const abortarCmd = new AbortController();
    const aoAbortarTarefa = () => abortarCmd.abort();
    this.tarefa.sinal.addEventListener("abort", aoAbortarTarefa, { once: true });

    const mascarador = new MascaradorDeFluxo(segredosValores);
    const itemBg: ComandoSegundoPlano = {
      numero,
      comando,
      titulo,
      cartao,
      indice,
      segredosValores,
      saida: "",
      terminado: false,
      resultado: null,
      erro: null,
      abortar: abortarCmd,
      soltarCaixa: soltar,
      promessa: Promise.resolve(),
    };

    const recusaAntes = caixa.ultimaRecusa("terminal");
    itemBg.promessa = caixa
      .executar({
        comando,
        pasta: subpasta,
        limiteMs: SEGUNDOS_MAX * 1000,
        ambiente: Object.keys(ambiente).length > 0 ? ambiente : undefined,
        sinal: abortarCmd.signal,
        aoSair: (pedaco) => {
          const limpo = mascarador.escrever(stripVTControlCharacters(pedaco));
          if (!limpo) return;
          itemBg.saida = cortarFim(itemBg.saida + limpo, LIMITE_SAIDA_GUARDADA);
          this.atualizarSaidaNoCartao(itemBg, false);
        },
      })
      .then((res) => {
        const cauda = mascarador.finalizar();
        if (cauda) itemBg.saida += cauda;
        const saidaFinal = limparSaida(res.saida || itemBg.saida, segredosValores);
        itemBg.saida = saidaFinal;
        itemBg.resultado = { ...res, saida: saidaFinal };
        itemBg.terminado = true;
        const porque = comandoFalhou(res) ? motivoDaFalha(saidaFinal, res.codigo, res.motivo) : undefined;
        this.concluirNoCartao(itemBg, saidaFinal, res.codigo, res.duracaoMs, porque, res.motivo === "interrompido");
      })
      .catch((erro: unknown) => {
        const cauda = mascarador.finalizar();
        if (cauda) itemBg.saida += cauda;
        const msgBruta = erro instanceof Error ? erro.message : "Erro ao executar o comando.";
        itemBg.erro = limparSaida(msgBruta, segredosValores);
        itemBg.terminado = true;
        this.concluirNoCartao(itemBg, limparSaida(itemBg.saida || itemBg.erro, segredosValores), 1, 0, itemBg.erro);
      })
      .finally(() => {
        this.tarefa.sinal.removeEventListener("abort", aoAbortarTarefa);
        for (const { nome } of segredos) this.tarefa.dados.leu({ nome: fonteDoSegredo(nome) });
        if (caixa.conexoes("terminal") > conexoesAntes) this.tarefa.dados.marcarLeituraDeFora();
        if (segredos.length > 0) {
          marcasDasPastas(this.servicos).marcar(
            this.tarefa.botId,
            segredos.map((s) => ({ nome: fonteDoSegredo(s.nome) })),
          );
        }
        liberarComando();
        if (!this.encerrada) {
          prepararRede(this.servicos, this.tarefa);
        } else {
          const marcada = marcasDasPastas(this.servicos).fontes(this.tarefa.botId).length > 0;
          this.servicos.computadores.definirInternetTerminal(
            this.tarefa.botId,
            !marcada || !this.servicos.repoBots.obterPreferencias().travaDeDados,
          );
        }
        soltar();
      });

    // Espera até `segundos`: se continuar rodando, devolve o número `acompanhar` sem matar o processo.
    const terminouNoPrazo = await this.esperarOuTempo(itemBg.promessa, segundos * 1000, desistencia);
    if (!terminouNoPrazo) {
      this.emSegundoPlano.set(numero, itemBg);
      const parcial = cortarFim(itemBg.saida, 2_000);
      return okTexto(
        [
          `O comando ainda está rodando em segundo plano (acompanhar: ${numero}).`,
          parcial ? `Saída até agora:\n${parcial}` : "Ainda sem saída.",
          `Chame computador_terminal com { "acompanhar": ${numero} } para conferir ou esperar o resultado.`,
        ].join("\n\n"),
      );
    }

    return this.formatarResultadoFinal(itemBg, caixa.ultimaRecusa("terminal"), recusaAntes);
  }

  private conflitoComComandosAtivos(comSegredo: boolean): string | null {
    const ativos = this.servicos.computadores.comandosTerminalRodando(this.tarefa.botId);
    if (ativos.length === 0) return null;
    const comSegredoAtivo = ativos.find((c) => c.comSegredo);
    if (comSegredoAtivo) {
      return `O comando ${comSegredoAtivo.numero} está rodando com segredo agora. Espere terminar, acompanhe ou pare (computador_terminal com { "acompanhar": ${comSegredoAtivo.numero} } ou "parar": true) antes de rodar outro comando.`;
    }
    if (comSegredo) {
      const primeiro = ativos[0];
      const lista = ativos.map((c) => c.numero).join(", ");
      return `Há ${ativos.length === 1 ? `o comando ${lista}` : `os comandos ${lista}`} rodando em segundo plano. Acompanhe ou pare (computador_terminal com { "acompanhar": ${primeiro.numero} } ou "parar": true) antes de rodar um comando com segredo.`;
    }
    return null;
  }

  /** Tudo que já passou por um comando e tudo que há de comprido no cofre: um arquivo de outra tarefa pode guardar um valor. */
  private valoresParaCobrir(doCofre: Array<{ id: string }>): string[] {
    const valores = new Set(this.segredosUsados);
    for (const { id } of doCofre) {
      const valor = this.servicos.cofre.lerValorInterno(id);
      if (valor && valor.length >= LETRAS_PARA_COBRIR_SEMPRE) valores.add(valor);
    }
    return [...valores];
  }

  private async acompanhar(
    args: Record<string, unknown>,
    desistencia?: AbortSignal,
  ): Promise<ResultadoFerramentaComputador> {
    const numero = Number(args.acompanhar);
    const item = Number.isInteger(numero) ? this.emSegundoPlano.get(numero) : undefined;
    if (!item) return erroTexto(`Não encontrei um comando em segundo plano com o número ${args.acompanhar}.`);

    if (args.parar === true && !item.terminado) {
      item.abortar.abort();
      await item.promessa;
      this.emSegundoPlano.delete(numero);
      return okTexto(`Comando ${numero} interrompido.\n\nSaída:\n${cortarFim(item.saida) || "(sem saída)"}`);
    }

    if (!item.terminado) {
      const espera = typeof args.segundos === "number" && Number.isFinite(args.segundos)
        ? Math.max(1, Math.min(SEGUNDOS_MAX, Math.floor(args.segundos)))
        : 30;
      const terminou = await this.esperarOuTempo(item.promessa, espera * 1000, desistencia);
      if (!terminou) {
        return okTexto(
          `Comando ${numero} ainda rodando.\n\nSaída até agora:\n${cortarFim(item.saida, 2_000) || "(sem saída)"}`,
        );
      }
    }

    this.emSegundoPlano.delete(numero);
    const recusa = this.servicos.computadores.ultimaRecusaTerminal(this.tarefa.botId);
    return this.formatarResultadoFinal(item, recusa, null);
  }

  private formatarResultadoFinal(
    item: ComandoSegundoPlano,
    recusaAtual: string | null,
    recusaAntes: string | null,
  ): ResultadoFerramentaComputador {
    if (item.erro) {
      return erroTexto(
        `${item.erro}${item.saida ? `\n\nSaída antes da queda:\n${cortarFim(item.saida)}` : ""}\nA próxima ação religa o computador automaticamente.`,
      );
    }
    const res = item.resultado!;
    const emRisco = dadosEmRisco(this.servicos, this.tarefa.dados);
    const internetCortada =
      emRisco.length > 0 &&
      !this.tarefa.dados.terminalLiberado() &&
      ((recusaAtual && recusaAtual !== recusaAntes && /proteger|desligada/i.test(recusaAtual)) ||
        /proteger seus dados|403 Forbidden/i.test(res.saida));

    const linhas = [
      `Código: ${res.codigo ?? "interrompido"} (${res.motivo}, ${(res.duracaoMs / 1000).toFixed(1)} s)`,
      res.saida ? `Saída:\n${res.saida}` : "Saída: (vazia)",
    ];
    if (res.motivo === "tempo") linhas.push("Passou do tempo e foi interrompido.");
    if (internetCortada) {
      linhas.push(
        `\nA internet do terminal está desligada porque ${explicarTrava(emRisco).replace(/^Este bot /, "você ")}\n` +
          `Se este comando precisa mesmo da internet, chame computador_terminal de novo com "internet": true para pedir autorização à pessoa.`,
      );
      return erroTexto(linhas.join("\n"));
    }
    const conteudo: ConteudoFerramentaComputador[] = [{ type: "text", text: linhas.join("\n") }];
    return { conteudo, erro: comandoFalhou(res) ? true : undefined };
  }

  private esperarOuTempo(promessa: Promise<void>, ms: number, desistencia?: AbortSignal): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      let pronto = false;
      const finalizar = (terminou: boolean) => {
        if (pronto) return;
        pronto = true;
        clearTimeout(timer);
        desistencia?.removeEventListener("abort", aoDesistir);
        resolve(terminou);
      };
      const aoDesistir = () => finalizar(false);
      const timer = setTimeout(() => finalizar(false), ms);
      desistencia?.addEventListener("abort", aoDesistir, { once: true });
      void promessa.then(() => finalizar(true));
    });
  }

  /** O bot começou a falar: fecha a sequência atual do cartão se nada mais estiver rodando. */
  descansar(): void {
    if (this.encerrada || !this.atual || temRodando(this.atual.cartao)) return;
    this.finalizarCartao(this.atual, "concluido");
    this.atual = null;
  }

  encerrar(fim: "concluido" | "parado" | "erro", quieto = false): void {
    this.encerrada = true;

    for (const item of this.emSegundoPlano.values()) {
      if (!item.terminado) item.abortar.abort();
    }
    this.emSegundoPlano.clear();

    for (const cartao of this.cartoes) {
      if (quieto && cartao === this.atual) {
        if (cartao.timerEnvio) clearTimeout(cartao.timerEnvio);
        this.servicos.repoMensagens.remover(cartao.mensagemId);
        this.servicos.barramento.emitir({
          tipo: "mensagem.removida",
          id: cartao.mensagemId,
          conversaId: this.tarefa.conversaId,
        });
      } else {
        this.finalizarCartao(cartao, fim);
      }
    }
    if (quieto) this.atual = null;
  }

  private definirAtividadeBot(atividade: string): void {
    if (this.encerrada || this.tarefa.sinal.aborted) return;
    const { repoBots, barramento } = this.servicos;
    const vivo = repoBots.estadoVivo(this.tarefa.botId, this.tarefa.conversaId);
    if (vivo.estado !== "esperando" && (vivo.estado !== "trabalhando" || vivo.atividade !== atividade)) {
      const bot = repoBots.definirEstadoVivo(this.tarefa.botId, "trabalhando", atividade, this.tarefa.conversaId);
      if (bot) barramento.emitir({ tipo: "bot", bot });
    }
  }

  private adicionarAoCartao(comando: string, titulo: string): { cartao: CartaoNaConversa; indice: number } {
    const novo = { comando, titulo, saida: "", codigo: null, duracaoMs: null };
    if (this.atual && this.servicos.repoMensagens.temAlgoDepois(this.atual.mensagemId, this.tarefa.rodadaId)) {
      // O anterior segue em andamento enquanto ainda tiver comando rodando nele.
      if (!temRodando(this.atual.cartao)) this.finalizarCartao(this.atual, "concluido");
      this.atual = null;
    }
    if (!this.atual) {
      this.tarefa.antesDeMostrar?.();
      const cartao: CartaoTerminal = { tipo: "terminal", estado: "rodando", comandos: [novo] };
      const msg = this.servicos.repoMensagens.criar({
        conversaId: this.tarefa.conversaId,
        autor: "bot",
        botId: this.tarefa.botId,
        tipo: "cartao",
        texto: "",
        cartao,
        rodadaId: this.tarefa.rodadaId,
      });
      this.atual = { mensagemId: msg.id, cartao, ultimoEnvioMs: 0, timerEnvio: null };
      this.cartoes.push(this.atual);
      this.servicos.barramento.emitir({ tipo: "mensagem", mensagem: msg });
      return { cartao: this.atual, indice: 0 };
    }
    this.atual.cartao.estado = "rodando";
    this.atual.cartao.comandos.push(novo);
    this.gravarCartao(this.atual, true);
    return { cartao: this.atual, indice: this.atual.cartao.comandos.length - 1 };
  }

  private atualizarSaidaNoCartao(item: ComandoSegundoPlano, imediato: boolean): void {
    item.cartao.cartao.comandos[item.indice].saida = cortarFim(item.saida);
    this.gravarCartao(item.cartao, imediato);
  }

  private concluirNoCartao(
    item: ComandoSegundoPlano,
    saida: string,
    codigo: number | null,
    duracaoMs: number,
    motivo?: string,
    interrompido = false,
  ): void {
    const { cartao } = item.cartao;
    cartao.comandos[item.indice] = {
      ...cartao.comandos[item.indice],
      saida: cortarFim(saida),
      codigo,
      duracaoMs,
      ...(motivo ? { motivo } : {}),
    };
    if (!temRodando(cartao)) {
      const parado = this.tarefa.sinal.aborted || (interrompido && item.indice === cartao.comandos.length - 1);
      cartao.estado = parado ? "parado" : ultimoFalhou(cartao) ? "erro" : "concluido";
    }
    this.gravarCartao(item.cartao, true);
  }

  private finalizarCartao(cartao: CartaoNaConversa, fim: "concluido" | "parado" | "erro"): void {
    if (cartao.cartao.estado === "rodando") {
      cartao.cartao.estado = fim === "parado" ? "parado" : fim === "erro" || ultimoFalhou(cartao.cartao) ? "erro" : "concluido";
    }
    this.gravarCartao(cartao, true);
  }

  private gravarCartao(cartao: CartaoNaConversa, imediato: boolean): void {
    const enviar = () => {
      if (cartao.timerEnvio) clearTimeout(cartao.timerEnvio);
      cartao.timerEnvio = null;
      cartao.ultimoEnvioMs = Date.now();
      try {
        const atualizada = this.servicos.repoMensagens.atualizarCartao(cartao.mensagemId, cartao.cartao);
        if (atualizada) this.servicos.barramento.emitir({ tipo: "mensagem", mensagem: atualizada });
      } catch (erro) {
        // Roda num temporizador e no fim do comando: aqui uma falha do banco derrubaria o servidor.
        console.error("Não consegui atualizar o cartão do terminal:", erro);
      }
    };
    const decorrido = Date.now() - cartao.ultimoEnvioMs;
    if (imediato || decorrido >= INTERVALO_ATUALIZAR_CARTAO_MS) {
      enviar();
    } else if (!cartao.timerEnvio) {
      cartao.timerEnvio = setTimeout(enviar, INTERVALO_ATUALIZAR_CARTAO_MS - decorrido);
      cartao.timerEnvio.unref();
    }
  }
}
