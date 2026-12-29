import {
  type ContaDeEmail,
  type GatilhoEmail,
  type ResumoEmail,
} from "../../compartilhado/email.ts";
import type { Rotina } from "../../compartilhado/tipos.ts";
import type { Barramento } from "../barramento.ts";
import type { RepoContasEmail } from "../dados/contas-email.ts";
import type { AgendadorRotinas, PonteEmailAgendador } from "../rotinas.ts";
import { ConexaoContaImap } from "./email-conexao.ts";
import {
  buscarPreviaImap,
  listarPastasImap,
  type OpcoesRedeEmail,
  PORTA_IMAP_TLS_PADRAO,
  type ResultadoTesteImap,
  testarContaImap,
} from "./email-imap.ts";

/** Um bot que escreve para a própria caixa dispararia a si mesmo sem parar. */
const LIMITE_DE_PROPRIOS_POR_HORA = 10;
const UMA_HORA_MS = 60 * 60 * 1000;

export interface OpcoesGerenteEmail {
  intervaloPollMs?: number;
  backoffInicialMs?: number;
  backoffMaxMs?: number;
  quedaLongaMs?: number;
  rede?: OpcoesRedeEmail;
}

/**
 * Coordena as contas de e-mail do espaço e uma única conexão IMAP por conta em uso.
 * Liga detecção de novos e-mails à fila durável do agendador e emite eventos no barramento.
 */
export class GerenteDeEmail implements PonteEmailAgendador {
  private readonly conexoes = new Map<string, ConexaoContaImap>();
  private readonly avisouSenha = new Set<string>();
  /** quando cada rotina recebeu e-mails mandados pela própria conta */
  private readonly proprios = new Map<string, number[]>();
  private parado = false;
  private opcoesRedeOverride: OpcoesRedeEmail | null;

  constructor(
    readonly repo: RepoContasEmail,
    private readonly agendador: AgendadorRotinas,
    private readonly barramento: Barramento,
    private readonly opcoes: OpcoesGerenteEmail = {},
  ) {
    this.opcoesRedeOverride = opcoes.rede ?? null;
    this.agendador.definirEmail(this);
  }

  definirOpcoesRede(rede: OpcoesRedeEmail | null): void {
    this.opcoesRedeOverride = rede;
  }

  obterOpcoesRede(): OpcoesRedeEmail {
    if (this.opcoesRedeOverride) return this.opcoesRedeOverride;
    const serv = this.agendador.servicosAtuais();
    return {
      liberados: serv?.filtroLiberados,
      resolverDns: serv?.resolverDns,
    };
  }

  listarContas(): ContaDeEmail[] {
    return this.repo.listar();
  }

  buscarConta(id: string): ContaDeEmail | null {
    return this.repo.buscar(id);
  }

  async testarCredenciais(dados: {
    servidor: string;
    porta?: number;
    usuario: string;
    senha: string;
  }): Promise<ResultadoTesteImap> {
    return testarContaImap(
      {
        servidor: dados.servidor.trim().toLowerCase(),
        porta: dados.porta ?? PORTA_IMAP_TLS_PADRAO,
        usuario: dados.usuario.trim(),
        senha: dados.senha,
      },
      this.obterOpcoesRede(),
    );
  }

  async testarConta(contaId: string): Promise<{ ok: true; conta: ContaDeEmail } | { ok: false; status: 400 | 404; erro: string }> {
    const cred = this.repo.obterCredenciaisInternas(contaId);
    if (!cred) return { ok: false, status: 404, erro: "Conta de e-mail não encontrada." };

    const res = await testarContaImap(cred, this.obterOpcoesRede());
    if (res.ok) {
      this.avisouSenha.delete(contaId);
      const conta = this.repo.marcarEstado(contaId, "conectada", null)!;
      this.barramento.emitir({ tipo: "contas_email" });
      this.sincronizar();
      return { ok: true, conta };
    }

    this.repo.marcarEstado(contaId, res.tipo === "senha" ? "senha" : "erro", res.erro);
    this.barramento.emitir({ tipo: "contas_email" });
    return { ok: false, status: 400, erro: res.erro };
  }

  async listarPastas(contaId: string): Promise<{ ok: true; pastas: string[] } | { ok: false; status: 400 | 404; erro: string }> {
    const cred = this.repo.obterCredenciaisInternas(contaId);
    if (!cred) return { ok: false, status: 404, erro: "Conta de e-mail não encontrada." };
    const res = await listarPastasImap(cred, this.obterOpcoesRede());
    if (!res.ok) return { ok: false, status: 400, erro: res.erro };
    return { ok: true, pastas: res.pastas };
  }

