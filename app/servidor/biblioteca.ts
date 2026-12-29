import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { apagarPasta } from "./apagar.ts";
import type { ItemBiblioteca } from "../compartilhado/tipos.ts";
import { caminhoNaPastaDoBot, copiarDoBot, ErroArquivo } from "./computador/arquivos.ts";
import { type ConfigServidor, enderecoDoItem } from "./config.ts";
import { agoraIso } from "./dados/banco.ts";
import {
  type EntradaDadoPagina,
  ErroDadosPagina,
  guardarDadoPagina,
  lerDadoPagina,
  listarDadosPagina,
  removerDadoPagina,
  type ResumoDadosPagina,
} from "./paginas/dados.ts";
import {
  arquivarVersaoAtual,
  gravarInteiro,
  lerHtmlVersaoPagina,
  listarVersoesPagina,
  type VersaoPagina,
} from "./paginas/versoes.ts";
import { motivoRecusaPagina } from "./paginas/saidas.ts";

export class ErroPaginaRecusada extends Error {
  constructor(motivo: string) {
    super(motivo);
    this.name = "ErroPaginaRecusada";
  }
}

interface LinhaItem {
  id: string;
  bot_id: string;
  tipo: string;
  nome: string;
  descricao: string;
  mime: string;
  tamanho: number;
  fixado: number;
  guarda_dados: number;
  arquivo: string;
  criado_em: string;
  atualizado_em: string;
}

const MIME_POR_EXT: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".tsv": "text/tab-separated-values; charset=utf-8",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
};

export function inferirMime(nomeArquivo: string): string {
  const ext = path.extname(nomeArquivo).toLowerCase();
  return MIME_POR_EXT[ext] ?? "application/octet-stream";
}

export class Biblioteca {
  constructor(
    private readonly db: DatabaseSync,
    private readonly config: ConfigServidor,
  ) {}

  listar(filtros?: {
    botId?: string;
    tipo?: ItemBiblioteca["tipo"];
    busca?: string;
    ordem?: "atualizadoEm" | "criadoEm" | "nome" | "tamanho";
    sentido?: "asc" | "desc";
  }): ItemBiblioteca[] {
    const conds: string[] = [];
    const params: string[] = [];

    if (filtros?.botId) {
      conds.push("bot_id = ?");
      params.push(filtros.botId);
    }
    if (filtros?.tipo) {
      conds.push("tipo = ?");
      params.push(filtros.tipo);
    }
    if (filtros?.busca?.trim()) {
      conds.push("(nome LIKE ? OR descricao LIKE ?)");
      const t = `%${filtros.busca.trim()}%`;
      params.push(t, t);
    }

    const colOrdem =
      filtros?.ordem === "nome"
        ? "nome"
        : filtros?.ordem === "tamanho"
          ? "tamanho"
          : filtros?.ordem === "criadoEm"
            ? "criado_em"
            : "atualizado_em";
    const dir = filtros?.sentido === "asc" ? "ASC" : "DESC";
    const where = conds.length > 0 ? `WHERE ${conds.join(" AND ")}` : "";

    const linhas = this.db
      .prepare(`SELECT * FROM biblioteca ${where} ORDER BY fixado DESC, ${colOrdem} ${dir}`)
      .all(...params) as unknown as LinhaItem[];

    return linhas.map((l) => this.mapear(l));
  }

  buscar(id: string): (ItemBiblioteca & { arquivo: string }) | null {
    const l = this.db.prepare("SELECT * FROM biblioteca WHERE id = ?").get(id) as unknown as
      | LinhaItem
      | undefined;
    if (!l) return null;
    return { ...this.mapear(l), arquivo: l.arquivo };
  }

