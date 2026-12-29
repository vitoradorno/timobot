import type { Mensagem, Preferencias, Rodada } from "../../compartilhado/tipos.ts";
import { paraVoceDe } from "../paravoce.ts";
import type { Barramento } from "../barramento.ts";
import { indiceDaIa, reservasDoBot } from "../cerebro/reservas.ts";
import type { GerenciadorRodadas } from "../cerebro/rodadas.ts";
import { DadosDasPastas } from "../computador/pasta-dados.ts";
import type { ComputadoresDosBots } from "../computador/navegador.ts";
import { type ConfigServidor, pastaDoBot } from "../config.ts";
import type { RepoBots } from "../dados/bots.ts";
import { atendendo } from "../dados/leitura.ts";
import type { RepoMensagens } from "../dados/mensagens.ts";
import type { RepoRodadas } from "../dados/rodadas.ts";
import type { RegistroMotores } from "../motores/detectar.ts";
import type { AgendadorRotinas } from "../rotinas.ts";
import type {
  AvisoParaVoceRotina,
  EstadoCotaBot,
  ResultadoAcionamentoRotina,
  ServicosDeRotinas,
} from "./contratos.ts";

const LIMITE_RESUMO = 500;

export interface DependenciasDaLigacao {
  config: ConfigServidor;
  repoBots: RepoBots;
  repoMensagens: RepoMensagens;
  repoRodadas: RepoRodadas;
  barramento: Barramento;
  rodadas: Pick<GerenciadorRodadas, "enfileirar" | "pausas">;
  motores: Pick<RegistroMotores, "acessoPara">;
  computadores: ComputadoresDosBots;
  agendador: AgendadorRotinas;
}

/**
 * Liga o pacote de rotinas ao resto do espaço: rodadas, cota, aviso, computador e pasta do bot.
 * `parar` solta o que foi pendurado no barramento.
 */
export function ligarRotinasAoEspaco(d: DependenciasDaLigacao): { servicos: ServicosDeRotinas; parar: () => void } {
  const parar = d.barramento.ouvir((evento) => {
    if (evento.tipo === "rodada") {
      // Enquanto o bot trabalha, o que ele grava na própria pasta não dispara o gatilho de arquivo.
      const { botId, estado } = evento.rodada;
      if (estado === "rodando") d.agendador.marcarBotTrabalhando(botId, true);
      else if (estado !== "fila") d.agendador.marcarBotTrabalhando(botId, false);
    }
    const podeTerVoltadoCota =
      evento.tipo === "motores" || evento.tipo === "chaves" || evento.tipo === "preferencias" ||
      (evento.tipo === "rodada" && evento.rodada.estado === "concluida");
    // Fora da pilha de quem emitiu: retomar uma rotina emite outros eventos.
    if (podeTerVoltadoCota) queueMicrotask(() => void d.agendador.aoVoltarCota().catch(() => {}));
  });

  return {
    parar,
    servicos: {
      acionarRotina: ({ rotina, mensagem, contextoExterno }) => acionar(d, rotina, mensagem, !!contextoExterno),
      consultarCota: (botId) => consultarCota(d, botId),
      avisarParaVoce: (aviso) => avisar(d, aviso),
      executarComandoComputador: async ({ botId, comando, limiteMs, sinal }) => {
        if (d.computadores.tipoDoBot(botId) !== "completo" || d.computadores.motivoIndisponivel(botId)) return null;
        const soltar = d.computadores.segurar(botId);
        try {
          const caixa = await d.computadores.garantirCaixa(botId, { aguardarVaga: true, sinal });
          // A mesma trava do terminal: pasta com dado da pessoa, sem internet. E o que uma tarefa cortou, fica cortado.
          const antes = d.computadores.internetTerminalLigada(botId);
          const ocupado = d.repoBots.estadoVivo(botId).estado !== "parado";
          const marcada = d.repoBots.obterPreferencias().travaDeDados && new DadosDasPastas(d.config).fontes(botId).length > 0;
          d.computadores.definirInternetTerminal(botId, !marcada && (antes || !ocupado));
          try {
            const r = await caixa.executar({ comando, limiteMs, sinal });
            return { codigo: r.codigo, saida: r.saida, motivo: r.motivo };
          } finally {
            if (ocupado && !antes) d.computadores.definirInternetTerminal(botId, false);
          }
        } finally {
          soltar();
        }
      },
      marcarDadosNaPasta: (botId, nome) => new DadosDasPastas(d.config).marcar(botId, [{ nome }]),
      pastaDoBot: (botId) => (d.repoBots.buscar(botId) ? pastaDoBot(d.config, botId) : null),
    },
  };
}

