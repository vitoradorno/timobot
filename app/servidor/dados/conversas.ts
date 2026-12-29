import { randomBytes } from "node:crypto";
import { unlinkSync } from "node:fs";
import { basename, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { CartaoMensagem } from "../../compartilhado/computador.ts";
import type { Conversa, Mensagem, NavegacaoConversa, UltimaMensagem } from "../../compartilhado/tipos.ts";
import type { EstadosVivos } from "../cerebro/estado-vivo.ts";
import { tituloProvisorio } from "../cerebro/titulo-conversa.ts";
import { agoraIso, lerJson } from "./banco.ts";
import type { RepoMensagens } from "./mensagens.ts";

export interface MudancasConversa {
  titulo?: string;
  fixada?: boolean;
  arquivada?: boolean;
}

interface Linha {
  id: string;
  bot_id: string;
  titulo: string;
  titulo_manual: number;
  fixada: number;
  arquivada_em: string | null;
  criada_em: string;
  nao_lidas: number;
  rascunho: string;
}

export class RepoConversas {
  personalizar = (conversa: Conversa) => conversa;
  aoMudar?: (conversa: Conversa) => void;
  aoRemover?: (id: string, botId: string) => void;
  pastaAnexos?: string;

  constructor(private readonly db: DatabaseSync, private readonly estados: EstadosVivos) {}

  criar(botId: string, mensagens: RepoMensagens, dados: Pick<Mensagem, "texto" | "anexos" | "citacao">, pessoaId: string | null) {
    if (!dados.texto.trim() && !dados.anexos.length) throw new Error("Escreva uma mensagem ou envie um anexo.");
    const id = "c_" + randomBytes(8).toString("hex");
    const titulo = tituloProvisorio(dados.texto || dados.anexos[0].nome);
    return this.transacao(() => {
      this.db.prepare("INSERT INTO conversas (id, bot_id, titulo, criada_por, criada_em) VALUES (?, ?, ?, ?, ?)")
        .run(id, botId, titulo, pessoaId, agoraIso());
      return mensagens.criar({ ...dados, conversaId: id, autor: "voce" });
    });
  }

  buscar(id: string): Conversa | null {
    const linha = this.db.prepare("SELECT * FROM conversas WHERE id=?").get(id) as unknown as Linha | undefined;
    return linha ? this.mapear(linha) : null;
  }

  listar(botId?: string, arquivadas = false): Conversa[] {
    const linhas = this.db.prepare(`SELECT c.* FROM conversas c
      WHERE c.arquivada_em IS ${arquivadas ? "NOT" : ""} NULL AND (? IS NULL OR c.bot_id=?)
      ORDER BY c.fixada DESC, COALESCE((SELECT MAX(m.criada_em) FROM mensagens m WHERE m.conversa_id=c.id),
        c.criada_em) DESC, c.rowid DESC`).all(botId ?? null, botId ?? null) as unknown as Linha[];
    return linhas.map((l) => this.mapear(l));
  }

  atualizar(id: string, muda: MudancasConversa): Conversa | null {
    const antes = this.buscar(id);
    if (!antes) return null;
    this.db.prepare(`UPDATE conversas SET titulo=?, titulo_manual=?, fixada=?, arquivada_em=? WHERE id=?`)
      .run(muda.titulo ?? antes.titulo, Number(antes.tituloManual || muda.titulo !== undefined),
        Number(muda.fixada ?? antes.fixada), muda.arquivada === undefined ? antes.arquivadaEm :
          muda.arquivada ? antes.arquivadaEm ?? agoraIso() : null, id);
    return this.avisar(id);
  }

  primeiraResposta(id: string, rodadaId: string) {
    const linha = this.db.prepare(`SELECT m.rodada_id, m.texto FROM mensagens m
      JOIN rodadas r ON r.id=m.rodada_id WHERE m.conversa_id=? AND m.autor='bot' AND m.tipo='texto'
      AND m.parcial=0 AND r.estado='concluida' ORDER BY m.rowid LIMIT 1`).get(id);
    if (linha?.rodada_id !== rodadaId) return null;
    const inicio = this.db.prepare("SELECT texto FROM mensagens WHERE conversa_id=? AND autor='voce' ORDER BY rowid LIMIT 1").get(id);
    return inicio?.texto ? { pedido: String(inicio.texto), resposta: String(linha.texto) } : null;
  }

  sugerirTitulo(id: string, titulo: string): void {
    const mudou = this.db.prepare("UPDATE conversas SET titulo=? WHERE id=? AND titulo_manual=0").run(titulo, id);
    if (mudou.changes) this.avisar(id);
  }

  avisar(id: string): Conversa | null {
    const conversa = this.buscar(id);
    if (conversa) this.aoMudar?.(conversa);
    return conversa;
  }

  remover(id: string): boolean {
    const conversa = this.buscar(id);
    if (!conversa) return false;
    this.limpar(id);
    this.estados.definir(conversa.botId, id, { estado: "parado", atividade: null });
    this.aoRemover?.(id, conversa.botId);
    return true;
  }

  limparBot(botId: string): void {
    for (const { id } of this.db.prepare("SELECT id FROM conversas WHERE bot_id=?").all(botId)) this.remover(String(id));
    this.limpar(botId);
  }

  private limpar(id: string): void {
    const caminhos = this.transacao(() => {
      const anexos = this.db.prepare(`SELECT DISTINCT a.id, a.caminho FROM mensagens m, json_each(m.anexos) j
        JOIN anexos a ON a.id=json_extract(j.value, '$.id') WHERE m.conversa_id=?`).all(id);
      for (const tabela of ["leitura", "sessoes_motor", "rodadas", "para_voce", "mensagens"]) {
        this.db.prepare(`DELETE FROM ${tabela} WHERE conversa_id=?`).run(id);
      }
      this.db.prepare("DELETE FROM conversas WHERE id=?").run(id);
      if (!anexos.length) return [];
      const usados = new Set(this.db.prepare(`SELECT DISTINCT json_extract(j.value, '$.id') AS id
        FROM mensagens m, json_each(m.anexos) j`).all().map((a) => a.id));
      const soltos = anexos.filter((a) => !usados.has(a.id));
      for (const a of soltos) this.db.prepare("DELETE FROM anexos WHERE id=?").run(a.id);
      return soltos.map((a) => String(a.caminho));
    });
    for (const caminho of caminhos) {
      if (!this.pastaAnexos || basename(caminho) !== caminho) continue;
      try { unlinkSync(join(this.pastaAnexos, caminho)); }
      catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.warn("Não consegui apagar um anexo.", e);
      }
    }
  }

  private transacao<T>(fazer: () => T): T {
    this.db.exec("SAVEPOINT conversa");
    try {
      const resultado = fazer();
      this.db.exec("RELEASE conversa");
      return resultado;
    } catch (erro) {
      this.db.exec("ROLLBACK TO conversa; RELEASE conversa");
      throw erro;
    }
  }

  private mapear(l: Linha): Conversa {
    return this.personalizar({
      id: l.id, botId: l.bot_id, titulo: l.titulo, tituloManual: !!l.titulo_manual,
      fixada: !!l.fixada, arquivadaEm: l.arquivada_em, criadaEm: l.criada_em,
      naoLidas: l.nao_lidas, rascunho: l.rascunho, ultima: this.ultimaMensagem(l.id),
      ...this.estados.obter(l.bot_id, l.id),
    });
  }
  ultimaMensagem(conversaId: string): UltimaMensagem | null {
    const row = this.db
      .prepare(
        "SELECT texto, autor, tipo, pergunta, aprovacao, evento, navegador, cartao, criada_em FROM mensagens WHERE conversa_id = ? ORDER BY criada_em DESC, rowid DESC LIMIT 1",
      )
      .get(conversaId) as
      | {
          texto: string;
          autor: "voce" | "bot" | "sistema";
          tipo: string;
          pergunta: string | null;
          aprovacao: string | null;
          evento: string | null;
          navegador: string | null;
          cartao: string | null;
          criada_em: string;
        }
      | undefined;
    if (!row) return null;
    let texto = row.texto;
    if (!texto) {
      if (row.tipo === "pergunta" && row.pergunta) {
        texto = lerJson<{ titulo?: string }>(row.pergunta, {}).titulo ?? "Pergunta";
      } else if (row.tipo === "aprovacao" && row.aprovacao) {
        texto = lerJson<{ titulo?: string }>(row.aprovacao, {}).titulo ?? "Pedido de aprovação";
      } else if (row.tipo === "evento" && row.evento) {
        texto = lerJson<{ texto?: string }>(row.evento, {}).texto ?? "Evento";
      } else if (row.tipo === "item") {
        texto = "Novo item na biblioteca";
      } else if (row.tipo === "navegador" && row.navegador) {
        const n = lerJson<Partial<NavegacaoConversa>>(row.navegador, {});
        const sites = n.sites ?? [];
        const lugar = sites.length === 1 ? sites[0] : `${sites.length} sites`;
        if (n.estado === "trabalhando") texto = "Usando o computador";
        else if (n.estado !== "concluido") texto = n.atividade ?? "";
        else texto = sites.length ? `Navegou em ${lugar}` : "Usou o computador";
      } else if (row.tipo === "cartao" && row.cartao) {
        texto = resumirCartao(lerJson<CartaoMensagem | null>(row.cartao, null));
      }
    }
    return { texto: texto.slice(0, 140), autor: row.autor, em: row.criada_em };
  }

}

/** Frase da lista lateral para os cartões que não têm texto. */
function resumirCartao(c: CartaoMensagem | null): string {
  if (!c) return "";
  if (c.tipo === "terminal") {
    if (c.estado === "rodando") return "Usando o terminal";
    return c.comandos.at(-1)?.titulo || "Usou o terminal";
  }
  if (c.tipo === "ajuda") return c.estado === "esperando" ? `Precisa de você: ${c.pedido}` : c.pedido;
  if (c.tipo === "arquivos") return c.itens.length === 1 ? c.itens[0].nome : `${c.itens.length} arquivos`;
  return `Continuou com ${c.para}`;
}