  buscarPorIdOuNome(botId: string, pagina: string): (ItemBiblioteca & { arquivo: string }) | null {
    const alvo = pagina.trim();
    if (!alvo) return null;
    const porId = this.buscar(alvo);
    if (porId && porId.botId === botId && porId.tipo === "pagina") return porId;
    const linha = this.db
      .prepare("SELECT * FROM biblioteca WHERE bot_id = ? AND tipo = 'pagina' AND lower(nome) = lower(?) ORDER BY atualizado_em DESC LIMIT 1")
      .get(botId, alvo) as unknown as LinhaItem | undefined;
    if (!linha) return null;
    return { ...this.mapear(linha), arquivo: linha.arquivo };
  }

  pastaDoItem(itemId: string): string {
    return path.join(this.config.pastaBiblioteca, itemId);
  }

  criarPagina(dados: {
    botId: string;
    nome: string;
    html: string;
    descricao?: string;
  }): ItemBiblioteca {
    const motivo = motivoRecusaPagina(dados.html);
    if (motivo) throw new ErroPaginaRecusada(motivo);
    const id = `it_${crypto.randomBytes(6).toString("hex")}`;
    const pasta = path.join(this.config.pastaBiblioteca, id);
    fs.mkdirSync(pasta, { recursive: true });
    const caminho = path.join(pasta, "index.html");
    const conteudo = Buffer.from(dados.html, "utf8");
    fs.writeFileSync(caminho, conteudo);

    const agora = agoraIso();
    this.db
      .prepare(
        `INSERT INTO biblioteca (
          id, bot_id, tipo, nome, descricao, mime, tamanho, fixado, arquivo, criado_em, atualizado_em
        ) VALUES (?, ?, 'pagina', ?, ?, 'text/html; charset=utf-8', ?, 0, 'index.html', ?, ?)`,
      )
      .run(id, dados.botId, dados.nome.trim() || "Página", (dados.descricao ?? "").trim(), conteudo.length, agora, agora);

    return this.mapear(this.db.prepare("SELECT * FROM biblioteca WHERE id = ?").get(id) as unknown as LinhaItem);
  }

  atualizarPagina(
    id: string,
    dados: { nome?: string; html?: string; descricao?: string },
  ): ItemBiblioteca | null {
    const atual = this.buscar(id);
    if (!atual || atual.tipo !== "pagina") return null;

    if (dados.html !== undefined) {
      const motivo = motivoRecusaPagina(dados.html);
      if (motivo) throw new ErroPaginaRecusada(motivo);
    }

    let tamanho = atual.tamanho;
    if (dados.html !== undefined) {
      const pasta = path.join(this.config.pastaBiblioteca, id);
      fs.mkdirSync(pasta, { recursive: true });
      const caminhoAtual = path.join(pasta, atual.arquivo);
      const htmlAnterior = fs.existsSync(caminhoAtual) ? fs.readFileSync(caminhoAtual, "utf8") : null;
      if (htmlAnterior !== null && htmlAnterior !== dados.html) {
        arquivarVersaoAtual(pasta, {
          nome: atual.nome,
          descricao: atual.descricao,
          arquivo: atual.arquivo,
          atualizadoEm: atual.atualizadoEm,
        });
      }
      const buf = Buffer.from(dados.html, "utf8");
      gravarInteiro(caminhoAtual, buf);
      tamanho = buf.length;
    }

    const agora = agoraIso();
    this.db
      .prepare("UPDATE biblioteca SET nome = ?, descricao = ?, tamanho = ?, atualizado_em = ? WHERE id = ?")
      .run(
        dados.nome !== undefined ? dados.nome.trim() || atual.nome : atual.nome,
        dados.descricao !== undefined ? dados.descricao.trim() : atual.descricao,
        tamanho,
        agora,
        id,
      );

    return this.mapear(this.db.prepare("SELECT * FROM biblioteca WHERE id = ?").get(id) as unknown as LinhaItem);
  }

