/**
 * Índice das conversas (FTS5, tabelas da migração 3). Sem gatilho no banco: o repositório de mensagens avisa pelo `gancho`.
 * O que já existia antes do índice, ou mudou por fora do repositório, entra em lotes curtos depois da abertura,
 * para a primeira busca não custar uma parada do servidor.
 */
import type { DatabaseSync } from "node:sqlite";

/** Marcas em volta do que bateu, no trecho devolvido. */
export const INICIO_DO_ACHADO = "\u0001";
export const FIM_DO_ACHADO = "\u0002";

const LOTE = 300;
const TERMOS_DEMAIS = 12;
/** Palavras no trecho: cabe em duas linhas da paleta. */
const PALAVRAS_DO_TRECHO = 18;

interface LinhaParaIndexar {
  tipo: string;
  texto: string;
  anexos: string;
  pergunta: string | null;
  parcial: number;
}

export interface LinhaAchada {
  mensagemId: string;
  conversaId: string;
  conversaTitulo: string | null;
  arquivadaEm: string | null;
  botId: string | null;
  autor: "voce" | "bot" | "sistema";
  pessoaId: string | null;
  canal: string | null;
  criadaEm: string;
  trecho: string;
}

function lerJsonSolto(texto: string | null): unknown {
  if (!texto) return null;
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}

const comoTexto = (v: unknown) => (typeof v === "string" ? v : "");

/** Tira a marcação para o trecho sair como a pessoa leu na conversa. */
export function semMarcacao(texto: string): string {
  return texto
    .replace(/\[\[[^|\]]+\|([^\]]+)\]\]/g, "$1")
    .replace(/```[\w+-]*/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*\|?[\s:|-]*-{3,}[\s:|-]*$/gm, " ")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d{1,3}\.)\s+/gm, "")
    .replace(/\*\*|__|~~|`/g, "")
    .replace(/(?<![\p{L}\p{N}])[*_](?=\S)|(?<=\S)[*_](?![\p{L}\p{N}])/gu, "")
    .replace(/\|/g, " ")
    .replaceAll(INICIO_DO_ACHADO, " ")
    .replaceAll(FIM_DO_ACHADO, " ")
    .replace(/\s+/g, " ")
    .trim()
    .normalize("NFC");
}

/** O que dá para achar numa mensagem: o texto, a pergunta que o bot fez e o nome dos arquivos. */
export function textoParaBusca(linha: Pick<LinhaParaIndexar, "tipo" | "texto" | "anexos" | "pergunta">): string {
  // Aviso de sistema ("Rotina criada") e pedido de licença não são conversa.
  if (linha.tipo === "evento" || linha.tipo === "aprovacao") return "";
  const partes = [linha.texto];
  const pergunta = lerJsonSolto(linha.pergunta) as { titulo?: unknown; detalhe?: unknown; opcoes?: unknown } | null;
  if (pergunta) {
    partes.push(comoTexto(pergunta.titulo), comoTexto(pergunta.detalhe));
    if (Array.isArray(pergunta.opcoes)) {
      for (const o of pergunta.opcoes) partes.push(comoTexto((o as { rotulo?: unknown } | null)?.rotulo));
    }
  }
  const anexos = lerJsonSolto(linha.anexos);
  if (Array.isArray(anexos)) {
    for (const a of anexos) partes.push(comoTexto((a as { nome?: unknown } | null)?.nome));
  }
  return semMarcacao(partes.filter(Boolean).join("\n"));
}

/**
 * Transforma o que a pessoa digitou numa consulta do FTS5: todas as palavras, a última por começo.
 * Cada termo vai entre aspas, então nada do que ela escreve vira operador.
 */
export function montarConsulta(q: string): string | null {
  const termos = q
    .normalize("NFC")
    .split(/[^\p{L}\p{M}\p{N}\p{Co}]+/u)
    .filter(Boolean)
    .slice(0, TERMOS_DEMAIS);
  if (termos.length === 0) return null;
  return termos.map((t, i) => (i === termos.length - 1 ? `"${t}"*` : `"${t}"`)).join(" ");
}

export class IndiceDeBusca {
  /** última posição já varrida pelo preenchimento, do mais novo para o mais antigo */
  private cursor = Number.MAX_SAFE_INTEGER;
  private avisou = false;

  constructor(
    private readonly db: DatabaseSync,
    opcoes: { preencherSozinho?: boolean } = {},
  ) {
    if (opcoes.preencherSozinho !== false) this.agendar();
  }

  /** Grava (ou regrava) uma mensagem. Resposta ainda sendo escrita espera terminar. */
  gravar({ id }: { id: string }): void {
    this.semDerrubar(() => {
      const m = this.db
        .prepare("SELECT tipo, texto, anexos, pergunta, parcial FROM mensagens WHERE id = ?")
        .get(id) as unknown as LinhaParaIndexar | undefined;
      if (m && !m.parcial) this.escrever(id, m);
    });
  }

  remover(id: string): void {
    this.semDerrubar(() => {
      const l = this.linhaDe(id);
      if (l === null) return;
      this.db.prepare("DELETE FROM busca_mensagens WHERE rowid = ?").run(l);
      this.db.prepare("DELETE FROM busca_linhas WHERE linha = ?").run(l);
    });
  }

