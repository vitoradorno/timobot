import crypto from "node:crypto";
import type { ContatoDoCanal } from "../../compartilhado/canais.ts";
import type { Mensagem } from "../../compartilhado/tipos.ts";
import { LICENCA_DE_SEGREDO } from "../computador/terminal.ts";
import type { RegistroCanal, RepoCanais } from "../dados/canais.ts";
import { sanitizarSegredos } from "./cifra.ts";
import type { MensagemRecebida, PonteDosBots, Transporte } from "./tipos.ts";

/** Tempo máximo para responder um pedido de licença ou pergunta vinda do canal (igual ao app). */
export const PRAZO_INTERACAO_MS = 30 * 60 * 1000;

/** Pedido que não cabe inteiro numa mensagem não é respondido às cegas: a pessoa abre o aplicativo. */
const LIMITE_DO_PEDIDO = 1_500;

const QUEM_RESPONDE = "Quem responde é alguém do time, pelo aplicativo Timobot.";

interface InteracaoPendente {
  token: string;
  tipo: "aprovacao" | "pergunta";
  canalId: string;
  externo: string;
  tipoContato: "pessoa" | "grupo";
  mensagemId: string;
  opcoes?: Array<{ id: string; rotulo: string }>;
  expiraEmMs: number;
  resolvida: boolean;
}

export interface DestinoInteracao {
  canalId: string;
  externo: string;
  tipoContato: "pessoa" | "grupo";
}

export interface ContextoInteracoes {
  repo: RepoCanais;
  ponte: PonteDosBots;
  segredosAtivos: () => string[];
  agora: () => number;
  /** Chamado antes de entregar resposta de pergunta, para a próxima rodada voltar ao mesmo contato. */
  aoResponderPergunta?: (destino: DestinoInteracao) => void;
}

/**
 * Controla pedidos de licença e perguntas enviadas pelos bots para fora do app.
 * Garante resposta única, expiração em 30 minutos e bloqueia aprovação em grupo ou por terceiros.
 */
export class GerenciadorInteracoesCanais {
  private readonly abertas = new Map<string, InteracaoPendente>();
  private readonly porMensagem = new Map<string, string>();

  constructor(private readonly ctx: ContextoInteracoes) {}

  limpar(): void {
    this.abertas.clear();
    this.porMensagem.clear();
  }

  /** Vencida há mais de um prazo sai da memória; antes disso ainda responde "venceu" ou "já foi respondido". */
  private esquecerAntigas(): void {
    for (const [token, inter] of this.abertas) {
      if (this.ctx.agora() <= inter.expiraEmMs + PRAZO_INTERACAO_MS) continue;
      this.abertas.delete(token);
      if (this.porMensagem.get(inter.mensagemId) === token) this.porMensagem.delete(inter.mensagemId);
    }
  }

  private podeAprovar(canalId: string, externo: string): boolean {
    const contato = this.ctx.repo.buscarContatoPorExterno(canalId, externo, this.ctx.agora());
    return contato?.estado === "permitido" && contato.tipo === "pessoa" && contato.podeAprovar;
  }

  marcarResolvidaPorMensagem(mensagemId: string): void {
    const token = this.porMensagem.get(mensagemId);
    if (!token) return;
    const inter = this.abertas.get(token);
    if (inter) inter.resolvida = true;
  }

