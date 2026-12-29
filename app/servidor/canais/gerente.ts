import type { DatabaseSync } from "node:sqlite";
import path from "node:path";
import type { Canal, ContatoDoCanal, EstadoContatoCanal, TipoCanal } from "../../compartilhado/canais.ts";
import type { Anexo } from "../../compartilhado/tipos.ts";
import type { Barramento } from "../barramento.ts";
import type { ConfigServidor } from "../config.ts";
import { paraContatoPublico, type RegistroCanal, RepoCanais } from "../dados/canais.ts";
import { carregarOuCriarChave } from "../cofre.ts";
import { sanitizarSegredos } from "./cifra.ts";
import { type ItemParaEnviar, RoteadorDeCanais } from "./roteamento.ts";
import { ApiTelegram, type OpcoesApiTelegram } from "./telegram/api.ts";
import { TransporteTelegram } from "./telegram/transporte.ts";
import type { MudancaEstadoTransporte, PonteDosBots, Transporte } from "./tipos.ts";
import { limparPastaSessao } from "./whatsapp/sessao.ts";
import { TransporteWhatsApp } from "./whatsapp/transporte.ts";

interface EstadoVivo {
  estado: Canal["estado"];
  aviso: string | null;
  endereco: string | null;
  codigoQr: string | null;
  qrExpiraEm: string | null;
  tentativas: number;
  timerReconexao?: ReturnType<typeof setTimeout>;
}

export interface OpcoesGerenteCanais {
  db: DatabaseSync;
  config: ConfigServidor;
  ponte: PonteDosBots;
  barramento: Barramento;
  buscarBot: (botId: string) => { id: string; nome: string } | null;
  lerAnexo?: (anexo: Anexo) => Promise<Buffer | null>;
  lerItem?: (itemId: string) => Promise<ItemParaEnviar | null>;
  /** Sobrescreve opções da Bot API do Telegram (usado em testes com servidor local). */
  opcoesTelegram?: OpcoesApiTelegram;
  /** Fábrica alternativa de transporte (usado em testes com transporte falso). */
  criarTransporte?: (canal: RegistroCanal, segredo: string | null) => Transporte;
  /** Relógio injetável para testes determinísticos de expiração. */
  agora?: () => number;
  /** Espera de reconexão em ms; padrão exponencial (2s, 4s, 8s... até 60s). */
  esperaReconexaoMs?: (tentativa: number) => number;
}

export class GerenteDeCanais {
  readonly repo: RepoCanais;
  private readonly chave: Buffer;
  private readonly transportes = new Map<string, Transporte>();
  private readonly vivos = new Map<string, EstadoVivo>();
  private readonly roteador: RoteadorDeCanais;
  private readonly opcoesTelegram: OpcoesApiTelegram | undefined;
  private readonly agora: () => number;
  private readonly esperaReconexaoMs: (tentativa: number) => number;

  private pararOuvirEspaco: (() => void) | null = null;
  private fechado = false;

  constructor(private readonly opcoes: OpcoesGerenteCanais) {
    this.chave = carregarOuCriarChave(opcoes.config.caminhoChaveCofre, opcoes.db);
    this.repo = new RepoCanais(opcoes.db, this.chave);
    this.agora = opcoes.agora ?? (() => Date.now());
    // Quem hospeda pode usar um servidor próprio da Bot API (o Telegram oferece um).
    const proprio = process.env.TIMOBOT_TELEGRAM_API?.trim();
    this.opcoesTelegram = opcoes.opcoesTelegram ?? (proprio ? { baseUrl: proprio } : undefined);
    this.esperaReconexaoMs =
      opcoes.esperaReconexaoMs ?? ((tentativa) => Math.min(2000 * 2 ** Math.max(0, tentativa - 1), 60_000));

    this.roteador = new RoteadorDeCanais({
      repo: this.repo,
      ponte: opcoes.ponte,
      buscarBot: opcoes.buscarBot,
      obterCanalPublico: (id) => this.buscar(id),
      obterTransporte: (id) => this.transportes.get(id) ?? null,
      lerAnexo: opcoes.lerAnexo,
      lerItem: opcoes.lerItem,
      segredosAtivos: () => this.coletarSegredos(),
      emitirMudancaCanais: () => this.emitir(),
      agora: this.agora,
    });
  }

  /** Liga o acompanhamento do espaço e inicia todos os canais marcados como ativos. */
  iniciar(): void {
    this.fechado = false;
    if (!this.pararOuvirEspaco) {
      this.pararOuvirEspaco = this.opcoes.ponte.ouvir((evento) => {
        this.roteador.aoEventoDoEspaco(evento);
      });
    }
    this.repo.limparPedidosExpirados(undefined, this.agora());
    for (const registro of this.repo.listar()) {
      if (registro.ativo) {
        void this.ligarCanal(registro.id);
      } else {
        this.vivos.set(registro.id, this.estadoDesligado(registro));
      }
    }
  }

