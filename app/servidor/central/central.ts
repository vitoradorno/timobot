import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { EstadoDaCaixa } from "../../compartilhado/computador.ts";
import type {
  Comeco, Conta, ContaDaInstalacao, Convite, ConvitePublico, Espaco, Inicio, Papel, SaudeDaInstalacao,
} from "../../compartilhado/contas.ts";
import type { Preferencias } from "../../compartilhado/tipos.ts";
import type { ConfigServidor } from "../config.ts";
import { lerJson } from "../dados/banco.ts";
import { separarDaPessoa } from "../dados/leitura.ts";
import { paraVoceDe } from "../paravoce.ts";
import type { PessoaNoEspaco } from "../rotas/ambiente.ts";
import { descreverAparelho, resumirEndereco } from "./aparelho.ts";
import { Auditoria } from "./auditoria.ts";
import { abrirBancoCentral, transacao } from "./banco.ts";
import { ErroDaCentral, iguais, lerCor, lerEmail, lerNome, sortearCor } from "./comum.ts";
import { Conexoes } from "./conexoes.ts";
import type { AgendaDeCopias } from "./copias.ts";
import type { Dominio, OpcoesDoDominio } from "./dominio.ts";
import { servicosDaInstalacao } from "./servicos-da-instalacao.ts";
import { Contas } from "./contas.ts";
import { Convites, Redefinicoes } from "./convites.ts";
import { Espacos, type RegistroEspaco } from "./espacos.ts";
import { EspacosLigados, type OpcoesLigados } from "./ligados.ts";
import { Limites } from "./limites.ts";
import { Passes } from "./passe.ts";
import { Portaria } from "./portaria.ts";
import { MedidorDaMaquina } from "./saude.ts";
import { conferirSenha, conferirSenhaNova, guardarSenha } from "./senhas.ts";
import { type SessaoValida, Sessoes } from "./sessoes.ts";

/** De onde o pedido chegou. */
export interface Origem {
  endereco: string;
  aparelho: string | null;
}

export interface Dentro extends SessaoValida {
  conta: Conta;
}

/** Sessão recém-criada: o código vai para o cookie e não aparece em mais lugar nenhum. */
export interface Entrada {
  codigo: string;
  lembrar: boolean;
  conta: Conta;
  sessaoId: string;
}

/** Vai para `Inicio` quando o tipo compartilhado ganhar o campo. */
export type InicioDaTela = Inicio & {
  /** nome que a versão antiga conhecia, para a primeira conta já vir preenchida */
  nomeSugerido?: string;
};

/** O computador completo da instalação, visto da central. */
export interface ComputadorDaInstalacao {
  estado(): EstadoDaCaixa | Promise<EstadoDaCaixa>;
  preparar(): EstadoDaCaixa | Promise<EstadoDaCaixa>;
}

const SEM_COMPUTADOR: EstadoDaCaixa = {
  situacao: "sem_docker",
  texto: "Os bots usam o navegador simples. O computador completo ainda não está ligado nesta instalação.",
  andamento: null,
  passo: null,
  versaoDaImagem: null,
  vagas: { usadas: 0, total: 0 },
};

const FORCA: Record<Papel, number> = { membro: 0, admin: 1, dono: 2 };
/** Sem letra que se confunde na leitura do terminal: nada de 0, O, 1, I ou L. */
const LETRAS_DO_CODIGO = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const NAO_CONFERE = "E-mail ou senha não conferem.";

export class Central {
  readonly contas: Contas;
  readonly sessoes: Sessoes;
  readonly convites: Convites;
  readonly redefinicoes: Redefinicoes;
  readonly espacos: Espacos;
  readonly auditoria: Auditoria;
  readonly limites = new Limites();
  readonly passes: Passes;
  readonly conexoes = new Conexoes();
  readonly portaria: Portaria;
  readonly ligados: EspacosLigados;
  readonly dominio: Dominio;
  readonly copias: AgendaDeCopias;
  /** o pacote do computador completo entra aqui; sem ele a tela mostra que não está disponível */
  computador: ComputadorDaInstalacao = { estado: () => SEM_COMPUTADOR, preparar: () => SEM_COMPUTADOR };
  /** pede este código para criar a primeira conta; null quando só a própria máquina alcança */
  readonly codigoInicial: string | null;

