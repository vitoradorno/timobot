import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  Anexo,
  Aprovacao,
  Autor,
  EventoConversa,
  Mensagem,
  NavegacaoConversa,
  Pergunta,
  TipoMensagem,
} from "../../compartilhado/tipos.ts";
import type { OrigemCanal } from "../../compartilhado/canais.ts";
import type { CartaoMensagem } from "../../compartilhado/computador.ts";
import type { PessoaResumo } from "../../compartilhado/contas.ts";
import { agoraIso, lerJson } from "./banco.ts";

interface LinhaMensagem {
  id: string;
  conversa_id: string;
  autor: string;
  bot_id: string | null;
  tipo: string;
  texto: string;
  citacao: string | null;
  anexos: string;
  pergunta: string | null;
  aprovacao: string | null;
  item_id: string | null;
  evento: string | null;
  navegador: string | null;
  cartao: string | null;
  pessoa_id: string | null;
  canal: string | null;
  reacao: string | null;
  rodada_id: string | null;
  parcial: number;
  no_meio: "entregue" | "lida" | null;
  criada_em: string;
}

export interface RegistroAnexo extends Anexo {
  caminho: string;
  criadoEm: string;
}

export interface OpcoesMensagens {
  /** começo dos endereços deste espaço: "/e/e_abc" */
  base?: string;
  /** nome e foto de quem escreveu */
  pessoa?: (id: string) => PessoaResumo | null;
}

/** Quem mantém a busca nas mensagens: o repositório avisa quando um texto fica pronto ou some. */
export interface GanchoDaBusca {
  gravar(mensagem: Mensagem): void;
  remover(id: string): void;
}

export interface FalaRecente {
  conversaId: string;
  /** vazio na conversa principal */
  titulo: string | null;
  autor: "voce" | "bot";
  texto: string;
  em: string;
}

export class RepoMensagens {
  gancho: GanchoDaBusca | null = null;
  private readonly base: string;
  private readonly pessoa: (id: string) => PessoaResumo | null;

  constructor(
    private readonly db: DatabaseSync,
    opcoes: OpcoesMensagens = {},
  ) {
    this.base = opcoes.base ?? "";
    this.pessoa = opcoes.pessoa ?? (() => null);
  }

  /** A mensagem pedida com vizinhas dos dois lados, para abrir um achado no meio de uma conversa longa. */
  listarEm(conversaId: string, id: string, limite = 50): {
    mensagens: Mensagem[];
    temMais: boolean;
    temDepois: boolean;
  } | null {
    const alvo = this.db.prepare("SELECT * FROM mensagens WHERE id = ? AND conversa_id = ?").get(id, conversaId) as unknown as
      | LinhaMensagem
      | undefined;
    if (!alvo) return null;
    const metade = Math.max(5, Math.min(100, Math.floor(limite / 2)));
    const antes = this.listar(conversaId, { antes: id, limite: metade });
    const depois = this.listarDepois(conversaId, id, metade);
    return {
      mensagens: [...antes.mensagens, this.mapear(alvo), ...depois.mensagens],
      temMais: antes.temMais,
      temDepois: depois.temDepois,
    };
  }

  /** O que veio depois de uma mensagem, para quem está no meio da conversa descendo de volta. */
  listarDepois(conversaId: string, id: string, limite = 50): { mensagens: Mensagem[]; temDepois: boolean } {
    const n = Math.max(1, Math.min(200, limite));
    const linhas = this.db
      .prepare(
        `SELECT m.* FROM mensagens m JOIN mensagens ref ON ref.id = ? AND ref.conversa_id = ?
         WHERE m.conversa_id = ref.conversa_id AND (m.criada_em > ref.criada_em OR (m.criada_em = ref.criada_em AND m.rowid > ref.rowid))
         ORDER BY m.criada_em ASC, m.rowid ASC
         LIMIT ?`,
      )
      .all(id, conversaId, n + 1) as unknown as LinhaMensagem[];
    return { mensagens: linhas.slice(0, n).map((l) => this.mapear(l)), temDepois: linhas.length > n };
  }