  async fechar(): Promise<void> {
    this.fechado = true;
    this.pararOuvirEspaco?.();
    this.pararOuvirEspaco = null;
    this.roteador.limpar();

    for (const vivo of this.vivos.values()) {
      if (vivo.timerReconexao) clearTimeout(vivo.timerReconexao);
      vivo.timerReconexao = undefined;
    }

    const desligamentos = [...this.transportes.values()].map((t) => t.desligar().catch(() => {}));
    this.transportes.clear();
    await Promise.all(desligamentos);
  }

  listar(): Canal[] {
    const agoraMs = this.agora();
    return this.repo.listar().map((r) => this.montarPublico(r, agoraMs));
  }

  buscar(id: string): Canal | null {
    const r = this.repo.buscar(id);
    return r ? this.montarPublico(r, this.agora()) : null;
  }

  async criar(dados: {
    tipo: TipoCanal;
    botId: string;
    nome?: string;
    codigo?: string;
  }): Promise<Canal> {
    if (dados.tipo !== "telegram" && dados.tipo !== "whatsapp") {
      throw new Error("Tipo de canal inválido. Escolha Telegram ou WhatsApp.");
    }
    const bot = this.opcoes.buscarBot(dados.botId);
    if (!bot) {
      throw new Error("Escolha um bot que exista neste espaço.");
    }

    let endereco: string | null = null;
    let nome = dados.nome?.trim() || "";
    let segredo: string | null = null;

    if (dados.tipo === "telegram") {
      const token = dados.codigo?.trim() ?? "";
      if (!token) {
        throw new Error("Cole o código do bot que o BotFather gerou.");
      }
      const api = new ApiTelegram(token, this.opcoesTelegram);
      const info = await api.getMe();
      endereco = info.username ? `@${info.username}` : info.first_name || "Telegram";
      if (!nome) nome = info.first_name || `Telegram (${bot.nome})`;
      segredo = token;
    } else {
      if (!nome) nome = `WhatsApp (${bot.nome})`;
    }

    const registro = this.repo.criar({
      tipo: dados.tipo,
      nome,
      botId: dados.botId,
      ativo: true,
      endereco,
      segredo,
    });

    this.vivos.set(registro.id, {
      estado: "ligando",
      aviso: null,
      endereco: registro.endereco,
      codigoQr: null,
      qrExpiraEm: null,
      tentativas: 0,
    });
    this.emitir();

    // Liga sem travar o retorno do POST no caso do WhatsApp (que entrega QR assíncrono).
    if (dados.tipo === "telegram") {
      await this.ligarCanal(registro.id);
    } else {
      void this.ligarCanal(registro.id);
    }

    return this.buscar(registro.id)!;
  }

  async atualizar(
    id: string,
    dados: { nome?: string; botId?: string; ativo?: boolean },
  ): Promise<Canal | null> {
    const atual = this.repo.buscar(id);
    if (!atual) return null;

    if (dados.botId !== undefined && !this.opcoes.buscarBot(dados.botId)) {
      throw new Error("Escolha um bot que exista neste espaço.");
    }

    const atualizado = this.repo.atualizar(id, {
      nome: dados.nome,
      botId: dados.botId,
      ativo: dados.ativo,
    });
    if (!atualizado) return null;

    if (dados.ativo === false && atual.ativo) {
      await this.desligarCanal(id, false);
    } else if (dados.ativo === true && (!atual.ativo || !this.transportes.has(id))) {
      void this.ligarCanal(id);
    } else {
      this.emitir();
    }

    return this.buscar(id);
  }

  async remover(id: string): Promise<boolean> {
    const atual = this.repo.buscar(id);
    if (!atual) return false;

    await this.desligarCanal(id, true);
    if (atual.tipo === "whatsapp") {
      limparPastaSessao(this.pastaSessaoWhatsApp(id));
    }
    this.vivos.delete(id);
    const removeu = this.repo.remover(id);
    if (removeu) this.emitir();
    return removeu;
  }

  listarContatos(canalId: string): ContatoDoCanal[] | null {
    if (!this.repo.buscar(canalId)) return null;
    return this.repo.listarContatos(canalId, this.agora()).map(paraContatoPublico);
  }