  guardarArquivo(dados: {
    botId: string;
    pastaBot: string;
    caminhoRelativo: string;
    nome?: string;
    descricao?: string;
  }): ItemBiblioteca {
    // O caminho vem do bot: vira relativo e limpo, e a cópia não segue atalho.
    const caminho = caminhoNaPastaDoBot(dados.pastaBot, dados.caminhoRelativo);

    const id = `it_${crypto.randomBytes(6).toString("hex")}`;
    const pasta = path.join(this.config.pastaBiblioteca, id);
    fs.mkdirSync(pasta, { recursive: true });

    const base = path.basename(caminho).replace(/[^a-zA-Z0-9._-]/g, "_") || "arquivo";
    const destino = path.join(pasta, base);
    const mime = inferirMime(base);
    const limite = 200 * 1024 * 1024;
    let tamanho: number;
    try {
      copiarDoBot(dados.pastaBot, caminho, destino, limite);
      // A origem pode crescer enquanto é copiada.
      tamanho = fs.statSync(destino).size;
      if (tamanho > limite) throw new ErroArquivo(413, "O arquivo cresceu durante a cópia.");
      if (mime.startsWith("text/html") || mime.startsWith("image/svg")) {
        const motivo = motivoRecusaPagina(fs.readFileSync(destino, "utf8"));
        if (motivo) throw new ErroPaginaRecusada(motivo);
      }
    } catch (erro) {
      apagarPasta(pasta);
      if (erro instanceof ErroPaginaRecusada) throw erro;
      if (erro instanceof ErroArquivo && erro.status === 413) {
        throw new ErroArquivo(413, "A biblioteca aceita arquivos de até 200 MB.");
      }
      if (erro instanceof ErroArquivo && (erro.status === 404 || erro.status === 400)) {
        throw new Error("Arquivo não encontrado na pasta do bot.");
      }
      throw erro;
    }

    const tipo: ItemBiblioteca["tipo"] = mime.startsWith("image/")
      ? "imagem"
      : mime.startsWith("text/html")
        ? "pagina"
        : "arquivo";

    const agora = agoraIso();
    const nomeFinal = dados.nome?.trim() || path.basename(caminho);
    this.db
      .prepare(
        `INSERT INTO biblioteca (
          id, bot_id, tipo, nome, descricao, mime, tamanho, fixado, arquivo, criado_em, atualizado_em
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      )
      .run(id, dados.botId, tipo, nomeFinal, (dados.descricao ?? "").trim(), mime, tamanho, base, agora, agora);

    return this.mapear(this.db.prepare("SELECT * FROM biblioteca WHERE id = ?").get(id) as unknown as LinhaItem);
  }

  atualizarMetadados(
    id: string,
    parcial: Partial<{ nome: string; descricao: string; fixado: boolean }>,
  ): ItemBiblioteca | null {
    const atual = this.buscar(id);
    if (!atual) return null;
    const agora = agoraIso();
    this.db
      .prepare("UPDATE biblioteca SET nome = ?, descricao = ?, fixado = ?, atualizado_em = ? WHERE id = ?")
      .run(
        parcial.nome !== undefined ? parcial.nome.trim() || atual.nome : atual.nome,
        parcial.descricao !== undefined ? parcial.descricao.trim() : atual.descricao,
        (parcial.fixado ?? atual.fixado) ? 1 : 0,
        agora,
        id,
      );
    return this.mapear(this.db.prepare("SELECT * FROM biblioteca WHERE id = ?").get(id) as unknown as LinhaItem);
  }

  remover(id: string): ItemBiblioteca | null {
    const atual = this.buscar(id);
    if (!atual) return null;
    this.db.prepare("DELETE FROM biblioteca WHERE id = ?").run(id);
    const pasta = path.join(this.config.pastaBiblioteca, id);
    apagarPasta(pasta);
    return atual;
  }

  resolverArquivo(itemId: string, subcaminho?: string): { caminho: string; mime: string } | null {
    const item = this.buscar(itemId);
    if (!item) return null;
    const pasta = path.resolve(this.config.pastaBiblioteca, itemId);
    const alvoRel = subcaminho && subcaminho !== "/" ? subcaminho.replace(/^\/+/, "") : item.arquivo;
    const resolvido = path.resolve(pasta, alvoRel);
    if (resolvido !== pasta && !resolvido.startsWith(pasta + path.sep)) {
      return null;
    }
    if (!fs.existsSync(resolvido) || !fs.statSync(resolvido).isFile()) {
      return null;
    }
    const mime = alvoRel === item.arquivo ? item.mime : inferirMime(resolvido);
    return { caminho: resolvido, mime };
  }

  listarDados(itemId: string): ResumoDadosPagina {
    const item = this.buscar(itemId);
    if (!item || item.tipo !== "pagina") {
      throw new ErroDadosPagina(404, "Página não encontrada.");
    }
    return listarDadosPagina(this.db, itemId);
  }

  lerDado(itemId: string, chave: string): EntradaDadoPagina | null {
    const item = this.buscar(itemId);
    if (!item || item.tipo !== "pagina") {
      throw new ErroDadosPagina(404, "Página não encontrada.");
    }
    return lerDadoPagina(this.db, itemId, chave);
  }

  guardarDado(
    itemId: string,
    chave: string,
    valor: unknown,
    por: string | null = null,
  ): { item: ItemBiblioteca; entrada: EntradaDadoPagina } {
    const atual = this.buscar(itemId);
    if (!atual || atual.tipo !== "pagina") {
      throw new ErroDadosPagina(404, "Página não encontrada.");
    }
    const entrada = guardarDadoPagina(this.db, itemId, chave, valor, por);
    const item = this.mapear(this.db.prepare("SELECT * FROM biblioteca WHERE id = ?").get(itemId) as unknown as LinhaItem);
    return { item, entrada };
  }

  removerDado(itemId: string, chave: string): { item: ItemBiblioteca; removida: boolean } {
    const atual = this.buscar(itemId);
    if (!atual || atual.tipo !== "pagina") {
      throw new ErroDadosPagina(404, "Página não encontrada.");
    }
    const removida = removerDadoPagina(this.db, itemId, chave);
    const item = this.mapear(this.db.prepare("SELECT * FROM biblioteca WHERE id = ?").get(itemId) as unknown as LinhaItem);
    return { item, removida };
  }

  listarVersoes(itemId: string): VersaoPagina[] {
    const item = this.buscar(itemId);
    if (!item || item.tipo !== "pagina") return [];
    return listarVersoesPagina(this.pastaDoItem(itemId));
  }

  lerVersao(itemId: string, numero: number): { versao: VersaoPagina; html: string } | null {
    const item = this.buscar(itemId);
    if (!item || item.tipo !== "pagina") return null;
    return lerHtmlVersaoPagina(this.pastaDoItem(itemId), numero);
  }

  restaurarVersao(itemId: string, numero: number): { item: ItemBiblioteca; versoes: VersaoPagina[] } | null {
    const encontrada = this.lerVersao(itemId, numero);
    if (!encontrada) return null;
    const item = this.atualizarPagina(itemId, {
      html: encontrada.html,
      nome: encontrada.versao.nome,
      descricao: encontrada.versao.descricao,
    });
    if (!item) return null;
    return { item, versoes: this.listarVersoes(itemId) };
  }

  private mapear(l: LinhaItem): ItemBiblioteca {
    return {
      id: l.id,
      botId: l.bot_id,
      tipo: l.tipo as ItemBiblioteca["tipo"],
      nome: l.nome,
      descricao: l.descricao,
      mime: l.mime,
      tamanho: l.tamanho,
      fixado: l.fixado === 1,
      guardaDados: l.guarda_dados === 1,
      url: enderecoDoItem(this.config, l.id),
      criadoEm: l.criado_em,
      atualizadoEm: l.atualizado_em,
    };
  }
}