  listar(conversaId: string, opcoes?: { antes?: string; limite?: number }): {
    mensagens: Mensagem[];
    temMais: boolean;
  } {
    const limite = Math.max(1, Math.min(200, opcoes?.limite ?? 50));
    let linhas: LinhaMensagem[];

    if (opcoes?.antes) {
      const ref = this.db
        .prepare("SELECT rowid, criada_em FROM mensagens WHERE id = ? AND conversa_id = ?")
        .get(opcoes.antes, conversaId) as { rowid: number; criada_em: string } | undefined;

      if (ref) {
        linhas = this.db
          .prepare(
            `SELECT * FROM mensagens
             WHERE conversa_id = ? AND (criada_em < ? OR (criada_em = ? AND rowid < ?))
             ORDER BY criada_em DESC, rowid DESC
             LIMIT ?`,
          )
          .all(conversaId, ref.criada_em, ref.criada_em, ref.rowid, limite + 1) as unknown as LinhaMensagem[];
      } else {
        linhas = this.db
          .prepare(
            `SELECT * FROM mensagens
             WHERE conversa_id = ? AND criada_em < ?
             ORDER BY criada_em DESC, rowid DESC
             LIMIT ?`,
          )
          .all(conversaId, opcoes.antes, limite + 1) as unknown as LinhaMensagem[];
      }
    } else {
      linhas = this.db
        .prepare(
          `SELECT * FROM mensagens
           WHERE conversa_id = ?
           ORDER BY criada_em DESC, rowid DESC
           LIMIT ?`,
        )
        .all(conversaId, limite + 1) as unknown as LinhaMensagem[];
    }

    const temMais = linhas.length > limite;
    const fatia = temMais ? linhas.slice(0, limite) : linhas;
    fatia.reverse();
    return {
      mensagens: fatia.map((l) => this.mapear(l)),
      temMais,
    };
  }

  buscar(id: string): Mensagem | null {
    const l = this.db.prepare("SELECT * FROM mensagens WHERE id = ?").get(id) as unknown as
      | LinhaMensagem
      | undefined;
    return l ? this.mapear(l) : null;
  }