  atualizarContato(contatoId: string, estado: EstadoContatoCanal): ContatoDoCanal | null {
    if (estado !== "permitido" && estado !== "bloqueado") {
      throw new Error("Escolha se deseja permitir ou bloquear este contato.");
    }
    const antes = this.repo.buscarContato(contatoId);
    if (!antes) return null;

    const atualizado = this.repo.atualizarEstadoContato(contatoId, estado);
    if (!atualizado) return null;
    this.emitir();

    // Se acabou de permitir quem estava esperando, avisa do outro lado em segundo plano.
    if (antes.estado === "pedindo" && estado === "permitido") {
      const transporte = this.transportes.get(atualizado.canalId);
      if (transporte) {
        void transporte
          .enviar(atualizado.externo, { texto: "Seu acesso foi liberado. Pode mandar sua mensagem por aqui." })
          .catch(() => {});
      }
    }

    return paraContatoPublico(atualizado);
  }

  definirPodeAprovar(contatoId: string, pode: boolean): ContatoDoCanal | null {
    const contato = this.repo.buscarContato(contatoId);
    if (!contato) return null;
    if (pode && contato.tipo !== "pessoa") {
      throw new Error("Só uma pessoa pode aprovar pedidos, um grupo não.");
    }
    if (pode && contato.estado !== "permitido") {
      throw new Error("Permita este contato antes de deixar que ele aprove pedidos.");
    }
    const atualizado = this.repo.definirPodeAprovar(contatoId, pode)!;
    this.emitir();
    return paraContatoPublico(atualizado);
  }

  private async ligarCanal(canalId: string): Promise<void> {
    if (this.fechado) return;
    const registro = this.repo.buscar(canalId);
    if (!registro || !registro.ativo) return;

    await this.pararTransporteAtual(canalId, false);

    const vivo = this.obterOuCriarVivo(registro);
    if (vivo.timerReconexao) {
      clearTimeout(vivo.timerReconexao);
      vivo.timerReconexao = undefined;
    }
    vivo.estado = "ligando";
    vivo.aviso = null;
    this.emitir();

    // Nada daqui pode escapar: quem chama não espera, e uma rejeição solta derruba o processo inteiro.
    let segredo: string | null;
    try {
      segredo = this.repo.lerSegredoInterno(canalId);
    } catch {
      this.falhouAoLigar(canalId, "Não consegui ler o código deste canal. Apague o canal e crie de novo.", true);
      return;
    }
    let transporte: Transporte;
    try {
      transporte = this.instanciarTransporte(registro, segredo);
    } catch (erro) {
      this.falhouAoLigar(canalId, erro instanceof Error ? erro.message : "Não consegui ligar este canal.", true);
      return;
    }
    this.transportes.set(canalId, transporte);

    transporte.aoReceber = (msg) => {
      const regAtual = this.repo.buscar(canalId);
      if (!regAtual || !regAtual.ativo) return;
      return this.roteador.aoReceberDoTransporte(regAtual, msg);
    };

    transporte.aoMudarEstado = (mudanca) => {
      this.tratarMudancaEstado(canalId, transporte, mudanca);
    };

    try {
      await transporte.ligar();
    } catch (erro) {
      if (this.transportes.get(canalId) !== transporte) return;
      // Não chegou a iniciar, então não vai tentar de novo sozinho: sai, e a próxima tentativa cria outro.
      await this.pararTransporteAtual(canalId, false);
      const permanente =
        typeof erro === "object" && erro !== null && "permanente" in erro && Boolean((erro as { permanente?: unknown }).permanente);
      this.falhouAoLigar(canalId, erro instanceof Error ? erro.message : "Não consegui ligar este canal.", permanente);
    }
  }

  private falhouAoLigar(canalId: string, motivo: string, permanente: boolean): void {
    const registro = this.repo.buscar(canalId);
    if (this.fechado || !registro?.ativo || this.transportes.has(canalId)) return;
    const vivo = this.obterOuCriarVivo(registro);
    vivo.estado = "erro";
    vivo.aviso = sanitizarSegredos(motivo, this.coletarSegredos());
    if (!permanente) this.agendarReconexao(canalId, vivo);
    this.emitir();
  }

  private async desligarCanal(canalId: string, sairDaConta: boolean): Promise<void> {
    const vivo = this.vivos.get(canalId);
    if (vivo?.timerReconexao) {
      clearTimeout(vivo.timerReconexao);
      vivo.timerReconexao = undefined;
    }
    await this.pararTransporteAtual(canalId, sairDaConta);

    const registro = this.repo.buscar(canalId);
    if (registro) {
      this.vivos.set(canalId, this.estadoDesligado(registro));
    }
    this.emitir();
  }

  private async pararTransporteAtual(canalId: string, sairDaConta: boolean): Promise<void> {
    const anterior = this.transportes.get(canalId);
    if (!anterior) return;
    this.transportes.delete(canalId);
    anterior.aoReceber = null;
    anterior.aoMudarEstado = null;
    await anterior.desligar({ sairDaConta }).catch(() => {});
  }

