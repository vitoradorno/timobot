import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { ehPedido, type EntradaParaVoce, type ItemParaVoce, type ResumoParaVoce } from "../../compartilhado/paravoce.ts";
import type { Mensagem } from "../../compartilhado/tipos.ts";
import { agoraIso } from "./banco.ts";
import type { RepoMensagens } from "./mensagens.ts";

type Novo = Pick<ItemParaVoce, "botId" | "conversaId" | "titulo" | "texto" | "tipo" | "rotinaId">;
const pedido = "p.tipo IN ('aprovacao','login','pergunta','ajuda')";
const aberto = `p.estado='aberto' AND (${pedido} OR v.item_id IS NULL)`;
const origem = "para_voce p LEFT JOIN para_voce_vistos v ON p.id=v.item_id AND v.pessoa_id=?";
const campos = `p.id,p.tipo,p.bot_id botId,p.conversa_id conversaId,p.mensagem_id mensagemId,p.rotina_id rotinaId,
  p.titulo,p.texto,p.util,p.criado_em criadoEm,CASE WHEN ${aberto} THEN 'aberto' ELSE 'resolvido' END estado,
  coalesce(p.resolvido_em,v.visto_em) resolvidoEm`;

export function pedidoDaMensagem(m: Mensagem) {
  if (m.aprovacao?.decisao === "pendente") return m.aprovacao.login ? "login" : "aprovacao";
  if (m.pergunta?.respostas === null) return "pergunta";
  if (m.cartao?.tipo === "ajuda" && m.cartao.estado === "esperando") return "ajuda";
  return null;
}

export class RepoParaVoce {
  constructor(private db: DatabaseSync, private mensagens: Pick<RepoMensagens, "buscar">) {}

  resumo(pessoa: string): ResumoParaVoce {
    const r = this.db.prepare(`SELECT count(*) total,count(*) FILTER (WHERE ${pedido}) pedidos
      FROM ${origem} WHERE ${aberto}`).get(pessoa)!;
    return { pedidos: Number(r.pedidos), avisos: Number(r.total) - Number(r.pedidos) };
  }

  listar(pessoa: string, estado = "aberto", antes?: string, limite = 50): EntradaParaVoce[] {
    // O id desempata duas mensagens no mesmo milissegundo. Também aceitamos uma data ISO.
    const cursor = antes && this.db.prepare("SELECT criado_em FROM para_voce WHERE id=?").get(antes);
    const ate = cursor ? String(cursor.criado_em) : antes;
    const filtro = estado === "todos" ? "1" : estado === "resolvido" ? `NOT (${aberto})` : aberto;
    const linhas = this.db.prepare(`SELECT ${campos} FROM ${origem} WHERE (${filtro})
      ${ate ? "AND (p.criado_em,p.id)<(?,?)" : ""}
      ORDER BY p.criado_em DESC,p.id DESC LIMIT ?`).all(pessoa, ...(ate ? [ate, cursor ? antes! : ""] : []), limite);
    return linhas.map((l) => {
      const item = this.converter(l);
      const resposta = ehPedido(item.tipo) && item.estado === "resolvido"
        ? this.db.prepare("SELECT pessoa_id FROM para_voce_vistos WHERE item_id=?").get(item.id) : null;
      return { ...item, mensagem: item.mensagemId ? this.mensagens.buscar(item.mensagemId) : null,
        respondidoPor: resposta ? String(resposta.pessoa_id) : null, sugerirPausa: this.sugerirPausa(item) };
    });
  }

  private converter(l: Record<string, unknown>): ItemParaVoce {
    return { ...l, util: l.util === null ? null : Boolean(l.util) } as ItemParaVoce;
  }

  buscar(id: string, pessoa = "") {
    const linha = this.db.prepare(`SELECT ${campos} FROM ${origem} WHERE p.id=?`).get(pessoa, id);
    return linha ? this.converter(linha) : null;
  }

