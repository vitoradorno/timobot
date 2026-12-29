import type { ReservaIa } from "../../compartilhado/ia.ts";
import type { Bot, MotorId, Preferencias } from "../../compartilhado/tipos.ts";
import type { Acesso } from "../ia/acesso.ts";
import { ocultarChave, sugerirTroca } from "../motores/api/erros.ts";
import type { EventoMotor, Motor } from "../motores/tipos.ts";
import { explicarErroDoMotor } from "./avisos-rodada.ts";
import type { ServicosRodada } from "./executar.ts";
import type { TarefaRodada } from "./rodadas.ts";

type Falha = Extract<EventoMotor, { tipo: "erro" }>;
type Opcao = { motor: MotorId; modelo: string | null };
type Tentativa = { motor: Motor; acesso: Acesso; bot: Bot; indice: string };
type Parada = {
  ate: number;
  espera: number;
  avisou: boolean;
  zeraEm: string | null;
  falha: Falha;
};

const NOMES: Record<MotorId, string> = {
  claude: "Claude", codex: "Codex", antigravity: "Antigravity", api: "modelo da API", simulado: "Simulado",
};

export class Pausas {
  private paradas = new Map<string, Parada>();

  atual(indice: string): Parada | undefined {
    const p = this.paradas.get(indice);
    return p && p.ate > Date.now() ? p : undefined;
  }

  parar(indice: string, falha: Falha, zeraEm: string | null): Parada {
    const emCurso = this.atual(indice);
    if (emCurso) return emCurso;
    const espera = Math.min(240, 2 * (this.paradas.get(indice)?.espera ?? 15));
    const conhecida = zeraEm && Date.parse(zeraEm) > Date.now() ? zeraEm : null;
    const p = { falha, espera, avisou: false, zeraEm: conhecida, ate: conhecida ? Date.parse(conhecida) : Date.now() + espera * 60_000 };
    this.paradas.set(indice, p);
    return p;
  }

  voltou(indice: string) {
    this.paradas.delete(indice);
  }

  limparChave(id: string) {
    for (const chave of this.paradas.keys()) if (chave.endsWith("/" + id)) this.paradas.delete(chave);
  }
}

export function indiceDaIa(motor: MotorId, acesso: Acesso): string {
  return motor + "/" + (acesso.credencial.tipo === "chave" ? acesso.credencial.id : "conta");
}

function pronta(s: ServicosRodada, bot: Bot, opcao: Opcao): Tentativa | string {
  const motor = s.motores.obter(opcao.motor);
  if (!motor) return "Esta IA não está disponível.";
  const acesso = s.motores.acessoPara(opcao.motor, opcao.modelo);
  if ("falta" in acesso) return acesso.falta;
  return {
    motor, acesso, indice: indiceDaIa(motor.id, acesso),
    bot: { ...bot, ...opcao },
  };
}

function comResponsavel(s: ServicosRodada, tarefa: TarefaRodada, texto: string) {
  if (s.espaco.tipo !== "time" || !tarefa.pessoaId || s.espaco.verComo(tarefa.pessoaId)?.papel !== "membro") return texto;
  const responsavel = s.espaco.pessoas().find((p) => {
    const papel = s.espaco.verComo(p.id)?.papel;
    return papel === "admin" || papel === "dono";
  });
  return responsavel ? texto + " Quem cuida disso é " + responsavel.nome + "." : texto;
}

function descrever(t: Tentativa, p: Parada, fuso: string): string {
  const { codigo, texto } = p.falha;
  if (codigo === "login" && t.acesso.fonte === "chave" && t.motor.id !== "api") {
    return "A IA recusou o acesso. Confira a chave nos ajustes do espaço.";
  }
  if (codigo === "limite" && t.motor.id !== "api") {
    const hora = p.zeraEm ? new Intl.DateTimeFormat("pt-BR", { timeZone: fuso, hour: "2-digit", minute: "2-digit" })
      .format(new Date(p.zeraEm)) : null;
    return "O limite de uso do " + NOMES[t.motor.id] + " acabou por agora." + (hora ? " Volta às " + hora + "." : "");
  }
  return explicarErroDoMotor(t.motor.id, texto, codigo, p.zeraEm, fuso);
}