  async verPrevia(
    contaId: string,
    gatilho: Pick<GatilhoEmail, "pasta" | "de" | "assunto" | "corpo" | "comAnexo">,
  ): Promise<{ ok: true; emails: ResumoEmail[]; totalAnalisado: number } | { ok: false; status: 400 | 404; erro: string }> {
    const cred = this.repo.obterCredenciaisInternas(contaId);
    if (!cred) return { ok: false, status: 404, erro: "Conta de e-mail não encontrada." };
    const res = await buscarPreviaImap(cred, gatilho, this.obterOpcoesRede());
    if (!res.ok) return { ok: false, status: 400, erro: res.erro };
    return { ok: true, emails: res.emails, totalAnalisado: res.totalAnalisado };
  }

  /** Desliga a conta: fecha a conexão IMAP, pausa as rotinas que a usam e apaga a conta do banco. */
  desligarConta(contaId: string): { ok: boolean; rotinasPausadas: string[] } {
    const conta = this.repo.buscar(contaId);
    if (!conta) return { ok: false, rotinasPausadas: [] };

    const conexao = this.conexoes.get(contaId);
    if (conexao) {
      conexao.parar();
      this.conexoes.delete(contaId);
    }
    this.avisouSenha.delete(contaId);

    const rotinasPausadas: string[] = [];
    for (const r of this.agendador.repo.listarPorGatilho("email")) {
      if (r.gatilho.tipo === "email" && r.gatilho.contaId === contaId) {
        this.agendador.desagendar(r.id);
        const pausada = this.agendador.repo.atualizar(r.id, {
          ativa: false,
          pausadaPor: `A conta de e-mail ${conta.endereco} foi desligada.`,
        });
        if (pausada) {
          rotinasPausadas.push(pausada.nome);
          this.barramento.emitir({ tipo: "rotina", rotina: pausada });
        }
      }
    }

    this.repo.remover(contaId);
    this.barramento.emitir({ tipo: "contas_email" });
    return { ok: true, rotinasPausadas };
  }

  /** Garante exatamente uma conexão aberta para cada conta em uso por rotina ativa (e fecha as ociosas). */
  sincronizar(): void {
    if (this.parado) return;
    if (!this.agendador.temServicos()) return;

    const contasNecessarias = new Set<string>();
    for (const r of this.agendador.repo.listarPorGatilho("email")) {
      if (!r.ativa || r.gatilho.tipo !== "email") continue;
      const conta = this.repo.buscar(r.gatilho.contaId);
      if (conta && conta.estado !== "senha") {
        contasNecessarias.add(conta.id);
      }
    }

    // Fecha conexões de contas que ninguém usa mais.
    for (const [contaId, conn] of this.conexoes.entries()) {
      if (!contasNecessarias.has(contaId)) {
        conn.parar();
        this.conexoes.delete(contaId);
      }
    }

    // Abre ou acorda conexões para contas ativas.
    for (const contaId of contasNecessarias) {
      const existente = this.conexoes.get(contaId);
      if (existente && existente.estaAtiva()) {
        existente.acordar();
        continue;
      }
      const conn = this.criarConexao(contaId);
      this.conexoes.set(contaId, conn);
      conn.iniciar();
    }
  }

  /** Reinicia a conexão de uma conta após atualização de senha ou servidor. */
  reconectarConta(contaId: string): void {
    this.avisouSenha.delete(contaId);
    const anterior = this.conexoes.get(contaId);
    if (anterior) {
      anterior.parar();
      this.conexoes.delete(contaId);
    }
    this.sincronizar();
  }

  pararTudo(): void {
    this.parado = true;
    for (const conn of this.conexoes.values()) {
      conn.parar();
    }
    this.conexoes.clear();
  }

  private rotinasAtivasDaConta(contaId: string): Rotina[] {
    return this.agendador.repo
      .listarPorGatilho("email")
      .filter((r) => r.ativa && r.gatilho.tipo === "email" && r.gatilho.contaId === contaId);
  }

  /** Registra na rotina e avisa em "Para você". */
  private contarNaRotina(rotina: Rotina, resultado: "quieta" | "erro", titulo: string, texto: string, avisar = true): void {
    this.agendador.repo.registrarExecucao(rotina.id, {
      rodadaId: null,
      em: new Date().toISOString(),
      resultado,
      texto,
      mensagemId: null,
    });
    if (!avisar) return;
    this.agendador.servicosAtuais()?.avisarParaVoce?.({
      tipo: resultado === "erro" ? "falha" : "aviso",
      botId: rotina.botId,
      conversaId: rotina.botId,
      rotinaId: rotina.id,
      titulo,
      texto,
    });
  }

