import { reservaDoComputador } from "../cerebro/quem-usa-o-computador.ts";
import type { NavegacaoConversa } from "../../compartilhado/tipos.ts";
import type { Barramento } from "../barramento.ts";
import type { GerenciadorAprovacoes, PedidoDeLicenca } from "../cerebro/aprovacoes.ts";
import { FECHANDO } from "../cerebro/paradas.ts";
import type { QuemManda } from "../cerebro/quem-manda.ts";
import { type DadosDaTarefa, explicarTrava, type FonteDeDados } from "../cerebro/trava.ts";
import type { Cofre } from "../cofre.ts";
import type { ConfigServidor } from "../config.ts";
import type { RepoBots } from "../dados/bots.ts";
import type { RepoMensagens } from "../dados/mensagens.ts";
import {
  type AcaoParaConfirmar,
  type ContextoFerramentaComputador,
  executarFerramentaComputador,
  nomeDoSite,
  type ResultadoFerramentaComputador,
} from "./ferramentas.ts";
import { executarFerramentaMesa } from "./mesa-acoes.ts";
import { type ComputadoresDosBots, PessoaNoControle } from "./navegador.ts";
import { marcasDasPastas } from "./rede-da-tarefa.ts";
import { TerminalDaTarefa } from "./terminal.ts";

export interface ServicosDaNavegacao {
  config?: ConfigServidor;
  repoBots: RepoBots;
  repoMensagens: RepoMensagens;
  barramento: Barramento;
  aprovacoes: GerenciadorAprovacoes;
  computadores: ComputadoresDosBots;
  cofre: Cofre;
}

export interface TarefaNoNavegador {
  rodadaId: string;
  botId: string;
  conversaId: string;
  sinal: AbortSignal;
  /** a IA desistiu da ação em curso; a tarefa continua */
  desistencia?: AbortSignal;
  antesDeMostrar?: () => void;
  dados: DadosDaTarefa;
  /** sem isto, vale como quem não administra o espaço */
  quemManda?: QuemManda;
}

export interface SaidaParaConferir extends Omit<AcaoParaConfirmar, "compra"> {
  site: string;
}

type FimDaNavegacao = Exclude<NavegacaoConversa["estado"], "trabalhando">;

const MAX_SITES = 12;
const TEMPO_DA_LEGENDA_MS = 4_000;

/** O que a tarefa leu e não pode seguir para este destino sem a pessoa deixar. Sem destino, vale para tudo. */
export function dadosEmRisco(servicos: Pick<ServicosDaNavegacao, "repoBots">, dados: DadosDaTarefa, destino?: string): FonteDeDados[] {
  return servicos.repoBots.obterPreferencias().travaDeDados ? dados.emRisco(destino) : [];
}

/** Depois que o bot leu algo da pessoa, abrir outro site ou escrever nele depende dela. `null`: pode seguir. */
export async function conferirSaida(
  servicos: ServicosDaNavegacao,
  tarefa: TarefaNoNavegador,
  saida: SaidaParaConferir,
): Promise<string | null> {
  const emRisco = dadosEmRisco(servicos, tarefa.dados, saida.site);
  if (emRisco.length === 0) return null;
  const pedido: PedidoDeLicenca = {
    ...tarefa,
    ferramenta: `saida:${saida.site}`,
    entrada: saida.entrada,
    descricao: { titulo: saida.titulo, detalhe: saida.detalhe },
    motivo: explicarTrava(emRisco),
    comDados: true,
    alcances: [
      { id: "tarefa", rotulo: "Qualquer site, nesta tarefa" },
      { id: "sempre", rotulo: `Sempre em ${saida.site}` },
    ],
  };
  if (saida.ref && servicos.aprovacoes.avaliar(pedido) === "perguntar") {
    pedido.foto = await servicos.computadores.fotoDoPedido(tarefa.botId, saida.ref);
  }
  const decisao = await servicos.aprovacoes.solicitar(pedido);
  if (decisao.behavior === "deny") return decisao.message;
  tarefa.dados.liberar(decisao.alcance === "tarefa" ? "*" : saida.site);
  return null;
}

