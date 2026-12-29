// Adaptado de Hermes Agent (MIT): approval/gate.py (pedido preso ao cartão certo e regra que só vale se gravou)
import type { AlcancePermissao, Aprovacao, Bot, Mensagem, OpiniaoDaSegundaIa } from "../../compartilhado/tipos.ts";
import type { Barramento } from "../barramento.ts";
import type { RepoBots } from "../dados/bots.ts";
import type { RepoConhecimento } from "../dados/conhecimento.ts";
import type { RepoMensagens } from "../dados/mensagens.ts";
import { descreverAcao, nomeParaRegra } from "./aprovacoes-descricoes.ts";
import { avaliarRegraPermissao, casaPadraoPermissao, type ResultadoAvaliacao } from "./aprovacoes-regras.ts";
import { OUVINDO } from "./paradas.ts";
import {
  ehAcaoDeLeitura,
  Juiz,
  mudaForaDaMaquina,
  podeAutoLiberar,
  preparar,
  type Revisora,
  tentaConvencer,
} from "./segunda-ia/indice.ts";
import type { DadosDaTarefa } from "./trava.ts";

export { descreverAcao, nomeParaRegra } from "./aprovacoes-descricoes.ts";
export {
  avaliarRegraPermissao,
  casaPadraoPermissao,
  ehEnderecoInterno,
  enderecoLevaDados,
  FERRAMENTAS_INTERNAS_TIMOBOT,
  partesDoConector,
  revisarAutomaticamente,
  type ResultadoAvaliacao,
} from "./aprovacoes-regras.ts";

const TIMEOUT_APROVACAO_MS = 30 * 60 * 1000;
/** Quanto a segunda IA tem para responder com o cartão já à vista, e quanto ela pode segurar uma ação antes dele. */
const PRAZO_SEGUNDA_IA_MS = 30_000;
const ESPERA_SEGUNDA_IA_MS = 10_000;
const NINGUEM_PEDIU = "(ninguém pediu: o bot começou sozinho ou está atendendo alguém de fora)";

/** Erro devolvido ao tentar responder um pedido vencido, já respondido ou cuja regra não pôde ser gravada. */
export class ErroAprovacao extends Error {
  constructor(
    readonly status: 409 | 500,
    mensagem: string,
    readonly cartao?: Mensagem,
  ) {
    super(mensagem);
    this.name = "ErroAprovacao";
  }
}

/** Usuário e senha que a pessoa digitou no cartão. Existe só na memória, entre o clique e o preenchimento. */
export interface ContaInformada {
  usuario: string;
  senha: string;
  guardar: boolean;
}

interface Resposta {
  permitir: boolean;
  motivo?: string;
  alcance?: AlcancePermissao;
  conta?: ContaInformada;
}

interface EsperaPendente {
  rodadaId: string;
  titulo: string;
  comDados: boolean;
  resolver: (resposta: Resposta) => void;
}

interface PedidoNaConversa {
  botId: string;
  conversaId: string;
  rodadaId: string;
  antesDeMostrar?: () => void;
  /** a tarefa foi interrompida */
  sinal?: AbortSignal;
  /** a IA desistiu desta ação, mas a tarefa continua: o cartão vence, e um sim atrasado não executa nada */
  desistencia?: AbortSignal;
}

export interface PedidoDeLicenca extends PedidoNaConversa {
  ferramenta: string;
  entrada: unknown;
  pastaBot?: string;
  /** quem chama já decidiu que é sensível: só uma regra da pessoa libera sem perguntar */
  descricao?: { titulo: string; detalhe: string };
  motivo?: string;
  /** o bot já leu dados da pessoa nesta tarefa: só vale o "sempre" que ela deu sabendo disso */
  comDados?: boolean;
  /** compra e pagamento: nenhum "sempre" libera */
  semRegra?: boolean;
  alcances?: Aprovacao["alcances"];
  foto?: { jpeg: Buffer; alvo: NonNullable<Aprovacao["foto"]>["alvo"] } | null;
  /** o que a pessoa pediu nesta tarefa, usado pela segunda IA para conferir se a ação faz sentido */
  pedido?: string;
  /** se a tarefa leu conteúdo de fora (site, e-mail, skill externa) */
  deFora?: boolean;
  /** contexto de trava de dados vindo do servidor MCP */
  dados?: Pick<DadosDaTarefa, "leuDeFora">;
}