  /** Conversa apagada leva as mensagens direto pelo banco; o texto delas não pode continuar no índice. */
  limparOrfas(): number {
    const orfa = "NOT EXISTS (SELECT 1 FROM mensagens m WHERE m.id = busca_linhas.mensagem_id)";
    this.db.prepare(`DELETE FROM busca_mensagens WHERE rowid IN (SELECT linha FROM busca_linhas WHERE ${orfa})`).run();
    return Number(this.db.prepare(`DELETE FROM busca_linhas WHERE ${orfa}`).run().changes);
  }

  /** Um lote do que falta. Devolve se ainda pode haver mais. */
  preencherLote(tamanho = LOTE): boolean {
    const linhas = this.db
      .prepare(
        `SELECT m.rowid AS posicao, m.id, m.tipo, m.texto, m.anexos, m.pergunta, m.parcial, l.linha
         FROM mensagens m LEFT JOIN busca_linhas l ON l.mensagem_id = m.id
         WHERE m.rowid < ? ORDER BY m.rowid DESC LIMIT ?`,
      )
      .all(this.cursor, tamanho) as unknown as Array<LinhaParaIndexar & { posicao: number; id: string; linha: number | null }>;
    if (linhas.length === 0) return false;
    this.db.exec("SAVEPOINT busca_lote");
    try {
      for (const l of linhas) if (l.linha === null && !l.parcial) this.escrever(l.id, l);
      this.db.exec("RELEASE busca_lote");
    } catch (erro) {
      this.db.exec("ROLLBACK TO busca_lote; RELEASE busca_lote");
      throw erro;
    }
    this.cursor = linhas[linhas.length - 1].posicao;
    return linhas.length === tamanho;
  }

  procurar(q: string, opcoes: { conversaId?: string; antes?: string; limite?: number } = {}): LinhaAchada[] {
    const consulta = montarConsulta(q);
    if (!consulta) return [];
    const limite = Math.max(1, Math.min(100, opcoes.limite ?? 30));
    const condicoes = ["busca_mensagens MATCH ?"];
    const valores: Array<string | number> = [consulta];
    if (opcoes.conversaId) {
      condicoes.push("m.conversa_id = ?");
      valores.push(opcoes.conversaId);
    }
    if (opcoes.antes) {
      const ref = this.db.prepare("SELECT rowid AS posicao, criada_em FROM mensagens WHERE id = ?").get(opcoes.antes) as
        | { posicao: number; criada_em: string }
        | undefined;
      // A mensagem de referência pode ter sido apagada entre uma página e outra: sem ela não há de onde continuar.
      if (!ref) return [];
      condicoes.push("(m.criada_em < ? OR (m.criada_em = ? AND m.rowid < ?))");
      valores.push(ref.criada_em, ref.criada_em, ref.posicao);
    }
    valores.push(limite);
    return this.db
      .prepare(
        `SELECT m.id AS mensagemId, m.conversa_id AS conversaId, COALESCE(c.bot_id,m.bot_id) AS botId,
                c.titulo AS conversaTitulo, c.arquivada_em AS arquivadaEm, m.autor, m.pessoa_id AS pessoaId,
                m.canal, m.criada_em AS criadaEm,
                snippet(busca_mensagens, 0, char(1), char(2), '…', ${PALAVRAS_DO_TRECHO}) AS trecho
         FROM busca_mensagens
         JOIN busca_linhas l ON l.linha = busca_mensagens.rowid
         JOIN mensagens m ON m.id = l.mensagem_id
         LEFT JOIN conversas c ON c.id=m.conversa_id
         LEFT JOIN bots b ON b.id=COALESCE(c.bot_id,m.conversa_id)
         WHERE COALESCE(b.oculto,0)=0 AND ${condicoes.join(" AND ")}
         ORDER BY m.criada_em DESC, m.rowid DESC
         LIMIT ?`,
      )
      .all(...valores) as unknown as LinhaAchada[];
  }

  private linhaDe(id: string): number | null {
    const l = this.db.prepare("SELECT linha FROM busca_linhas WHERE mensagem_id = ?").get(id) as { linha: number } | undefined;
    return l?.linha ?? null;
  }

  private escrever(id: string, m: LinhaParaIndexar): void {
    let linha = this.linhaDe(id);
    if (linha === null) {
      linha = Number(this.db.prepare("INSERT INTO busca_linhas (mensagem_id) VALUES (?)").run(id).lastInsertRowid);
    } else {
      this.db.prepare("DELETE FROM busca_mensagens WHERE rowid = ?").run(linha);
    }
    const texto = textoParaBusca(m);
    if (texto) this.db.prepare("INSERT INTO busca_mensagens (rowid, texto) VALUES (?, ?)").run(linha, texto);
  }

  /** A busca é um extra: falhar aqui não pode impedir ninguém de mandar ou receber mensagem. */
  private semDerrubar(fazer: () => void): void {
    try {
      fazer();
    } catch (erro) {
      if (this.avisou) return;
      this.avisou = true;
      console.warn("Busca nas conversas: não deu para atualizar o índice.", erro);
    }
  }

  private agendar(primeira = true): void {
    setImmediate(() => {
      try {
        if (primeira) this.limparOrfas();
        if (this.preencherLote()) this.agendar(false);
      } catch {
        // O banco fechou no meio (app saindo, teste terminando): o que faltar entra na próxima abertura.
      }
    }).unref();
  }
}