/**
 * Pesquisa comum vai para o buscador, e não para um site que a página lida escolheu. Só pergunta quando os termos podem
 * estar levando o que foi lido: texto comprido, número longo, endereço, código ou o atalho "!", que troca de buscador.
 */
export function pesquisaComum(termos: string): boolean {
  const palavras = termos.trim().split(/\s+/);
  const algarismos = termos.replace(/\b(?:19|20)\d{2}\b/g, "").replace(/\D/g, "").length;
  return termos.length <= 120 && algarismos <= 6 && !/[!@]|:\/\/|\bwww\./i.test(termos) && palavras.every((p) => p.length <= 24);
}

/** Depois que o bot leu dados da pessoa, os termos de uma pesquisa podem levar esses dados para fora. */
export async function conferirPesquisa(
  servicos: ServicosDaNavegacao,
  tarefa: TarefaNoNavegador,
  termos: string,
): Promise<string | null> {
  const emRisco = dadosEmRisco(servicos, tarefa.dados);
  if (emRisco.length === 0 || tarefa.dados.pesquisaLiberada() || pesquisaComum(termos)) return null;
  const curto = termos.length > 80 ? `${termos.slice(0, 79).trimEnd()}…` : termos;
  const decisao = await servicos.aprovacoes.solicitar({
    ...tarefa,
    ferramenta: "saida:pesquisa",
    entrada: { termos },
    descricao: {
      titulo: `Pesquisar "${curto}" na web?`,
      detalhe: `O bot quer pesquisar na web:\n${termos}`,
    },
    motivo: explicarTrava(emRisco),
    comDados: true,
    alcances: [{ id: "tarefa", rotulo: "Pesquisas, nesta tarefa" }],
  });
  if (decisao.behavior === "deny") return decisao.message;
  if (decisao.alcance === "tarefa") tarefa.dados.liberarPesquisas();
  return null;
}

/** Site com conta no cofre, ou em que a pessoa já mexeu com as próprias mãos, costuma estar logado: o que aparece é dela. */
export function anotarPaginaLida(servicos: ServicosDaNavegacao, tarefa: Pick<TarefaNoNavegador, "botId" | "dados">, endereco: string): void {
  const site = endereco && nomeDoSite(endereco);
  if (!site) return;
  const dela = servicos.cofre.contasDoSite(site).length > 0 || marcasDasPastas(servicos).siteDaPessoa(tarefa.botId, site);
  // O mesmo site com dois nomes só alongaria o aviso do cartão.
  if (dela) tarefa.dados.leu(tarefa.dados.fontes().find((f) => f.site === site) ?? { nome: `a sua conta em ${site}`, site });
}

/**
 * Tudo que acontece em volta do computador durante uma tarefa: o cartão vivo na conversa, as licenças,
 * o login pelo cofre e a anotação do que foi lido. Existe uma por tarefa, a partir da primeira ação.
 */
export class NavegacaoDaTarefa {
  private mensagemId: string | null = null;
  /** o cartão está vivo; fechado, ele é só a linha do que o bot já viu */
  private aberto = false;
  private mostrado = "";
  private readonly sites: string[] = [];
  /** mexeu na área de trabalho: o cartão vale mesmo sem nenhum site */
  private usouMesa = false;
  /** o que o bot disse entre uma ação e outra, embaixo da tela ao vivo */
  private legenda = "";
  private legendadoEm = 0;
  private atividade = "";
  private falha: string | null = null;
  private recusada = false;
  private encerrada = false;
  /** sites em que a pessoa liberou cliques e envios até o fim da tarefa */
  private readonly cliquesLiberados = new Set<string>();
  /** contas do cofre que o site não aceitou nesta tarefa */
  private readonly contasRecusadas = new Set<string>();
  private readonly sitesComLoginRecusado = new Set<string>();
  private terminal: TerminalDaTarefa | null = null;

  constructor(
    private readonly servicos: ServicosDaNavegacao,
    private readonly tarefa: TarefaNoNavegador,
  ) {}

