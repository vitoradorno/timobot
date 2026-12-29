import { BibliotecaSkills } from "../habilidades/biblioteca.ts";
import { RepoRevisoes, type Fato, type Guia } from "./revisoes.ts";
import { instrucoes, normalizar } from "../cerebro/curadoria.ts";
import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  Conector,
  Habilidade,
  Memoria,
  Referencia,
  RegraPermissao,
  Rotina,
} from "../../compartilhado/tipos.ts";
import { agoraIso } from "./banco.ts";
import { type AtualizarRotinaRepo, type CriarRotinaRepo, RepoRotinas } from "./rotinas.ts";

export class RepoConhecimento {
  readonly skills: BibliotecaSkills;
  readonly revisoes: RepoRevisoes;
  readonly rotinas: RepoRotinas;

  constructor(
    private readonly db: DatabaseSync,
    /** começo do endereço que outros sistemas chamam: "https://bots.acme.com/e/e_abc" */
    enderecoPublico: () => string = () => "",
  ) {
    this.skills = new BibliotecaSkills(db);
    this.revisoes = new RepoRevisoes(db, this.skills);
    this.rotinas = new RepoRotinas(db, enderecoPublico);
  }

  // --- Rotinas (passagem para RepoRotinas) ---

  listarRotinas(botId?: string): Rotina[] {
    return this.rotinas.listar(botId);
  }

  buscarRotina(id: string): Rotina | null {
    return this.rotinas.buscar(id);
  }

  criarRotina(dados: CriarRotinaRepo): Rotina {
    return this.rotinas.criar(dados);
  }

  atualizarRotina(id: string, parcial: AtualizarRotinaRepo): Rotina | null {
    return this.rotinas.atualizar(id, parcial);
  }

  removerRotina(id: string): Rotina | null {
    return this.rotinas.remover(id);
  }

  // --- Memórias ---

  listarMemorias(botId: string): Fato[] {
    const linhas = this.db
      .prepare("SELECT id, bot_id AS botId, texto, origem, criada_em AS criadaEm, usada_em AS usadaEm, fixada FROM memorias WHERE bot_id = ? ORDER BY criada_em ASC")
      .all(botId) as unknown as Fato[];
    return linhas.map(m => ({ ...m, fixada: !!m.fixada, usos: this.revisoes.detalhes(m.id).usos ?? 0 }));
  }

  buscarMemoria(id: string): Fato | null {
    const l = this.db
      .prepare("SELECT id, bot_id AS botId, texto, origem, criada_em AS criadaEm, usada_em AS usadaEm, fixada FROM memorias WHERE id = ?")
      .get(id) as unknown as Fato | undefined;
    return l ? { ...l, fixada: !!l.fixada } : null;
  }

  paraInstrucoes(botId: string, pessoaId: string | null) {
    const perfil = this.revisoes.perfil(pessoaId);
    const fatos = instrucoes(this.listarMemorias(botId));
    if (perfil) fatos.unshift({ id: "perfil", texto: "Preferências de quem escreveu agora: " + perfil.slice(0, 800),
      botId, origem: "voce", criadaEm: "" });
    return fatos;
  }

  procurarMemoria(botId: string, termo: string, conversaId: string) {
    const encontradas = this.listarMemorias(botId).filter(m => normalizar(m.texto).includes(normalizar(termo))).slice(0, 20);
    for (const m of encontradas) {
      this.db.prepare("UPDATE memorias SET usada_em=? WHERE id=?").run(agoraIso(), m.id);
      this.revisoes.uso(botId, m.id, { conversaId });
    }
    return encontradas;
  }

  usarHabilidade(h: Habilidade, conversaId: string) {
    this.db.prepare("UPDATE habilidades SET usos=usos+1, usada_em=? WHERE id=?").run(agoraIso(), h.id);
    this.revisoes.uso(h.botId, h.id, { conversaId });
  }

  criarMemoria(botId: string, texto: string, origem: "bot" | "voce" | "modelo" = "voce"): Memoria {
    const id = `mem_${crypto.randomBytes(6).toString("hex")}`;
    const criadaEm = agoraIso();
    this.db
      .prepare("INSERT INTO memorias (id, bot_id, texto, origem, criada_em) VALUES (?, ?, ?, ?, ?)")
      .run(id, botId, texto.trim(), origem, criadaEm);
    return { id, botId, texto: texto.trim(), origem, criadaEm };
  }

  atualizarMemoria(id: string, texto: string, fixada?: boolean): Memoria | null {
    const atual = this.buscarMemoria(id);
    if (!atual) return null;
    this.db.prepare("UPDATE memorias SET texto=?,fixada=? WHERE id=?").run(texto.trim(), Number(fixada ?? atual.fixada), id);
    return this.buscarMemoria(id);
  }

