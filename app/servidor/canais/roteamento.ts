import { CONTATO_DA_RODADA } from "../cerebro/rodadas.ts";
import type { Canal } from "../../compartilhado/canais.ts";
import type { Anexo, EventoServidor, Mensagem } from "../../compartilhado/tipos.ts";
import { paraContatoPublico, type RegistroCanal, type RepoCanais } from "../dados/canais.ts";
import { sanitizarSegredos } from "./cifra.ts";
import { GerenciadorInteracoesCanais } from "./interacoes.ts";
import {
  formatarTextoExterno,
  gerarCodigoPareamento,
  limparNomeContato,
  MAX_PEDIDOS_ABERTOS,
  mensagemDePareamento,
  textoChamaBot,
} from "./pareamento.ts";
import type { AnexoCanal, MensagemRecebida, PonteDosBots, Transporte } from "./tipos.ts";

/** Intervalo mínimo entre edições de streaming no Telegram (1 edição por segundo). */
export const INTERVALO_EDICAO_TELEGRAM_MS = 1000;
/** O aviso "digitando..." expira em ~5 s no Telegram; renova a cada 4 s enquanto o bot pensa. */
const INTERVALO_DIGITANDO_MS = 4000;

/** `bytes` nulo quando o item não é um arquivo que se manda (uma página). */
export interface ItemParaEnviar {
  nome: string;
  mime: string;
  bytes: Buffer | null;
}

interface RotaAtiva {
  canalId: string;
  tipoCanal: Canal["tipo"];
  botId: string;
  externo: string;
  tipoContato: "pessoa" | "grupo";
  mensagemIdOrigem: string;
  timerDigitando?: ReturnType<typeof setInterval>;
}

interface StreamingMensagem {
  rota: RotaAtiva;
  texto: string;
  /** ids no canal, um por pedaço do texto */
  externas: string[];
  anexos?: Anexo[];
  ultimoEnvioMs: number;
  timer?: ReturnType<typeof setTimeout>;
  enviando: boolean;
  pendente: boolean;
  finalizada: boolean;
}

export interface ContextoRoteamento {
  repo: RepoCanais;
  ponte: PonteDosBots;
  buscarBot: (botId: string) => { id: string; nome: string } | null;
  obterCanalPublico: (canalId: string) => Canal | null;
  obterTransporte: (canalId: string) => Transporte | null;
  lerAnexo?: (anexo: Anexo) => Promise<Buffer | null>;
  lerItem?: (itemId: string) => Promise<ItemParaEnviar | null>;
  segredosAtivos: () => string[];
  emitirMudancaCanais: () => void;
  agora: () => number;
}

/**
 * Controla o vai-e-vem entre mensagens externas (Telegram/WhatsApp) e a conversa do bot:
 * pareamento por código, regras de grupo, resposta exclusiva para quem escreveu e streaming.
 */
export class RoteadorDeCanais {
  private readonly filaPorBot = new Map<string, RotaAtiva[]>();
  private readonly emVooPorBot = new Map<string, RotaAtiva>();
  private readonly rotasPorRodada = new Map<string, RotaAtiva>();
  private readonly streams = new Map<string, StreamingMensagem>();
  private readonly ultimoLembretePedido = new Map<string, number>();
  private readonly interacoes: GerenciadorInteracoesCanais;

  constructor(private readonly ctx: ContextoRoteamento) {
    this.interacoes = new GerenciadorInteracoesCanais({
      repo: ctx.repo,
      ponte: ctx.ponte,
      segredosAtivos: ctx.segredosAtivos,
      agora: ctx.agora,
      aoResponderPergunta: (destino) => {
        const reg = this.ctx.repo.buscar(destino.canalId);
        if (!reg) return;
        const rota: RotaAtiva = {
          canalId: reg.id,
          tipoCanal: reg.tipo,
          botId: reg.botId,
          externo: destino.externo,
          tipoContato: destino.tipoContato,
          mensagemIdOrigem: "",
        };
        const fila = this.filaPorBot.get(reg.botId) ?? [];
        fila.push(rota);
        this.filaPorBot.set(reg.botId, fila);
      },
    });
  }