  private readonly db: DatabaseSync;
  private readonly medidor: MedidorDaMaquina;
  private readonly ligadoDesde = new Date().toISOString();
  private antigo: Partial<Preferencias> | null = null;

  constructor(
    readonly config: ConfigServidor,
    obterPorta: () => number,
    opcoes: OpcoesLigados & { dominio?: Partial<OpcoesDoDominio> } = {},
  ) {
    this.db = abrirBancoCentral(config.pastaDados);
    this.contas = new Contas(this.db);
    this.sessoes = new Sessoes(this.db);
    this.espacos = new Espacos(this.db, this.contas);
    this.convites = new Convites(this.db, (id) => this.contas.resumo(id));
    this.redefinicoes = new Redefinicoes(this.db);
    this.auditoria = new Auditoria(this.db, (id) => this.contas.resumo(id));
    this.passes = new Passes(Buffer.from(this.lerAjuste("chave_dos_passes", () => crypto.randomBytes(32).toString("base64")), "base64"));
    this.portaria = new Portaria(config, obterPorta);
    this.ligados = new EspacosLigados(config, obterPorta, this.espacos, this.contas, this.passes, { ...opcoes, bancoAvisos: this.db });
    this.medidor = new MedidorDaMaquina(config.pastaDados);
    const daInstalacao = servicosDaInstalacao(this, this.db, obterPorta, opcoes.dominio);
    this.dominio = daInstalacao.dominio;
    this.copias = daInstalacao.copias;
    this.codigoInicial = this.configurado || !this.portaria.exposto ? null : sortearCodigo();
  }

  /** Não muda nunca: separa os contêineres desta instalação dos de outra na mesma máquina. */
  get codigoDaInstalacao(): string {
    return this.lerAjuste("codigo", () => crypto.randomBytes(6).toString("hex"));
  }

  get configurado(): boolean {
    return this.contas.quantas() > 0;
  }

  async fechar(): Promise<void> {
    await this.dominio.desligar();
    await this.copias.desligar();
    await this.ligados.fecharTodos();
    this.db.close();
  }

  // --- Entrada ---

  inicio(conta: Conta | null): InicioDaTela {
    const configurado = this.configurado;
    const espacos = conta ? this.ligados.espacosDe(conta.id) : [];
    const ultimo = conta && this.contas.ultimoEspaco(conta.id);
    const precisaCodigo = !configurado && this.codigoInicial !== null;
    return {
      versao: this.config.versao,
      instalacao: this.nome,
      configurado,
      precisaCodigo,
      conta: conta && this.contas.buscar(conta.id),
      espacos,
      espacoAtual: espacos.find((e) => e.id === ultimo)?.id ?? espacos[0]?.id ?? null,
      comeco: conta && this.contas.comeco(conta.id),
      // Aberto para fora, o nome de quem usava antes não é da conta de quem ainda não mostrou o código.
      ...(!configurado && !precisaCodigo && this.preferenciasAntigas().nome ? { nomeSugerido: this.preferenciasAntigas().nome } : {}),
    };
  }

  /** Quem é o dono deste cookie. Conta suspensa não entra, mesmo com sessão guardada. */
  quemE(codigo: string | null): Dentro | null {
    const sessao = codigo ? this.sessoes.usar(codigo) : null;
    const conta = sessao && this.contas.buscar(sessao.contaId);
    if (!sessao || !conta || conta.suspensa) return null;
    this.contas.vista(conta.id);
    return { ...sessao, conta };
  }

  noEspaco(quem: Dentro, espacoId: string): PessoaNoEspaco | null {
    const papel = this.espacos.papelDe(espacoId, quem.conta.id);
    return papel && { conta: quem.conta, papel, sessaoId: quem.id };
  }

