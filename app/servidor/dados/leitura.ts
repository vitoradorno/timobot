import { AsyncLocalStorage } from "node:async_hooks";
import type { DatabaseSync } from "node:sqlite";
import type { Bot, Conversa, EventoServidor, Grupo, MotorId, Preferencias } from "../../compartilhado/tipos.ts";
import { preferenciasPadrao, RepoBots } from "./bots.ts";
import { RepoMensagens } from "./mensagens.ts";

/**
 * No espaço do time todos veem as mesmas conversas, mas cada um tem as próprias não lidas, o próprio rascunho e a
 * própria aparência. Quem está pedindo fica guardado em volta do pedido, e os repositórios abaixo respondem por ela.
 */
const pedidoEmCurso = new AsyncLocalStorage<string | null>();

/** Conta de quem fez o pedido que está sendo atendido; null em rotina, partida do servidor e teste sem login. */
export function quemPede(): string | null {
  return pedidoEmCurso.getStore() ?? null;
}

export function atendendo<T>(contaId: string | null, fazer: () => T): T {
  return pedidoEmCurso.run(contaId, fazer);
}

export class Leitura {
  /** avisa que alguma contagem mudou, para o seletor de espaços */
  aoMudar: (() => void) | null = null;

  constructor(
    private readonly db: DatabaseSync,
    private readonly membros: () => string[],
  ) {}

  /** Sem linha própria vale a coluna da conversa: é o que veio da 0.2, quando só existia uma pessoa. */
  naoLidas(contaId: string, conversaId: string): number {
    return this.linha(contaId, conversaId)?.nao_lidas ?? this.daConversa(conversaId).nao_lidas;
  }

  rascunho(contaId: string, conversaId: string): string {
    return this.linha(contaId, conversaId)?.rascunho ?? this.daConversa(conversaId).rascunho;
  }

  marcarLida(contaId: string, conversaId: string): void {
    this.gravar(contaId, conversaId, { naoLidas: 0 });
  }

  marcarNaoLida(contaId: string, conversaId: string): void {
    this.gravar(contaId, conversaId, { naoLidas: Math.max(1, this.naoLidas(contaId, conversaId)) });
  }

  guardarRascunho(contaId: string, conversaId: string, rascunho: string): void {
    this.gravar(contaId, conversaId, { rascunho });
  }

  /** Chegou novidade: conta para todo mundo do espaço. Devolve false quando o espaço não tem ninguém. */
  somar(conversaId: string): boolean {
    const membros = this.membros();
    for (const contaId of membros) {
      this.gravar(contaId, conversaId, { naoLidas: this.naoLidas(contaId, conversaId) + 1 });
    }
    return membros.length > 0;
  }

  total(contaId: string): number {
    return contarNaoLidas(this.db, contaId);
  }

  esquecerPessoa(contaId: string): void {
    this.db.prepare("DELETE FROM leitura WHERE pessoa_id = ?").run(contaId);
  }

  personalizar<T extends Bot | Grupo | Conversa>(conversa: T, contaId: string): T {
    const extras = "principal" in conversa ? Number(this.db.prepare(`SELECT SUM(COALESCE(l.nao_lidas,c.nao_lidas)) AS n
      FROM conversas c LEFT JOIN leitura l ON l.conversa_id=c.id AND l.pessoa_id=? WHERE c.bot_id=?`)
      .get(contaId, conversa.id)?.n ?? 0) : 0;
    const naoLidas = this.naoLidas(contaId, conversa.id);
    return {
      ...conversa,
      ...("principal" in conversa ? { naoLidasPrincipal: naoLidas } : {}),
      naoLidas: naoLidas + extras,
      rascunho: this.rascunho(contaId, conversa.id),
    };
  }

  private linha(contaId: string, conversaId: string) {
    return this.db
      .prepare("SELECT nao_lidas, rascunho FROM leitura WHERE pessoa_id = ? AND conversa_id = ?")
      .get(contaId, conversaId) as { nao_lidas: number; rascunho: string } | undefined;
  }

