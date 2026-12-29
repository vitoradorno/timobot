import { randomBytes } from "node:crypto";
import { buscarCompativel, localExplicito } from "./rede.ts";
import { type ChaveIa, PROVEDORES_IA } from "../../compartilhado/ia.ts";
import { agoraIso } from "../dados/banco.ts";
import type { RepoChaves } from "../dados/chaves.ts";
import { ocultarChave } from "../motores/api/erros.ts";
import { testarChave } from "../motores/api/modelos.ts";

export class ErroChave extends Error {
  constructor(mensagem: string, readonly status: 400 | 403 | 404 | 409 = 400) {
    super(mensagem);
  }
}

export function enderecoCompativel(valor: unknown, administra: boolean): string {
  if (typeof valor !== "string" || !URL.canParse(valor) || valor.length > 2048) {
    throw new ErroChave("Informe o endereço completo da API.");
  }
  const u = new URL(valor);
  if (u.username || u.password || u.hash || u.search || !["http:", "https:"].includes(u.protocol)) {
    throw new ErroChave("Use um endereço da API sem senha, parâmetros ou código de acesso.");
  }
  const h = u.hostname;
  const local = localExplicito(h);
  if (u.protocol === "http:" && !local) throw new ErroChave("Fora da rede local, use um endereço com https.");
  if (local && !administra) throw new ErroChave("Só quem administra a instalação pode ligar uma API local.", 403);
  if (h === "0.0.0.0" || h.startsWith("169.254.") || h === "[::]" || h.startsWith("[::ffff:")) {
    throw new ErroChave("Endereço reservado. Confira o endereço da API.");
  }
  return u.href.replace(/\/+$/, "");
}

function texto(valor: unknown, campo: string, limite = 200): string {
  if (typeof valor !== "string" || valor.length > limite || /[\r\n\0]/.test(valor)) {
    throw new ErroChave(`Confira o campo ${campo}.`);
  }
  return valor.trim();
}

export class Chaves {
  private ocupadas = new Set<string>();

  constructor(readonly repo: RepoChaves, private readonly testar = testarChave) {}

  listar(admin: boolean) {
    const todas = this.repo.listar();
    return admin ? todas : todas.map(({ fim: _fim, endereco: _endereco, ...dados }) => dados);
  }

  async guardar(dados: Record<string, unknown>, administra: boolean, id?: string, retestar = false): Promise<ChaveIa> {
    const atual = id ? this.repo.buscar(id) : null;
    if (id && !atual) throw new ErroChave("Esta chave já foi removida.", 404);
    if (id && this.ocupadas.has(id)) throw new ErroChave("Esta chave está em teste. Tente de novo em instantes.", 409);
    const provedor = PROVEDORES_IA.find((p) => p.id === (atual?.provedor ?? dados.provedor));
    if (!provedor) throw new ErroChave("Escolha o serviço da chave.");
    const endereco = provedor.id === "compativel" ? enderecoCompativel(atual?.endereco ?? dados.endereco, administra) : null;
    const valor = atual && dados.valor === undefined ? this.repo.valorInterno(atual.id) : texto(dados.valor ?? "", "chave", 8192);
    if (!valor && !endereco) throw new ErroChave("Cole a chave de API.");
    const nome = texto(dados.nome ?? atual?.nome ?? provedor.nome, "nome") || provedor.nome;
    if (valor && (nome.includes(valor) || endereco?.includes(valor))) throw new ErroChave("Use a chave apenas no campo da chave.");
    const c: ChaveIa = atual ?? {
      id: `ia_${randomBytes(10).toString("hex")}`, provedor: provedor.id, nome, endereco, fim: "",
      criadaEm: agoraIso(), usadaEm: null, modelos: [], modeloPadrao: null, estado: "nao_testada", aviso: null,
    };
    c.nome = nome;
    c.fim = valor.length > 4 ? `…${valor.slice(-4)}` : valor ? "…" : "";
    if (id) this.ocupadas.add(id);
    try {
      if (!atual || retestar || dados.valor !== undefined) {
        const teste = await this.testar({ provedor: c.provedor, chave: valor, endereco, buscar: endereco ? buscarCompativel : undefined }).catch(() => null);
        c.estado = teste?.estado ?? "nao_testada";
        c.aviso = teste ? (teste.aviso ? ocultarChave(teste.aviso, valor) : null) : "Não consegui testar a chave. Tente de novo.";
        if (c.estado === "recusada" && !retestar) throw new ErroChave(c.aviso || "O serviço recusou a chave. Confira e tente de novo.");
        if (teste && (teste.estado === "ok" || !retestar)) {
          c.modelos = teste.modelos.filter((m) => !valor || (!m.id.includes(valor) && !m.nome.includes(valor)));
          if (!c.modelos.some((m) => m.id === c.modeloPadrao)) {
            c.modeloPadrao = c.modelos.find((m) => m.id === teste.sugerido)?.id ?? c.modelos[0]?.id ?? null;
          }
        }
      }
      if (dados.modeloPadrao !== undefined) {
        const modelo = dados.modeloPadrao === null ? null : texto(dados.modeloPadrao, "modelo", 512);
        if (modelo && ((valor && modelo.includes(valor)) || (c.modelos.length && !c.modelos.some((m) => m.id === modelo)))) {
          throw new ErroChave("Escolha um dos modelos desta chave.");
        }
        c.modeloPadrao = modelo || c.modelos[0]?.id || null;
      }
      return this.repo.salvar(c, valor, !atual);
    } finally {
      if (id) this.ocupadas.delete(id);
    }
  }
}