  /** Cria a primeira conta. O espaço pessoal dela é a raiz dos dados, com tudo que a versão antiga já tinha ali. */
  async configurar(corpo: Record<string, unknown>, origem: Origem): Promise<Entrada> {
    const jaTem = () => new ErroDaCentral(409, "Este Timobot já tem dono. Entre com a sua conta.");
    if (this.configurado) throw jaTem();
    if (this.codigoInicial !== null) {
      const tentativa = this.limites.tentar(`configurar:${origem.endereco}`, origem.endereco);
      if (!iguais(limparCodigo(corpo.codigo), limparCodigo(this.codigoInicial))) {
        throw new ErroDaCentral(403, "Este código não confere. Ele aparece no terminal de quem instalou o Timobot.");
      }
      tentativa.acertou();
    }
    const dados = await this.lerContaNova(corpo);
    const antigas = this.preferenciasAntigas();
    const { conta, espaco } = transacao(this.db, () => {
      if (this.configurado) throw jaTem();
      const comeco: Comeco = { etapa: antigas.boasVindasFeitas ? "pronto" : "ia", areas: [] };
      const criada = this.contas.criar({ ...dados, administra: true, comeco });
      this.contas.guardar(criada.id, separarDaPessoa(antigas));
      const pessoal = this.espacos.criar({ nome: "Pessoal", tipo: "pessoal", cor: criada.cor, dono: criada.id, naRaiz: true });
      this.auditoria.registrar("criou a primeira conta desta instalação", { contaId: criada.id });
      return { conta: criada, espaco: pessoal };
    });
    await this.ligados.abrir(espaco.id);
    return this.abrirSessao(conta, true, origem);
  }

  async entrar(corpo: Record<string, unknown>, origem: Origem): Promise<Entrada> {
    const email = typeof corpo.email === "string" ? corpo.email.trim().toLowerCase().slice(0, 254) : "";
    const senha = typeof corpo.senha === "string" ? corpo.senha : "";
    if (!email || !senha) throw new ErroDaCentral(400, "Preencha o e-mail e a senha.");
    const tentativa = this.limites.tentar(email, origem.endereco);
    const conta = this.contas.porEmail(email);
    const guardada = conta && this.contas.senhaDe(conta.id);
    // A segunda leitura barra quem entra com a senha velha enquanto ela está sendo trocada.
    if (!(await conferirSenha(senha, guardada)) || !conta || this.contas.senhaDe(conta.id) !== guardada) {
      throw new ErroDaCentral(401, NAO_CONFERE);
    }
    tentativa.acertou();
    if (this.contas.exigir(conta.id).suspensa) {
      throw new ErroDaCentral(403, "Sua conta está suspensa. Fale com quem administra este Timobot.");
    }
    return this.abrirSessao(conta, corpo.lembrar !== false, origem);
  }

  private abrirSessao(conta: Conta, lembrar: boolean, origem: Origem): Entrada {
    const { id, codigo } = this.sessoes.criar({
      contaId: conta.id,
      lembrar,
      ...descreverAparelho(origem.aparelho),
      local: resumirEndereco(origem.endereco),
    });
    this.contas.vista(conta.id);
    return { codigo, lembrar, conta, sessaoId: id };
  }

  private async lerContaNova(corpo: Record<string, unknown>): Promise<{ nome: string; email: string; senha: string; cor: string }> {
    const nome = lerNome(corpo.nome, "Diga o seu nome.");
    const email = lerEmail(corpo.email);
    const senha = conferirSenhaNova(corpo.senha, [email, email.split("@")[0], nome]);
    return { nome, email, senha: await guardarSenha(senha), cor: sortearCor() };
  }

  // --- A própria conta ---

  async mudarConta(quem: Dentro, corpo: Record<string, unknown>, origem: Origem): Promise<Conta> {
    const nome = corpo.nome === undefined ? undefined : lerNome(corpo.nome, "Diga o seu nome.");
    const cor = corpo.cor === undefined ? undefined : lerCor(corpo.cor);
    let email = corpo.email === undefined ? undefined : lerEmail(corpo.email);
    if (email === quem.conta.email) email = undefined;
    // Quem acha a tela aberta não pode levar a conta trocando o e-mail.
    if (email) await this.exigirSenha(quem, corpo.senhaAtual, origem);
    const conta = this.contas.atualizar(quem.conta.id, { nome, cor, email });
    if (email) this.auditoria.registrar("trocou o próprio e-mail", { contaId: conta.id });
    this.avisarMudancaDePessoa(conta.id);
    return conta;
  }