  private daConversa(conversaId: string): { nao_lidas: number; rascunho: string } {
    const tabela = conversaId.startsWith("g_") ? "grupos" : conversaId.startsWith("c_") ? "conversas" : "bots";
    const linha = this.db.prepare(`SELECT nao_lidas, rascunho FROM ${tabela} WHERE id = ?`).get(conversaId) as
      | { nao_lidas: number; rascunho: string }
      | undefined;
    return linha ?? { nao_lidas: 0, rascunho: "" };
  }

  private gravar(contaId: string, conversaId: string, muda: { naoLidas?: number; rascunho?: string }): void {
    const antes = this.naoLidas(contaId, conversaId);
    const naoLidas = muda.naoLidas ?? antes;
    this.db
      .prepare(
        `INSERT INTO leitura (pessoa_id, conversa_id, nao_lidas, rascunho) VALUES (?, ?, ?, ?)
         ON CONFLICT (pessoa_id, conversa_id) DO UPDATE SET nao_lidas = excluded.nao_lidas, rascunho = excluded.rascunho`,
      )
      .run(contaId, conversaId, naoLidas, muda.rascunho ?? this.rascunho(contaId, conversaId));
    if (naoLidas !== antes) this.aoMudar?.();
  }
}

/** Fora da classe porque a central também conta em espaço que está desligado. */
export function contarNaoLidas(db: DatabaseSync, contaId: string): number {
  // Um espaço ainda fechado pode não ter passado pela migração 6.
  const extras = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='conversas'").get()
    ? " UNION ALL SELECT id, nao_lidas FROM conversas" : "";
  const { total } = db
    .prepare(
      `SELECT COALESCE(SUM(COALESCE(l.nao_lidas, c.nao_lidas)), 0) AS total
         FROM (SELECT id, nao_lidas FROM bots UNION ALL SELECT id, nao_lidas FROM grupos${extras}) c
         LEFT JOIN leitura l ON l.conversa_id = c.id AND l.pessoa_id = ?`,
    )
    .get(contaId) as { total: number };
  return total;
}

export function contarEsperando(db: DatabaseSync): number {
  const { total } = db
    .prepare(
      `SELECT COUNT(*) AS total FROM mensagens
        WHERE (tipo = 'aprovacao' AND json_extract(aprovacao, '$.decisao') = 'pendente')
           OR (tipo = 'cartao' AND json_extract(cartao, '$.tipo') = 'ajuda' AND json_extract(cartao, '$.estado') = 'esperando')`,
    )
    .get() as { total: number };
  return total;
}

/** Aparência e jeito de usar: vão com a pessoa de um espaço para o outro. O resto das preferências é do espaço. */
export const PREFERENCIAS_DA_PESSOA = [
  "tema", "destaque", "idioma", "notificacoes", "sons", "enviarComEnter", "corretor", "lateral", "boasVindasFeitas",
] as const satisfies ReadonlyArray<keyof Preferencias>;

export type PreferenciasDaPessoa = Partial<Pick<Preferencias, (typeof PREFERENCIAS_DA_PESSOA)[number]>>;

export interface GuardaPreferencias {
  ler(contaId: string): PreferenciasDaPessoa;
  guardar(contaId: string, preferencias: PreferenciasDaPessoa): void;
}

/** Fica só com o que é da pessoa e tem o tipo certo. */
export function separarDaPessoa(parcial: Partial<Preferencias>): PreferenciasDaPessoa {
  const padrao = preferenciasPadrao();
  return Object.fromEntries(
    PREFERENCIAS_DA_PESSOA.filter((c) => parcial[c] !== undefined && typeof parcial[c] === typeof padrao[c]).map((c) => [c, parcial[c]]),
  ) as PreferenciasDaPessoa;
}

export class RepoBotsDoEspaco extends RepoBots {
  constructor(
    db: DatabaseSync,
    private readonly leitura: Leitura,
    private readonly pessoais: GuardaPreferencias,
    /** no espaço pessoal a preferência fica também no espaço, porque rotina roda sem ninguém pedindo */
    private readonly pessoal: boolean,
  ) {
    super(db);
    this.conversas.personalizar = (conversa) => this.minha(conversa);
  }