function mostrarTroca(s: ServicosRodada, tarefa: TarefaRodada, de: MotorId, para: MotorId, p: Parada) {
  if (p.avisou || tarefa.silenciosaNoChat || tarefa.nascimento) return;
  p.avisou = true;
  const mensagem = s.repoMensagens.criar({
    conversaId: tarefa.conversaId, botId: tarefa.botId, rodadaId: tarefa.rodadaId, autor: "sistema", tipo: "cartao",
    cartao: { tipo: "troca", de: NOMES[de], para: NOMES[para], voltaEm: p.zeraEm,
      motivo: p.falha.codigo === "login" ? "O acesso precisa ser renovado." : "O limite de uso acabou." },
  });
  s.barramento.emitir({ tipo: "mensagem", mensagem });
}

function perguntar(s: ServicosRodada, tarefa: TarefaRodada, de: MotorId, para: Tentativa, p: Parada, fuso: string) {
  const hora = p.zeraEm ? " às " + new Intl.DateTimeFormat("pt-BR", {
    timeZone: fuso, hour: "2-digit", minute: "2-digit",
  }).format(new Date(p.zeraEm)) : "";
  const ultimo = s.repoRodadas.buscar(tarefa.rodadaId)?.passos.at(-1);
  const trecho = s.repoMensagens.listarDaRodada(tarefa.rodadaId).reverse().find((m) => m.tipo === "texto")?.texto;
  const detalhe = ultimo ? `Última ação registrada: ${ultimo.rotulo}.` :
    trecho ? `A resposta parou em “${trecho.slice(-120)}”.` : "O que já foi feito ficou na conversa.";
  const mensagem = s.repoMensagens.criar({
    conversaId: tarefa.conversaId, botId: tarefa.botId, rodadaId: tarefa.rodadaId, autor: "bot", tipo: "pergunta",
    pergunta: {
      titulo: `O ${NOMES[de]} parou no meio da tarefa. Como quer seguir?`,
      detalhe, multipla: false, respostas: null,
      opcoes: [
        { id: "continuar_ia", rotulo: "Continuar com o " + NOMES[para.motor.id] },
        { id: "esperar_ia", rotulo: "Esperar o " + NOMES[de] + " voltar" + hora },
      ],
    },
  });
  s.barramento.emitir({ tipo: "mensagem", mensagem });
}

/** A rota de respostas entrega o rótulo escolhido como uma nova mensagem. */
export function escolhaDaReserva(s: ServicosRodada, tarefa: TarefaRodada) {
  if (!tarefa.mensagem.startsWith("Resposta à pergunta ")) return null;
  const recentes = s.repoMensagens.listar(tarefa.conversaId, { limite: 50 }).mensagens;
  for (const m of recentes.reverse()) {
    const p = m.pergunta;
    if (m.botId !== tarefa.botId || !p?.respostas || p.opcoes[0]?.id !== "continuar_ia") continue;
    const escolha = p.opcoes.find((o) => p.respostas?.includes(o.id) || p.respostas?.includes(o.rotulo));
    if (escolha && tarefa.mensagem === `Resposta à pergunta "${p.titulo}": ${escolha.rotulo}`) return escolha;
  }
  return null;
}

function valida(r: ReservaIa): boolean {
  return !!r && ["claude", "codex", "api", "antigravity"].includes(r.motor) &&
    (r.modelo == null || typeof r.modelo === "string");
}

/** Quem entra quando a IA do bot para: primeiro a IA do espaço (se ele usa outra), depois as reservas, na ordem. */
export function reservasDoBot(bot: Pick<Bot, "trocaIa">, prefs: Preferencias): ReservaIa[] {
  if (!prefs.trocaAutomatica || !bot.trocaIa) return [];
  const doEspaco = { motor: prefs.motorPadrao, modelo: prefs.modeloPadrao } as ReservaIa;
  return [doEspaco, ...(Array.isArray(prefs.reservas) ? prefs.reservas : [])].filter(valida);
}