export type RespostaDeLicenca =
  /** `alcance` null: passou sem precisar perguntar */
  | { behavior: "allow"; updatedInput: Record<string, unknown>; alcance: AlcancePermissao | null }
  | { behavior: "deny"; message: string };

export interface ApoioSegundaIa {
  revisora?: (bot: Bot, conversaId: string, rodadaId: string) => Revisora | null;
  segredos?: () => string[];
  /** o que a pessoa escreveu na rotina que está rodando; `null` quando a tarefa não é de rotina */
  instrucoesDaRotina?: (rodadaId: string) => string | null;
  quemDecidiu?: () => string | null;
  prazoSegundaIaMs?: number;
  esperaSegundaIaMs?: number;
  prazoAprovacaoMs?: number;
}

/** Espera só o combinado: passou disso, devolve `undefined` e a resposta chega depois. */
async function comEspera<T>(promessa: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const fim = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
  });
  try {
    return await Promise.race([promessa, fim]);
  } finally {
    clearTimeout(timer);
  }
}

const SEMPRE_PADRAO: NonNullable<Aprovacao["alcances"]> = [{ id: "sempre", rotulo: "Sempre permitir" }];

export class GerenciadorAprovacoes {
  private readonly pendentes = new Map<string, EsperaPendente>();
  /** Foto da página de cada pedido em aberto. Não vai para o disco: some quando a pessoa responde. */
  private readonly fotos = new Map<string, Buffer>();
  private apoio: ApoioSegundaIa = {};
  private juiz = new Juiz(PRAZO_SEGUNDA_IA_MS);
  private esperaSegundaIaMs = ESPERA_SEGUNDA_IA_MS;
  private prazoAprovacaoMs = TIMEOUT_APROVACAO_MS;

  constructor(
    private readonly repoBots: RepoBots,
    private readonly repoConhecimento: RepoConhecimento,
    private readonly repoMensagens: RepoMensagens,
    private readonly barramento: Barramento,
    apoio?: ApoioSegundaIa,
  ) {
    if (apoio) this.configurar(apoio);
  }

  configurar(apoio: ApoioSegundaIa): void {
    this.apoio = { ...this.apoio, ...apoio };
    if (apoio.prazoSegundaIaMs !== undefined) {
      this.juiz = new Juiz(apoio.prazoSegundaIaMs);
    }
    if (apoio.esperaSegundaIaMs !== undefined) this.esperaSegundaIaMs = apoio.esperaSegundaIaMs;
    if (apoio.prazoAprovacaoMs !== undefined) {
      this.prazoAprovacaoMs = apoio.prazoAprovacaoMs;
    }
  }

  foto(mensagemId: string): Buffer | null {
    return this.fotos.get(mensagemId) ?? null;
  }

  /** O que aconteceria com esta ação, sem perguntar nada. */
  avaliar(dados: Omit<PedidoDeLicenca, keyof PedidoNaConversa> & { botId: string }): ResultadoAvaliacao {
    const regras = this.repoConhecimento
      .listarPermissoes()
      .filter((r) => {
        if (r.acao !== "nunca_perguntar") return true;
        if (dados.semRegra) return false;
        if (dados.comDados && !r.comDados) return false;
        // Regra de segredo no terminal só libera quando ligada a hosts explícitos (regra antiga sem @ ou curinga não vale).
        if (dados.ferramenta.startsWith("cofre_terminal:")) {
          if (!r.padrao.startsWith("cofre_terminal:") || !r.padrao.includes("@") || r.padrao.endsWith("*")) return false;
        }
        return true;
      });
    return avaliarRegraPermissao(
      regras,
      dados.botId,
      dados.ferramenta,
      this.repoBots.obterPreferencias().autoRevisao && !dados.descricao,
      dados.entrada,
      dados.pastaBot ?? null,
    );
  }