  removerMemoria(id: string): Memoria | null {
    const atual = this.buscarMemoria(id);
    if (!atual) return null;
    this.revisoes.esquecer(id);
    this.db.prepare("DELETE FROM memorias WHERE id = ?").run(id);
    return atual;
  }

  // --- Habilidades ---

  listarHabilidades(botId: string): Guia[] {
    const linhas = this.db.prepare(`SELECT h.id, ? botId,h.nome,h.descricao,h.conteudo,h.apelido,h.so_manual soManual,
      h.origem,h.criada_em criadaEm,h.usos,h.usada_em usadaEm FROM habilidades h
      LEFT JOIN habilidades_bots b ON h.id=b.habilidade_id AND b.bot_id=?
      WHERE coalesce(b.ligada,h.todos)=1 ORDER BY h.criada_em`).all(botId,botId) as unknown as Guia[];
    return linhas.map(h => {
      const d = this.revisoes.detalhes(h.id);
      return { ...h, fixada: !!d.fixada, conversaId: d.conversaId };
    }).sort((a, b) => Number(b.fixada) - Number(a.fixada) || (b.usos ?? 0) - (a.usos ?? 0));
  }

  buscarHabilidade(id: string): Habilidade | null {
    const l = this.db
      .prepare(
        "SELECT id, bot_id AS botId, nome, descricao, conteudo, origem, criada_em AS criadaEm, usos, usada_em AS usadaEm FROM habilidades WHERE id = ?",
      )
      .get(id) as unknown as Habilidade | undefined;
    return l ?? null;
  }

  buscarHabilidadePorNome(botId: string, nome: string): Habilidade | null {
    const termo = nome.trim().toLowerCase();
    const ligadas = this.listarHabilidades(botId);
    return ligadas.find(h => h.apelido === termo) ?? ligadas.find(h => h.nome.toLowerCase() === termo || h.id === termo) ?? null;
  }

  criarHabilidade(dados: {
    botId: string;
    nome: string;
    descricao: string;
    conteudo: string;
    origem?: "bot" | "voce" | "modelo";
  }): Habilidade {
    const { id } = this.skills.criar(dados);
    return this.buscarHabilidade(id)!;
  }

  atualizarHabilidade(
    id: string,
    parcial: Partial<{ nome: string; descricao: string; conteudo: string; fixada: boolean }>,
  ): Habilidade | null {
    const atual = this.buscarHabilidade(id);
    if (!atual) return null;
    if (typeof parcial.fixada === "boolean") this.revisoes.uso(atual.botId, id, { fixada: parcial.fixada });
    const { nome, descricao, conteudo } = parcial;
    this.skills.editar(id, { nome: nome?.trim() || atual.nome, descricao: descricao ?? atual.descricao, conteudo: conteudo ?? atual.conteudo });
    return this.buscarHabilidade(id);
  }

  removerHabilidade(id: string): Habilidade | null {
    const atual = this.buscarHabilidade(id);
    if (!atual) return null;
    this.revisoes.esquecer(id);
    this.skills.apagar(id);
    return atual;
  }

  // --- Referências ---

  listarReferencias(botId: string): Referencia[] {
    return this.db
      .prepare(
        "SELECT id, bot_id AS botId, nome, tipo, valor, criada_em AS criadaEm FROM referencias WHERE bot_id = ? ORDER BY criada_em ASC",
      )
      .all(botId) as unknown as Referencia[];
  }

  buscarReferencia(id: string): Referencia | null {
    const l = this.db
      .prepare(
        "SELECT id, bot_id AS botId, nome, tipo, valor, criada_em AS criadaEm FROM referencias WHERE id = ?",
      )
      .get(id) as unknown as Referencia | undefined;
    return l ?? null;
  }