  limpar(): void {
    for (const st of this.streams.values()) {
      if (st.timer) clearTimeout(st.timer);
    }
    for (const rota of this.rotasPorRodada.values()) {
      if (rota.timerDigitando) clearInterval(rota.timerDigitando);
    }
    this.streams.clear();
    this.filaPorBot.clear();
    this.emVooPorBot.clear();
    this.rotasPorRodada.clear();
    this.interacoes.limpar();
  }

  async aoReceberDoTransporte(registro: RegistroCanal, msg: MensagemRecebida): Promise<void> {
    const transporte = this.ctx.obterTransporte(registro.id);
    if (!transporte) return;

    if (msg.callback) {
      await this.interacoes.tratarCallback(registro, msg);
      return;
    }

    const agoraMs = this.ctx.agora();
    const bot = this.ctx.buscarBot(registro.botId);
    const nomeBot = bot?.nome ?? registro.nome;
    const contato = this.ctx.repo.buscarContatoPorExterno(registro.id, msg.externo, agoraMs);

    if (contato?.estado === "bloqueado") return;

    const foiChamadoNoGrupo =
      msg.tipoContato === "grupo" &&
      (msg.mencionouBot || msg.respondeuBot || msg.comando === "start" || textoChamaBot(msg.texto, nomeBot));
    if (msg.tipoContato === "grupo" && !foiChamadoNoGrupo) return;

    if (!contato) {
      const contagens = this.ctx.repo.contarPorEstado(registro.id, agoraMs);
      if (contagens.pedindo >= MAX_PEDIDOS_ABERTOS) return;

      const codigo = gerarCodigoPareamento();
      this.ctx.repo.registrarPedido({
        canalId: registro.id,
        externo: msg.externo,
        nome: msg.nomeContato,
        tipo: msg.tipoContato,
        codigo,
        agora: new Date(agoraMs).toISOString(),
      });
      this.ctx.emitirMudancaCanais();
      await transporte.enviar(msg.externo, { texto: mensagemDePareamento(nomeBot, codigo) }).catch(() => {});
      return;
    }

    if (contato.estado === "pedindo") {
      this.ctx.repo.tocarContato(contato.id, msg.nomeContato, new Date(agoraMs).toISOString());
      const chaveLembrete = `${registro.id}:${contato.externo}`;
      const ultimo = this.ultimoLembretePedido.get(chaveLembrete) ?? 0;
      if (msg.comando === "start" && contato.codigo && agoraMs - ultimo >= 10 * 60 * 1000) {
        this.ultimoLembretePedido.set(chaveLembrete, agoraMs);
        await transporte.enviar(msg.externo, { texto: mensagemDePareamento(nomeBot, contato.codigo) }).catch(() => {});
      }
      return;
    }

    this.ctx.repo.tocarContato(contato.id, msg.nomeContato, new Date(agoraMs).toISOString());

    if (msg.comando === "parar") {
      await msg.marcarLida?.();
      this.ctx.ponte.parar(registro.botId);
      await transporte.enviar(msg.externo, { texto: "Parei o que estava fazendo." }).catch(() => {});
      return;
    }

    if (msg.comando === "ajuda") {
      await msg.marcarLida?.();
      await transporte
        .enviar(msg.externo, {
          texto: `Você está falando com **${nomeBot}**.\n\n- Mande texto, foto, documento ou áudio (até 20 MB).\n- Use /parar para interromper uma resposta.\n- Em grupos, chame pelo nome, por @ ou respondendo uma mensagem minha.`,
        })
        .catch(() => {});
      return;
    }

    if (msg.comando === "start" && !msg.texto) {
      await msg.marcarLida?.();
      await transporte
        .enviar(msg.externo, { texto: `Oi! Sou **${nomeBot}**. Pode mandar sua mensagem por aqui.` })
        .catch(() => {});
      return;
    }

    if (msg.texto && msg.anexos.length === 0 && !msg.baixarAnexos) {
      const respondeu = await this.interacoes.tentarResponderPorNumero(registro, contato, msg, transporte);
      if (respondeu) return;
    }

    // Marca como lida apenas agora que o bot realmente vai responder.
    await msg.marcarLida?.();
    await transporte.digitando(msg.externo).catch(() => {});

    if (msg.baixarAnexos) {
      try {
        msg.anexos = await msg.baixarAnexos();
      } catch (erro) {
        await transporte.enviar(msg.externo, { texto: this.avisoSeguro(erro, "Não consegui baixar esse arquivo.") }).catch(() => {});
        return;
      }
    }

    const canalPublico = this.ctx.obterCanalPublico(registro.id);
    if (!canalPublico) return;
    const contatoPublico = paraContatoPublico(contato);
    const textoMarcado = formatarTextoExterno(canalPublico, contatoPublico, msg);

    const rotaProvisoria: RotaAtiva = {
      canalId: registro.id,
      tipoCanal: registro.tipo,
      botId: registro.botId,
      externo: msg.externo,
      tipoContato: contato.tipo,
      mensagemIdOrigem: "",
    };
    this.emVooPorBot.set(registro.botId, rotaProvisoria);

    try {
      const { mensagemId } = await this.ctx.ponte.receber({
        canal: canalPublico,
        contato: contatoPublico,
        texto: textoMarcado,
        textoDaPessoa: msg.texto.trim(),
        ...(contato.tipo === "grupo" && msg.remetenteNome ? { remetente: limparNomeContato(msg.remetenteNome) } : {}),
        anexos: msg.anexos,
      });
      rotaProvisoria.mensagemIdOrigem = mensagemId;
      if (this.emVooPorBot.get(registro.botId) === rotaProvisoria) {
        this.emVooPorBot.delete(registro.botId);
        const fila = this.filaPorBot.get(registro.botId) ?? [];
        fila.push(rotaProvisoria);
        this.filaPorBot.set(registro.botId, fila);
      }
    } catch (erro) {
      this.emVooPorBot.delete(registro.botId);
      const aviso = this.avisoSeguro(erro, "Não consegui entregar sua mensagem agora.");
      await transporte.enviar(msg.externo, { texto: aviso }).catch(() => {});
    }
  }