  async usar(
    nome: string,
    args: Record<string, unknown>,
    desistencia?: AbortSignal,
  ): Promise<ResultadoFerramentaComputador> {
    if (nome === "computador_terminal") {
      const config = this.servicos.config ?? this.servicos.computadores.obterConfig();
      this.terminal ??= new TerminalDaTarefa({ ...this.servicos, config }, this.tarefa);
      return this.terminal.executar(args, desistencia);
    }

    const reserva = reservaDoComputador(this.servicos.computadores);
    const reservada = !this.acabou && await reserva.reservar(this.tarefa, desistencia);
    if (!reservada || this.acabou || desistencia?.aborted) {
      return { erro: true, conteudo: [{ type: "text", text:
        "Outra conversa sua está usando o navegador. Siga com o que der sem ele ou avise a pessoa." }] };
    }
    if (
      nome === "computador_tela" ||
      nome === "computador_mouse" ||
      nome === "computador_teclado" ||
      nome === "computador_ajuda"
    ) {
      return executarFerramentaMesa(this.servicos, this.tarefa, nome, args, desistencia, (atividade) => {
        this.usouMesa = true;
        this.contar(atividade);
      });
    }

    const { computadores } = this.servicos;
    this.recusada = false;
    // A página em que o pedido foi feito precisa estar lá quando a pessoa responder.
    const soltar = computadores.segurar(this.tarefa.botId);
    try {
      const resultado = await executarFerramentaComputador(
        computadores,
        this.contextoDaAcao({ ...this.tarefa, desistencia }),
        nome,
        args,
      );
      const { estado, erro } = computadores.resumo(this.tarefa.botId);
      if (estado === "erro" && erro) this.falha = erro;
      else if (resultado.erro && !this.recusada && nome === "computador_abrir") this.falha = "A página não abriu";
      return resultado;
    } finally {
      soltar();
    }
  }

  private contextoDaAcao(tarefa: TarefaNoNavegador): ContextoFerramentaComputador {
    return {
      botId: tarefa.botId,
      fuso: this.servicos.repoBots.obterPreferencias().fuso,
      sinal: tarefa.desistencia ? AbortSignal.any([tarefa.sinal, tarefa.desistencia]) : tarefa.sinal,
      confirmar: (acao) => this.confirmar(tarefa, acao),
      conferirSaida: async (saida) => {
        const recusa = await conferirSaida(this.servicos, tarefa, saida);
        if (recusa) this.recusada = true;
        this.retomar(recusa === null);
        return recusa;
      },
      conferirPesquisa: async (termos) => {
        const recusa = await conferirPesquisa(this.servicos, tarefa, termos);
        if (recusa) this.recusada = true;
        this.retomar(recusa === null);
        return recusa;
      },
      contar: (atividade) => this.contar(atividade),
      leuPagina: (endereco) => this.leuPagina(endereco),
      pessoaNoControle: (assumiu) => this.pessoaNoControle(assumiu),
      entrar: (conta) => this.entrar(tarefa, conta),
    };
  }

  /** a tela do bot está ao vivo na conversa */
  get aoVivo(): boolean {
    return this.aberto && !this.encerrada;
  }

  legendar(texto: string): void {
    if (!this.aoVivo) return;
    this.legenda = texto.trim();
    this.legendadoEm = Date.now();
    this.mostrar();
  }

  /** O bot começou a falar: o cartão vira a linha do que ele já viu, para a resposta não vir embaixo de uma tela viva. */
  descansar(): void {
    if (!this.encerrada) {
      this.fechar("concluido");
      this.terminal?.descansar();
    }
  }

  /** A tarefa acabou. Rotina que preferiu ficar quieta não deixa nem a linha. */
  encerrar(fim: FimDaNavegacao, opcoes: { quieto?: boolean; atividade?: string } = {}): void {
    this.encerrada = true;
    reservaDoComputador(this.servicos.computadores).liberar(this.tarefa);
    this.terminal?.encerrar(fim, opcoes.quieto === true);
    if (opcoes.quieto) this.retirar();
    else this.fechar(fim, opcoes.atividade);
  }

