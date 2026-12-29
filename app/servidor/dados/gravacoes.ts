import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { apagarPasta } from "../apagar.ts";
import type { Gravacao } from "../../compartilhado/computador.ts";
import type { ConfigServidor } from "../config.ts";
import { agoraIso, lerJson } from "./banco.ts";

interface LinhaGravacao {
  id: string;
  bot_id: string;
  nome: string;
  estado: string;
  passos: string;
  duracao_ms: number;
  habilidade_id: string | null;
  erro: string | null;
  criada_em: string;
}

export class RepoGravacoes {
  private readonly pastaFotos: string;

  constructor(
    private readonly db: DatabaseSync,
    config: ConfigServidor,
  ) {
    this.pastaFotos = path.join(config.pastaComputadores, "gravacoes");
  }

  criar(botId: string, nome = ""): Gravacao {
    const id = `grv_${crypto.randomBytes(6).toString("hex")}`;
    const criadaEm = agoraIso();
    this.db
      .prepare(
        `INSERT INTO gravacoes (id, bot_id, nome, estado, passos, duracao_ms, habilidade_id, erro, criada_em)
         VALUES (?, ?, ?, 'gravando', '[]', 0, NULL, NULL, ?)`,
      )
      .run(id, botId, nome.trim(), criadaEm);
    return this.buscar(id)!;
  }

  buscar(id: string): Gravacao | null {
    const l = this.db.prepare("SELECT * FROM gravacoes WHERE id = ?").get(id) as unknown as LinhaGravacao | undefined;
    return l ? this.mapear(l) : null;
  }

  listarPorBot(botId: string): Gravacao[] {
    const linhas = this.db
      .prepare("SELECT * FROM gravacoes WHERE bot_id = ? ORDER BY criada_em DESC")
      .all(botId) as unknown as LinhaGravacao[];
    return linhas.map((l) => this.mapear(l));
  }

  buscarAbertaDoBot(botId: string): Gravacao | null {
    const l = this.db
      .prepare("SELECT * FROM gravacoes WHERE bot_id = ? AND estado = 'gravando' ORDER BY criada_em DESC LIMIT 1")
      .get(botId) as unknown as LinhaGravacao | undefined;
    return l ? this.mapear(l) : null;
  }

  atualizar(
    id: string,
    parcial: Partial<{
      nome: string;
      estado: Gravacao["estado"];
      passos: Gravacao["passos"];
      duracaoMs: number;
      habilidadeId: string | null;
      erro: string | null;
    }>,
  ): Gravacao | null {
    const atual = this.buscar(id);
    if (!atual) return null;
    const nome = parcial.nome !== undefined ? parcial.nome.trim() : atual.nome;
    const estado = parcial.estado ?? atual.estado;
    const passos = parcial.passos ?? atual.passos;
    const duracaoMs = parcial.duracaoMs ?? atual.duracaoMs;
    const habilidadeId = parcial.habilidadeId !== undefined ? parcial.habilidadeId : atual.habilidadeId;
    const erro = parcial.erro !== undefined ? parcial.erro : atual.erro;
    this.db
      .prepare(
        `UPDATE gravacoes
            SET nome = ?, estado = ?, passos = ?, duracao_ms = ?, habilidade_id = ?, erro = ?
          WHERE id = ?`,
      )
      .run(nome, estado, JSON.stringify(passos), duracaoMs, habilidadeId, erro, id);
    return this.buscar(id);
  }

  remover(id: string): boolean {
    const res = this.db.prepare("DELETE FROM gravacoes WHERE id = ?").run(id);
    this.removerFotos(id);
    return res.changes > 0;
  }

  /** Na partida, gravações que ficaram no meio viram erro para não travarem o bot. */
  encerrarOrfas(): void {
    this.db
      .prepare(
        `UPDATE gravacoes
            SET estado = 'erro', erro = 'O Timobot foi fechado no meio da gravação.'
          WHERE estado IN ('gravando', 'escrevendo')`,
      )
      .run();
  }

  private pastaDaGravacao(gravacaoId: string): string | null {
    if (!/^grv_[0-9a-f]+$/.test(gravacaoId)) return null;
    return path.join(this.pastaFotos, gravacaoId);
  }

  guardarFoto(gravacaoId: string, numero: number, jpeg: Buffer): void {
    const dir = this.pastaDaGravacao(gravacaoId);
    if (!dir || !Number.isInteger(numero) || numero < 0) return;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, `${numero}.jpg`), jpeg, { mode: 0o600 });
  }

  lerFoto(gravacaoId: string, numero: number): Buffer | null {
    const dir = this.pastaDaGravacao(gravacaoId);
    if (!dir || !Number.isInteger(numero) || numero < 0) return null;
    const arquivo = path.join(dir, `${numero}.jpg`);
    if (!fs.existsSync(arquivo)) return null;
    try {
      return fs.readFileSync(arquivo);
    } catch {
      return null;
    }
  }

  removerFotos(gravacaoId: string): void {
    const dir = this.pastaDaGravacao(gravacaoId);
    if (dir) apagarPasta(dir);
  }

  private mapear(l: LinhaGravacao): Gravacao {
    return {
      id: l.id,
      botId: l.bot_id,
      nome: l.nome,
      estado: l.estado as Gravacao["estado"],
      passos: lerJson<Gravacao["passos"]>(l.passos, []),
      duracaoMs: l.duracao_ms,
      habilidadeId: l.habilidade_id,
      erro: l.erro,
      criadaEm: l.criada_em,
    };
  }
}