  private avisoSeguro(erro: unknown, padrao: string): string {
    return sanitizarSegredos(erro instanceof Error ? erro.message : padrao, this.ctx.segredosAtivos());
  }

  aoEventoDoEspaco(evento: EventoServidor): void {
    switch (evento.tipo) {
      case "mensagem":
        this.tratarEventoMensagem(evento.mensagem);
        break;
      case "mensagem.texto":
        this.tratarAcrescimoTexto(evento.id, evento.acrescimo);
        break;
      case "rodada":
        this.tratarEventoRodada(evento.rodada);
        break;
    }
  }

  private tratarEventoRodada(rodada: {
    id: string; botId: string; conversaId?: string; origem: string; estado: string; [CONTATO_DA_RODADA]?: string;
  }): void {
    if (rodada.conversaId?.startsWith("c_")) return;
    const contatoId = rodada[CONTATO_DA_RODADA];
    if (contatoId && rodada.estado === "fila") {
      const contato = this.ctx.repo.buscarContato(contatoId);
      const canal = contato && this.ctx.repo.buscar(contato.canalId);
      this.emVooPorBot.delete(rodada.botId);
      if (contato?.estado === "permitido" && canal?.ativo && canal.botId === rodada.botId) {
        const rota: RotaAtiva = {
          canalId: canal.id, tipoCanal: canal.tipo, botId: canal.botId,
          externo: contato.externo, tipoContato: contato.tipo, mensagemIdOrigem: "",
        };
        this.iniciarPulsoDigitando(rota);
        this.rotasPorRodada.set(rodada.id, rota);
      }
      return;
    }
    if (rodada.estado === "fila" || rodada.estado === "rodando") {
      if (!this.rotasPorRodada.has(rodada.id) && rodada.origem === "conversa") {
        const emVoo = this.emVooPorBot.get(rodada.botId);
        const vinculada = emVoo ?? this.filaPorBot.get(rodada.botId)?.shift();
        if (emVoo) this.emVooPorBot.delete(rodada.botId);
        if (vinculada) {
          this.iniciarPulsoDigitando(vinculada);
          this.rotasPorRodada.set(rodada.id, vinculada);
        }
      }
      return;
    }

    if (rodada.estado === "concluida" || rodada.estado === "interrompida" || rodada.estado === "erro") {
      const rota = this.rotasPorRodada.get(rodada.id);
      if (rota?.timerDigitando) {
        clearInterval(rota.timerDigitando);
        rota.timerDigitando = undefined;
      }
      for (const [msgId, st] of this.streams) {
        if (rota && st.rota === rota && !st.finalizada) {
          st.finalizada = true;
          void this.descarregarStream(msgId);
        }
      }
      this.rotasPorRodada.delete(rodada.id);
    }
  }