  /** Vira uma linha com os sites, ou some se não há nada para contar. */
  private fechar(fim: FimDaNavegacao, atividade?: string): void {
    if (!this.aberto) return;
    const nadaAberto = this.sites.length === 0 && !this.usouMesa;
    if (nadaAberto && !this.falha) return this.retirar();
    const estado = fim === "concluido" && nadaAberto ? "erro" : fim;
    this.gravar({
      estado,
      atividade: atividade ?? (estado === "erro" ? (this.falha ?? "A tarefa parou no meio") : ""),
      sites: this.sites,
      terminadoEm: new Date().toISOString(),
    });
  }

  private retirar(id = this.mensagemId): void {
    if (!id) return;
    this.servicos.repoMensagens.remover(id);
    this.servicos.barramento.emitir({ tipo: "mensagem.removida", id, conversaId: this.tarefa.conversaId });
    if (id !== this.mensagemId) return;
    this.mensagemId = null;
    this.aberto = false;
  }

  /** Uma ação que ainda estava no ar não pode reabrir o cartão nem levá-lo para o fim da conversa. */
  private get acabou(): boolean {
    return this.encerrada || this.tarefa.sinal.aborted;
  }

  /** O cartão e o personagem contam a mesma coisa. Com um pedido aberto, quem manda é o "esperando". */
  private contar(atividade: string): void {
    if (this.acabou) return;
    const { repoBots, barramento } = this.servicos;
    this.atividade = atividade.length > 90 ? `${atividade.slice(0, 89).trimEnd()}…` : atividade;
    if (Date.now() - this.legendadoEm > TEMPO_DA_LEGENDA_MS) this.legenda = "";
    const vivo = repoBots.estadoVivo(this.tarefa.botId, this.tarefa.conversaId);
    if (vivo.estado !== "esperando" && (vivo.estado !== "trabalhando" || vivo.atividade !== this.atividade)) {
      const bot = repoBots.definirEstadoVivo(this.tarefa.botId, "trabalhando", this.atividade, this.tarefa.conversaId);
      if (bot) barramento.emitir({ tipo: "bot", bot });
    }
    this.mostrar();
  }

  /** A pessoa respondeu. Com o sim, a ação que estava esperando continua e volta a ser ela que aparece. */
  private retomar(permitiu: boolean): void {
    if (permitiu && this.atividade) this.contar(this.atividade);
    else this.mostrar();
  }

  /** O cartão vivo acompanha o fim da conversa: se algo entrou depois dele, ele desce para baixo disso. */
  private mostrar(): void {
    if (this.acabou) return;
    const ultrapassado =
      this.mensagemId && this.servicos.repoMensagens.temAlgoDepois(this.mensagemId, this.tarefa.rodadaId)
        ? this.mensagemId
        : null;
    const mostrado = `${this.sites.length} ${this.atividade} ${this.legenda}`;
    if (this.aberto && !ultrapassado && mostrado === this.mostrado) return;
    this.mostrado = mostrado;
    if (ultrapassado) this.mensagemId = null;
    this.gravar({
      estado: "trabalhando",
      atividade: this.atividade,
      ...(this.legenda && { legenda: this.legenda }),
      sites: this.sites,
      terminadoEm: null,
    });
    if (ultrapassado) this.retirar(ultrapassado);
  }

  private gravar(navegador: NavegacaoConversa): void {
    const { repoMensagens, barramento } = this.servicos;
    this.aberto = navegador.estado === "trabalhando";
    let mensagem = this.mensagemId ? repoMensagens.atualizarNavegador(this.mensagemId, navegador) : null;
    if (!this.mensagemId) {
      this.tarefa.antesDeMostrar?.();
      mensagem = repoMensagens.criar({
        conversaId: this.tarefa.conversaId,
        autor: "bot",
        botId: this.tarefa.botId,
        tipo: "navegador",
        navegador,
        rodadaId: this.tarefa.rodadaId,
      });
      this.mensagemId = mensagem.id;
    }
    if (mensagem) barramento.emitir({ tipo: "mensagem", mensagem });
  }

  private leuPagina(endereco: string): void {
    const site = nomeDoSite(endereco);
    if (!endereco || !site) return;
    if (!this.sites.includes(site) && this.sites.length < MAX_SITES) {
      this.sites.push(site);
      this.mostrar();
    }
    anotarPaginaLida(this.servicos, this.tarefa, endereco);
  }