  override buscar(id: string): Bot | null {
    return this.minha(super.buscar(id));
  }

  override listar(): Bot[] {
    return super.listar().map((b) => this.minha(b));
  }

  override buscarGrupo(id: string): Grupo | null {
    return this.minha(super.buscarGrupo(id));
  }

  override listarGrupos(): Grupo[] {
    return super.listarGrupos().map((g) => this.minha(g));
  }

  override atualizarNaoLidas(conversaId: string, valor: number): Bot | Grupo | Conversa | null {
    const contaId = quemPede();
    if (!contaId) return super.atualizarNaoLidas(conversaId, valor);
    if (!this.conversa(conversaId)) return null;
    if (valor > 0) this.leitura.marcarNaoLida(contaId, conversaId);
    else this.leitura.marcarLida(contaId, conversaId);
    return this.conversa(conversaId);
  }

  override incrementarNaoLidas(conversaId: string): Bot | Grupo | Conversa | null {
    if (!this.conversa(conversaId)) return null;
    return this.leitura.somar(conversaId) ? this.conversa(conversaId) : super.incrementarNaoLidas(conversaId);
  }

  override atualizarRascunho(conversaId: string, texto: string): Bot | Grupo | Conversa | null {
    const contaId = quemPede();
    if (!contaId) return super.atualizarRascunho(conversaId, texto);
    if (!this.conversa(conversaId)) return null;
    this.leitura.guardarRascunho(contaId, conversaId, texto);
    return this.conversa(conversaId);
  }

  override obterPreferencias(motorPadrao?: MotorId): Preferencias {
    const contaId = quemPede();
    const doEspaco = super.obterPreferencias(motorPadrao);
    return contaId ? { ...doEspaco, ...this.pessoais.ler(contaId) } : doEspaco;
  }

  override atualizarPreferencias(parcial: Partial<Preferencias>): Preferencias {
    const contaId = quemPede();
    if (!contaId) return super.atualizarPreferencias(parcial);
    this.pessoais.guardar(contaId, separarDaPessoa(parcial));
    const doEspaco = { ...parcial };
    if (!this.pessoal) for (const chave of PREFERENCIAS_DA_PESSOA) delete doEspaco[chave];
    // Sem ninguém no contexto: a versão de cima grava tudo que lê, e a aparência de um colega ficaria para o time.
    atendendo(null, () => super.atualizarPreferencias(doEspaco));
    return this.obterPreferencias();
  }

  personalizarEvento(evento: EventoServidor, contaId: string): EventoServidor {
    if (evento.tipo === "conversa") return { ...evento, conversa: this.leitura.personalizar(evento.conversa, contaId) };
    if (evento.tipo === "bot") return { ...evento, bot: this.leitura.personalizar(evento.bot, contaId) };
    if (evento.tipo === "grupo") return { ...evento, grupo: this.leitura.personalizar(evento.grupo, contaId) };
    if (evento.tipo === "preferencias") {
      return { ...evento, preferencias: { ...evento.preferencias, ...this.pessoais.ler(contaId) } };
    }
    return evento;
  }

  private conversa(id: string): Bot | Grupo | Conversa | null {
    if (id.startsWith("c_")) return this.conversas.buscar(id);
    return id.startsWith("g_") ? this.buscarGrupo(id) : this.buscar(id);
  }

  private minha<T extends Bot | Grupo | Conversa | null>(conversa: T): T {
    const contaId = quemPede();
    return conversa && contaId ? (this.leitura.personalizar(conversa, contaId) as T) : conversa;
  }
}

/** Assina com o nome de quem pediu toda mensagem que uma pessoa escreve. */
export class RepoMensagensDoEspaco extends RepoMensagens {
  override criar(dados: Parameters<RepoMensagens["criar"]>[0]): ReturnType<RepoMensagens["criar"]> {
    const pessoaId = dados.pessoaId ?? (dados.autor === "voce" && !dados.canal ? quemPede() : null);
    return super.criar({ ...dados, pessoaId });
  }
}