  async trocarSenha(quem: Dentro, corpo: Record<string, unknown>, origem: Origem): Promise<void> {
    const nova = conferirSenhaNova(corpo.nova, [quem.conta.email, quem.conta.nome]);
    await this.exigirSenha(quem, corpo.atual, origem);
    this.contas.trocarSenha(quem.conta.id, await guardarSenha(nova));
    this.redefinicoes.cancelar(quem.conta.id);
    this.sessoes.encerrarTodas(quem.conta.id, quem.id);
    this.conexoes.derrubar({ contaId: quem.conta.id, menosSessao: quem.id }, "A senha desta conta foi trocada. Entre de novo.");
    this.auditoria.registrar("trocou a própria senha", { contaId: quem.conta.id });
  }

  private async exigirSenha(quem: Dentro, senha: unknown, origem: Origem): Promise<void> {
    if (typeof senha !== "string" || !senha) throw new ErroDaCentral(400, "Digite a sua senha atual.");
    const tentativa = this.limites.tentar(quem.conta.email, origem.endereco);
    if (!(await conferirSenha(senha, this.contas.senhaDe(quem.conta.id)))) throw new ErroDaCentral(403, "A senha atual não confere.");
    tentativa.acertou();
  }

  sair(quem: Dentro): void {
    this.encerrarSessao(quem.conta.id, quem.id, "Você saiu da conta.");
  }

  encerrarSessao(contaId: string, sessaoId: string, motivo = "Esta sessão foi encerrada em outro aparelho."): void {
    if (!this.sessoes.encerrar(contaId, sessaoId)) throw new ErroDaCentral(404, "Esta sessão já tinha acabado.");
    this.conexoes.derrubar({ contaId, sessaoId }, motivo);
  }

  encerrarOutrasSessoes(quem: Dentro): void {
    this.sessoes.encerrarTodas(quem.conta.id, quem.id);
    this.conexoes.derrubar({ contaId: quem.conta.id, menosSessao: quem.id }, "Esta sessão foi encerrada em outro aparelho.");
  }

  avisarMudancaDePessoa(contaId: string): void {
    for (const { id } of this.espacos.daConta(contaId)) this.ligados.avisarPessoas(id);
  }

  // --- Espaços ---

  async criarEspaco(quem: Dentro, corpo: Record<string, unknown>): Promise<Espaco> {
    const nome = lerNome(corpo.nome, "Dê um nome ao espaço.");
    const cor = corpo.cor === undefined ? sortearCor() : lerCor(corpo.cor);
    const espaco = transacao(this.db, () => this.espacos.criar({ nome, tipo: "time", cor, dono: quem.conta.id }));
    this.auditoria.registrar("criou o espaço", { contaId: quem.conta.id, espacoId: espaco.id });
    this.ligados.avisarEspacos([quem.conta.id]);
    return this.ligados.verComo(espaco, "dono", quem.conta.id);
  }

  mudarEspaco(quem: Dentro, id: string, corpo: Record<string, unknown>): Espaco {
    const { papel } = this.exigirNoEspaco(quem, id, "admin");
    const nome = corpo.nome === undefined ? undefined : lerNome(corpo.nome, "Dê um nome ao espaço.");
    this.espacos.renomear(id, { nome, cor: corpo.cor === undefined ? undefined : lerCor(corpo.cor) });
    this.ligados.avisarEspacos(this.espacos.idsDosMembros(id));
    return this.ligados.verComo(this.espacos.buscar(id)!, papel, quem.conta.id);
  }

  /** A pasta não é apagada: vai para `espacos/.apagados`, e a limpeza é outra decisão. */
  async apagarEspaco(quem: Dentro, id: string, corpo: Record<string, unknown>): Promise<void> {
    const { espaco } = this.exigirNoEspaco(quem, id, "dono");
    if (espaco.tipo === "pessoal") throw new ErroDaCentral(409, "O espaço pessoal não pode ser apagado.");
    if (typeof corpo.nome !== "string" || corpo.nome.trim() !== espaco.nome) {
      throw new ErroDaCentral(400, "Para apagar, escreva o nome do espaço igual ao que aparece aqui.");
    }
    const membros = this.espacos.idsDosMembros(id);
    this.espacos.marcarApagado(id);
    this.auditoria.registrar("apagou o espaço", { contaId: quem.conta.id, espacoId: id });
    this.conexoes.derrubar({ espacoId: id }, `O espaço "${espaco.nome}" foi apagado.`);
    await this.ligados.fechar(id);
    const pasta = this.ligados.pasta(espaco);
    if (fs.existsSync(pasta)) {
      const apagados = path.join(this.config.pastaDados, "espacos", ".apagados");
      fs.mkdirSync(apagados, { recursive: true, mode: 0o700 });
      fs.renameSync(pasta, path.join(apagados, `${id}-${new Date().toISOString().slice(0, 10)}`));
    }
    this.ligados.avisarEspacos(membros);
  }