  private tratarMudancaEstado(canalId: string, transporte: Transporte, mudanca: MudancaEstadoTransporte): void {
    if (this.fechado || this.transportes.get(canalId) !== transporte) return;
    const registro = this.repo.buscar(canalId);
    if (!registro) return;

    const vivo = this.obterOuCriarVivo(registro);
    vivo.estado = mudanca.estado;
    if (mudanca.aviso !== undefined) {
      vivo.aviso = mudanca.aviso ? sanitizarSegredos(mudanca.aviso, this.coletarSegredos()) : null;
    }
    if (mudanca.endereco !== undefined) {
      vivo.endereco = mudanca.endereco;
      if (mudanca.endereco !== registro.endereco) {
        this.repo.atualizar(canalId, { endereco: mudanca.endereco });
      }
    }
    if (mudanca.codigoQr !== undefined) vivo.codigoQr = mudanca.codigoQr;
    if (mudanca.qrExpiraEm !== undefined) vivo.qrExpiraEm = mudanca.qrExpiraEm;

    if (mudanca.estado === "ligado") {
      vivo.tentativas = 0;
      vivo.codigoQr = null;
      vivo.qrExpiraEm = null;
    }

    if (mudanca.estado === "erro" && registro.ativo && !mudanca.desconectadoPermanentemente) {
      // Para Telegram, o próprio loop de polling já tenta reconectar; falha na partida vai por `falhouAoLigar`.
      if (registro.tipo === "whatsapp") {
        this.agendarReconexao(canalId, vivo);
      }
    }

    this.emitir();
  }

  private agendarReconexao(canalId: string, vivo: EstadoVivo): void {
    if (this.fechado || vivo.timerReconexao) return;
    vivo.tentativas++;
    const espera = this.esperaReconexaoMs(vivo.tentativas);
    vivo.timerReconexao = setTimeout(() => {
      vivo.timerReconexao = undefined;
      void this.ligarCanal(canalId);
    }, espera);
  }

  private instanciarTransporte(registro: RegistroCanal, segredo: string | null): Transporte {
    if (this.opcoes.criarTransporte) {
      return this.opcoes.criarTransporte(registro, segredo);
    }
    if (registro.tipo === "telegram") {
      if (!segredo) {
        throw new Error("Falta o código do bot do Telegram neste canal.");
      }
      return new TransporteTelegram({
        ...this.opcoesTelegram,
        token: segredo,
        offsetInicial: registro.marca.offset ?? 0,
        aoSalvarOffset: (offset) => this.repo.atualizarMarca(registro.id, { offset }),
      });
    }
    return new TransporteWhatsApp({
      pastaSessao: this.pastaSessaoWhatsApp(registro.id),
      chaveCofre: this.chave,
    });
  }

  private pastaSessaoWhatsApp(canalId: string): string {
    return path.join(this.opcoes.config.pastaDados, "canais", canalId, "sessao");
  }

  private coletarSegredos(): string[] {
    const lista: string[] = [];
    for (const r of this.repo.listar()) {
      try {
        const seg = this.repo.lerSegredoInterno(r.id);
        if (seg) lista.push(seg);
      } catch {
        // Código ilegível não tem o que esconder, e o canal já mostra o aviso.
      }
    }
    return lista;
  }

  private obterOuCriarVivo(r: RegistroCanal): EstadoVivo {
    let vivo = this.vivos.get(r.id);
    if (!vivo) {
      vivo = this.estadoDesligado(r);
      this.vivos.set(r.id, vivo);
    }
    return vivo;
  }

  private estadoDesligado(r: RegistroCanal): EstadoVivo {
    return {
      estado: "desligado",
      aviso: null,
      endereco: r.endereco,
      codigoQr: null,
      qrExpiraEm: null,
      tentativas: 0,
    };
  }

  private montarPublico(r: RegistroCanal, agoraMs: number): Canal {
    const vivo = this.vivos.get(r.id);
    const contagens = this.repo.contarPorEstado(r.id, agoraMs);
    return {
      id: r.id,
      tipo: r.tipo,
      nome: r.nome,
      botId: r.botId,
      estado: r.ativo ? (vivo?.estado ?? "desligado") : "desligado",
      aviso: vivo?.aviso ?? null,
      endereco: vivo?.endereco ?? r.endereco,
      codigoQr: vivo?.codigoQr ?? null,
      qrExpiraEm: vivo?.qrExpiraEm ?? null,
      ativo: r.ativo,
      fimSegredo: r.fimSegredo,
      pedidosAbertos: contagens.pedindo,
      contatosPermitidos: contagens.permitido,
      criadoEm: r.criadoEm,
    };
  }

  private emitir(): void {
    this.opcoes.barramento.emitir({ tipo: "canais" });
  }
}
