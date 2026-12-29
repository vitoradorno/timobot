import type { FetchMessageObject, ImapFlow, MailboxObject } from "imapflow";
import type { GatilhoEmail } from "../../compartilhado/email.ts";
import type { Rotina } from "../../compartilhado/tipos.ts";
import type { CredenciaisEmailInternas } from "../dados/contas-email.ts";
import type { MarcaEmailRotina } from "../dados/rotinas.ts";
import {
  type EmailInterpretado,
  emailPassaNoFiltro,
  envelopePodePassar,
  montarContextoEmail,
  salvarAnexosSeguros,
} from "./email-conteudo.ts";
import { type OpcoesRedeEmail, traduzirErroImap, validarDestinoImap } from "./email-erros.ts";
import { abrirEmail, criarClienteImap, emailSemConteudo, encerrarClienteSilencioso } from "./email-imap.ts";
import { LIMITE_PREVIA_NA_FILA, type MetaEntregaEmail } from "./fila.ts";

export const INTERVALO_POLL_PADRAO_MS = 120_000;
export const BACKOFF_INICIAL_MS = 2_000;
export const BACKOFF_MAX_MS = 300_000;
/** Servidor que aceita e derruba logo em seguida conta como falha: senão viraria tentativa atrás de tentativa. */
const CONEXAO_ESTAVEL_MS = 60_000;
/** Maior que o intervalo entre consultas: fora da escuta ao vivo, a conexão fica calada de propósito. */
const SILENCIO_MAXIMO_MS = 180_000;
const QUEDA_LONGA_MS = 2 * 60 * 60 * 1000;
/** Quantas vezes insiste em baixar um e-mail que o servidor não consegue entregar. */
const TENTATIVAS_POR_EMAIL = 3;

export interface GanchosConexaoEmail {
  obterCredenciais: () => CredenciaisEmailInternas | null;
  obterRotinasAtivas: () => Rotina[];
  obterMarca: (rotinaId: string) => MarcaEmailRotina | null;
  salvarMarca: (rotinaId: string, marca: MarcaEmailRotina) => void;
  jaEntregue: (rotinaId: string, marcaVisto: string) => boolean;
  ignorarRemetente: (rotina: Rotina, remetente: string) => boolean;
  aoEntregar: (entrega: {
    rotina: Rotina;
    marcaVisto: string;
    contexto: string;
    meta: MetaEntregaEmail;
  }) => void;
  aoMudarUidValidity: (rotina: Rotina, pasta: string) => void;
  aoErroNaPasta: (rotina: Rotina, pasta: string, mensagem: string) => void;
  aoErroSenha: (mensagem: string) => void;
  aoErroConexao: (mensagem: string) => void;
  aoQuedaLonga: (mensagem: string) => void;
  aoConectar: () => void;
  obterPastaBot: (botId: string) => string | null;
  aoEscreverAnexo: (botId: string, caminhoRelativo: string) => void;
  obterOpcoesRede: () => OpcoesRedeEmail;
  intervaloPollMs?: number;
  backoffInicialMs?: number;
  backoffMaxMs?: number;
  quedaLongaMs?: number;
}

/** Como uma conexão terminou. `erro` vazio: ela estava aberta e caiu sozinha. */
type Fim = { tipo: "parou" } | { tipo: "senha"; erro: string } | { tipo: "caiu"; erro: string | null; durouMs: number };

/**
 * Uma única conexão IMAP por conta de e-mail, compartilhada por todas as rotinas que a usam.
 * Usa IDLE quando possível e consulta periódica como garantia; reconecta com espera crescente;
 * para ao erro de senha e fecha assim que nenhuma rotina ativa usa a conta.
 */
export class ConexaoContaImap {
  private parado = false;
  private executando = false;
  private clienteAtual: ImapFlow | null = null;
  private concluirEspera: (() => void) | null = null;
  private precisaVerificar = false;
  private readonly pastasComErro = new Set<string>();
  private readonly naoBaixam = new Map<string, number>();

  constructor(
    readonly contaId: string,
    private readonly ganchos: GanchosConexaoEmail,
  ) {}

  iniciar(): void {
    if (this.executando || this.parado) return;
    this.executando = true;
    void this.loopPrincipal()
      .catch(() => {
        // Banco fechado no encerramento ou chave do cofre perdida: nada disso pode derrubar o servidor.
        if (this.parado) return;
        try {
          this.ganchos.aoErroConexao("Não consegui abrir esta conta de e-mail. Troque a senha dela para ligar de novo.");
        } catch {
          // O banco já fechou.
        }
      })
      .finally(() => {
        this.executando = false;
      });
  }