  /** Testar mandando para si mesmo funciona; uma sequência grande é o bot respondendo a si próprio. */
  private girandoEmCirculo(rotina: Rotina, contaId: string, remetente: string): boolean {
    if (remetente !== this.repo.buscar(contaId)?.endereco) return false;
    const agora = Date.now();
    const recentes = (this.proprios.get(rotina.id) ?? []).filter((em) => agora - em < UMA_HORA_MS);
    recentes.push(agora);
    this.proprios.set(rotina.id, recentes);
    if (recentes.length <= LIMITE_DE_PROPRIOS_POR_HORA) return false;
    if (recentes.length === LIMITE_DE_PROPRIOS_POR_HORA + 1) {
      this.contarNaRotina(
        rotina,
        "quieta",
        `A rotina "${rotina.nome}" estava disparando a si mesma`,
        `Chegaram mais de ${LIMITE_DE_PROPRIOS_POR_HORA} e-mails da própria conta em uma hora. Vou ignorar os que ela manda para si mesma até isso parar; os das outras pessoas continuam valendo.`,
      );
    }
    return true;
  }

  private criarConexao(contaId: string): ConexaoContaImap {
    return new ConexaoContaImap(contaId, {
      obterCredenciais: () => this.repo.obterCredenciaisInternas(contaId),
      obterRotinasAtivas: () => this.rotinasAtivasDaConta(contaId),
      obterMarca: (rotinaId) => this.agendador.repo.obterMarcaEmail(rotinaId),
      salvarMarca: (rotinaId, marca) => this.agendador.repo.salvarMarcaEmail(rotinaId, marca),
      jaEntregue: (rotinaId, marcaVisto) => this.agendador.fila.jaVisto(rotinaId, marcaVisto),
      ignorarRemetente: (rotina, remetente) => this.girandoEmCirculo(rotina, contaId, remetente),
      aoEntregar: ({ rotina, marcaVisto, contexto, meta }) => {
        if (meta.anexos?.length) this.agendador.servicosAtuais()?.marcarDadosNaPasta?.(rotina.botId, "os anexos de e-mails");
        this.agendador.enfileirarEntrega({
          rotinaId: rotina.id,
          origem: "email",
          marca: marcaVisto,
          contexto,
          meta,
        });
      },
      aoMudarUidValidity: (rotina, pasta) =>
        this.contarNaRotina(
          rotina,
          "quieta",
          `Caixa de e-mail reorganizada na rotina "${rotina.nome}"`,
          `A caixa "${pasta}" foi reorganizada pelo provedor de e-mail. A rotina "${rotina.nome}" continuou a partir dos novos e-mails.`,
        ),
      aoErroNaPasta: (rotina, pasta, mensagem) =>
        this.contarNaRotina(rotina, "erro", `A rotina "${rotina.nome}" não abre a pasta "${pasta}"`, mensagem),
      aoErroSenha: (mensagem) => {
        const conta = this.repo.marcarEstado(contaId, "senha", mensagem);
        this.conexoes.delete(contaId);
        this.barramento.emitir({ tipo: "contas_email" });
        if (!this.avisouSenha.has(contaId)) {
          this.avisouSenha.add(contaId);
          const primeira = this.rotinasAtivasDaConta(contaId)[0];
          if (primeira && conta) {
            this.agendador.servicosAtuais()?.avisarParaVoce?.({
              tipo: "falha",
              botId: primeira.botId,
              conversaId: primeira.botId,
              rotinaId: primeira.id,
              titulo: `A senha de ${conta.endereco} foi recusada`,
              texto: `${mensagem} Atualize a senha em Configurações, Canais.`,
            });
          }
        }
      },
      aoErroConexao: (mensagem) => {
        const atual = this.repo.buscar(contaId);
        if (atual && (atual.estado !== "erro" || atual.aviso !== mensagem)) {
          this.repo.marcarEstado(contaId, "erro", mensagem);
          this.barramento.emitir({ tipo: "contas_email" });
        }
      },
      aoQuedaLonga: (mensagem) => {
        const conta = this.repo.buscar(contaId);
        for (const [i, rotina] of this.rotinasAtivasDaConta(contaId).entries()) {
          this.contarNaRotina(
            rotina,
            "erro",
            `Sem ler ${conta?.endereco ?? "o e-mail"} há mais de duas horas`,
            `${mensagem} Continuo tentando, e as rotinas que usam esta conta seguem de onde pararam quando ela voltar.`,
            i === 0,
          );
        }
      },
      aoConectar: () => {
        const atual = this.repo.buscar(contaId);
        if (atual && (atual.estado !== "conectada" || atual.aviso !== null)) {
          this.repo.marcarEstado(contaId, "conectada", null);
          this.barramento.emitir({ tipo: "contas_email" });
        }
      },
      obterPastaBot: (botId) => this.agendador.servicosAtuais()?.pastaDoBot?.(botId) ?? null,
      aoEscreverAnexo: (botId, rel) => this.agendador.registrarEscritaDoBot(botId, rel),
      obterOpcoesRede: () => this.obterOpcoesRede(),
      intervaloPollMs: this.opcoes.intervaloPollMs,
      backoffInicialMs: this.opcoes.backoffInicialMs,
      backoffMaxMs: this.opcoes.backoffMaxMs,
      quedaLongaMs: this.opcoes.quedaLongaMs,
    });
  }
}