  async enviarAprovacao(msg: Mensagem, destino: DestinoInteracao, transporte: Transporte): Promise<void> {
    const aprov = msg.aprovacao;
    if (!aprov) return;

    // Regra dura: pedido de licença nunca pode ser respondido em grupo nem pedir senha pelo canal.
    if (destino.tipoContato === "grupo") {
      await transporte
        .enviar(destino.externo, {
          texto: `Preciso de licença para continuar (${aprov.titulo}). Por segurança, responda pelo aplicativo Timobot.`,
        })
        .catch(() => {});
      return;
    }

    if (aprov.login) {
      await transporte
        .enviar(destino.externo, {
          texto: `Preciso entrar em ${aprov.login.site}. Por segurança, digite usuário e senha direto no aplicativo Timobot.`,
        })
        .catch(() => {});
      return;
    }

    this.esquecerAntigas();
    // Quem conversa de fora não libera o que o próprio bot pede, a não ser que o admin tenha marcado.
    if (!this.podeAprovar(destino.canalId, destino.externo)) {
      await transporte
        .enviar(destino.externo, {
          texto: `Preciso de licença para continuar (${sanitizarSegredos(aprov.titulo, this.ctx.segredosAtivos())}). ${QUEM_RESPONDE}`,
        })
        .catch(() => {});
      return;
    }

    const limpar = (texto: string) => sanitizarSegredos(texto, this.ctx.segredosAtivos());
    const { comando } = (aprov.entrada ?? {}) as { comando?: unknown };
    const detalhe = limpar([aprov.detalhe, typeof comando === "string" ? comando : ""].filter(Boolean).join("\n\n"));
    const soNoApp = aprov.ferramenta.startsWith(LICENCA_DE_SEGREDO)
      ? "Segredo do cofre só é liberado pelo aplicativo Timobot."
      : detalhe.length > LIMITE_DO_PEDIDO && "O pedido é longo para conferir por aqui. Leia e responda pelo aplicativo Timobot.";
    if (soNoApp) {
      await transporte
        .enviar(destino.externo, { texto: `Preciso de licença para continuar (${limpar(aprov.titulo)}). ${soNoApp}` })
        .catch(() => {});
      return;
    }

    const token = crypto.randomBytes(6).toString("hex");
    this.abertas.set(token, {
      token,
      tipo: "aprovacao",
      canalId: destino.canalId,
      externo: destino.externo,
      tipoContato: destino.tipoContato,
      mensagemId: msg.id,
      expiraEmMs: this.ctx.agora() + PRAZO_INTERACAO_MS,
      resolvida: false,
    });
    this.porMensagem.set(msg.id, token);

    await transporte
      .enviar(destino.externo, {
        aprovacao: { token, titulo: limpar(aprov.titulo), detalhe },
      })
      .catch(() => {});
  }

  async enviarPergunta(msg: Mensagem, destino: DestinoInteracao, transporte: Transporte): Promise<void> {
    const perg = msg.pergunta;
    if (!perg) return;

    this.esquecerAntigas();
    const token = crypto.randomBytes(6).toString("hex");
    const opcoes = perg.opcoes.map((o) => ({ id: o.id, rotulo: o.rotulo }));
    this.abertas.set(token, {
      token,
      tipo: "pergunta",
      canalId: destino.canalId,
      externo: destino.externo,
      tipoContato: destino.tipoContato,
      mensagemId: msg.id,
      opcoes,
      expiraEmMs: this.ctx.agora() + PRAZO_INTERACAO_MS,
      resolvida: false,
    });
    this.porMensagem.set(msg.id, token);

    const texto = perg.detalhe ? `**${perg.titulo}**\n${perg.detalhe}` : `**${perg.titulo}**`;
    await transporte
      .enviar(destino.externo, {
        texto: sanitizarSegredos(texto, this.ctx.segredosAtivos()),
        opcoes,
        perguntaToken: token,
      })
      .catch(() => {});
  }

  /** O cartão pode ter vencido, ou sido respondido no app, com o botão ainda no celular: aí volta o motivo. */
  private async responderLicenca(mensagemId: string, permitir: boolean): Promise<string | null> {
    try {
      await this.ctx.ponte.responder({ mensagemId, permitir });
      return null;
    } catch (erro) {
      return erro instanceof Error ? erro.message : "Este pedido não vale mais.";
    }
  }