  private pessoaNoControle(assumiu: boolean): void {
    const bot = this.servicos.repoBots.definirEstadoVivo(
      this.tarefa.botId,
      assumiu ? "esperando" : "trabalhando",
      assumiu ? "Esperando você devolver o computador" : "Continuando",
      this.tarefa.conversaId,
    );
    if (bot) this.servicos.barramento.emitir({ tipo: "bot", bot });
    // Sem cartão ainda, a pessoa não teria onde ver que o bot está esperando nem como devolver.
    this.atividade ||= "Usando o computador";
    this.mostrar();
    if (!assumiu) {
      const site = nomeDoSite(this.servicos.computadores.resumo(this.tarefa.botId).endereco);
      this.tarefa.dados.leu({ nome: `o que você deixou aberto em ${site}`, site });
    }
  }

  private async confirmar(
    tarefa: TarefaNoNavegador,
    acao: AcaoParaConfirmar,
  ): Promise<{ permitir: boolean; motivo?: string }> {
    const { aprovacoes, computadores } = this.servicos;
    const site = String(acao.entrada.site ?? "este site");
    const emRisco = dadosEmRisco(this.servicos, tarefa.dados, site);
    if (!acao.compra && emRisco.length === 0 && this.cliquesLiberados.has(site)) return { permitir: true };

    const pedido: PedidoDeLicenca = {
      ...tarefa,
      ferramenta: `computador:${site}`,
      entrada: acao.entrada,
      descricao: { titulo: acao.titulo, detalhe: acao.detalhe },
      motivo: emRisco.length > 0 ? explicarTrava(emRisco) : undefined,
      comDados: emRisco.length > 0,
      semRegra: acao.compra,
      alcances: [
        { id: "tarefa", rotulo: `Em ${site}, nesta tarefa` },
        { id: "sempre", rotulo: `Sempre em ${site}` },
      ],
    };
    if (acao.ref && aprovacoes.avaliar(pedido) === "perguntar") {
      pedido.foto = await computadores.fotoDoPedido(tarefa.botId, acao.ref);
    }
    const decisao = await aprovacoes.solicitar(pedido);
    this.retomar(decisao.behavior === "allow");
    if (decisao.behavior === "deny") {
      this.recusada = true;
      return { permitir: false, motivo: decisao.message };
    }
    if (decisao.alcance === "tarefa") this.cliquesLiberados.add(site);
    if (emRisco.length > 0) tarefa.dados.liberar(site);
    return { permitir: true };
  }

