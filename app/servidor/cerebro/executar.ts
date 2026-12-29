import { falarNoGrupo, filaDoGrupo } from "./grupos.ts";
import crypto from "node:crypto";
import path from "node:path";
import type { Anexo, Bot, Mensagem, Passo, UsoRodada } from "../../compartilhado/tipos.ts";
import type { Barramento } from "../barramento.ts";
import { type ConfigServidor, pastaDoBot } from "../config.ts";
import { agoraIso } from "../dados/banco.ts";
import type { RepoBots } from "../dados/bots.ts";
import type { RepoConhecimento } from "../dados/conhecimento.ts";
import type { RepoMensagens } from "../dados/mensagens.ts";
import type { RepoRodadas } from "../dados/rodadas.ts";
import { copiarParaBot } from "../computador/arquivos.ts";
import { DadosDasPastas } from "../computador/pasta-dados.ts";
import { sitesCitados } from "../computador/sites.ts";
import type { ServidorMcp } from "../mcp.ts";
import type { RegistroMotores } from "../motores/detectar.ts";
import type { OpcoesEspaco } from "../espaco.ts";
import type { RepoSessoes } from "../dados/sessoes.ts";
import { prepararPedido } from "./pedido-motor.ts";
import { dividirEmBaloes } from "./baloes.ts";
import { envolverComContexto } from "./instrucoes.ts";
import { FECHANDO, OUVINDO } from "./paradas.ts";
import { type DadosDaTarefa, escreveNaPasta, leDaPasta, leDeFora } from "./trava.ts";

import type { EventoMotor } from "../motores/tipos.ts";
import { type QuemManda, quemManda } from "./quem-manda.ts";
import { type Pausas, rodarComReserva, indiceDaIa } from "./reservas.ts";
import { AvisosRodada } from "./avisos-rodada.ts";
import { rotuloDoPasso } from "./passos.ts";
import { mexeNaTela, soNarra } from "./narracao.ts";
import { abrirSkillsChamadas } from "../habilidades/chamada.ts";
import type { EntradaRodada, TarefaRodada } from "./rodadas.ts";
import type { OrigemRodada } from "../../compartilhado/tipos.ts";

export interface ServicosRodada {
  portaAtual: number;
  config: ConfigServidor;
  repoBots: RepoBots;
  repoMensagens: RepoMensagens;
  repoRodadas: RepoRodadas;
  repoConhecimento: RepoConhecimento;
  mcp: ServidorMcp;
  barramento: Barramento;
  motores: RegistroMotores;
  pausas: Pausas;
  sessoes: RepoSessoes;
  espaco: Pick<OpcoesEspaco, "pessoa" | "pessoas" | "verComo" | "tipo">;
  naFila: () => string[];
  falarComOutroBot(alvoBotId: string, mensagem: string, profundidade: number, dados: DadosDaTarefa, manda: QuemManda, sinal: AbortSignal): Promise<string>;
}

/** Rotina, iniciativa e pedido de outro bot correm em sessão limpa, para não misturar com a conversa principal. */
export function correPorFora(origem: OrigemRodada): boolean {
  return origem === "rotina" || origem === "iniciativa" || origem === "bot";
}

const FRASES_PENSANDO = [
  "Refletindo",
  "Juntando as peças",
  "Organizando as ideias",
  "Puxando pela memória",
  "Pensando no melhor caminho",
];