  async tratarCallback(registro: RegistroCanal, msg: MensagemRecebida): Promise<void> {
    const cb = msg.callback;
    if (!cb) return;

    const [prefixo, token, escolha] = cb.dados.split(":");
    const inter = token ? this.abertas.get(token) : undefined;

    if (!inter || inter.canalId !== registro.id) {
      await cb.responder("Este pedido não está mais disponível.");
      return;
    }

    const contato = this.ctx.repo.buscarContatoPorExterno(registro.id, msg.externo, this.ctx.agora());
    if (!contato || contato.estado !== "permitido") {
      await cb.responder("Você não tem permissão neste canal.");
      return;
    }

    if (inter.externo !== msg.externo) {
      await cb.responder("Só quem iniciou o pedido pode responder.");
      return;
    }

    if (inter.tipo === "aprovacao") {
      // Pedido de licença só vale em conversa direta, nunca em grupo, e só para a própria pessoa.
      if (msg.tipoContato !== "pessoa" || contato.tipo !== "pessoa" || cb.usuarioExterno !== inter.externo) {
        await cb.responder("Pedidos de licença só podem ser respondidos por você em conversa direta.");
        return;
      }
      // De novo na hora de responder: o admin pode ter tirado a marca depois do envio.
      if (!contato.podeAprovar) {
        await cb.responder(QUEM_RESPONDE);
        return;
      }
    }

    if (inter.resolvida) {
      await cb.responder("Este pedido já foi respondido.");
      return;
    }

    if (this.ctx.agora() > inter.expiraEmMs) {
      inter.resolvida = true;
      await cb.responder("Este pedido venceu.");
      return;
    }

    if (prefixo === "ap" && inter.tipo === "aprovacao") {
      const permitir = escolha === "1";
      inter.resolvida = true;
      const recusa = await this.responderLicenca(inter.mensagemId, permitir);
      await cb.responder(recusa ?? (permitir ? "Permitido." : "Negado."));
      return;
    }

    if (prefixo === "pg" && inter.tipo === "pergunta" && inter.opcoes) {
      const idx = Number.parseInt(escolha ?? "", 10);
      const opcao = Number.isInteger(idx) ? inter.opcoes[idx] : undefined;
      if (!opcao) {
        await cb.responder("Opção inválida.");
        return;
      }
      inter.resolvida = true;
      this.ctx.aoResponderPergunta?.({
        canalId: inter.canalId,
        externo: inter.externo,
        tipoContato: inter.tipoContato,
      });
      await this.ctx.ponte.responder({ mensagemId: inter.mensagemId, opcoes: [opcao.id], confiavel: this.podeAprovar(inter.canalId, inter.externo) });
      await cb.responder(`Escolhido: ${opcao.rotulo}`);
      return;
    }

    await cb.responder("Ação não reconhecida.");
  }

  async tentarResponderPorNumero(
    registro: RegistroCanal,
    contato: ContatoDoCanal & { externo: string },
    msg: MensagemRecebida,
    transporte: Transporte,
  ): Promise<boolean> {
    const limpo = msg.texto.trim();
    if (!/^\d{1,2}$/.test(limpo)) return false;
    const numero = Number.parseInt(limpo, 10);
    if (!Number.isInteger(numero) || numero < 1) return false;

    const agoraMs = this.ctx.agora();
    const abertas = [...this.abertas.values()].filter(
      (i) => i.canalId === registro.id && i.externo === msg.externo && !i.resolvida && agoraMs <= i.expiraEmMs,
    );
    const inter = abertas[abertas.length - 1];
    if (!inter) return false;

    if (inter.tipo === "aprovacao") {
      if (contato.tipo !== "pessoa" || (numero !== 1 && numero !== 2)) return false;
      if (!contato.podeAprovar) {
        await msg.marcarLida?.();
        await transporte.enviar(msg.externo, { texto: QUEM_RESPONDE }).catch(() => {});
        return true;
      }
      inter.resolvida = true;
      await msg.marcarLida?.();
      const permitir = numero === 1;
      const recusa = await this.responderLicenca(inter.mensagemId, permitir);
      await transporte
        .enviar(msg.externo, { texto: recusa ?? (permitir ? "Combinado, permitido." : "Combinado, negado.") })
        .catch(() => {});
      return true;
    }

    if (inter.tipo === "pergunta" && inter.opcoes) {
      const opcao = inter.opcoes[numero - 1];
      if (!opcao) return false;
      inter.resolvida = true;
      await msg.marcarLida?.();
      this.ctx.aoResponderPergunta?.({
        canalId: inter.canalId,
        externo: inter.externo,
        tipoContato: inter.tipoContato,
      });
      await this.ctx.ponte.responder({ mensagemId: inter.mensagemId, opcoes: [opcao.id], confiavel: this.podeAprovar(inter.canalId, inter.externo) });
      await transporte
        .enviar(msg.externo, { texto: `Anotado: ${opcao.rotulo}.` })
        .catch(() => {});
      return true;
    }

    return false;
  }
}
