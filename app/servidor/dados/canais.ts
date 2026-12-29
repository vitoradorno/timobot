import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { ContatoDoCanal, EstadoContatoCanal, TipoCanal } from "../../compartilhado/canais.ts";
import { agoraIso } from "./banco.ts";
import { cifrarTexto, decifrarTexto, mascararFimSegredo } from "../canais/cifra.ts";
import { expiraEmIso, limparNomeContato, PRAZO_PEDIDO_MS } from "../canais/pareamento.ts";

interface LinhaCanal {
  id: string;
  tipo: string;
  nome: string;
  bot_id: string;
  ativo: number;
  endereco: string | null;
  iv: string | null;
  tag: string | null;
  cifrado: string | null;
  marca: string | null;
  criado_em: string;
}

interface LinhaContato {
  id: string;
  canal_id: string;
  externo: string;
  nome: string;
  tipo: string;
  estado: string;
  codigo: string | null;
  ultima_em: string | null;
  criado_em: string;
  pode_aprovar: number;
}

export interface MarcaCanal {
  offset?: number;
  fim?: string;
}

export interface RegistroCanal {
  id: string;
  tipo: TipoCanal;
  nome: string;
  botId: string;
  ativo: boolean;
  endereco: string | null;
  marca: MarcaCanal;
  fimSegredo: string | null;
  criadoEm: string;
}

export interface ContatoInterno extends ContatoDoCanal {
  externo: string;
  criadoEm: string;
}

function lerMarca(bruta: string | null): MarcaCanal {
  if (!bruta) return {};
  try {
    const parsed = JSON.parse(bruta) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      return {
        offset: typeof obj.offset === "number" && Number.isFinite(obj.offset) ? obj.offset : undefined,
        fim: typeof obj.fim === "string" ? obj.fim : undefined,
      };
    }
  } catch {
    const num = Number.parseInt(bruta, 10);
    if (Number.isFinite(num)) return { offset: num };
  }
  return {};
}

export class RepoCanais {
  constructor(
    private readonly db: DatabaseSync,
    private readonly chave: Buffer,
  ) {}

  listar(): RegistroCanal[] {
    const linhas = this.db
      .prepare("SELECT * FROM canais ORDER BY criado_em ASC")
      .all() as unknown as LinhaCanal[];
    return linhas.map((l) => this.mapearCanal(l));
  }

  buscar(id: string): RegistroCanal | null {
    const linha = this.db.prepare("SELECT * FROM canais WHERE id = ?").get(id) as unknown as LinhaCanal | undefined;
    return linha ? this.mapearCanal(linha) : null;
  }