export async function executarTarefa(s: ServicosRodada, tarefa: TarefaRodada, sinal: AbortSignal): Promise<void> {
  const avisos = new AvisosRodada(s);
  const bot = s.repoBots.buscar(tarefa.botId);
  if (!bot) {
    tarefa.aoTerminar?.("");
    return;
  }

  const prefs = s.repoBots.obterPreferencias();
  if (tarefa.origem === "iniciativa") {
    const acesso = s.motores.acessoPara(bot.motor, bot.modelo ?? (bot.motor === prefs.motorPadrao ? prefs.modeloPadrao : null));
    // Ninguém pediu: sem IA ligada ou no limite, desiste calada em vez de mostrar erro.
    if (!("credencial" in acesso) || s.pausas.atual(indiceDaIa(bot.motor, acesso))) {
      const rodada = s.repoRodadas.atualizar(tarefa.rodadaId, { estado: "interrompida", terminadaEm: agoraIso() });
      if (rodada) s.barramento.emitir({ tipo: "rodada", rodada });
      tarefa.aoTerminar?.("");
      return;
    }
  }
  const pastaBot = pastaDoBot(s.config, bot.id);
  const rotinas = s.repoConhecimento.listarRotinas(bot.id);
  const anexos = trazerAnexosParaPasta(tarefa.anexos ?? [], pastaBot);
  const nome = s.espaco.tipo === "time" && tarefa.pessoaId && !tarefa.nascimento ? s.espaco.pessoa(tarefa.pessoaId)?.nome : null;
  let skillExterna = false;
  function prepararTexto(entrada: EntradaRodada, arquivos: typeof anexos, ids: string[]) {
    let texto = entrada.mensagem;
    if (!entrada.nascimento && !entrada.deFora && !entrada.profundidade &&
        (entrada.origem === "conversa" || entrada.origem === "grupo")) {
      for (const id of ids) {
        const m = s.repoMensagens.buscar(id);
        if (m?.autor !== "voce" || !m.texto) continue;
        const original = m.canal ? texto.slice(texto.indexOf("\n") + 1) : m.texto;
        const aberta = abrirSkillsChamadas(s.repoConhecimento, entrada.botId, original, entrada.conversaId);
        if (aberta.externa) skillExterna = true;
        if (aberta.texto !== original) texto = texto.replace(original, () => aberta.texto);
      }
    }
    return envolverComContexto(nome ? nome + ": " + texto : texto, {
      fuso: prefs.fuso, origem: entrada.origem, rotinas, citacao: entrada.citacao,
      anexos: arquivos, rotinaAtual: entrada.rotina ?? null, pedidosSemResposta: entrada.pedidosSemResposta,
    });
  }
  const mensagemCompleta = prepararTexto(tarefa, anexos, tarefa.mensagens);

  const estadoBot = (estado: Bot["estado"], atividade: string | null) => {
    const b = s.repoBots.definirEstadoVivo(bot.id, estado, atividade, tarefa.conversaId);
    if (b) s.barramento.emitir({ tipo: "bot", bot: b });
  };

  // O que veio de rotina começa com uma linha dizendo qual rotina falou, e só quando há o que mostrar.
  let cabecalhoFeito = tarefa.origem !== "rotina" || !tarefa.rotina || !!tarefa.silenciosaNoChat;
  let cabecalhoId: string | null = null;
  /** Frase curta dita com a tela do bot ao vivo: espera a ação seguinte para saber se é legenda ou mensagem. */
  let segurado: "escrevendo" | "pronto" | null = null;
  let mostrarLegenda: NodeJS.Timeout | null = null;
  const antesDeMostrar = () => {
    if (segurado) fecharBlocoEmBaloes();
    if (cabecalhoFeito || !tarefa.rotina) return;
    cabecalhoFeito = true;
    const linha = s.repoMensagens.criar({
      conversaId: tarefa.conversaId,
      autor: "sistema",
      botId: bot.id,
      tipo: "evento",
      texto: "",
      evento: {
        icone: "rotina",
        texto: "Rotina",
        itens: [{ icone: "rotina", rotulo: tarefa.rotina.nome, id: tarefa.rotina.id }],
      },
      rodadaId: tarefa.rodadaId,
    });
    cabecalhoId = linha.id;
    s.barramento.emitir({ tipo: "mensagem", mensagem: linha });
  };

  const sessaoLimpa = correPorFora(tarefa.origem);

  const pedido = tarefa.pedidoDaPessoa ??
    ((tarefa.origem === "conversa" || tarefa.origem === "grupo") && tarefa.profundidade === 0 ? tarefa.mensagem : "");
  const marcas = new DadosDasPastas(s.config);
  const fontesDosAnexos = anexos.length > 0
    ? [{ nome: anexos.length === 1 ? `o anexo ${anexos[0].nome}` : `${anexos.length} anexos` }]
    : [];
  // O arquivo fica na pasta para as próximas tarefas, e a marca de que ele é da pessoa fica junto.
  marcas.marcar(bot.id, fontesDosAnexos);

  const manda = quemManda(s, tarefa);

  const ctxMcp = s.mcp.registrar({
    rodadaId: tarefa.rodadaId,
    botId: bot.id,
    conversaId: tarefa.conversaId,
    principal: bot.principal,
    profundidade: tarefa.profundidade,
    pastaBot,
    sinal,
    antesDeMostrar,
    pedido,
    quemManda: manda,
    falarComBot: (alvoId, msg, prof, dados, parar) => s.falarComOutroBot(alvoId, msg, prof, dados, manda, parar),
    continuaConversa: !sessaoLimpa,
    sitesCitados: sitesCitados(pedido),
    fontes: [...(tarefa.fontes ?? []), ...fontesDosAnexos],
    deFora: tarefa.deFora || skillExterna,
  });
  tarefa.dadosDeQuemChamou?.passarPara(ctxMcp.dados);

  estadoBot("preparando", tarefa.nascimento ? "Juntando as peças" : null);
  // Demorou a sair a primeira palavra: diz que está pensando em vez de ficar só nos pontinhos.
  let pensando: NodeJS.Timeout | null = null;
  const agendarPensando = () => {
    if (pensando) clearTimeout(pensando);
    pensando = setTimeout(() => {
      if (s.repoBots.estadoVivo(bot.id, tarefa.conversaId).estado === "esperando") return;
      estadoBot("trabalhando", FRASES_PENSANDO[Math.floor(Math.random() * FRASES_PENSANDO.length)]);
    }, 2200);
    pensando.unref?.();
  };
  const pararPensando = () => {
    if (pensando) clearTimeout(pensando);
    pensando = null;
  };
  if (!tarefa.nascimento) agendarPensando();

  const passos: Passo[] = [];
  let uso: UsoRodada | null = null;
  let erroMotor: string | null = null;
  let textoTotal = "";
  let blocoAtualTexto = "";
  let msgParcial: Mensagem | null = null;
  let primeiraFala: string | null = null;

  const descartarParcial = () => {
    if (!msgParcial) return;
    s.repoMensagens.remover(msgParcial.id);
    s.barramento.emitir({ tipo: "mensagem.removida", id: msgParcial.id, conversaId: tarefa.conversaId });
    msgParcial = null;
  };

  const soltarSegurado = () => {
    segurado = null;
    if (mostrarLegenda) clearTimeout(mostrarLegenda);
    mostrarLegenda = null;
  };

  const fecharBlocoEmBaloes = () => {
    const bruto = blocoAtualTexto.trim();
    blocoAtualTexto = "";
    if (segurado) {
      soltarSegurado();
      ctxMcp.navegacao?.descansar();
    }
    const baloes = tarefa.silenciosaNoChat || ctxMcp.ficouQuieto ? [] : dividirEmBaloes(bruto);
    if (baloes.length === 0) {
      descartarParcial();
      return;
    }

    baloes.forEach((texto, i) => {
      let mensagem: Mensagem | null;
      if (i === 0 && msgParcial) {
        mensagem = s.repoMensagens.atualizarTexto(msgParcial.id, texto, false);
        msgParcial = null;
      } else {
        antesDeMostrar();
        mensagem = s.repoMensagens.criar({
          conversaId: tarefa.conversaId,
          autor: "bot",
          botId: bot.id,
          tipo: "texto",
          texto,
          rodadaId: tarefa.rodadaId,
          parcial: false,
        });
      }
      if (mensagem) s.barramento.emitir({ tipo: "mensagem", mensagem });
    });
    primeiraFala ??= baloes[0];
    ctxMcp.mostrouAlgo = true;
  };

  let preparado: ReturnType<typeof prepararPedido> | undefined;
  let perguntou = false;
  try {
    const resultado = await rodarComReserva(s, tarefa, bot, prefs, sinal, async ({ motor, acesso, bot: daVez, reserva }) => {
      preparado = prepararPedido(s, tarefa, daVez, prefs, motor, acesso, ctxMcp, mensagemCompleta, anexos, sessaoLimpa, reserva);
      if (tarefa.recados) tarefa.recados.orientar = async (entrada) => {
        if (!motor.orientar || sinal.aborted) return false;
        const arquivos = trazerAnexosParaPasta(entrada.anexos ?? [], pastaBot);
        for (const arquivo of arquivos) {
          const fonte = { nome: "o anexo " + arquivo.nome };
          marcas.marcar(bot.id, [fonte]);
          ctxMcp.dados.leu(fonte);
        }
        const texto = prepararTexto(entrada, arquivos, [entrada.mensagemId]);
        if (entrada.deFora || skillExterna) ctxMcp.dados.marcarLeituraDeFora();
        return motor.orientar(tarefa.rodadaId, {
          id: entrada.mensagemId,
          texto: "A pessoa escreveu durante a tarefa. Ajuste o rumo sem recomeçar.\n" + texto,
          anexos: arquivos.map((a) => path.join(pastaBot, a.caminho)),
        });
      };
      const fluxo = tarefa.origem === "grupo"
        ? falarNoGrupo(filaDoGrupo(s.repoBots, tarefa.conversaId), motor, preparado.pedido)
        : motor.rodar(preparado.pedido);
      uso = null;
      let falha: Extract<EventoMotor, { tipo: "erro" }> | undefined;
      let zeraEm = motor.id === "api" ? null : s.motores.estadosAtuais().find((m) => m.id === motor.id)?.limites.find((l) => l.usado >= 0.95)?.zeraEm ?? null;
      for await (const ev of fluxo) {
        if (sinal.aborted) break;

        switch (ev.tipo) {
          case "recado": {
            tarefa.recados?.lido(ev.id);
            break;
          }
          case "sessao": {
            if (!sessaoLimpa && ev.id) {
              preparado.recebeuSessao(ev.id);
            }
            break;
          }

          case "texto": {
            if (!ev.acrescimo) break;
            if (segurado === "pronto") fecharBlocoEmBaloes();
            textoTotal += ev.acrescimo;
            blocoAtualTexto += ev.acrescimo;
            if (tarefa.silenciosaNoChat || ctxMcp.ficouQuieto) break;
            if (!msgParcial) {
              pararPensando();
              if ((segurado || ctxMcp.navegacao?.aoVivo) && soNarra(blocoAtualTexto)) {
                segurado = "escrevendo";
                break;
              }
              soltarSegurado();
              ctxMcp.navegacao?.descansar();
              antesDeMostrar();
              msgParcial = s.repoMensagens.criar({
                conversaId: tarefa.conversaId,
                autor: "bot",
                botId: bot.id,
                tipo: "texto",
                texto: blocoAtualTexto,
                rodadaId: tarefa.rodadaId,
                parcial: true,
              });
              s.barramento.emitir({ tipo: "mensagem", mensagem: msgParcial });
              estadoBot("trabalhando", null);
            } else {
              s.repoMensagens.acrescentarTexto(msgParcial.id, ev.acrescimo);
              s.barramento.emitir({
                tipo: "mensagem.texto",
                id: msgParcial.id,
                conversaId: tarefa.conversaId,
                acrescimo: ev.acrescimo,
              });
            }
            break;
          }

          case "texto.fim": {
            if (segurado) {
              segurado = "pronto";
              const fala = blocoAtualTexto;
              mostrarLegenda ??= setTimeout(() => ctxMcp.navegacao?.legendar(fala), 900);
              mostrarLegenda.unref?.();
            } else fecharBlocoEmBaloes();
            // Se vier mais coisa depois deste balão, a pessoa precisa saber que ele continua trabalhando.
            agendarPensando();
            break;
          }

          case "passo": {
            pararPensando();
            if (segurado && mexeNaTela(ev.ferramenta)) {
              soltarSegurado();
              ctxMcp.navegacao?.legendar(blocoAtualTexto);
              textoTotal = textoTotal.slice(0, textoTotal.length - blocoAtualTexto.length);
              blocoAtualTexto = "";
            }
            // Se havia texto antes da ferramenta, fecha o bloco atual primeiro.
            if (blocoAtualTexto.trim()) {
              fecharBlocoEmBaloes();
            }
            if (leDeFora(ev.ferramenta)) ctxMcp.dados.marcarLeituraDeFora();
            if (leDaPasta(ev.ferramenta)) for (const f of marcas.fontes(bot.id)) ctxMcp.dados.leu(f);
            if (escreveNaPasta(ev.ferramenta)) marcas.marcar(bot.id, ctxMcp.dados.fontes());
            const { rotulo, detalhe } = rotuloDoPasso(ev.ferramenta, ev.entrada);
            const passo: Passo = {
              id: ev.id || `p_${crypto.randomBytes(4).toString("hex")}`,
              ferramenta: ev.ferramenta,
              rotulo,
              detalhe,
              estado: "rodando",
              em: agoraIso(),
            };
            passos.push(passo);
            // No navegador, quem conta é a própria ação, com o nome do site e do botão. E se esta ação
            // já está esperando aprovação, o estado "esperando" manda.
            const noNavegador = /(^|__)computador_/.test(ev.ferramenta);
            if (!noNavegador && s.repoBots.estadoVivo(bot.id, tarefa.conversaId).estado !== "esperando") estadoBot("trabalhando", rotulo);
            const r = s.repoRodadas.atualizar(tarefa.rodadaId, { passos });
            if (r) s.barramento.emitir({ tipo: "rodada", rodada: r });
            break;
          }

          case "passo.fim": {
            const p = passos.find((x) => x.id === ev.id);
            if (p) {
              p.estado = ev.ok ? "ok" : "erro";
              if (ev.resumo) p.detalhe = ev.resumo.slice(0, 160);
            }
            const r = s.repoRodadas.atualizar(tarefa.rodadaId, { passos });
            if (r) s.barramento.emitir({ tipo: "rodada", rodada: r });
            agendarPensando();
            break;
          }

          case "uso": {
            uso = ev.uso;
            break;
          }

          case "limites": {
            s.motores.atualizarLimites(motor.id, ev.limites);
            zeraEm = ev.limites.find((l) => l.usado >= 0.95)?.zeraEm ?? null;
            break;
          }

          case "erro": {
            falha = ev;
            break;
          }
        }
      }
      if (tarefa.recados) tarefa.recados.orientar = undefined;
      const agiu = !!(textoTotal || passos.length || ctxMcp.mostrouAlgo || ctxMcp.ficouQuieto || ctxMcp.perguntou);
      if (falha && !agiu) preparado = undefined;
      if (falha && blocoAtualTexto.trim()) fecharBlocoEmBaloes();
      return { falha, agiu, zeraEm };
    }, antesDeMostrar);
    erroMotor = resultado.erro ?? null;
    perguntou = !!resultado.perguntou;
  } catch (erro) {
    if (!sinal.aborted) {
      erroMotor = erro instanceof Error ? erro.message : "Erro inesperado ao executar o motor.";
    }
  } finally {
    if (tarefa.recados) tarefa.recados.orientar = undefined;
    pararPensando();
    // Fecha qualquer texto que ficou no ar, inclusive quando a pessoa mandou parar no meio.
    if (blocoAtualTexto.trim() || msgParcial) fecharBlocoEmBaloes();
    soltarSegurado();
    const parou = sinal.aborted && sinal.reason !== OUVINDO;
    s.mcp.encerrarNavegacao(ctxMcp, parou ? "parado" : erroMotor ? "erro" : "concluido");
    s.mcp.revogar(ctxMcp.codigo);
    preparado?.concluir();
    ctxMcp.dados.passarPara(tarefa.dadosDeQuemChamou);
    // Rotina que preferiu ficar quieta depois de navegar não deixa o nome dela sozinho na conversa.
    if (cabecalhoId && ctxMcp.ficouQuieto && s.repoMensagens.listarDaRodada(tarefa.rodadaId).length === 1) {
      s.repoMensagens.remover(cabecalhoId);
      s.barramento.emitir({ tipo: "mensagem.removida", id: cabecalhoId, conversaId: tarefa.conversaId });
    }
  }

  const agora = agoraIso();

  if (sinal.aborted) {
    const r = s.repoRodadas.atualizar(tarefa.rodadaId, {
      estado: "interrompida",
      passos,
      uso,
      terminadaEm: agora,
    });
    if (r) s.barramento.emitir({ tipo: "rodada", rodada: r });
    estadoBot("parado", null);
    if (sinal.reason !== OUVINDO && sinal.reason !== FECHANDO) contarParada(s, tarefa);
    avisos.atualizarEstadoRotina(tarefa.rotinaId, "interrompida", agora);
    tarefa.aoTerminar?.(textoTotal.trim());
    return;
  }

  // Regra do complemento: rotina/iniciativa sem texto/cartão e sem ficar_quieto registra falha.
  if (
    !erroMotor &&
    (tarefa.origem === "rotina" || tarefa.origem === "iniciativa") &&
    !ctxMcp.ficouQuieto &&
    !ctxMcp.mostrouAlgo &&
    !textoTotal.trim()
  ) {
    erroMotor = "A rodada terminou sem produzir resposta e sem avisar que não havia novidade.";
  }

  if (erroMotor) {
    avisos.concluirComErro(tarefa, bot, erroMotor, passos, uso, perguntou);
    if (perguntou) avisos.avisarNovidade(tarefa.conversaId, bot, primeiraFala);
    avisos.atualizarEstadoRotina(tarefa.rotinaId, "erro", agora);
    tarefa.aoTerminar?.("");
    return;
  }

  const r = s.repoRodadas.atualizar(tarefa.rodadaId, {
    estado: "concluida",
    passos,
    uso,
    terminadaEm: agora,
  });
  if (r) s.barramento.emitir({ tipo: "rodada", rodada: r });

  estadoBot("parado", null);
  if (ctxMcp.mostrouAlgo && !tarefa.silenciosaNoChat) avisos.avisarNovidade(tarefa.conversaId, bot, primeiraFala);
  avisos.atualizarEstadoRotina(tarefa.rotinaId, "concluida", agora);
  tarefa.aoTerminar?.(textoTotal.trim());
}