  private iniciarPulsoDigitando(rota: RotaAtiva): void {
    if (rota.timerDigitando) return;
    rota.timerDigitando = setInterval(() => {
      const transporte = this.ctx.obterTransporte(rota.canalId);
      if (!transporte) {
        if (rota.timerDigitando) clearInterval(rota.timerDigitando);
        rota.timerDigitando = undefined;
        return;
      }
      void transporte.digitando(rota.externo).catch(() => {});
    }, INTERVALO_DIGITANDO_MS);
    rota.timerDigitando.unref?.();
  }

  private tratarEventoMensagem(msg: Mensagem): void {
    if (msg.autor === "voce") {
      // A entrada real é vinculada pelo contato da rodada. Um recado lido não cria outra rodada.
      if (msg.canal) this.emVooPorBot.delete(msg.conversaId);
      if (!msg.canal && !msg.conversaId.startsWith("g_")) {
        this.filaPorBot.delete(msg.conversaId);
      }
      return;
    }

    if (
      (msg.tipo === "aprovacao" && msg.aprovacao && msg.aprovacao.decisao !== "pendente") ||
      (msg.tipo === "pergunta" && msg.pergunta && msg.pergunta.respostas !== null)
    ) {
      this.interacoes.marcarResolvidaPorMensagem(msg.id);
      return;
    }

    const rota = msg.rodadaId ? this.rotasPorRodada.get(msg.rodadaId) : undefined;
    if (!rota) return;

    const transporte = this.ctx.obterTransporte(rota.canalId);
    if (!transporte) return;

    if (msg.tipo === "texto") {
      this.tratarTextoDoBot(msg, rota);
    } else if (msg.tipo === "item" && msg.itemId) {
      void this.enviarItem(rota, msg.itemId);
    } else if (msg.tipo === "aprovacao" && msg.aprovacao?.decisao === "pendente") {
      void this.interacoes.enviarAprovacao(msg, rota, transporte);
    } else if (msg.tipo === "pergunta" && msg.pergunta && msg.pergunta.respostas === null) {
      void this.interacoes.enviarPergunta(msg, rota, transporte);
    } else if (msg.tipo === "erro" && msg.texto) {
      const limpo = sanitizarSegredos(msg.texto, this.ctx.segredosAtivos());
      void transporte.enviar(rota.externo, { texto: limpo }).catch(() => {});
    }
  }

  private tratarTextoDoBot(msg: Mensagem, rota: RotaAtiva): void {
    const existente = this.streams.get(msg.id);
    if (msg.parcial) {
      const st: StreamingMensagem = existente ?? {
        rota,
        texto: msg.texto,
        externas: [],
        ultimoEnvioMs: 0,
        enviando: false,
        pendente: false,
        finalizada: false,
      };
      st.texto = msg.texto;
      this.streams.set(msg.id, st);
      if (rota.tipoCanal === "telegram" && st.texto.trim()) {
        this.agendarEdicaoStream(msg.id, st);
      }
      return;
    }

    if (existente) {
      existente.texto = msg.texto || existente.texto;
      existente.finalizada = true;
      existente.anexos = msg.anexos;
      if (existente.timer) {
        clearTimeout(existente.timer);
        existente.timer = undefined;
      }
      void this.descarregarStream(msg.id);
    } else if (msg.texto.trim() || msg.anexos.length > 0) {
      void this.enviarFinalComAnexos(rota, msg.texto, msg.anexos);
    }
  }