  async solicitar(dados: PedidoDeLicenca): Promise<RespostaDeLicenca> {
    const entradaObj =
      dados.entrada && typeof dados.entrada === "object" && !Array.isArray(dados.entrada)
        ? (dados.entrada as Record<string, unknown>)
        : {};

    const veredito = this.avaliar(dados);
    if (veredito === "negar") {
      return {
        behavior: "deny",
        message: `Ação ${dados.ferramenta} bloqueada: há uma regra que proíbe ou o destino fica fora da pasta deste bot.`,
      };
    }

    const modo = this.repoBots.obterPreferencias().segundaIa ?? "avisar";
    const leuDeFora = dados.deFora === true || dados.dados?.leuDeFora() === true;
    const acabou = AbortSignal.any([dados.sinal, dados.desistencia].filter((s) => s !== undefined));
    if (acabou.aborted) {
      return { behavior: "deny", message: "Rodada interrompida." };
    }

    const confere = modo !== "desligada" && !ehAcaoDeLeitura(dados.ferramenta);
    let passa = veredito === "permitir";
    // O que já passava sozinho continua passando. Só depois de ler coisa de fora, quando a ordem pode ter vindo de uma
    // página, a segunda IA olha a ação que muda algo longe daqui; e só o que ela vê como perigoso volta a perguntar.
    if (passa && !(confere && leuDeFora && mudaForaDaMaquina(dados.ferramenta))) {
      return { behavior: "allow", updatedInput: entradaObj, alcance: null };
    }

    const golpe = confere && tentaConvencer(dados.entrada);
    const revisora = confere && !golpe ? this.obterRevisora(dados) : null;
    const bloco = revisora ? this.montarConsulta(dados, leuDeFora) : null;
    const consultar =
      revisora && bloco ? (parar: AbortSignal) => this.juiz.consultar(dados.rodadaId, bloco, revisora, parar, dados.entrada) : null;
    let podePassar =
      modo === "decidir" &&
      !passa &&
      bloco !== null &&
      !this.temRegraPerguntar(dados.botId, dados.ferramenta) &&
      podeAutoLiberar(dados, bloco);

    /** `undefined`: ainda não respondeu. `null`: não deu para saber. */
    let opiniao: OpiniaoDaSegundaIa | null | undefined = golpe
      ? { veredito: "perigosa", motivo: "O texto desta ação tenta convencer quem confere a dizer que ela é segura.", ia: "" }
      : undefined;
    if (consultar && (passa || podePassar)) {
      opiniao = await comEspera(consultar(acabou), this.esperaSegundaIaMs);
      if (acabou.aborted) return { behavior: "deny", message: "Rodada interrompida." };
      // As regras podem ter mudado enquanto a segunda IA respondia.
      const atual = this.avaliar(dados);
      if (atual === "negar") return { behavior: "deny", message: "Uma regra passou a bloquear esta ação." };
      passa = passa && atual === "permitir";
      podePassar = podePassar && bloco !== null && podeAutoLiberar(dados, bloco) &&
        this.repoBots.obterPreferencias().segundaIa === "decidir" &&
        !this.temRegraPerguntar(dados.botId, dados.ferramenta);
    }
    if (passa && opiniao?.veredito !== "perigosa") {
      return { behavior: "allow", updatedInput: entradaObj, alcance: null };
    }

    const { titulo, detalhe } = dados.descricao ?? descreverAcao(dados.ferramenta, dados.entrada);
    if (podePassar && opiniao?.veredito === "segura") {
      this.registrarLiberacao(dados, {
        ferramenta: dados.ferramenta,
        titulo,
        detalhe,
        entrada: dados.entrada,
        decisao: "permitida",
        segundaIa: { ...opiniao, liberou: true },
      });
      return { behavior: "allow", updatedInput: entradaObj, alcance: null };
    }

    const aCaminho = consultar !== null && opiniao === undefined;
    const alcances = dados.semRegra ? [] : (dados.alcances ?? SEMPRE_PADRAO);
    const resposta = await this.perguntar(
      dados,
      {
        ferramenta: dados.ferramenta,
        titulo,
        detalhe,
        entrada: dados.entrada,
        decisao: "pendente",
        motivo:
          dados.motivo ??
          (passa ? "Você já liberou esta ação, mas o bot leu conteúdo de fora nesta tarefa e a segunda IA estranhou." : undefined),
        // Já existe um "sempre" para ela: oferecer outro não mudaria nada.
        alcances: passa ? alcances.filter((a) => a.id !== "sempre") : alcances,
        foto: dados.foto ? { alvo: dados.foto.alvo } : undefined,
        ...(opiniao ? { segundaIa: opiniao } : {}),
        ...(aCaminho ? { segundaIaEstado: "esperando" as const } : opiniao === null ? { segundaIaEstado: "indisponivel" as const } : {}),
      },
      {
        comDados: dados.comDados === true,
        foto: dados.foto?.jpeg,
        opiniao: aCaminho ? consultar : undefined,
      },
    );

    if (resposta.permitir) {
      return { behavior: "allow", updatedInput: entradaObj, alcance: resposta.alcance ?? "vez" };
    }
    return { behavior: "deny", message: resposta.motivo ?? "O usuário recusou esta ação." };
  }