/** A pessoa mandou parar: sem esta linha, uma resposta cortada no meio pareceria completa. */
function contarParada(s: ServicosRodada, tarefa: TarefaRodada): void {
  if (tarefa.origem !== "conversa" && tarefa.origem !== "grupo") return;
  // Excluir o bot ou o grupo também para a tarefa, e aí não há mais conversa onde escrever.
  const bot = s.repoBots.buscar(tarefa.botId);
  if (!bot || (tarefa.origem === "grupo" && !s.repoBots.buscarGrupo(tarefa.conversaId))) return;
  const mensagem = s.repoMensagens.criar({
    conversaId: tarefa.conversaId,
    autor: "sistema",
    botId: bot.id,
    tipo: "evento",
    texto: "",
    evento: { icone: "info", texto: `${bot.nome} parou aqui.`, itens: [] },
    rodadaId: tarefa.rodadaId,
  });
  s.barramento.emitir({ tipo: "mensagem", mensagem });
}

/**
 * O bot só enxerga a pasta dele. O que a pessoa anexou é copiado para lá,
 * e o endereço que ele recebe já é relativo a essa pasta.
 */
export function trazerAnexosParaPasta(
  anexos: Array<{ nome: string; caminho: string }>,
  pastaBot: string,
): Array<{ nome: string; caminho: string }> {
  const trazidos: Array<{ nome: string; caminho: string }> = [];
  for (const a of anexos) {
    try {
      // Uma pasta para cada: o arquivo fica com o nome que a pessoa conhece, e dois "foto.jpg" não se atropelam.
      const codigo = path.basename(a.caminho).split("_").slice(0, 2).join("_");
      const destino = ["anexos", codigo, a.nome.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")].join("/");
      // Sem seguir atalho: o bot manda nessa pasta e poderia apontar "anexos" para fora dela.
      copiarParaBot(pastaBot, destino, a.caminho);
      trazidos.push({ nome: a.nome, caminho: destino });
    } catch {
      // Anexo que sumiu do disco: o bot recebe o resto.
    }
  }
  return trazidos;
}

export function extrairAnexosCaminhos(
  anexos: Anexo[],
  buscarRegistro: (id: string) => { nome: string; caminho: string } | null,
  pastaAnexos: string,
): Array<{ nome: string; caminho: string }> {
  const saida: Array<{ nome: string; caminho: string }> = [];
  for (const a of anexos) {
    const reg = buscarRegistro(a.id);
    if (reg) {
      saida.push({ nome: reg.nome, caminho: `${pastaAnexos}/${reg.caminho}` });
    }
  }
  return saida;
}