  private criar(d: Novo, em: string, mensagem: string | null = null) {
    const id = randomUUID();
    this.db.prepare(`INSERT INTO para_voce(id,tipo,bot_id,conversa_id,mensagem_id,rotina_id,titulo,texto,criado_em)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(id,d.tipo,d.botId,d.conversaId,mensagem,d.rotinaId,d.titulo,d.texto,em);
    return this.buscar(id)!;
  }

  sincronizar(m: Mensagem, pessoa: string | null) {
    const tipo = pedidoDaMensagem(m);
    if (!tipo) {
      const venceu = m.aprovacao?.decisao === "expirada" || (m.cartao?.tipo === "ajuda" && m.cartao.estado === "vencido");
      return this.resolver(m.id, venceu ? null : pessoa);
    }
    if (this.db.prepare("SELECT 1 FROM para_voce WHERE mensagem_id=?").get(m.id)) return null;
    return this.criar({ tipo, botId: m.botId, conversaId: m.conversaId, rotinaId: null,
      titulo: m.aprovacao?.titulo ?? m.pergunta?.titulo ?? "Preciso de você",
      texto: m.aprovacao?.detalhe ?? m.pergunta?.detalhe ?? (m.cartao?.tipo === "ajuda" ? m.cartao.pedido : m.texto),
    }, m.criadaEm, m.id);
  }

  resolver(mensagem: string, pessoa: string | null) {
    const em = agoraIso();
    const r = this.db.prepare(`UPDATE para_voce SET estado='resolvido',resolvido_em=?
      WHERE mensagem_id=? AND estado='aberto' RETURNING id`).get(em, mensagem);
    if (!r) return null;
    // Só quem respondeu ganha uma linha para pedidos. A leitura de novidades é independente.
    if (pessoa) this.db.prepare("INSERT INTO para_voce_vistos VALUES (?,?,?)").run(r.id, pessoa, em);
    return this.buscar(String(r.id));
  }

  restaurar() {
    for (const r of this.db.prepare(`SELECT mensagem_id FROM para_voce WHERE estado='aberto' AND mensagem_id IS NOT NULL
      UNION SELECT id FROM mensagens WHERE pergunta IS NOT NULL AND json_extract(pergunta,'$.respostas') IS NULL`).all()) {
      const id = String(r.mensagem_id);
      const m = this.mensagens.buscar(id);
      if (m) this.sincronizar(m, null);
      else this.resolver(id, null);
    }
  }

  interromper(rodada: string) {
    return this.db.prepare(`SELECT id FROM mensagens WHERE rodada_id=? AND id IN
      (SELECT mensagem_id FROM para_voce WHERE estado='aberto')`).all(rodada)
      .map((m) => this.resolver(String(m.id), null));
  }

  retirar(id: string) {
    return this.db.prepare("DELETE FROM para_voce WHERE bot_id=? OR conversa_id=?").run(id, id).changes;
  }

  rotinaDaRodada(id: string) {
    const r = this.db.prepare("SELECT rotina_id FROM rodadas WHERE id=?").get(id);
    return r?.rotina_id ? String(r.rotina_id) : null;
  }

  ultimaExecucao(id: string) {
    const r = this.db.prepare("SELECT ultima_em FROM rotinas WHERE id=?").get(id);
    return r?.ultima_em ? String(r.ultima_em) : undefined;
  }

  proxima() {
    return this.db.prepare(`SELECT bot_id botId,proxima_em em FROM rotinas
      WHERE ativa=1 AND proxima_em>? ORDER BY proxima_em LIMIT 1`).get(agoraIso()) ?? null;
  }

  avisar(d: Novo, execucao?: string) {
    const em = execucao ?? agoraIso();
    if (d.tipo === "falha" && d.rotinaId) {
      const anterior = this.db.prepare("SELECT id,criado_em,titulo FROM para_voce WHERE tipo='falha' AND rotina_id=?").get(d.rotinaId);
      if (anterior) {
        if (execucao && String(anterior.criado_em) >= em) return null;
        const vezes = Number(String(anterior.titulo).match(/ · (\d+) vezes$/)?.[1] ?? 1) + 1;
        this.db.prepare("UPDATE para_voce SET titulo=?,texto=?,criado_em=? WHERE id=?")
          .run(`${d.titulo} · ${vezes} vezes`, d.texto, em, anterior.id);
        this.db.prepare("DELETE FROM para_voce_vistos WHERE item_id=?").run(anterior.id);
        return this.buscar(String(anterior.id));
      }
    } else if (this.db.prepare(`SELECT 1 FROM para_voce WHERE tipo=? AND bot_id IS ? AND conversa_id IS ?
      AND rotina_id IS ? AND titulo=? AND texto=? AND date(criado_em)=date(?)`)
      .get(d.tipo,d.botId,d.conversaId,d.rotinaId,d.titulo,d.texto,em)) return null;
    return this.criar(d, em);
  }

  visto(pessoa: string, id?: string) {
    return this.db.prepare(`INSERT OR IGNORE INTO para_voce_vistos(item_id,pessoa_id,visto_em)
      SELECT p.id,?,? FROM para_voce p WHERE NOT (${pedido}) AND p.estado='aberto' ${id ? "AND p.id=?" : ""}`)
      .run(pessoa, agoraIso(), ...(id ? [id] : [])).changes;
  }

  avaliar(id: string, util: boolean) {
    const anterior = this.buscar(id);
    if (!anterior || anterior.tipo !== "aviso") return false;
    if (anterior.util === util) return true;
    this.db.prepare("UPDATE para_voce SET util=? WHERE id=?").run(Number(util), id);
    if (anterior.rotinaId) {
      this.db.prepare(`UPDATE rotinas SET
        uteis = (SELECT count(*) FROM para_voce WHERE rotina_id=? AND util=1),
        nao_uteis = (SELECT count(*) FROM para_voce WHERE rotina_id=? AND util=0)
        WHERE id=?`).run(anterior.rotinaId, anterior.rotinaId, anterior.rotinaId);
    }
    return true;
  }

  private recentes(bot: string, rotina: string | null) {
    return this.db.prepare(`SELECT id,util FROM para_voce WHERE tipo='aviso' AND bot_id=? AND rotina_id IS ?
      ORDER BY criado_em DESC,rowid DESC LIMIT 3`).all(bot, rotina);
  }

  sugerirPausa(i: ItemParaVoce) {
    if (i.tipo !== "aviso" || i.util !== false || !i.rotinaId || !i.botId) return false;
    const ultimos = this.recentes(i.botId, i.rotinaId);
    return ultimos.length === 3 && ultimos[0].id === i.id && ultimos.every((r) => r.util === 0)
      && !!this.db.prepare("SELECT 1 FROM rotinas WHERE id=? AND ativa=1").get(i.rotinaId);
  }

  contexto(bot: string, rotina: string | null = null) {
    const ultimos = this.recentes(bot, rotina);
    let negativos = 0;
    for (const r of ultimos) {
      if (r.util !== 0) break;
      negativos++;
    }
    if (negativos) return negativos === 1 ? "O último aviso não foi útil. Evite repeti-lo."
      : `Os últimos ${negativos} avisos assim não foram úteis. Só avise se algo importante mudar.`;
    return ultimos[0]?.util === 1 ? "O último aviso foi útil." : "";
  }
}