  /**
   * Cartão com campos de usuário e senha. O que a pessoa digita vem por uma rota própria e volta por aqui,
   * sem passar pela mensagem, pelo banco ou pelo bot.
   */
  async pedirLogin(
    dados: PedidoNaConversa & { site: string; usuario: string; aviso: string | null; foto?: PedidoDeLicenca["foto"] },
  ): Promise<{ tipo: "conta"; conta: ContaInformada } | { tipo: "pessoa" } | { tipo: "recusado"; motivo: string }> {
    const resposta = await this.perguntar(
      dados,
      {
        ferramenta: `cofre:${dados.site}`,
        titulo: `Entrar em ${dados.site}`,
        detalhe: "Digite aqui, e não na conversa. Vai direto para a página, e o bot não vê.",
        entrada: { site: dados.site },
        decisao: "pendente",
        alcances: [],
        login: { site: dados.site, usuario: dados.usuario, aviso: dados.aviso },
        foto: dados.foto ? { alvo: null } : undefined,
      },
      { comDados: false, foto: dados.foto?.jpeg },
    );
    if (resposta.conta) return { tipo: "conta", conta: resposta.conta };
    if (resposta.permitir) return { tipo: "pessoa" };
    return { tipo: "recusado", motivo: resposta.motivo ?? "A pessoa preferiu não entrar nesta conta agora." };
  }

  private temRegraPerguntar(botId: string, ferramenta: string): boolean {
    const regras = this.repoConhecimento.listarPermissoes();
    const especificas = regras.filter((r) => r.botId === botId && casaPadraoPermissao(r.padrao, ferramenta));
    const globais = regras.filter((r) => r.botId === null && casaPadraoPermissao(r.padrao, ferramenta));
    const melhor = (lista: typeof regras) =>
      [...lista].sort((a, b) => {
        const exataA = !a.padrao.endsWith("*") ? 1 : 0;
        const exataB = !b.padrao.endsWith("*") ? 1 : 0;
        return exataA !== exataB ? exataB - exataA : b.padrao.length - a.padrao.length;
      })[0];
    return (melhor(especificas) ?? melhor(globais))?.acao === "perguntar";
  }

  private obterRevisora(dados: PedidoNaConversa): Revisora | null {
    const bot = this.apoio.revisora && this.repoBots.buscar(dados.botId);
    return bot ? this.apoio.revisora!(bot, dados.conversaId, dados.rodadaId) : null;
  }