  criar(dados: {
    tipo: TipoCanal;
    nome: string;
    botId: string;
    ativo?: boolean;
    endereco?: string | null;
    segredo?: string | null;
    marca?: MarcaCanal;
  }): RegistroCanal {
    const id = `can_${crypto.randomBytes(6).toString("hex")}`;
    const criadoEm = agoraIso();
    const ativo = dados.ativo === false ? 0 : 1;

    let iv: string | null = null;
    let tag: string | null = null;
    let cifrado: string | null = null;
    const marcaObj: MarcaCanal = { ...(dados.marca ?? {}) };

    if (dados.segredo) {
      const enc = cifrarTexto(this.chave, dados.segredo);
      iv = enc.iv;
      tag = enc.tag;
      cifrado = enc.cifrado;
      const fim = mascararFimSegredo(dados.segredo);
      if (fim) marcaObj.fim = fim;
    }

    const marcaJson = Object.keys(marcaObj).length > 0 ? JSON.stringify(marcaObj) : null;

    this.db
      .prepare(
        `INSERT INTO canais (id, tipo, nome, bot_id, ativo, endereco, iv, tag, cifrado, marca, criado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        dados.tipo,
        dados.nome.trim(),
        dados.botId,
        ativo,
        dados.endereco ?? null,
        iv,
        tag,
        cifrado,
        marcaJson,
        criadoEm,
      );

    return this.buscar(id)!;
  }

  atualizar(
    id: string,
    dados: {
      nome?: string;
      botId?: string;
      ativo?: boolean;
      endereco?: string | null;
      segredo?: string | null;
    },
  ): RegistroCanal | null {
    const atual = this.db.prepare("SELECT * FROM canais WHERE id = ?").get(id) as unknown as LinhaCanal | undefined;
    if (!atual) return null;

    const nome = dados.nome !== undefined ? dados.nome.trim() || atual.nome : atual.nome;
    const botId = dados.botId !== undefined ? dados.botId : atual.bot_id;
    const ativo = dados.ativo !== undefined ? (dados.ativo ? 1 : 0) : atual.ativo;
    const endereco = dados.endereco !== undefined ? dados.endereco : atual.endereco;
    let iv = atual.iv;
    let tag = atual.tag;
    let cifrado = atual.cifrado;
    const marcaObj = lerMarca(atual.marca);

    if (dados.segredo !== undefined) {
      if (dados.segredo === null || dados.segredo === "") {
        iv = null;
        tag = null;
        cifrado = null;
        delete marcaObj.fim;
      } else {
        const enc = cifrarTexto(this.chave, dados.segredo);
        iv = enc.iv;
        tag = enc.tag;
        cifrado = enc.cifrado;
        const fim = mascararFimSegredo(dados.segredo);
        if (fim) marcaObj.fim = fim;
        else delete marcaObj.fim;
      }
    }

    const marcaJson = Object.keys(marcaObj).length > 0 ? JSON.stringify(marcaObj) : null;

    this.db
      .prepare(
        `UPDATE canais
         SET nome = ?, bot_id = ?, ativo = ?, endereco = ?, iv = ?, tag = ?, cifrado = ?, marca = ?
         WHERE id = ?`,
      )
      .run(nome, botId, ativo, endereco, iv, tag, cifrado, marcaJson, id);

    return this.buscar(id);
  }

  atualizarMarca(id: string, parcial: Partial<MarcaCanal>): void {
    const atual = this.db.prepare("SELECT marca FROM canais WHERE id = ?").get(id) as { marca: string | null } | undefined;
    if (!atual) return;
    const combinado: MarcaCanal = { ...lerMarca(atual.marca), ...parcial };
    this.db.prepare("UPDATE canais SET marca = ? WHERE id = ?").run(JSON.stringify(combinado), id);
  }

  remover(id: string): boolean {
    const res = this.db.prepare("DELETE FROM canais WHERE id = ?").run(id);
    return res.changes > 0;
  }

  /** Uso estritamente interno do servidor: nunca devolver pela API, chat ou log. */
  lerSegredoInterno(id: string): string | null {
    const linha = this.db
      .prepare("SELECT iv, tag, cifrado FROM canais WHERE id = ?")
      .get(id) as { iv: string | null; tag: string | null; cifrado: string | null } | undefined;
    if (!linha?.iv || !linha.tag || !linha.cifrado) return null;
    return decifrarTexto(this.chave, { iv: linha.iv, tag: linha.tag, cifrado: linha.cifrado });
  }

  // --- Contatos ---

  limparPedidosExpirados(canalId?: string, agoraMs = Date.now()): number {
    const limiteIso = new Date(agoraMs - PRAZO_PEDIDO_MS).toISOString();
    const res = canalId
      ? this.db
          .prepare("DELETE FROM canais_contatos WHERE canal_id = ? AND estado = 'pedindo' AND criado_em <= ?")
          .run(canalId, limiteIso)
      : this.db
          .prepare("DELETE FROM canais_contatos WHERE estado = 'pedindo' AND criado_em <= ?")
          .run(limiteIso);
    return Number(res.changes);
  }

  listarContatos(canalId: string, agoraMs = Date.now()): ContatoInterno[] {
    this.limparPedidosExpirados(canalId, agoraMs);
    const linhas = this.db
      .prepare(
        `SELECT * FROM canais_contatos
         WHERE canal_id = ?
         ORDER BY
           CASE estado WHEN 'pedindo' THEN 0 WHEN 'permitido' THEN 1 ELSE 2 END ASC,
           COALESCE(ultima_em, criado_em) DESC`,
      )
      .all(canalId) as unknown as LinhaContato[];
    return linhas.map((l) => this.mapearContato(l));
  }

  contarPorEstado(canalId: string, agoraMs = Date.now()): { pedindo: number; permitido: number; bloqueado: number } {
    this.limparPedidosExpirados(canalId, agoraMs);
    const linhas = this.db
      .prepare("SELECT estado, COUNT(*) AS total FROM canais_contatos WHERE canal_id = ? GROUP BY estado")
      .all(canalId) as Array<{ estado: string; total: number }>;
    const contagem = { pedindo: 0, permitido: 0, bloqueado: 0 };
    for (const l of linhas) {
      if (l.estado === "pedindo") contagem.pedindo = l.total;
      else if (l.estado === "permitido") contagem.permitido = l.total;
      else if (l.estado === "bloqueado") contagem.bloqueado = l.total;
    }
    return contagem;
  }

  buscarContato(id: string): ContatoInterno | null {
    const linha = this.db
      .prepare("SELECT * FROM canais_contatos WHERE id = ?")
      .get(id) as unknown as LinhaContato | undefined;
    return linha ? this.mapearContato(linha) : null;
  }

  buscarContatoPorExterno(canalId: string, externo: string, agoraMs = Date.now()): ContatoInterno | null {
    this.limparPedidosExpirados(canalId, agoraMs);
    const linha = this.db
      .prepare("SELECT * FROM canais_contatos WHERE canal_id = ? AND externo = ?")
      .get(canalId, externo) as unknown as LinhaContato | undefined;
    return linha ? this.mapearContato(linha) : null;
  }

  registrarPedido(dados: {
    canalId: string;
    externo: string;
    nome: string;
    tipo: "pessoa" | "grupo";
    codigo: string;
    agora?: string;
  }): ContatoInterno {
    const id = `cct_${crypto.randomBytes(6).toString("hex")}`;
    const agora = dados.agora ?? agoraIso();
    const nome = limparNomeContato(dados.nome, dados.tipo === "grupo" ? "Grupo" : "Contato");

    this.db
      .prepare(
        `INSERT INTO canais_contatos (id, canal_id, externo, nome, tipo, estado, codigo, ultima_em, criado_em)
         VALUES (?, ?, ?, ?, ?, 'pedindo', ?, ?, ?)`,
      )
      .run(id, dados.canalId, dados.externo, nome, dados.tipo, dados.codigo, agora, agora);

    return this.buscarContato(id)!;
  }

  atualizarEstadoContato(id: string, estado: EstadoContatoCanal): ContatoInterno | null {
    const atual = this.buscarContato(id);
    if (!atual) return null;
    const codigo = estado === "pedindo" ? atual.codigo : null;
    this.db
      .prepare("UPDATE canais_contatos SET estado = ?, codigo = ?, pode_aprovar = CASE WHEN ? = 'permitido' THEN pode_aprovar ELSE 0 END WHERE id = ?")
      .run(estado, codigo, estado, id);
    return this.buscarContato(id);
  }

  definirPodeAprovar(id: string, pode: boolean): ContatoInterno | null {
    this.db.prepare("UPDATE canais_contatos SET pode_aprovar = ? WHERE id = ?").run(pode ? 1 : 0, id);
    return this.buscarContato(id);
  }

  tocarContato(id: string, nome?: string, agora = agoraIso()): void {
    if (nome && nome.trim()) {
      this.db
        .prepare("UPDATE canais_contatos SET ultima_em = ?, nome = ? WHERE id = ?")
        .run(agora, limparNomeContato(nome), id);
    } else {
      this.db.prepare("UPDATE canais_contatos SET ultima_em = ? WHERE id = ?").run(agora, id);
    }
  }

  removerContato(id: string): boolean {
    const res = this.db.prepare("DELETE FROM canais_contatos WHERE id = ?").run(id);
    return res.changes > 0;
  }

  private mapearCanal(l: LinhaCanal): RegistroCanal {
    const marca = lerMarca(l.marca);
    return {
      id: l.id,
      tipo: l.tipo as TipoCanal,
      nome: l.nome,
      botId: l.bot_id,
      ativo: l.ativo === 1,
      endereco: l.endereco,
      marca,
      fimSegredo: marca.fim ?? null,
      criadoEm: l.criado_em,
    };
  }

  private mapearContato(l: LinhaContato): ContatoInterno {
    const estado = l.estado as EstadoContatoCanal;
    return {
      id: l.id,
      canalId: l.canal_id,
      externo: l.externo,
      nome: l.nome,
      tipo: l.tipo as "pessoa" | "grupo",
      estado,
      podeAprovar: l.pode_aprovar === 1,
      codigo: estado === "pedindo" ? l.codigo : null,
      expiraEm: estado === "pedindo" ? expiraEmIso(l.criado_em) : null,
      ultimaEm: l.ultima_em,
      criadoEm: l.criado_em,
    };
  }
}

export function paraContatoPublico(c: ContatoInterno): ContatoDoCanal {
  return {
    id: c.id,
    canalId: c.canalId,
    nome: c.nome,
    tipo: c.tipo,
    estado: c.estado,
    podeAprovar: c.podeAprovar,
    codigo: c.codigo,
    expiraEm: c.expiraEm,
    ultimaEm: c.ultimaEm,
  };
}