  exigirNoEspaco(quem: Dentro, id: string, minimo: Papel): { espaco: RegistroEspaco; papel: Papel } {
    const espaco = this.espacos.buscar(id);
    const papel = this.espacos.papelDe(id, quem.conta.id);
    // Quem não participa recebe a mesma resposta de um espaço que não existe.
    if (!espaco || !papel) throw new ErroDaCentral(404, "Espaço não encontrado.");
    if (FORCA[papel] < FORCA[minimo]) {
      throw new ErroDaCentral(403, minimo === "dono" ? "Só o dono do espaço pode fazer isso." : "Só quem administra o espaço pode fazer isso.");
    }
    return { espaco, papel };
  }

  mudarPapel(quem: Dentro, espacoId: string, contaId: string, novo: unknown): void {
    const { papel: meu } = this.exigirNoEspaco(quem, espacoId, "admin");
    const atual = this.espacos.papelDe(espacoId, contaId);
    if (!atual) throw new ErroDaCentral(404, "Esta pessoa não está no espaço.");
    const papel = lerPapel(novo);
    if (meu !== "dono" && (atual === "dono" || papel === "dono")) {
      throw new ErroDaCentral(403, "Só o dono do espaço mexe no papel de dono.");
    }
    if (papel === atual) return;
    this.espacos.mudarPapel(espacoId, contaId, papel);
    if (papel === "membro") this.convites.cancelarDe(contaId, espacoId);
    this.auditoria.registrar(`mudou ${this.nomeDe(contaId)} para ${papel}`, { contaId: quem.conta.id, espacoId });
    this.ligados.avisarPessoas(espacoId);
    this.ligados.avisarEspacos([contaId]);
  }

  /** Tira alguém do espaço. Cada um também pode tirar a si mesmo. */
  tirarPessoa(quem: Dentro, espacoId: string, contaId: string): void {
    const saindo = contaId === quem.conta.id;
    const { espaco, papel: meu } = this.exigirNoEspaco(quem, espacoId, saindo ? "membro" : "admin");
    if (espaco.tipo === "pessoal") throw new ErroDaCentral(409, "O espaço pessoal é só seu. Não dá para sair dele.");
    const papel = this.espacos.papelDe(espacoId, contaId);
    if (!papel) throw new ErroDaCentral(404, "Esta pessoa não está no espaço.");
    if (papel === "dono" && meu !== "dono") throw new ErroDaCentral(403, "Só um dono pode tirar outro dono.");
    this.espacos.tirar(espacoId, contaId);
    this.convites.cancelarDe(contaId, espacoId);
    this.auditoria.registrar(saindo ? "saiu do espaço" : `tirou ${this.nomeDe(contaId)} do espaço`, { contaId: quem.conta.id, espacoId });
    this.conexoes.derrubar({ contaId, espacoId }, saindo ? `Você saiu de "${espaco.nome}".` : `Você não participa mais de "${espaco.nome}".`);
    this.ligados.agora(espacoId)?.leitura.esquecerPessoa(contaId);
    this.ligados.avisarPessoas(espacoId);
    this.ligados.avisarEspacos([contaId, ...this.espacos.idsDosMembros(espacoId)]);
    this.avisarEnderecosConhecidos(espacoId, contaId);
  }