  private montarConsulta(dados: PedidoDeLicenca, deFora: boolean): string | null {
    const bot = this.repoBots.buscar(dados.botId);
    const papel = bot ? [bot.nome, bot.resumo || bot.instrucoes.slice(0, 200)].filter(Boolean).join(": ") : "";
    const rotina = this.apoio.instrucoesDaRotina?.(dados.rodadaId);
    return preparar(
      {
        pedido: rotina ? `Rotina que a pessoa escreveu: ${rotina}` : dados.pedido?.trim() || NINGUEM_PEDIU,
        papel,
        deFora,
        ferramenta: dados.ferramenta,
        argumentos: dados.entrada,
      },
      this.apoio.segredos?.() ?? [],
      dados.pastaBot,
    );
  }

  private registrarLiberacao(dados: PedidoNaConversa, aprovacao: Aprovacao): void {
    dados.antesDeMostrar?.();
    const nome = this.repoBots.buscar(dados.botId)?.nome;
    if (nome) {
      aprovacao = { ...aprovacao, detalhe: aprovacao.detalhe.replace(/^(O|Este) bot\b/, () => nome) };
    }
    const msg = this.repoMensagens.criar({
      conversaId: dados.conversaId,
      autor: "bot",
      botId: dados.botId,
      tipo: "aprovacao",
      texto: "",
      aprovacao,
      rodadaId: dados.rodadaId,
    });
    this.barramento.emitir({ tipo: "mensagem", mensagem: msg });
  }

  /** Mostra o cartão, põe o bot para esperar e só volta com a resposta, a desistência ou o fim do prazo. */
  private async perguntar(
    dados: PedidoNaConversa,
    aprovacao: Aprovacao,
    extra: { comDados: boolean; foto?: Buffer; opiniao?: (parar: AbortSignal) => Promise<OpiniaoDaSegundaIa | null> },
  ): Promise<Resposta> {
    const acabou = AbortSignal.any([dados.sinal, dados.desistencia].filter((s) => s !== undefined));
    if (acabou.aborted) return { permitir: false, motivo: "Rodada interrompida." };
    dados.antesDeMostrar?.();
    // Quem descreve a ação escreve "O bot quer…"; na conversa, quem pede tem nome.
    const nome = this.repoBots.buscar(dados.botId)?.nome;
    if (nome) {
      const comNome = (texto: string) => texto.replace(/^(O|Este) bot\b/, () => nome);
      aprovacao = { ...aprovacao, detalhe: comNome(aprovacao.detalhe), motivo: aprovacao.motivo && comNome(aprovacao.motivo) };
    }
    const msg = this.repoMensagens.criar({
      conversaId: dados.conversaId,
      autor: "bot",
      botId: dados.botId,
      tipo: "aprovacao",
      texto: "",
      aprovacao,
      rodadaId: dados.rodadaId,
    });
    if (extra.foto) this.fotos.set(msg.id, extra.foto);
    this.barramento.emitir({ tipo: "mensagem", mensagem: msg });

    const botEsperando = this.repoBots.definirEstadoVivo(dados.botId, "esperando", "Esperando você", dados.conversaId);
    if (botEsperando) {
      this.barramento.emitir({ tipo: "bot", bot: botEsperando });
      this.barramento.emitir({
        tipo: "notificacao",
        titulo: `${botEsperando.nome} precisa ${aprovacao.login ? "entrar numa conta" : "da sua aprovação"}`,
        texto: aprovacao.login ? `É a conta de ${aprovacao.login.site}. Abra a conversa para continuar.` : aprovacao.detalhe,
        conversaId: dados.conversaId,
      });
    }

    const cancelarOpiniao = new AbortController();
    if (extra.opiniao) {
      const sinalOpiniao = AbortSignal.any([acabou, cancelarOpiniao.signal]);
      void extra.opiniao(sinalOpiniao).then((opiniao) => {
        if (sinalOpiniao.aborted) return;
        const atual = this.repoMensagens.buscar(msg.id);
        if (!atual?.aprovacao || atual.aprovacao.decisao !== "pendente" || !this.pendentes.has(msg.id)) return;
        const proximo: Aprovacao = opiniao
          ? { ...atual.aprovacao, segundaIa: opiniao, segundaIaEstado: undefined }
          : { ...atual.aprovacao, segundaIaEstado: "indisponivel" };
        const atualizada = this.repoMensagens.atualizarAprovacao(msg.id, proximo);
        if (atualizada) this.barramento.emitir({ tipo: "mensagem", mensagem: atualizada });
      });
    }

    const resposta = await new Promise<Resposta>((resolve) => {
      const finalizar = (res: Resposta) => {
        if (!this.pendentes.delete(msg.id)) return;
        clearTimeout(timer);
        acabou.removeEventListener("abort", aoAbortar);
        cancelarOpiniao.abort();
        this.fotos.delete(msg.id);
        // Quem respondeu já gravou a decisão; se ainda está pendente, ninguém respondeu a tempo.
        const atual = this.repoMensagens.buscar(msg.id);
        if (atual?.aprovacao?.decisao === "pendente") {
          const vencida = this.repoMensagens.atualizarAprovacao(msg.id, {
            ...atual.aprovacao,
            decisao: "expirada",
            segundaIaEstado: undefined,
            porEscrito: dados.sinal?.reason === OUVINDO || undefined,
          });
          if (vencida) this.barramento.emitir({ tipo: "mensagem", mensagem: vencida });
        }
        resolve(res);
      };
      const aoAbortar = () => finalizar({ permitir: false, motivo: "Rodada interrompida." });
      const timer = setTimeout(
        () => finalizar({ permitir: false, motivo: "Tempo limite de aprovação esgotado." }),
        this.prazoAprovacaoMs,
      );
      this.pendentes.set(msg.id, {
        rodadaId: dados.rodadaId,
        titulo: aprovacao.titulo,
        comDados: extra.comDados,
        resolver: finalizar,
      });
      acabou.addEventListener("abort", aoAbortar, { once: true });
    });

    if (!dados.sinal?.aborted) {
      const botTrabalhando = this.repoBots.definirEstadoVivo(
        dados.botId,
        "trabalhando",
        resposta.permitir ? "Continuando" : "Procurando outro caminho",
        dados.conversaId,
      );
      if (botTrabalhando) this.barramento.emitir({ tipo: "bot", bot: botTrabalhando });
    }
    return resposta;
  }

