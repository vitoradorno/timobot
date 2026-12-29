import type { BibliotecaSkills } from "../habilidades/biblioteca.ts";
import type { ItemParaVoce } from "../../compartilhado/paravoce.ts";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Habilidade, Memoria } from "../../compartilhado/tipos.ts";
import { agoraIso, lerJson } from "./banco.ts";

export type Fato = Memoria & { usadaEm?: string | null; fixada?: boolean; usos?: number };
export type Guia = Habilidade & { apelido?: string; soManual?: boolean; usadaEm?: string | null; usos?: number; fixada?: boolean; conversaId?: string };
export type Mudanca =
  | { tipo: "memoria"; antes: Fato | null; depois: Fato | null }
  | { tipo: "habilidade"; antes: Guia | null; depois: Guia | null }
  | { tipo: "perfil"; pessoaId: string; antes: string; depois: string };

export interface Registro {
  origem: "conversa" | "curadoria";
  conversaId?: string;
  ate?: number;
  mudanca?: Mudanca;
  pendente?: boolean;
  recusada?: boolean;
  erro?: boolean;
}
export type Revisao = Registro & { id: string; botId: string; em: string; desfeitaEm: string | null };

type Linha = { id: string; botId: string; em: string; desfeitaEm: string | null; mudancas: string };
const CAMPOS = "id, bot_id AS botId, em, desfeita_em AS desfeitaEm, mudancas";
function ler({ mudancas, ...r }: Linha): Revisao {
  return { ...r, ...lerJson<Registro>(mudancas, { origem: "conversa" }) };
}

export function resumo(m: Mudanca): string {
  if (m.tipo === "perfil") return m.depois;
  if (m.tipo === "habilidade") return (m.depois ?? m.antes)!.nome;
  return (m.depois ?? m.antes)!.texto;
}

export class RepoRevisoes {
  constructor(private db: DatabaseSync, private skills: BibliotecaSkills) {}

  perfil(pessoaId: string | null): string {
    if (!pessoaId) return "";
    return String(this.db.prepare("SELECT texto FROM perfis WHERE pessoa_id=?").get(pessoaId)?.texto ?? "");
  }

  salvarPerfil(pessoaId: string, texto: string) {
    this.db.prepare("INSERT OR REPLACE INTO perfis(pessoa_id,texto,atualizado_em) VALUES(?,?,?)")
      .run(pessoaId, texto.trim(), agoraIso());
  }

  listar(botId: string, pessoaId: string | null): Revisao[] {
    const linhas = this.db.prepare(`SELECT ${CAMPOS} FROM revisoes WHERE bot_id=?
      AND json_type(mudancas,'$.mudanca')='object' ORDER BY em DESC, rowid DESC`).all(botId) as unknown as Linha[];
    return linhas.map(ler).filter(r => r.mudanca?.tipo !== "perfil" || r.mudanca.pessoaId === pessoaId);
  }

  buscar(id: string) {
    const linha = this.db.prepare(`SELECT ${CAMPOS} FROM revisoes WHERE id=?`).get(id) as Linha | undefined;
    return linha && ler(linha);
  }

  contar(botId: string, desde: string) {
    return Number(this.db.prepare(`SELECT count(*) AS n FROM revisoes WHERE bot_id=? AND em>=?
      AND json_extract(mudancas,'$.origem')='conversa'`).get(botId, desde)?.n);
  }

  ultimaCuradoria(botId: string) {
    return this.db.prepare(`SELECT max(em) AS em FROM revisoes WHERE bot_id=?
      AND json_extract(mudancas,'$.origem')='curadoria'`).get(botId)?.em as string | null;
  }

  ultimaMensagem(conversaId: string) {
    return this.db.prepare("SELECT max(criada_em) AS em FROM mensagens WHERE conversa_id=?").get(conversaId)?.em as string | null;
  }

