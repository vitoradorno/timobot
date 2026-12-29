import type { Bot, Conversa, Grupo, MotorId, Passo, Rodada, UsoRodada } from "../../compartilhado/tipos.ts";
import { agoraIso } from "../dados/banco.ts";
import type { ServicosRodada } from "./executar.ts";
import type { TarefaRodada } from "./rodadas.ts";

/** Troca o erro cru da ferramenta por uma frase que diz o que aconteceu e o que fazer. */
export function explicarErroDoMotor(
  motorId: MotorId,
  texto: string,
  codigo: "limite" | "login" | "rede" | "outro" | undefined,
  zeraEm: string | null,
  fuso: string,
): string {
  if (motorId === "api") return texto;
  const nome = motorId === "claude" ? "Claude" : motorId === "codex" ? "ChatGPT" : "Antigravity";
  if (codigo === "limite") {
    let quando = "";
    if (zeraEm) {
      try {
        quando = ` Volta às ${new Intl.DateTimeFormat("pt-BR", { timeZone: fuso, hour: "2-digit", minute: "2-digit" }).format(new Date(zeraEm))}.`;
      } catch {
        quando = "";
      }
    }
    return `O limite de uso do ${nome} acabou por agora.${quando} Enquanto isso, dá para trocar o motor deste bot na página dele.`;
  }
  if (codigo === "login") {
    if (motorId === "antigravity") return "Entre com o Google nos ajustes do Antigravity e tente de novo.";
    const comando = motorId === "claude" ? "claude login" : "codex login";
    return `O ${nome} não está conectado nesta máquina. Rode \`${comando}\` no terminal e tente de novo.`;
  }
  if (codigo === "rede") {
    return `Não consegui falar com o ${nome}. Confira a internet desta máquina e tente de novo.`;
  }
  return texto;
}

export function avisarLeitura(s: Pick<ServicosRodada, "repoBots" | "barramento">, atual: Bot | Grupo | Conversa | null) {
  if (!atual) return;
  if ("membros" in atual) return s.barramento.emitir({ tipo: "grupo", grupo: atual });
  if ("botId" in atual) s.barramento.emitir({ tipo: "conversa", conversa: atual });
  const bot = "botId" in atual ? s.repoBots.buscar(atual.botId) : atual;
  if (bot) s.barramento.emitir({ tipo: "bot", bot });
}

export class AvisosRodada {
  constructor(private readonly s: ServicosRodada) {}

  /** Conta como não lida e avisa. A janela que já está com a conversa aberta ignora os dois. */
  avisarNovidade(conversaId: string, bot: Bot, primeiraFala: string | null): void {
    avisarLeitura(this.s, this.s.repoBots.incrementarNaoLidas(conversaId));
    const texto = (primeiraFala ?? "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/[*_`#>]+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    this.s.barramento.emitir({
      tipo: "notificacao",
      titulo: bot.nome,
      texto: texto ? texto.slice(0, 180) : "Tem novidade na conversa.",
      conversaId,
    });
  }

  concluirComErro(
    tarefa: TarefaRodada,
    bot: Bot,
    erroTexto: string,
    passos: Passo[] = [],
    uso: UsoRodada | null = null,
    perguntou = false,
  ): void {
    const agora = agoraIso();
    const r = this.s.repoRodadas.atualizar(tarefa.rodadaId, {
      estado: "erro",
      passos,
      uso,
      erro: erroTexto,
      terminadaEm: agora,
    });
    if (r) this.s.barramento.emitir({ tipo: "rodada", rodada: r });

    // Bot recém-criado não pode nascer com uma mensagem de erro: cumprimenta com um texto pronto.
    if (tarefa.nascimento) {
      const nome = this.s.repoBots.obterPreferencias().nome;
      const saudacao = this.s.repoMensagens.criar({
        conversaId: tarefa.conversaId,
        autor: "bot",
        botId: bot.id,
        tipo: "texto",
        texto: `Oi${nome ? `, ${nome}` : ""}! Eu sou ${bot.nome}. Me conta: no que você gostaria que eu te ajudasse no dia a dia?`,
        rodadaId: tarefa.rodadaId,
      });
      this.s.barramento.emitir({ tipo: "mensagem", mensagem: saudacao });
      const parado = this.s.repoBots.definirEstadoVivo(bot.id, "parado", null, tarefa.conversaId);
      if (parado) this.s.barramento.emitir({ tipo: "bot", bot: parado });
      return;
    }

    if (!tarefa.silenciosaNoChat && !perguntou) {
      const msg = this.s.repoMensagens.criar({
        conversaId: tarefa.conversaId,
        autor: "bot",
        botId: bot.id,
        tipo: "erro",
        texto: erroTexto,
        rodadaId: tarefa.rodadaId,
      });
      this.s.barramento.emitir({ tipo: "mensagem", mensagem: msg });
    }

    const botErro = this.s.repoBots.definirEstadoVivo(bot.id, "erro", null, tarefa.conversaId);
    if (botErro) this.s.barramento.emitir({ tipo: "bot", bot: botErro });
  }

  atualizarEstadoRotina(rotinaId: string | null, estado: Rodada["estado"], quando: string): void {
    if (!rotinaId) return;
    const salva = this.s.repoConhecimento.atualizarRotina(rotinaId, {
      ultimaEm: quando,
      ultimoEstado: estado,
    });
    if (salva) {
      this.s.barramento.emitir({ tipo: "rotina", rotina: salva });
    }
  }
}