  private tratarAcrescimoTexto(mensagemId: string, acrescimo: string): void {
    const st = this.streams.get(mensagemId);
    if (!st || st.finalizada) return;
    st.texto += acrescimo;
    if (st.rota.tipoCanal === "telegram" && st.texto.trim()) {
      this.agendarEdicaoStream(mensagemId, st);
    }
  }

  private agendarEdicaoStream(mensagemId: string, st: StreamingMensagem): void {
    if (st.timer) return;
    const decorrido = this.ctx.agora() - st.ultimoEnvioMs;
    const espera = st.ultimoEnvioMs === 0 ? 0 : Math.max(0, INTERVALO_EDICAO_TELEGRAM_MS - decorrido);

    st.timer = setTimeout(() => {
      st.timer = undefined;
      void this.descarregarStream(mensagemId);
    }, espera);
  }

  private async descarregarStream(mensagemId: string): Promise<void> {
    const st = this.streams.get(mensagemId);
    if (!st) return;

    if (st.enviando) {
      st.pendente = true;
      return;
    }

    const final = st.finalizada;
    const anexos = st.anexos;
    const transporte = this.ctx.obterTransporte(st.rota.canalId);
    if (!transporte) {
      if (final) this.streams.delete(mensagemId);
      return;
    }

    const textoSeguro = sanitizarSegredos(st.texto, this.ctx.segredosAtivos());
    if (!textoSeguro.trim() && (!final || !anexos?.length)) {
      if (final) this.streams.delete(mensagemId);
      return;
    }

    st.enviando = true;
    st.pendente = false;

    try {
      if (st.rota.tipoCanal === "telegram") {
        if (textoSeguro.trim()) {
          await transporte.enviar(st.rota.externo, { texto: textoSeguro, mensagensExternas: st.externas });
        }
        st.ultimoEnvioMs = this.ctx.agora();

        if (final && anexos && anexos.length > 0) {
          const carregados = await this.carregarAnexos(anexos);
          if (carregados.length > 0) await transporte.enviar(st.rota.externo, { anexos: carregados });
        }
      } else if (final) {
        await this.enviarFinalComAnexos(st.rota, textoSeguro, anexos ?? []);
      }
    } catch {
      // Falha momentânea de envio não derruba o espaço.
    } finally {
      st.enviando = false;
      if (final) this.streams.delete(mensagemId);
      else if (st.pendente || st.finalizada) this.agendarEdicaoStream(mensagemId, st);
    }
  }

  private async enviarFinalComAnexos(rota: RotaAtiva, texto: string, anexos: Anexo[]): Promise<void> {
    const transporte = this.ctx.obterTransporte(rota.canalId);
    if (!transporte) return;
    const textoSeguro = sanitizarSegredos(texto, this.ctx.segredosAtivos());
    const carregados = anexos.length > 0 ? await this.carregarAnexos(anexos) : [];
    if (!textoSeguro.trim() && carregados.length === 0) return;
    await transporte
      .enviar(rota.externo, {
        ...(textoSeguro.trim() ? { texto: textoSeguro } : {}),
        ...(carregados.length > 0 ? { anexos: carregados } : {}),
      })
      .catch(() => {});
  }

  /** Arquivo que o bot fez vai junto; página só abre no app, então vai o aviso dela. */
  private async enviarItem(rota: RotaAtiva, itemId: string): Promise<void> {
    const transporte = this.ctx.obterTransporte(rota.canalId);
    const item = transporte ? await this.ctx.lerItem?.(itemId).catch(() => null) : null;
    if (!transporte || !item) return;
    const conteudo = item.bytes
      ? { anexos: [{ nome: item.nome, mime: item.mime, bytes: item.bytes }] }
      : { texto: `Montei **${item.nome}**. Abra no Timobot para ver.` };
    await transporte.enviar(rota.externo, conteudo).catch(() => {});
  }

  private async carregarAnexos(anexos: Anexo[]): Promise<AnexoCanal[]> {
    if (!this.ctx.lerAnexo) return [];
    const lista: AnexoCanal[] = [];
    for (const a of anexos) {
      const bytes = await this.ctx.lerAnexo(a).catch(() => null);
      if (bytes) lista.push({ nome: a.nome, mime: a.mime, bytes });
    }
    return lista;
  }
}
