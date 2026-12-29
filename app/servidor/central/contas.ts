import type { DatabaseSync } from "node:sqlite";
import { AREAS_DE_TRABALHO, type Comeco, type Conta, type EtapaComeco, type PessoaResumo } from "../../compartilhado/contas.ts";
import { lerJson } from "../dados/banco.ts";
import type { GuardaPreferencias, PreferenciasDaPessoa } from "../dados/leitura.ts";
import { ErroDaCentral, novoId } from "./comum.ts";

interface LinhaConta {
  id: string;
  nome: string;
  email: string;
  senha: string;
  cor: string;
  foto: string | null;
  administra: number;
  suspensa: number;
  comeco: string | null;
  preferencias: string;
  ultimo_espaco: string | null;
  criada_em: string;
  vista_em: string | null;
}

const ETAPAS: readonly EtapaComeco[] = ["ia", "bots", "computador", "convites", "pronto"];

export class Contas implements GuardaPreferencias {
  constructor(private readonly db: DatabaseSync) {}

  quantas(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM contas").get() as { n: number }).n;
  }

  criar(dados: { nome: string; email: string; senha: string; cor: string; administra: boolean; comeco: Comeco }): Conta {
    if (this.porEmail(dados.email)) throw new ErroDaCentral(409, "Já existe uma conta com este e-mail.");
    const id = novoId("c");
    const agora = new Date().toISOString();
    this.db
      .prepare(
        "INSERT INTO contas (id, nome, email, senha, cor, administra, comeco, criada_em, vista_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, dados.nome, dados.email, dados.senha, dados.cor, dados.administra ? 1 : 0, JSON.stringify(dados.comeco), agora, agora);
    return this.buscar(id)!;
  }

  buscar(id: string): Conta | null {
    const linha = this.linha(id);
    return linha ? mapear(linha) : null;
  }

  exigir(id: string): Conta {
    const conta = this.buscar(id);
    if (!conta) throw new ErroDaCentral(404, "Esta conta não existe mais.");
    return conta;
  }

  porEmail(email: string): Conta | null {
    const linha = this.db.prepare("SELECT * FROM contas WHERE email = ?").get(email) as unknown as LinhaConta | undefined;
    return linha ? mapear(linha) : null;
  }

  listar(): Conta[] {
    return (this.db.prepare("SELECT * FROM contas ORDER BY criada_em ASC, rowid ASC").all() as unknown as LinhaConta[]).map(mapear);
  }

  resumo(id: string): PessoaResumo | null {
    const conta = this.buscar(id);
    return conta && resumir(conta);
  }

  senhaDe(id: string): string | null {
    return this.linha(id)?.senha ?? null;
  }

  trocarSenha(id: string, senha: string): void {
    this.db.prepare("UPDATE contas SET senha = ? WHERE id = ?").run(senha, id);
  }

  atualizar(id: string, muda: { nome?: string; cor?: string; email?: string; foto?: string | null }): Conta {
    const atual = this.linha(id);
    if (!atual) throw new ErroDaCentral(404, "Esta conta não existe mais.");
    if (muda.email && muda.email !== atual.email && this.porEmail(muda.email)) {
      throw new ErroDaCentral(409, "Já existe uma conta com este e-mail.");
    }
    this.db
      .prepare("UPDATE contas SET nome = ?, cor = ?, email = ?, foto = ? WHERE id = ?")
      .run(
        muda.nome ?? atual.nome, muda.cor ?? atual.cor, muda.email ?? atual.email,
        muda.foto === undefined ? atual.foto : muda.foto, id,
      );
    return this.buscar(id)!;
  }

  /** nome do arquivo da foto, na pasta de fotos */
  arquivoDaFoto(id: string): string | null {
    return this.linha(id)?.foto ?? null;
  }

  suspender(id: string, suspensa: boolean): Conta {
    const conta = this.exigir(id);
    if (suspensa && conta.administraInstalacao) {
      const outros = this.listar().filter((c) => c.administraInstalacao && !c.suspensa && c.id !== id);
      if (outros.length === 0) throw new ErroDaCentral(409, "Esta é a única conta que administra a instalação. Ela não pode ser suspensa.");
    }
    this.db.prepare("UPDATE contas SET suspensa = ? WHERE id = ?").run(suspensa ? 1 : 0, id);
    return this.buscar(id)!;
  }

  /** Anota que a pessoa apareceu, no máximo uma vez por minuto. */
  vista(id: string): void {
    const agora = Date.now();
    this.db
      .prepare("UPDATE contas SET vista_em = ? WHERE id = ? AND (vista_em IS NULL OR vista_em < ?)")
      .run(new Date(agora).toISOString(), id, new Date(agora - 60_000).toISOString());
  }

  comeco(id: string): Comeco | null {
    return lerJson<Comeco | null>(this.linha(id)?.comeco, null);
  }

  mudarComeco(id: string, muda: { etapa?: unknown; areas?: unknown }): Comeco {
    const atual = this.comeco(id) ?? { etapa: "ia", areas: [] };
    if (muda.etapa !== undefined && !ETAPAS.includes(muda.etapa as EtapaComeco)) {
      throw new ErroDaCentral(400, "Esta etapa das boas-vindas não existe.");
    }
    const conhecidas = new Set<string>(AREAS_DE_TRABALHO.map((a) => a.id));
    const proximo: Comeco = {
      etapa: (muda.etapa as EtapaComeco | undefined) ?? atual.etapa,
      areas: Array.isArray(muda.areas)
        ? [...new Set(muda.areas.filter((a): a is string => typeof a === "string" && conhecidas.has(a)))]
        : atual.areas,
    };
    this.db.prepare("UPDATE contas SET comeco = ? WHERE id = ?").run(JSON.stringify(proximo), id);
    return proximo;
  }

  ultimoEspaco(id: string): string | null {
    return this.linha(id)?.ultimo_espaco ?? null;
  }

  abriuEspaco(id: string, espacoId: string): void {
    this.db.prepare("UPDATE contas SET ultimo_espaco = ? WHERE id = ? AND ultimo_espaco IS NOT ?").run(espacoId, id, espacoId);
  }

  ler(contaId: string): PreferenciasDaPessoa {
    return lerJson<PreferenciasDaPessoa>(this.linha(contaId)?.preferencias, {});
  }

  guardar(contaId: string, preferencias: PreferenciasDaPessoa): void {
    this.db
      .prepare("UPDATE contas SET preferencias = ? WHERE id = ?")
      .run(JSON.stringify({ ...this.ler(contaId), ...preferencias }), contaId);
  }

  private linha(id: string): LinhaConta | undefined {
    return this.db.prepare("SELECT * FROM contas WHERE id = ?").get(id) as unknown as LinhaConta | undefined;
  }
}

function mapear(l: LinhaConta): Conta {
  return {
    id: l.id,
    nome: l.nome,
    email: l.email,
    cor: l.cor,
    // O nome do arquivo muda a cada troca: serve de versão para o navegador não mostrar a foto velha.
    foto: l.foto ? `/api/contas/${l.id}/foto?v=${l.foto.replace(/\W/g, "").slice(-12)}` : null,
    administraInstalacao: l.administra === 1,
    suspensa: l.suspensa === 1,
    criadaEm: l.criada_em,
    vistaEm: l.vista_em,
  };
}

export function resumir({ id, nome, cor, foto }: PessoaResumo): PessoaResumo {
  return { id, nome, cor, foto };
}