  criarReferencia(dados: {
    botId: string;
    nome: string;
    tipo: "arquivo" | "link" | "texto";
    valor: string;
  }): Referencia {
    const id = `ref_${crypto.randomBytes(6).toString("hex")}`;
    const criadaEm = agoraIso();
    this.db
      .prepare("INSERT INTO referencias (id, bot_id, nome, tipo, valor, criada_em) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, dados.botId, dados.nome.trim(), dados.tipo, dados.valor, criadaEm);
    return this.buscarReferencia(id)!;
  }

  atualizarReferencia(
    id: string,
    parcial: Partial<{ nome: string; tipo: "arquivo" | "link" | "texto"; valor: string }>,
  ): Referencia | null {
    const atual = this.buscarReferencia(id);
    if (!atual) return null;
    this.db
      .prepare("UPDATE referencias SET nome = ?, tipo = ?, valor = ? WHERE id = ?")
      .run(
        parcial.nome !== undefined ? parcial.nome.trim() || atual.nome : atual.nome,
        parcial.tipo ?? atual.tipo,
        parcial.valor ?? atual.valor,
        id,
      );
    return this.buscarReferencia(id);
  }

  removerReferencia(id: string): Referencia | null {
    const atual = this.buscarReferencia(id);
    if (!atual) return null;
    this.db.prepare("DELETE FROM referencias WHERE id = ?").run(id);
    return atual;
  }

  // --- Regras de permissão ---

  listarPermissoes(): RegraPermissao[] {
    const linhas = this.db
      .prepare("SELECT id, bot_id AS botId, padrao, descricao, acao, com_dados AS comDados FROM permissoes ORDER BY rowid ASC")
      .all() as unknown as Array<Omit<RegraPermissao, "comDados"> & { comDados: number }>;
    return linhas.map((l) => ({ ...l, comDados: l.comDados === 1 }));
  }

  criarPermissao(dados: {
    botId?: string | null;
    padrao: string;
    descricao?: string;
    acao: "perguntar" | "nunca_perguntar" | "negar";
    comDados?: boolean;
  }): RegraPermissao {
    const id = `perm_${crypto.randomBytes(6).toString("hex")}`;
    const botId = dados.botId ?? null;
    const padrao = dados.padrao.trim();
    const descricao = (dados.descricao ?? "").trim();
    const comDados = dados.comDados === true;
    // Uma resposta nova para a mesma ação substitui a antiga, em vez de as duas ficarem na lista.
    this.db.prepare("DELETE FROM permissoes WHERE bot_id IS ? AND padrao = ?").run(botId, padrao);
    this.db
      .prepare("INSERT INTO permissoes (id, bot_id, padrao, descricao, acao, com_dados) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, botId, padrao, descricao, dados.acao, comDados ? 1 : 0);
    return { id, botId, padrao, descricao, acao: dados.acao, comDados };
  }

  removerPermissao(id: string): boolean {
    const res = this.db.prepare("DELETE FROM permissoes WHERE id = ?").run(id);
    return res.changes > 0;
  }

  // --- Conectores MCP cadastrados pelo usuário ---

  listarConectoresMcp(): Conector[] {
    const linhas = this.db
      .prepare("SELECT id, nome, descricao, categoria, endereco FROM conectores_mcp ORDER BY criado_em ASC")
      .all() as Array<{
      id: string;
      nome: string;
      descricao: string;
      categoria: Conector["categoria"];
      endereco: string;
    }>;
    return linhas.map((l) => ({
      id: l.id,
      nome: l.nome,
      descricao: l.descricao,
      categoria: l.categoria,
      estado: "conectado",
      origem: "mcp",
      endereco: l.endereco,
    }));
  }

  criarConectorMcp(dados: {
    nome: string;
    descricao?: string;
    categoria?: Conector["categoria"];
    endereco: string;
  }): Conector {
    const id = `mcp_${crypto.randomBytes(5).toString("hex")}`;
    const criadoEm = agoraIso();
    const categoria = dados.categoria ?? "outros";
    this.db
      .prepare(
        "INSERT INTO conectores_mcp (id, nome, descricao, categoria, endereco, criado_em) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(id, dados.nome.trim(), (dados.descricao ?? "").trim(), categoria, dados.endereco.trim(), criadoEm);
    return {
      id,
      nome: dados.nome.trim(),
      descricao: (dados.descricao ?? "").trim(),
      categoria,
      estado: "conectado",
      origem: "mcp",
      endereco: dados.endereco.trim(),
    };
  }

  removerConectorMcp(id: string): boolean {
    const res = this.db.prepare("DELETE FROM conectores_mcp WHERE id = ?").run(id);
    return res.changes > 0;
  }

  // --- Busca ---

  buscarMemorias(q: string, limite = 20): Memoria[] {
    return this.db
      .prepare(
        "SELECT id, bot_id AS botId, texto, origem, criada_em AS criadaEm FROM memorias WHERE texto LIKE ? ORDER BY criada_em DESC LIMIT ?",
      )
      .all(`%${q}%`, limite) as unknown as Memoria[];
  }

  buscarHabilidades(q: string, limite = 20): Habilidade[] {
    const t = `%${q}%`;
    return this.db
      .prepare(
        "SELECT id, bot_id AS botId, nome, descricao, conteudo, origem, criada_em AS criadaEm FROM habilidades WHERE nome LIKE ? OR descricao LIKE ? OR conteudo LIKE ? ORDER BY criada_em DESC LIMIT ?",
      )
      .all(t, t, t, limite) as unknown as Habilidade[];
  }

  buscarRotinas(q: string, limite = 20): Rotina[] {
    return this.rotinas.buscarTexto(q, limite);
  }
}