  novas(botId: string, conversaId: string) {
    const ate = Number(this.db.prepare(`SELECT max(json_extract(mudancas,'$.ate')) AS ate FROM revisoes
      WHERE bot_id=? AND json_extract(mudancas,'$.conversaId')=?`).get(botId, conversaId)?.ate ?? 0);
    return this.db.prepare(`SELECT rowid AS linha, id, pessoa_id AS pessoaId, texto, autor, criada_em AS em,
        bot_id AS botId, parcial, canal, citacao FROM mensagens WHERE conversa_id=? AND rowid>?
        AND tipo='texto' AND autor IN ('voce','bot') ORDER BY rowid DESC LIMIT 100`)
      .all(conversaId, ate).reverse() as unknown as Array<{
        linha: number; id: string; pessoaId: string | null; texto: string; autor: "voce" | "bot";
        em: string; botId: string | null; parcial: number; canal: string | null; citacao: string | null;
      }>;
  }

  /** Reserva a tentativa antes de chamar a IA. Também conta uma revisão sem mudanças. */
  registrar(botId: string, dados: Registro, em = agoraIso()) {
    const id = "rev_" + randomUUID();
    this.db.prepare("INSERT INTO revisoes(id,bot_id,em,mudancas) VALUES(?,?,?,?)")
      .run(id, botId, em, JSON.stringify(dados));
    return this.buscar(id)!;
  }

  adiar(r: Revisao) {
    // Conta a tentativa no dia, mas não perde a conversa em caso de falha ou de uma fala nova.
    this.db.prepare("UPDATE revisoes SET mudancas=json_remove(mudancas,'$.ate') WHERE id=?").run(r.id);
  }

  concluir(r: Revisao, mudanca: Mudanca, pendente: boolean) {
    return this.transacao(() => {
      if (!this.buscar(r.id) || !this.confere(mudanca, false)) return null;
      if (!pendente) this.escrever(mudanca, false);
      this.db.prepare("UPDATE revisoes SET mudancas=json_set(mudancas,'$.mudanca',json(?),'$.pendente',json(?)) WHERE id=?")
        .run(JSON.stringify(mudanca), JSON.stringify(pendente), r.id);
      return this.buscar(r.id)!;
    });
  }

  decidir(id: string, pessoaId: string | null, acao: "aprovar" | "recusar" | "desfazer") {
    return this.transacao(() => {
      const r = this.buscar(id);
      const m = r?.mudanca;
      if (!r || !m || r.desfeitaEm || r.recusada || (m.tipo === "perfil" && m.pessoaId !== pessoaId)) return null;
      const desfazer = acao === "desfazer";
      if (!!r.pendente === desfazer) return null;
      if (acao !== "recusar") {
        if (!this.confere(m, desfazer)) return null;
        this.escrever(m, desfazer);
      }
      this.db.prepare(`UPDATE revisoes SET desfeita_em=?,
        mudancas=json_set(mudancas,'$.pendente',json('false'),'$.recusada',json(?)) WHERE id=?`)
        .run(desfazer ? agoraIso() : null, JSON.stringify(acao === "recusar"), id);
      this.db.prepare("UPDATE para_voce SET estado='resolvido',resolvido_em=? WHERE id=?").run(agoraIso(), id);
      return this.buscar(id)!;
    });
  }

  private transacao<T>(fn: () => T) {
    this.db.exec("SAVEPOINT revisar");
    try {
      const valor = fn();
      this.db.exec("RELEASE revisar");
      return valor;
    } catch (e) {
      this.db.exec("ROLLBACK TO revisar; RELEASE revisar");
      throw e;
    }
  }

  private confere(m: Mudanca, desfazer: boolean) {
    if (m.tipo === "perfil") return this.perfil(m.pessoaId) === (desfazer ? m.depois : m.antes);
    const base = (m.antes ?? m.depois)!;
    if (m.tipo === "memoria") {
      const foto = desfazer ? m.depois : m.antes;
      const linha = this.db.prepare("SELECT texto,fixada,bot_id FROM memorias WHERE id=?").get(base.id);
      return foto ? linha?.bot_id === base.botId && linha.texto === foto.texto && !!linha.fixada === !!foto.fixada : !linha;
    }
    const foto = desfazer ? m.depois : m.antes;
    const linha = this.db.prepare("SELECT nome,descricao,conteudo,bot_id FROM habilidades WHERE id=?").get(base.id);
    return foto ? linha?.bot_id === base.botId && linha.nome === foto.nome &&
      linha.descricao === foto.descricao && linha.conteudo === foto.conteudo : !linha;
  }