  criar(dados: {
    id?: string;
    conversaId: string;
    autor: Autor;
    botId?: string | null;
    tipo?: TipoMensagem;
    texto?: string;
    citacao?: { mensagemId: string | null; texto: string } | null;
    anexos?: Anexo[];
    pergunta?: Pergunta | null;
    aprovacao?: Aprovacao | null;
    itemId?: string | null;
    evento?: EventoConversa | null;
    navegador?: NavegacaoConversa | null;
    cartao?: CartaoMensagem | null;
    pessoaId?: string | null;
    canal?: (OrigemCanal & { contatoId?: string; textoMarcado?: string }) | null;
    reacao?: string | null;
    rodadaId?: string | null;
    parcial?: boolean;
    criadaEm?: string;
  }): Mensagem {
    const id = dados.id ?? `m_${crypto.randomBytes(6).toString("hex")}`;
    const criadaEm = dados.criadaEm ?? agoraIso();
    const citacao = dados.citacao ?? this.aQuemResponde(dados);
    this.db
      .prepare(
        `INSERT INTO mensagens (
          id, conversa_id, autor, bot_id, tipo, texto, citacao, anexos,
          pergunta, aprovacao, item_id, evento, navegador, cartao, pessoa_id, canal, reacao, rodada_id, parcial, criada_em
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        dados.conversaId,
        dados.autor,
        dados.botId ?? null,
        dados.tipo ?? "texto",
        dados.texto ?? "",
        citacao ? JSON.stringify(citacao) : null,
        JSON.stringify(dados.anexos ?? []),
        dados.pergunta ? JSON.stringify(dados.pergunta) : null,
        dados.aprovacao ? JSON.stringify(dados.aprovacao) : null,
        dados.itemId ?? null,
        dados.evento ? JSON.stringify(dados.evento) : null,
        dados.navegador ? JSON.stringify(dados.navegador) : null,
        dados.cartao ? JSON.stringify(dados.cartao) : null,
        dados.pessoaId ?? null,
        dados.canal ? JSON.stringify(dados.canal) : null,
        dados.reacao ?? null,
        dados.rodadaId ?? null,
        dados.parcial ? 1 : 0,
        criadaEm,
      );
    const criada = this.buscar(id)!;
    if (!criada.parcial) this.indexar(criada);
    return criada;
  }

  /**
   * No espaço do time, dois colegas podem falar com o mesmo bot ao mesmo tempo. Quando, entre o pedido e a resposta,
   * entrou fala de outra pessoa (ou a resposta a ela), a resposta leva em cima um trecho do que está respondendo.
   */
  private aQuemResponde(dados: Parameters<RepoMensagens["criar"]>[0]): { mensagemId: string; texto: string } | null {
    if (dados.autor !== "bot" || (dados.tipo ?? "texto") !== "texto" || !dados.rodadaId) return null;
    const rodada = this.db.prepare("SELECT pessoa_id, iniciada_em FROM rodadas WHERE id = ?").get(dados.rodadaId) as
      | { pessoa_id: string | null; iniciada_em: string }
      | undefined;
    if (!rodada?.pessoa_id) return null;
    // Só a primeira fala da rodada: as seguintes já estão embaixo dela.
    if (this.db.prepare("SELECT 1 FROM mensagens WHERE rodada_id = ? AND autor = 'bot' AND tipo = 'texto' LIMIT 1").get(dados.rodadaId)) {
      return null;
    }
    const pedido = this.db
      .prepare(
        `SELECT rowid, id, texto FROM mensagens
         WHERE conversa_id = ? AND autor = 'voce' AND pessoa_id = ? AND criada_em <= ?
         ORDER BY criada_em DESC, rowid DESC LIMIT 1`,
      )
      .get(dados.conversaId, rodada.pessoa_id, rodada.iniciada_em) as { rowid: number; id: string; texto: string } | undefined;
    if (!pedido) return null;
    const misturou = this.db
      .prepare(
        `SELECT 1 FROM mensagens
         WHERE conversa_id = ? AND rowid > ?
           AND ((autor = 'voce' AND pessoa_id IS NOT ?) OR (autor = 'bot' AND tipo = 'texto' AND rodada_id IS NOT ?))
         LIMIT 1`,
      )
      .get(dados.conversaId, pedido.rowid, rodada.pessoa_id, dados.rodadaId);
    if (!misturou) return null;
    // Sem mais ninguém na conversa não há o que confundir.
    const temColega = this.db
      .prepare("SELECT 1 FROM mensagens WHERE conversa_id = ? AND autor = 'voce' AND pessoa_id IS NOT NULL AND pessoa_id <> ? LIMIT 1")
      .get(dados.conversaId, rodada.pessoa_id);
    if (!temColega) return null;
    const quem = this.pessoa(rodada.pessoa_id)?.nome.trim().split(/\s+/)[0];
    const trecho = pedido.texto.replace(/\s+/g, " ").trim().slice(0, 100) || "um anexo";
    return { mensagemId: pedido.id, texto: quem ? `${quem}: ${trecho}` : trecho };
  }

  private indexar(mensagem: Mensagem): void {
    try {
      this.gancho?.gravar(mensagem);
    } catch (erro) {
      // A busca nunca pode impedir a conversa.
      console.error("Não deu para indexar a mensagem na busca:", erro);
    }
  }

  marcarRecado(id: string, estado: "pendente" | "entregue" | "lida" | null, rodadaId?: string) {
    // A sessão desta rodada já viu a fala lida. As outras precisam encontrá-la na retomada.
    this.db.prepare("UPDATE mensagens SET no_meio=?, rodada_id=? WHERE id=? AND autor='voce'")
      .run(estado, estado === "lida" ? rodadaId ?? null : null, id);
    return this.buscar(id);
  }

  recadosPendentes() {
    const linhas = this.db.prepare(`SELECT * FROM mensagens WHERE autor='voce'
      AND no_meio IN ('pendente','entregue') ORDER BY rowid`).all() as unknown as LinhaMensagem[];
    return linhas.map((l) => ({
      mensagem: this.mapear(l), pessoaId: l.pessoa_id,
      canal: lerJson<{ contatoId?: string; textoMarcado?: string } | null>(l.canal, null),
    }));
  }

  atualizarTexto(id: string, texto: string, parcial: boolean): Mensagem | null {
    this.db.prepare("UPDATE mensagens SET texto = ?, parcial = ? WHERE id = ?").run(texto, parcial ? 1 : 0, id);
    const atual = this.buscar(id);
    if (atual && !parcial) this.indexar(atual);
    return atual;
  }

  acrescentarTexto(id: string, acrescimo: string): void {
    this.db.prepare("UPDATE mensagens SET texto = texto || ? WHERE id = ?").run(acrescimo, id);
  }

  finalizarParcial(id: string): Mensagem | null {
    this.db.prepare("UPDATE mensagens SET parcial = 0 WHERE id = ?").run(id);
    const atual = this.buscar(id);
    if (atual) this.indexar(atual);
    return atual;
  }

  definirReacao(id: string, emoji: string | null): Mensagem | null {
    const existe = this.buscar(id);
    if (!existe) return null;
    this.db.prepare("UPDATE mensagens SET reacao = ? WHERE id = ?").run(emoji, id);
    return this.buscar(id);
  }

  atualizarPergunta(id: string, pergunta: Pergunta): Mensagem | null {
    this.db.prepare("UPDATE mensagens SET pergunta = ? WHERE id = ?").run(JSON.stringify(pergunta), id);
    return this.buscar(id);
  }

  atualizarAprovacao(id: string, aprovacao: Aprovacao): Mensagem | null {
    this.db.prepare("UPDATE mensagens SET aprovacao = ? WHERE id = ?").run(JSON.stringify(aprovacao), id);
    return this.buscar(id);
  }

  atualizarEvento(id: string, evento: EventoConversa): Mensagem | null {
    this.db.prepare("UPDATE mensagens SET evento = ? WHERE id = ?").run(JSON.stringify(evento), id);
    return this.buscar(id);
  }

  atualizarNavegador(id: string, navegador: NavegacaoConversa): Mensagem | null {
    this.db.prepare("UPDATE mensagens SET navegador = ? WHERE id = ?").run(JSON.stringify(navegador), id);
    return this.buscar(id);
  }

  atualizarCartao(id: string, cartao: CartaoMensagem): Mensagem | null {
    this.db.prepare("UPDATE mensagens SET cartao = ? WHERE id = ?").run(JSON.stringify(cartao), id);
    return this.buscar(id);
  }

  listarDaRodada(rodadaId: string): Mensagem[] {
    const linhas = this.db
      .prepare("SELECT * FROM mensagens WHERE rodada_id = ? ORDER BY criada_em ASC, rowid ASC")
      .all(rodadaId) as unknown as LinhaMensagem[];
    return linhas.map((l) => this.mapear(l));
  }

  /** Algo da mesma tarefa, ou da pessoa, entrou na conversa depois desta mensagem? */
  temAlgoDepois(id: string, rodadaId: string): boolean {
    const l = this.db
      .prepare(
        `SELECT 1 AS tem FROM mensagens m JOIN mensagens ref ON ref.id = ?
         WHERE m.conversa_id = ref.conversa_id AND m.rowid > ref.rowid AND (m.rodada_id = ? OR m.autor = 'voce')
         LIMIT 1`,
      )
      .get(id, rodadaId);
    return l !== undefined;
  }

  ultimaDaConversa(conversaId: string): Mensagem | null {
    const l = this.db
      .prepare("SELECT * FROM mensagens WHERE conversa_id = ? ORDER BY criada_em DESC, rowid DESC LIMIT 1")
      .get(conversaId) as unknown as LinhaMensagem | undefined;
    return l ? this.mapear(l) : null;
  }

  /** O bot que respondeu por último e o que a pessoa tinha pedido, para refazer. */
  ultimoPedidoRespondido(conversaId: string): { botId: string; pedido: string; anexos: Anexo[]; deFora: boolean } | null {
    const resposta = this.db
      .prepare(
        `SELECT rowid, bot_id FROM mensagens WHERE conversa_id = ? AND autor = 'bot' AND tipo IN ('texto', 'erro')
         ORDER BY criada_em DESC, rowid DESC LIMIT 1`,
      )
      .get(conversaId) as { rowid: number; bot_id: string | null } | undefined;
    if (!resposta?.bot_id) return null;
    const pedido = this.db
      .prepare("SELECT * FROM mensagens WHERE conversa_id = ? AND autor = 'voce' AND rowid < ? ORDER BY rowid DESC LIMIT 1")
      .get(conversaId, resposta.rowid) as unknown as LinhaMensagem | undefined;
    if (!pedido) return null;
    const mensagem = this.mapear(pedido);
    const canal = lerJson<{ textoMarcado?: string } | null>(pedido.canal, null);
    return {
      botId: resposta.bot_id, pedido: canal?.textoMarcado || mensagem.texto || "(enviou anexos)",
      anexos: mensagem.anexos, deFora: !!canal,
    };
  }

  /** O app fechou com um cartão de aprovação aberto: ninguém mais está esperando a resposta. */
  expirarAprovacoesPendentes(): void {
    const linhas = this.db
      .prepare("SELECT * FROM mensagens WHERE tipo = 'aprovacao' AND aprovacao LIKE '%\"pendente\"%'")
      .all() as unknown as LinhaMensagem[];
    for (const l of linhas) {
      const m = this.mapear(l);
      if (m.aprovacao?.decisao === "pendente") this.atualizarAprovacao(m.id, { ...m.aprovacao, decisao: "expirada" });
    }
  }

  /** O app fechou com um bot navegando: o cartão não pode ficar "trabalhando" para sempre. */
  encerrarNavegacoesAbertas(): void {
    const linhas = this.db
      .prepare("SELECT * FROM mensagens WHERE tipo = 'navegador' AND navegador LIKE '%\"trabalhando\"%'")
      .all() as unknown as LinhaMensagem[];
    for (const l of linhas) {
      const n = this.mapear(l).navegador;
      if (n?.estado !== "trabalhando") continue;
      this.atualizarNavegador(l.id, {
        ...n,
        estado: "parado",
        atividade: "O Timobot foi fechado no meio da tarefa",
        terminadoEm: agoraIso(),
      });
    }
  }

  remover(id: string): boolean {
    try {
      this.gancho?.remover(id);
    } catch (erro) {
      console.error("Não deu para tirar a mensagem da busca:", erro);
    }
    const res = this.db.prepare("DELETE FROM mensagens WHERE id = ?").run(id);
    return res.changes > 0;
  }

  buscarPorTexto(q: string, limite = 30): Mensagem[] {
    const termo = `%${q.trim()}%`;
    const linhas = this.db
      .prepare(`SELECT m.* FROM mensagens m LEFT JOIN conversas c ON c.id=m.conversa_id
          LEFT JOIN bots b ON b.id=COALESCE(c.bot_id,m.conversa_id)
          WHERE m.texto LIKE ? AND COALESCE(b.oculto,0)=0 ORDER BY m.criada_em DESC LIMIT ?`)
      .all(termo, limite) as unknown as LinhaMensagem[];
    return linhas.map((l) => this.mapear(l));
  }

  // --- Anexos ---

  criarAnexo(dados: {
    id: string;
    nome: string;
    mime: string;
    tamanho: number;
    caminho: string;
  }): RegistroAnexo {
    const criadoEm = agoraIso();
    this.db
      .prepare("INSERT INTO anexos (id, nome, mime, tamanho, caminho, criado_em) VALUES (?, ?, ?, ?, ?, ?)")
      .run(dados.id, dados.nome, dados.mime, dados.tamanho, dados.caminho, criadoEm);
    return {
      id: dados.id,
      nome: dados.nome,
      mime: dados.mime,
      tamanho: dados.tamanho,
      url: this.enderecoDoAnexo(dados.id),
      caminho: dados.caminho,
      criadoEm,
    };
  }

  /** Alguma pessoa já escreveu nesta conversa. */
  alguemEscreveu(conversaId: string): boolean {
    return !!this.db.prepare(`SELECT 1 FROM mensagens WHERE autor='voce' AND
      (conversa_id=? OR conversa_id IN (SELECT id FROM conversas WHERE bot_id=?)) LIMIT 1`).get(conversaId, conversaId);
  }

  /** As últimas falas do bot com as pessoas, em todas as conversas dele, da mais nova para a mais velha. Contato de
   * canal fica de fora: quem escreve por lá não manda no bot. */
  falasRecentes(botId: string, desde: Date, limite: number) {
    return this.db.prepare(`SELECT m.conversa_id AS conversaId, c.titulo, m.autor, m.texto, m.criada_em AS em
      FROM mensagens m LEFT JOIN conversas c ON c.id=m.conversa_id
      WHERE (m.conversa_id=? OR c.bot_id=?) AND m.criada_em>=? AND m.tipo='texto' AND m.autor IN ('voce','bot')
      AND m.canal IS NULL AND m.parcial=0 AND m.texto<>'' ORDER BY m.rowid DESC LIMIT ?`)
      .all(botId, botId, desde.toISOString(), limite) as unknown as FalaRecente[];
  }

  /** Alguma pessoa escreveu no espaço desde este momento. */
  alguemEscreveuDesde(quando: Date): boolean {
    return !!this.db.prepare("SELECT 1 FROM mensagens WHERE autor='voce' AND criada_em >= ? LIMIT 1").get(quando.toISOString());
  }

  buscarAnexo(id: string): RegistroAnexo | null {
    const row = this.db.prepare("SELECT * FROM anexos WHERE id = ?").get(id) as
      | { id: string; nome: string; mime: string; tamanho: number; caminho: string; criado_em: string }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      nome: row.nome,
      mime: row.mime,
      tamanho: row.tamanho,
      url: this.enderecoDoAnexo(row.id),
      caminho: row.caminho,
      criadoEm: row.criado_em,
    };
  }

  private enderecoDoAnexo(id: string): string {
    return `${this.base}/anexos/${id}`;
  }

  private mapear(l: LinhaMensagem): Mensagem {
    const canal = lerJson<OrigemCanal | null>(l.canal, null);
    return {
      id: l.id,
      conversaId: l.conversa_id,
      autor: l.autor as Autor,
      botId: l.bot_id,
      tipo: l.tipo as TipoMensagem,
      texto: l.texto,
      citacao: lerJson<{ mensagemId: string | null; texto: string } | null>(l.citacao, null),
      anexos: lerJson<Anexo[]>(l.anexos, []).map((a) => ({ ...a, url: this.enderecoDoAnexo(a.id) })),
      pergunta: lerJson<Pergunta | null>(l.pergunta, null),
      aprovacao: lerJson<Aprovacao | null>(l.aprovacao, null),
      itemId: l.item_id,
      evento: lerJson<EventoConversa | null>(l.evento, null),
      navegador: lerJson<NavegacaoConversa | null>(l.navegador, null),
      cartao: lerJson<CartaoMensagem | null>(l.cartao, null),
      pessoa: l.pessoa_id ? this.pessoa(l.pessoa_id) : null,
      canal: canal && { canalId: canal.canalId, contato: canal.contato, tipo: canal.tipo },
      reacao: l.reacao,
      rodadaId: l.rodada_id,
      parcial: l.parcial === 1,
      noMeio: l.no_meio === "lida" || l.no_meio === "entregue" ? l.no_meio : null,
      criadaEm: l.criada_em,
    };
  }
}