  /** O endereço de chamada é uma senha que quem saiu pode ter guardado. Trocar sozinho quebraria o que usa ele. */
  private avisarEnderecosConhecidos(espacoId: string, contaId: string): void {
    const nome = this.nomeDe(contaId);
    void this.ligados.abrir(espacoId).then((espaco) => {
      const rotinas = espaco.db
        .prepare("SELECT bot_id AS bot, nome FROM rotinas WHERE criada_por = ? AND codigo_chamada IS NOT NULL ORDER BY criada_em")
        .all(contaId) as { bot: string; nome: string }[];
      if (rotinas.length === 0) return;
      const quantas = rotinas.length === 1 ? "de 1 rotina" : `de ${rotinas.length} rotinas`;
      paraVoceDe(espaco.barramento)?.avisar({
        tipo: "aviso",
        botId: rotinas[0].bot,
        conversaId: rotinas[0].bot,
        rotinaId: null,
        titulo: `${nome} saiu e conhecia o endereço ${quantas}`,
        texto: `Troque o endereço para as chamadas antigas pararem de valer: ${rotinas.map((r) => `“${r.nome}”`).join(", ")}.`,
      });
    }).catch((erro: unknown) => console.error("Não consegui avisar sobre os endereços de chamada:", erro));
  }

  // --- Convites ---

  convidar(quem: Dentro, espacoId: string, corpo: Record<string, unknown>): Convite {
    const { espaco, papel: meu } = this.exigirNoEspaco(quem, espacoId, "admin");
    if (espaco.tipo === "pessoal") throw new ErroDaCentral(409, "O espaço pessoal é só seu. Crie um espaço do time para convidar alguém.");
    const papel = corpo.papel === undefined ? "membro" : lerPapel(corpo.papel);
    if (papel === "dono" && meu !== "dono") throw new ErroDaCentral(403, "Só um dono pode convidar outro dono.");
    const email = typeof corpo.email === "string" && corpo.email.trim() ? lerEmail(corpo.email) : null;
    const conhecida = email && this.contas.porEmail(email);
    if (conhecida && this.espacos.papelDe(espacoId, conhecida.id)) throw new ErroDaCentral(409, "Esta pessoa já está no espaço.");
    const dias = corpo.dias === undefined ? 7 : Number(corpo.dias);
    if (!Number.isInteger(dias) || dias < 1 || dias > 30) throw new ErroDaCentral(400, "O convite pode valer de 1 a 30 dias.");
    const { convite, codigo } = this.convites.criar({ espacoId, papel, email, dias, criadoPor: quem.conta.id });
    this.auditoria.registrar(`convidou alguém como ${papel}`, { contaId: quem.conta.id, espacoId });
    return { ...convite, endereco: `${this.portaria.endereco}/convite/${codigo}` };
  }

  cancelarConvite(quem: Dentro, espacoId: string, conviteId: string): void {
    this.exigirNoEspaco(quem, espacoId, "admin");
    if (!this.convites.cancelar(espacoId, conviteId)) throw new ErroDaCentral(404, "Este convite já foi usado ou cancelado.");
    this.auditoria.registrar("cancelou um convite", { contaId: quem.conta.id, espacoId });
  }

  verConvite(codigo: string): ConvitePublico {
    const convite = this.convites.porCodigo(codigo);
    if (!convite) throw new ErroDaCentral(404, "Convite não encontrado. Confira se o link veio inteiro.");
    const espaco = this.espacos.buscar(convite.espacoId);
    return {
      estado: espaco ? convite.estado : "cancelado",
      espaco: { nome: espaco?.nome ?? "Espaço apagado", cor: espaco?.cor ?? "cinza", pessoas: this.espacos.idsDosMembros(convite.espacoId).length },
      // A foto pede login, e quem abre um convite ainda não tem: ficam as iniciais.
      de: { ...convite.criadoPor, foto: null },
      email: convite.email,
      papel: convite.papel,
      jaTemConta: convite.email !== null && this.contas.porEmail(convite.email) !== null,
    };
  }