  private escrever(m: Mudanca, desfazer: boolean) {
    if (m.tipo === "perfil") return this.salvarPerfil(m.pessoaId, desfazer ? m.antes : m.depois);
    const id = (m.antes ?? m.depois)!.id;
    if (m.tipo === "memoria") {
      const f = desfazer ? m.antes : m.depois;
      if (!f) this.db.prepare("DELETE FROM memorias WHERE id=?").run(id);
      else this.db.prepare(`INSERT INTO memorias(id,bot_id,texto,origem,criada_em,fixada,usada_em) VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET texto=excluded.texto,origem=excluded.origem`)
        .run(id, f.botId, f.texto, f.origem, f.criadaEm, Number(!!f.fixada), f.usadaEm ?? null);
    } else {
      const h = desfazer ? m.antes : m.depois;
      if (!h) this.skills.apagar(id);
      else if (!this.skills.listar(id).length) this.skills.criar(h, undefined, id);
      else this.skills.editar(id, { nome: h.nome, descricao: h.descricao, conteudo: h.conteudo });
    }
  }

  // A migração 3 só tem a data do último uso da memória e o total da habilidade.
  // Uma única ficha por item completa o histórico, sem gerar uma revisão por leitura.
  uso(botId: string, id: string, dados: { conversaId?: string; fixada?: boolean }) {
    const chave = "uso_" + id;
    const atual = this.detalhes(id);
    const info = { ...atual, ...dados, usos: (atual.usos ?? 0) + Number(!!dados.conversaId) };
    this.db.prepare("INSERT OR REPLACE INTO revisoes(id,bot_id,em,mudancas) VALUES(?,?,?,?)")
      .run(chave, botId, agoraIso(), JSON.stringify(info));
  }

  detalhes(id: string) {
    const linha = this.db.prepare("SELECT mudancas FROM revisoes WHERE id=?").get("uso_" + id);
    return lerJson<{ usos?: number; conversaId?: string; fixada?: boolean }>(linha?.mudancas as string, {});
  }

  ideia(r: Revisao, texto: string): ItemParaVoce {
    const item: ItemParaVoce = {
      id: r.id, botId: r.botId, conversaId: r.conversaId ?? r.botId, mensagemId: null,
      tipo: "ideia", titulo: r.mudanca?.tipo === "habilidade" ? "Posso aprender este passo a passo?" : "Posso mudar como trabalho?",
      texto, estado: "aberto", criadoEm: r.em, resolvidoEm: null, util: null, rotinaId: null,
    };
    this.db.prepare("INSERT INTO para_voce(id,tipo,bot_id,conversa_id,titulo,texto,criado_em) VALUES(?,?,?,?,?,?,?)")
      .run(item.id, item.tipo, item.botId, item.conversaId, item.titulo, texto, item.criadoEm);
    return item;
  }

  resumoAvisos() {
    const linha = this.db.prepare(`SELECT count(*) AS total,
      count(*) FILTER (WHERE tipo IN ('aviso','falha','ideia')) AS avisos FROM para_voce WHERE estado='aberto'`).get()!;
    return { pedidos: Number(linha.total) - Number(linha.avisos), avisos: Number(linha.avisos) };
  }

  esquecer(id: string) {
    this.db.prepare(`DELETE FROM para_voce WHERE id IN (SELECT id FROM revisoes WHERE
      json_extract(mudancas,'$.mudanca.antes.id')=? OR json_extract(mudancas,'$.mudanca.depois.id')=?)`).run(id,id);
    this.db.prepare(`UPDATE revisoes SET mudancas=json_remove(mudancas,'$.mudanca') WHERE
      json_extract(mudancas,'$.mudanca.antes.id')=? OR json_extract(mudancas,'$.mudanca.depois.id')=?`).run(id,id);
    this.db.prepare("DELETE FROM revisoes WHERE id=?").run("uso_" + id);
  }
}