function acionar(
  d: DependenciasDaLigacao,
  rotina: Parameters<ServicosDeRotinas["acionarRotina"]>[0]["rotina"],
  mensagem: string,
  deFora: boolean,
): Promise<ResultadoAcionamentoRotina> {
  return new Promise((resolve, reject) => {
    let rodadaId = "";
    const terminar = (texto: string) => {
      try {
        resolve(resultadoDaRodada(d, rodadaId, texto));
      } catch (erro) {
        // O espaço fechou com a tarefa na fila: o banco já não responde.
        reject(erro instanceof Error ? erro : new Error("A rotina foi interrompida."));
      }
    };
    try {
      // Rotina criada dentro de um pedido herdaria quem pediu; na hora de rodar, ninguém está pedindo.
      atendendo(null, () => {
        rodadaId = d.rodadas.enfileirar({
          conversaId: rotina.botId,
          botId: rotina.botId,
          origem: "rotina",
          rotinaId: rotina.id,
          rotina,
          mensagem,
          deFora,
          // O e-mail é da pessoa como qualquer dado dela: a trava vale desde a primeira palavra.
          fontes: deFora && rotina.gatilho.tipo === "email" ? [{ nome: "o e-mail que chegou" }] : undefined,
          // Pode ser chamado ainda dentro de `enfileirar`, antes de o número da rodada existir.
          aoTerminar: (texto) => queueMicrotask(() => terminar(texto)),
        }).id;
      });
    } catch (erro) {
      reject(erro);
    }
  });
}

function resultadoDaRodada(d: DependenciasDaLigacao, rodadaId: string, texto: string): ResultadoAcionamentoRotina {
  const rodada: Rodada | null = d.repoRodadas.buscar(rodadaId);
  const doBot: Mensagem[] = d.repoMensagens
    .listarDaRodada(rodadaId)
    .filter((m) => m.autor === "bot" && m.tipo !== "evento");
  const ultima = doBot.at(-1) ?? null;
  const base = { rodadaId, mensagemId: ultima?.id ?? null };
  if (!rodada || rodada.estado === "interrompida") {
    return { ...base, resultado: "interrompida", texto: "Interrompida antes de terminar." };
  }
  if (rodada.estado === "erro") {
    return { ...base, resultado: "erro", texto: rodada.erro ?? "A rotina falhou." };
  }
  const resumo = (texto || ultima?.texto || "").slice(0, LIMITE_RESUMO);
  if (!resumo && doBot.length === 0) return { ...base, resultado: "quieta", texto: "Nada novo desta vez." };
  return { ...base, resultado: "concluida", texto: resumo };
}

/** De molho só quando o limite parou a IA do bot e nenhuma reserva está pronta. */
function consultarCota(d: DependenciasDaLigacao, botId: string): EstadoCotaBot {
  const livre: EstadoCotaBot = { deMolho: false, voltaEm: null };
  const bot = d.repoBots.buscar(botId);
  if (!bot) return livre;
  const prefs: Preferencias = d.repoBots.obterPreferencias();
  const paradaDe = (motor: typeof bot.motor, modelo: string | null) => {
    const acesso = d.motores.acessoPara(motor, modelo);
    return "falta" in acesso ? "sem acesso" : (d.rodadas.pausas.atual(indiceDaIa(motor, acesso)) ?? null);
  };

  const principal = paradaDe(bot.motor, bot.modelo ?? (bot.motor === prefs.motorPadrao ? prefs.modeloPadrao : null));
  // Falta de login não é cota: a rodada roda e mostra o que fazer.
  if (principal === null || principal === "sem acesso" || principal.falha.codigo !== "limite") return livre;

  let volta = principal.ate;
  for (const r of reservasDoBot(bot, prefs)) {
    const parada = paradaDe(r.motor, r.modelo ?? null);
    if (parada === null) return livre;
    if (parada !== "sem acesso") volta = Math.min(volta, parada.ate);
  }
  return { deMolho: true, voltaEm: new Date(volta).toISOString() };
}

/** O evento da rotina pode ter chegado antes deste aviso de pausa. */
function avisar(d: DependenciasDaLigacao, aviso: AvisoParaVoceRotina): void {
  if (!d.repoBots.buscar(aviso.botId)) return;
  const lista = paraVoceDe(d.barramento);
  lista?.avisar(aviso, lista.repo.ultimaExecucao(aviso.rotinaId));
  const mensagem = d.repoMensagens.criar({
    conversaId: aviso.conversaId,
    autor: "sistema",
    botId: aviso.botId,
    tipo: "evento",
    texto: aviso.texto,
    evento: {
      icone: "rotina",
      texto: aviso.titulo,
      itens: [{ icone: "rotina", rotulo: "Ver a rotina", id: aviso.rotinaId }],
    },
  });
  d.barramento.emitir({ tipo: "mensagem", mensagem });
  d.barramento.emitir({ tipo: "notificacao", titulo: aviso.titulo, texto: aviso.texto, conversaId: aviso.conversaId });
}