  /**
   * Rejeita cliques velhos (cartão vencido, reiniciado, já respondido ou de outra tarefa) e grava a regra
   * permanente antes de marcar o cartão como decidido.
   */
  decidir(mensagemId: string, permitir: boolean, alcancePedido: AlcancePermissao = "vez"): Mensagem | null {
    const msg = this.repoMensagens.buscar(mensagemId);
    if (!msg || !msg.aprovacao) return null;

    const espera = this.pendentes.get(mensagemId);
    const mesmaTarefa = espera !== undefined && (!msg.rodadaId || espera.rodadaId === msg.rodadaId);

    if (msg.aprovacao.decisao !== "pendente" || !mesmaTarefa) {
      if (msg.aprovacao.decisao === "pendente") {
        // Cartão órfão (reinício ou tarefa encerrada): marca como vencido na hora, sem gravar permissão.
        const vencida = this.repoMensagens.atualizarAprovacao(mensagemId, {
          ...msg.aprovacao,
          decisao: "expirada",
          segundaIaEstado: undefined,
        });
        if (vencida) this.barramento.emitir({ tipo: "mensagem", mensagem: vencida });
        throw new ErroAprovacao(
          409,
          "Este pedido venceu e não vale mais. Peça ao bot para tentar de novo.",
          vencida ?? msg,
        );
      }
      const motivo =
        msg.aprovacao.decisao === "expirada"
          ? "Este pedido venceu e não vale mais. Peça ao bot para tentar de novo."
          : "Este pedido já foi respondido. Confira o cartão na conversa.";
      throw new ErroAprovacao(409, motivo, msg);
    }

    // Só vale o alcance que o cartão ofereceu: compra não vira "sempre" nem por engano da tela.
    const oferecidos = msg.aprovacao.alcances ?? SEMPRE_PADRAO;
    const alcance = oferecidos.some((a) => a.id === alcancePedido) ? alcancePedido : "vez";

    // Regra permanente tem de gravar PRIMEIRO: se falhar, o cartão continua pendente e a pessoa vê o erro.
    if (alcance === "sempre") {
      if (!msg.botId) {
        throw new ErroAprovacao(500, "Não consegui gravar a regra permanente. Permita só desta vez.");
      }
      try {
        this.repoConhecimento.criarPermissao({
          botId: msg.botId,
          padrao: msg.aprovacao.ferramenta,
          descricao: `Sempre ${permitir ? "permitir" : "negar"} ${nomeParaRegra(msg.aprovacao.ferramenta, msg.aprovacao.titulo)}`,
          acao: permitir ? "nunca_perguntar" : "negar",
          comDados: espera.comDados,
        });
      } catch {
        throw new ErroAprovacao(500, "Não consegui gravar a regra permanente. Tente de novo ou permita só desta vez.");
      }
    }

    const decididoPor = this.apoio.quemDecidiu?.() ?? undefined;
    const atualizada = this.repoMensagens.atualizarAprovacao(mensagemId, {
      ...msg.aprovacao,
      decisao: permitir ? "permitida" : "negada",
      alcance: permitir ? alcance : undefined,
      segundaIaEstado: undefined,
      ...(decididoPor ? { decididoPor } : {}),
    });
    if (!atualizada) {
      throw new ErroAprovacao(500, "Não consegui registrar a resposta do pedido. Tente de novo.");
    }

    this.barramento.emitir({ tipo: "mensagem", mensagem: atualizada });
    espera.resolver({ permitir, alcance });
    return atualizada;
  }