export async function rodarComReserva(
  s: ServicosRodada, tarefa: TarefaRodada, bot: Bot, prefs: Preferencias, sinal: AbortSignal,
  tentar: (t: Tentativa & { reserva: boolean }) => Promise<{ falha?: Falha; agiu: boolean; zeraEm: string | null }>,
  antesDeMostrar: () => void,
): Promise<{ erro?: string; perguntou?: boolean }> {
  const verificando = s.motores.primeiraDeteccao();
  if (verificando && bot.motor !== "simulado" && bot.motor !== "api") await verificando;
  if (sinal.aborted) return {};
  const pausas = s.pausas;
  const reservas = reservasDoBot(bot, prefs);
  const escolha = escolhaDaReserva(s, tarefa);
  if (escolha?.id === "esperar_ia") return {};
  const principal = { motor: bot.motor, modelo: bot.modelo ?? (bot.motor === prefs.motorPadrao ? prefs.modeloPadrao : null) };
  const escolhida = escolha && reservas.find((r) => escolha.rotulo === "Continuar com o " + NOMES[r.motor]);
  if (escolha && !escolhida) return { erro: "Essa reserva mudou. Confira as opções de IA nos ajustes." };
  const fila = escolhida ? [escolhida, ...reservas] : [principal, ...reservas];
  const tentados = new Set<string>();
  let falhaAnterior: { de: MotorId; parada: Parada; agiu: boolean } | undefined;
  let erro = "Não há uma IA disponível. Confira os ajustes do espaço.";
  const esforco = bot.esforco ?? (bot.motor === prefs.motorPadrao ? prefs.esforcoPadrao : null);
  for (const opcao of fila) {
    if (sinal.aborted) return {};
    const atual = pronta(s, { ...bot, esforco }, opcao);
    if (typeof atual === "string") {
      if (opcao === principal) {
        erro = atual;
        falhaAnterior = {
          de: principal.motor, agiu: false,
          parada: pausas.atual(principal.motor + "/ausente") ?? pausas.parar(principal.motor + "/ausente",
            { tipo: "erro", codigo: "login", texto: atual }, null),
        };
      }
      continue;
    }
    const { motor, acesso, indice } = atual;
    pausas.voltou(motor.id + "/ausente");
    if (tentados.has(indice)) continue;
    tentados.add(indice);
    const parada = pausas.atual(indice);
    if (parada) {
      if (opcao === principal) {
        if (tarefa.origem === "iniciativa") return {};
        erro = descrever(atual, parada, prefs.fuso);
        falhaAnterior = { de: motor.id, parada, agiu: false };
      }
      continue;
    }
    if (falhaAnterior) {
      const { de, parada, agiu } = falhaAnterior;
      if (agiu) {
        if (!tarefa.silenciosaNoChat && !tarefa.nascimento) {
          antesDeMostrar();
          perguntar(s, tarefa, de, atual, parada, prefs.fuso);
          return { erro, perguntou: true };
        }
        break;
      }
      mostrarTroca(s, tarefa, de, motor.id, parada);
    }
    const modelo = motor.id === "api" && acesso.credencial.tipo === "chave" ? acesso.credencial.id + "/" + acesso.modelo : acesso.modelo;
    const rodada = s.repoRodadas.atualizar(tarefa.rodadaId, { estado: "rodando", motor: motor.id, fonte: acesso.fonte, modelo });
    if (rodada) s.barramento.emitir({ tipo: "rodada", rodada });
    const chave = acesso.credencial.tipo === "chave" ? acesso.credencial.chave : null;
    let resultado;
    try {
      resultado = await tentar({ ...atual, reserva: opcao !== principal });
    } catch (e) {
      return { erro: ocultarChave(e instanceof Error ? e.message : "A IA não respondeu. Tente de novo.", chave) };
    }
    if (sinal.aborted) return {};
    const { falha, agiu, zeraEm } = resultado;
    if (!falha) {
      pausas.voltou(indice);
      return {};
    }
    const segura = { ...falha, texto: ocultarChave(falha.texto, chave) };
    if (falha.codigo !== "limite" && falha.codigo !== "login") {
      const texto = explicarErroDoMotor(motor.id, segura.texto, falha.codigo, null, prefs.fuso);
      return { erro: falha.codigo === "rede" ? sugerirTroca(texto) : texto };
    }
    const pausa = pausas.parar(indice, segura, zeraEm);
    erro = descrever(atual, pausa, prefs.fuso);
    falhaAnterior = { de: motor.id, parada: pausa, agiu };
  }
  return { erro: comResponsavel(s, tarefa, sugerirTroca(erro)) };
}