  /** Quem já está dentro entra no espaço com a própria conta; quem chega agora cria uma e ganha o espaço pessoal junto. */
  async aceitarConvite(codigo: string, quem: Dentro | null, corpo: Record<string, unknown>, origem: Origem): Promise<Entrada | Conta> {
    const { estado } = this.verConvite(codigo);
    const convite = this.convites.porCodigo(codigo)!;
    if (estado !== "aberto") throw new ErroDaCentral(410, FRASE_DO_ESTADO[estado]);

    if (quem) {
      if (convite.email && convite.email !== quem.conta.email) {
        throw new ErroDaCentral(403, `Este convite é para ${convite.email}. Entre com essa conta para aceitar.`);
      }
      if (!this.espacos.papelDe(convite.espacoId, quem.conta.id)) {
        transacao(this.db, () => this.usarConvite(convite, quem.conta.id));
        this.avisarChegada(convite.espacoId, quem.conta.id);
      }
      this.contas.abriuEspaco(quem.conta.id, convite.espacoId);
      return quem.conta;
    }

    const dados = await this.lerContaNova({ ...corpo, email: corpo.email ?? convite.email });
    if (convite.email && convite.email !== dados.email) throw new ErroDaCentral(403, `Este convite é para ${convite.email}. Use esse e-mail.`);
    if (this.contas.porEmail(dados.email)) {
      throw new ErroDaCentral(409, "Já existe uma conta com este e-mail. Entre com a sua senha e abra o convite de novo.", { jaTemConta: true });
    }
    const conta = transacao(this.db, () => {
      const nova = this.contas.criar({ ...dados, administra: false, comeco: { etapa: "pronto", areas: [] } });
      this.espacos.criar({ nome: "Pessoal", tipo: "pessoal", cor: nova.cor, dono: nova.id });
      this.usarConvite(convite, nova.id);
      this.contas.abriuEspaco(nova.id, convite.espacoId);
      return nova;
    });
    this.avisarChegada(convite.espacoId, conta.id);
    return this.abrirSessao(conta, corpo.lembrar !== false, origem);
  }

  private usarConvite(convite: Convite, contaId: string): void {
    this.convites.usar(convite.id, contaId);
    this.espacos.entrar(convite.espacoId, contaId, convite.papel);
    this.auditoria.registrar(`entrou no espaço como ${convite.papel}`, { contaId, espacoId: convite.espacoId });
  }

  private avisarChegada(espacoId: string, contaId: string): void {
    this.ligados.avisarPessoas(espacoId);
    this.ligados.avisarEspacos([contaId, ...this.espacos.idsDosMembros(espacoId)]);
  }

  // --- Link de senha nova ---

  criarLinkDeSenha(contaId: string, por: string | null): { endereco: string; expiraEm: string } {
    const conta = this.contas.exigir(contaId);
    if (conta.suspensa) throw new ErroDaCentral(409, "Esta conta está suspensa. Reative antes de criar o link.");
    const { codigo, expiraEm } = this.redefinicoes.criar(contaId);
    this.auditoria.registrar(
      por ? `criou um link de senha nova para ${conta.nome}` : `criou pelo terminal um link de senha nova para ${conta.nome}`,
      { contaId: por },
    );
    return { endereco: `${this.portaria.endereco}/redefinir/${codigo}`, expiraEm };
  }

  verLinkDeSenha(codigo: string): { nome: string; email: string } {
    const id = this.redefinicoes.contaDo(codigo);
    const conta = id && this.contas.buscar(id);
    if (!conta || conta.suspensa) throw linkVencido();
    return { nome: conta.nome, email: conta.email };
  }

  async redefinirSenha(codigo: string, corpo: Record<string, unknown>, origem: Origem): Promise<Entrada> {
    const { nome, email } = this.verLinkDeSenha(codigo);
    const senha = await guardarSenha(conferirSenhaNova(corpo.senha, [email, nome]));
    const id = this.redefinicoes.usar(codigo);
    const conta = id && this.contas.buscar(id);
    if (!conta || conta.suspensa) throw linkVencido();
    this.contas.trocarSenha(conta.id, senha);
    this.sessoes.encerrarTodas(conta.id);
    this.conexoes.derrubar({ contaId: conta.id }, "A senha desta conta foi trocada. Entre de novo.");
    this.auditoria.registrar("trocou a senha pelo link", { contaId: conta.id });
    return this.abrirSessao(conta, true, origem);
  }

  // --- Instalação ---

  get nome(): string {
    return this.lerAjuste("nome", () => "Timobot");
  }

  renomear(quem: Dentro, corpo: Record<string, unknown>): string {
    const nome = lerNome(corpo.nome, "Dê um nome a esta instalação.");
    this.db
      .prepare("INSERT INTO instalacao (chave, valor) VALUES ('nome', ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor")
      .run(nome);
    this.auditoria.registrar("mudou o nome da instalação", { contaId: quem.conta.id });
    return nome;
  }

  listarContas(): ContaDaInstalacao[] {
    return this.contas.listar().map((conta) => ({
      ...conta,
      espacos: this.espacos.daConta(conta.id).map(({ id, nome, papel }) => ({ id, nome, papel })),
      sessoes: this.sessoes.quantas(conta.id),
    }));
  }