  /** Acorda a conexão para refletir novas rotinas ou checar imediatamente. */
  acordar(): void {
    if (this.concluirEspera) this.concluirEspera();
    else this.precisaVerificar = true;
  }

  parar(): void {
    this.parado = true;
    this.acordar();
    const cli = this.clienteAtual;
    this.clienteAtual = null;
    if (cli) {
      void encerrarClienteSilencioso(cli);
    }
  }

  estaAtiva(): boolean {
    return !this.parado && this.executando;
  }

  private esperar(ms: number): Promise<void> {
    if (this.parado || this.precisaVerificar) {
      this.precisaVerificar = false;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const concluir = () => {
        clearTimeout(relogio);
        this.concluirEspera = null;
        resolve();
      };
      const relogio = setTimeout(concluir, ms);
      relogio.unref?.();
      this.concluirEspera = concluir;
    });
  }

  private async loopPrincipal(): Promise<void> {
    const backoffBase = this.ganchos.backoffInicialMs ?? BACKOFF_INICIAL_MS;
    const backoffMax = this.ganchos.backoffMaxMs ?? BACKOFF_MAX_MS;
    const quedaLonga = this.ganchos.quedaLongaMs ?? QUEDA_LONGA_MS;
    let falhas = 0;
    let semConexaoDesde: number | null = null;
    let avisouQueda = false;

    while (!this.parado) {
      if (this.ganchos.obterRotinasAtivas().length === 0) break;
      const cred = this.ganchos.obterCredenciais();
      if (!cred) break;

      const destino = await validarDestinoImap(cred.servidor, cred.porta, this.ganchos.obterOpcoesRede());
      if (this.parado) break;
      const fim: Fim = destino.ok
        ? await this.manterConexao(cred, destino, () => {
            semConexaoDesde = null;
            avisouQueda = false;
          })
        : { tipo: "caiu", erro: destino.erro, durouMs: 0 };
      // Enquanto a conexão fechava, alguém pode ter trocado a senha ou desligado a conta.
      if (this.parado || fim.tipo === "parou") break;
      if (fim.tipo === "senha") {
        this.ganchos.aoErroSenha(fim.erro);
        break;
      }

      // Uma queda que se resolve na tentativa seguinte não precisa aparecer para ninguém.
      if (fim.erro) this.ganchos.aoErroConexao(fim.erro);
      if (!destino.ok && destino.definitivo) break;

      semConexaoDesde ??= Date.now();
      if (fim.erro && !avisouQueda && Date.now() - semConexaoDesde >= quedaLonga) {
        avisouQueda = true;
        this.ganchos.aoQuedaLonga(fim.erro);
      }
      falhas = fim.durouMs >= CONEXAO_ESTAVEL_MS ? 0 : falhas + 1;
      await this.esperar(Math.min(backoffMax, backoffBase * 2 ** Math.max(0, falhas - 1)));
    }
  }

  private async manterConexao(
    cred: CredenciaisEmailInternas,
    destino: { ip: string; localLiberado: boolean },
    aoConectar: () => void,
  ): Promise<Fim> {
    const client = criarClienteImap(cred, destino, SILENCIO_MAXIMO_MS);
    this.clienteAtual = client;
    let caiu = false;
    let conectouEm = 0;
    // Só a conexão em uso acorda a espera. O fim da anterior chega depois, e acordar por ele pularia a pausa.
    const acordarSeAtual = () => {
      if (this.clienteAtual === client) this.acordar();
    };
    const aoCair = () => {
      caiu = true;
      acordarSeAtual();
    };
    client.on("error", aoCair);
    client.on("close", aoCair);
    client.on("exists", acordarSeAtual);
    const viva = () => !this.parado && !caiu && client.usable;
    const fimPorQueda = (erro: string | null): Fim => ({
      tipo: "caiu", erro, durouMs: conectouEm ? Date.now() - conectouEm : 0,
    });

    try {
      await client.connect();
      conectouEm = Date.now();
      aoConectar();
      if (!this.parado) this.ganchos.aoConectar();

      while (viva()) {
        const ativas = this.ganchos.obterRotinasAtivas();
        if (ativas.length === 0) {
          // Marcado antes de fechar: quem religar uma rotina agora abre uma conexão nova em vez de contar com esta.
          this.parado = true;
          break;
        }
        const pastas = agruparPorPasta(ativas);
        for (const [pasta, lista] of pastas) {
          if (!viva()) break;
          await this.conferirPasta(client, cred.id, pasta, lista);
        }
        if (viva()) await this.escutar(client, pastas.size === 1, viva);
      }
      return this.parado ? { tipo: "parou" } : fimPorQueda(null);
    } catch (erro) {
      if (this.parado) return { tipo: "parou" };
      const traduzido = traduzirErroImap(erro, cred.senha);
      if (traduzido.tipo === "senha") return { tipo: "senha", erro: traduzido.erro };
      return fimPorQueda(conectouEm && !client.usable ? null : traduzido.erro);
    } finally {
      if (this.clienteAtual === client) this.clienteAtual = null;
      await encerrarClienteSilencioso(client);
      this.precisaVerificar = false;
    }
  }

  /** Espera a próxima hora de conferir: ao vivo quando dá para ficar parado numa pasta só, ou pelo intervalo. */
  private async escutar(client: ImapFlow, umaPasta: boolean, viva: () => boolean): Promise<void> {
    const espera = this.esperar(this.ganchos.intervaloPollMs ?? INTERVALO_POLL_PADRAO_MS);
    const aoVivo = umaPasta && client.capabilities.has("IDLE") && client.mailbox;
    const escuta = aoVivo ? client.idle().catch(() => {}) : Promise.resolve();
    await espera;
    // Um comando qualquer encerra a escuta e mostra se a conexão ainda responde.
    if (viva()) await client.noop();
    await Promise.race([escuta, new Promise<void>((r) => setTimeout(r, 200))]);
  }

  private async conferirPasta(client: ImapFlow, contaId: string, pasta: string, rotinas: Rotina[]): Promise<void> {
    const caixa = await this.abrirPasta(client, pasta, rotinas);
    if (!caixa) return;
    const uidValidity = String(caixa.uidValidity ?? 0);
    const exists = Number(caixa.exists ?? 0);
    const maiorUid = await maiorUidDaCaixa(client, caixa, exists);
    const nomeDaCaixa = `${contaId}:${pasta}`;
    // Durante uma espera na rede a pessoa pode pausar a rotina, trocar a pasta ou editar os filtros.
    const aindaValem = () => {
      if (this.parado) return new Set<string>();
      const atuais = new Map(this.ganchos.obterRotinasAtivas().map((r) => [r.id, JSON.stringify(r.gatilho)]));
      return new Set(rotinas.filter((r) => atuais.get(r.id) === JSON.stringify(r.gatilho)).map((r) => r.id));
    };
    let ativas = aindaValem();

    const prontas: Array<{ rotina: Rotina; gatilho: GatilhoEmail; ultimoUid: number }> = [];
    for (const rotina of rotinas) {
      if (!ativas.has(rotina.id)) continue;
      const marca = this.ganchos.obterMarca(rotina.id);
      const daqui: MarcaEmailRotina = { uidValidity, ultimoUid: maiorUid, caixa: nomeDaCaixa };
      if (!marca || (marca.caixa && marca.caixa !== nomeDaCaixa)) {
        // Começa do agora: não dispara para e-mails antigos.
        this.ganchos.salvarMarca(rotina.id, daqui);
        continue;
      }
      if (marca.uidValidity !== uidValidity) {
        this.ganchos.salvarMarca(rotina.id, daqui);
        this.ganchos.aoMudarUidValidity(rotina, pasta);
        continue;
      }
      prontas.push({ rotina, gatilho: rotina.gatilho as GatilhoEmail, ultimoUid: marca.ultimoUid });
    }

    const menorUid = Math.min(...prontas.map((p) => p.ultimoUid));
    if (prontas.length === 0 || exists === 0 || maiorUid <= menorUid) return;

    // Primeiro só os envelopes: caixa parada há dias pode ter centenas de e-mails com anexo.
    const recebidas = await client.fetchAll(`${menorUid + 1}:*`, { uid: true, size: true, envelope: true }, { uid: true });
    ativas = aindaValem();
    const novas = recebidas.filter((m) => m.uid > menorUid).sort((a, b) => a.uid - b.uid);
    const guardarMarcas = () => {
      for (const p of prontas) {
        if (!ativas.has(p.rotina.id)) continue;
        this.ganchos.salvarMarca(p.rotina.id, { uidValidity, ultimoUid: p.ultimoUid, caixa: nomeDaCaixa });
      }
    };

    for (const msg of novas) {
      if (this.parado) return;
      const interessadas = prontas.filter((p) => ativas.has(p.rotina.id) && msg.uid > p.ultimoUid && envelopePodePassar(msg.envelope, p.gatilho));
      const marcaVisto = `email:${nomeDaCaixa}:${uidValidity}:${msg.uid}`;
      if (interessadas.length > 0) {
        const email = await this.baixar(client, msg, marcaVisto);
        ativas = aindaValem();
        for (const { rotina, gatilho } of interessadas) {
          if (!email || !ativas.has(rotina.id) || !emailPassaNoFiltro(email, gatilho)) continue;
          if (!this.ganchos.jaEntregue(rotina.id, marcaVisto)) this.entregar(rotina, email, msg.uid, marcaVisto);
        }
      }
      for (const p of prontas) p.ultimoUid = Math.max(p.ultimoUid, msg.uid);
      // Sempre depois de gravar as entregas: se cair no meio, o e-mail é lido de novo e a repetição é reconhecida.
      if (interessadas.length > 0) guardarMarcas();
    }
    guardarMarcas();
  }

  /** Uma pasta que sumiu não derruba as outras da mesma conta. Null quando ela não abre. */
  private async abrirPasta(client: ImapFlow, pasta: string, rotinas: Rotina[]): Promise<MailboxObject | null> {
    try {
      const caixa = await client.mailboxOpen(pasta, { readOnly: true });
      this.pastasComErro.delete(pasta);
      return caixa;
    } catch (erro) {
      if (!client.usable) throw erro;
      if (!this.pastasComErro.has(pasta)) {
        this.pastasComErro.add(pasta);
        const { erro: mensagem } = traduzirErroImap(erro);
        for (const rotina of rotinas) this.ganchos.aoErroNaPasta(rotina, pasta, mensagem);
      }
      return null;
    }
  }

  private async baixar(client: ImapFlow, msg: FetchMessageObject, chave: string): Promise<EmailInterpretado | null> {
    const vezes = this.naoBaixam.get(chave) ?? 0;
    // O servidor já falhou várias vezes neste mesmo e-mail: insistir prenderia todos os que vêm depois.
    if (vezes >= TENTATIVAS_POR_EMAIL) return emailSemConteudo(msg);
    this.naoBaixam.set(chave, vezes + 1);
    const email = await abrirEmail(client, msg);
    this.naoBaixam.delete(chave);
    return email;
  }

  private entregar(rotina: Rotina, email: EmailInterpretado, uid: number, marcaVisto: string): void {
    if (this.ganchos.ignorarRemetente(rotina, email.remetenteEndereco)) return;
    const pastaBot = this.ganchos.obterPastaBot(rotina.botId);
    const anexos = salvarAnexosSeguros(pastaBot, `${rotina.id}_${uid}`, email.anexos, (rel) => {
      this.ganchos.aoEscreverAnexo(rotina.botId, rel);
    });
    this.ganchos.aoEntregar({
      rotina,
      marcaVisto,
      contexto: montarContextoEmail(email, anexos),
      meta: {
        de: email.remetenteExibicao,
        assunto: email.assunto || "(sem assunto)",
        data: email.dataIso,
        previa: email.textoLimpo.slice(0, LIMITE_PREVIA_NA_FILA).toWellFormed(),
        ...(anexos.salvos.length > 0 ? { anexos: anexos.salvos.map((a) => a.caminhoRelativo) } : {}),
      },
    });
  }
}

/** Nem todo servidor diz qual será o próximo número: aí vale o do último e-mail da caixa. */
async function maiorUidDaCaixa(client: ImapFlow, caixa: MailboxObject, exists: number): Promise<number> {
  if (exists === 0) return 0;
  if (caixa.uidNext) return Math.max(0, Number(caixa.uidNext) - 1);
  const ultima = await client.fetchOne("*", { uid: true });
  return ultima ? ultima.uid : 0;
}

function agruparPorPasta(rotinas: Rotina[]): Map<string, Rotina[]> {
  const mapa = new Map<string, Rotina[]>();
  for (const r of rotinas) {
    if (r.gatilho.tipo !== "email") continue;
    const pasta = r.gatilho.pasta?.trim() || "INBOX";
    const lista = mapa.get(pasta) ?? [];
    lista.push(r);
    mapa.set(pasta, lista);
  }
  return mapa;
}