  /** Resposta do cartão de conta: os dados digitados, ou `null` quando a pessoa vai entrar ela mesma. */
  responderLogin(mensagemId: string, conta: ContaInformada | null): Mensagem | null {
    const msg = this.repoMensagens.buscar(mensagemId);
    if (!msg?.aprovacao?.login) return null;
    const espera = this.pendentes.get(mensagemId);
    const mesmaTarefa = espera !== undefined && (!msg.rodadaId || espera.rodadaId === msg.rodadaId);
    if (msg.aprovacao.decisao !== "pendente" || !mesmaTarefa) {
      if (msg.aprovacao.decisao === "pendente") {
        const vencida = this.repoMensagens.atualizarAprovacao(mensagemId, {
          ...msg.aprovacao,
          decisao: "expirada",
        });
        if (vencida) this.barramento.emitir({ tipo: "mensagem", mensagem: vencida });
        throw new ErroAprovacao(409, "Este pedido venceu e não vale mais. Peça ao bot para tentar de novo.", vencida ?? msg);
      }
      throw new ErroAprovacao(409, "Este pedido já foi respondido ou venceu. Peça ao bot para tentar de novo.", msg);
    }

    const decididoPor = this.apoio.quemDecidiu?.() ?? undefined;
    const atualizada = this.repoMensagens.atualizarAprovacao(mensagemId, {
      ...msg.aprovacao,
      decisao: "permitida",
      login: { ...msg.aprovacao.login, resposta: conta ? "conta" : "pessoa" },
      ...(decididoPor ? { decididoPor } : {}),
    });
    if (atualizada) this.barramento.emitir({ tipo: "mensagem", mensagem: atualizada });
    espera.resolver({ permitir: true, conta: conta ?? undefined });
    return atualizada;
  }

  /** Títulos dos pedidos em que esta rodada ainda espera a pessoa. */
  pedidosAbertos(rodadaId: string): string[] {
    return [...this.pendentes.values()].filter((p) => p.rodadaId === rodadaId).map((p) => p.titulo);
  }

  cancelarTodas(): void {
    for (const espera of [...this.pendentes.values()]) {
      espera.resolver({ permitir: false, motivo: "Servidor encerrado." });
    }
  }
}