  /** O bot pediu para entrar na conta da pessoa no site aberto. A senha vai do cofre, ou do cartão, para a página. */
  private async entrar(tarefa: TarefaNoNavegador, nomeDaConta: string): Promise<{ texto: string; erro?: boolean }> {
    const { aprovacoes, computadores, cofre } = this.servicos;
    const { botId } = tarefa;

    const aberto = computadores.siteAberto(botId);
    if (!aberto) return { texto: "Abra primeiro a tela de login do site com computador_abrir.", erro: true };
    const site = aberto.host.replace(/^www\./, "");
    if (!aberto.seguro) {
      return { texto: `${site} não usa conexão protegida (https). A senha não é preenchida em página assim.`, erro: true };
    }
    const tela = await computadores.telaDeLogin(botId, site);
    if (tela !== "entrar") {
      const motivo =
        tela === "cadastro"
          ? "Esta tela é de criar conta ou trocar senha, e isso é com a pessoa."
          : "Não achei os campos de usuário e senha nesta página. Abra a tela de login do site e chame de novo.";
      return { texto: motivo, erro: true };
    }
    this.contar(`Entrando em ${site}`);

    const guardadas = cofre.contasDoSite(site);
    let contas = guardadas.filter((c) => !this.contasRecusadas.has(c.id));
    if (nomeDaConta) {
      const pedida = contas.filter((c) => c.nome.toLowerCase() === nomeDaConta.toLowerCase());
      if (pedida.length > 0) contas = pedida;
    }
    if (contas.length > 1) {
      const nomes = contas.map((c) => `"${c.nome}"`).join(", ");
      return {
        texto: `Há mais de uma conta guardada para ${site}: ${nomes}. Pergunte à pessoa qual usar e chame de novo com o nome em conta.`,
        erro: true,
      };
    }

    const foto = await computadores.fotoDoPedido(botId);
    const [conta] = contas;
    if (conta) {
      const decisao = await aprovacoes.solicitar({
        ...tarefa,
        ferramenta: `cofre:${conta.id}@${site}`,
        entrada: { conta: conta.nome, usuario: conta.usuario, site },
        descricao: {
          // Conta guardada pelo cartão leva o nome do próprio site: repetir não ajuda ninguém.
          titulo: conta.nome.startsWith(site) ? `Entrar em ${site}` : `Entrar em ${site} com a conta ${conta.nome}`,
          detalhe: `${conta.usuario ? `Usuário ${conta.usuario}. ` : ""}A senha vai do cofre direto para a página, e o bot não vê.`,
        },
        alcances: [{ id: "sempre", rotulo: `Sempre em ${site}` }],
        foto,
      });
      this.retomar(decisao.behavior === "allow");
      if (decisao.behavior === "deny") {
        this.recusada = true;
        return { texto: `${decisao.message} Siga sem entrar na conta ou pergunte o que fazer.`, erro: true };
      }
      const fim = await computadores.preencherLogin(botId, {
        site,
        usuario: conta.usuario ?? "",
        senha: cofre.lerValorInterno(conta.id) ?? "",
      });
      if (fim === "recusou") this.contasRecusadas.add(conta.id);
      return this.contarLogin(fim, site);
    }

    // Nenhuma conta guardada, ou a que havia não serviu: quem tem a senha é a pessoa.
    const antiga = guardadas.find((c) => this.contasRecusadas.has(c.id));
    const pedido = await aprovacoes.pedirLogin({
      ...tarefa,
      site,
      usuario: antiga?.usuario ?? "",
      aviso: antiga
        ? "A senha guardada não funcionou. Digite a atual."
        : this.sitesComLoginRecusado.has(site)
          ? "Não funcionou. Confira o usuário e a senha."
          : null,
      foto,
    });
    this.retomar(pedido.tipo === "conta");
    if (pedido.tipo === "recusado") {
      this.recusada = true;
      return { texto: `${pedido.motivo} Siga sem entrar na conta ou pergunte o que fazer.`, erro: true };
    }
    // Ela já está com o controle: daqui em diante é esperar devolver e ler a página de novo.
    if (pedido.tipo === "pessoa") throw new PessoaNoControle();

    const { usuario, senha, guardar } = pedido.conta;
    const fim = await computadores.preencherLogin(botId, { site, usuario, senha });
    if (fim === "recusou") this.sitesComLoginRecusado.add(site);
    // Só vai para o cofre depois de funcionar: senha errada guardada atrapalharia a próxima vez.
    if (guardar && fim === "entrou") cofre.guardarConta({ site, usuario, senha });
    return this.contarLogin(fim, site);
  }

  private contarLogin(fim: "entrou" | "recusou" | "sem_senha", site: string): { texto: string } {
    if (fim === "entrou") {
      this.tarefa.dados.leu({ nome: `a sua conta em ${site}`, site });
      return {
        texto: `Usuário e senha enviados em ${site}, e a página saiu da tela de login. Se ela pedir código ou captcha, peça para a pessoa abrir o computador e assumir o controle.`,
      };
    }
    if (fim === "recusou") {
      return {
        texto: `Usuário e senha enviados em ${site}, mas a página continua na tela de login. Veja abaixo o que ela diz. Se for senha errada, chame computador_entrar de novo: a pessoa digita a certa. Se for captcha ou código, peça para ela assumir o controle.`,
      };
    }
    return {
      texto: `O usuário foi preenchido em ${site}, mas o campo de senha não apareceu. Veja a leitura e, se for o caso, chame computador_entrar de novo.`,
    };
  }
}

/** Texto do fim quando a tarefa foi interrompida, conforme quem interrompeu. */
export function motivoDaParada(sinal: AbortSignal): string {
  return sinal.reason === FECHANDO ? "O Timobot foi fechado no meio da tarefa" : "Você parou a tarefa";
}