  suspender(quem: Dentro, contaId: string, suspensa: boolean): Conta {
    if (suspensa && contaId === quem.conta.id) throw new ErroDaCentral(409, "Você não pode suspender a própria conta.");
    const conta = this.contas.suspender(contaId, suspensa);
    if (suspensa) {
      this.sessoes.encerrarTodas(contaId);
      this.redefinicoes.cancelar(contaId);
      this.convites.cancelarDe(contaId);
      this.conexoes.derrubar({ contaId }, "Sua conta foi suspensa. Fale com quem administra este Timobot.");
    }
    this.auditoria.registrar(`${suspensa ? "suspendeu" : "reativou"} a conta de ${conta.nome}`, { contaId: quem.conta.id });
    return conta;
  }

  async saude(): Promise<SaudeDaInstalacao> {
    return {
      versao: this.config.versao,
      endereco: this.portaria.endereco,
      exposto: this.portaria.exposto,
      ligadoDesde: this.ligadoDesde,
      contas: this.contas.quantas(),
      espacos: this.espacos.listar().length,
      ...(await this.medidor.medir()),
      copias: { ultimaEm: this.copias.ultima(), automatica: true },
    };
  }

  /** Quem pode ver a foto de alguém: a própria pessoa, quem divide um espaço com ela e quem administra. */
  podeVerFoto(quem: Dentro, contaId: string): boolean {
    if (quem.conta.id === contaId || quem.conta.administraInstalacao) return true;
    return this.espacos.daConta(quem.conta.id).some((e) => this.espacos.papelDe(e.id, contaId) !== null);
  }

  private nomeDe(contaId: string): string {
    return this.contas.buscar(contaId)?.nome ?? "alguém";
  }

  private lerAjuste(chave: string, inicial: () => string): string {
    const ler = () => this.db.prepare("SELECT valor FROM instalacao WHERE chave = ?").get(chave) as { valor: string } | undefined;
    const guardado = ler();
    if (guardado) return guardado.valor;
    this.db.prepare("INSERT INTO instalacao (chave, valor) VALUES (?, ?) ON CONFLICT DO NOTHING").run(chave, inicial());
    return ler()!.valor;
  }

  /** O que a 0.2 deixou nas preferências, quando esta pasta já era usada por ela. */
  private preferenciasAntigas(): Partial<Preferencias> {
    if (this.antigo) return this.antigo;
    this.antigo = {};
    if (fs.existsSync(this.config.caminhoBanco)) {
      let db: DatabaseSync | null = null;
      try {
        db = new DatabaseSync(this.config.caminhoBanco, { readOnly: true });
        const linha = db.prepare("SELECT dados FROM preferencias WHERE id = 1").get() as { dados: string } | undefined;
        this.antigo = lerJson<Partial<Preferencias>>(linha?.dados, {});
      } catch {
        // Banco de outra coisa ou estragado: a primeira conta começa sem sugestão.
      } finally {
        db?.close();
      }
    }
    return this.antigo;
  }
}

const FRASE_DO_ESTADO: Record<Exclude<Convite["estado"], "aberto">, string> = {
  usado: "Este convite já foi usado. Peça outro a quem convidou você.",
  vencido: "Este convite venceu. Peça outro a quem convidou você.",
  cancelado: "Este convite foi cancelado. Peça outro a quem convidou você.",
};

function linkVencido(): ErroDaCentral {
  return new ErroDaCentral(404, "Este link já foi usado ou venceu. Peça outro a quem administra este Timobot.");
}

function lerPapel(valor: unknown): Papel {
  if (valor === "dono" || valor === "admin" || valor === "membro") return valor;
  throw new ErroDaCentral(400, "Escolha entre membro, admin e dono.");
}

function sortearCodigo(): string {
  const letras = Array.from({ length: 10 }, () => LETRAS_DO_CODIGO[crypto.randomInt(LETRAS_DO_CODIGO.length)]).join("");
  return `${letras.slice(0, 5)}-${letras.slice(5)}`;
}

function limparCodigo(valor: unknown): string {
  return typeof valor === "string" ? valor.toUpperCase().replace(/[^0-9A-Z]/g, "") : "";
}
