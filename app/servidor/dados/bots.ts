import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  Bot,
  Esforco,
  EstadoBot,
  Grupo,
  MotorId,
  Conversa,
  Preferencias,
  Secao,
  Voz,
} from "../../compartilhado/tipos.ts";
import type { TipoComputador } from "../../compartilhado/computador.ts";
import { agoraIso, lerJson } from "./banco.ts";
import { EstadosVivos, type EstadoVivoBot } from "../cerebro/estado-vivo.ts";
import { RepoConversas } from "./conversas.ts";
export type { EstadoVivoBot } from "../cerebro/estado-vivo.ts";

export const VOZ_PADRAO: Voz = {
  nome: "Brisa",
  velocidade: 1,
  idioma: "pt-BR",
};

/** Servidor em nuvem costuma estar em UTC, que não é o fuso de ninguém: nesse caso vale o de São Paulo. */
function fusoInicial(): string {
  const daMaquina = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return !daMaquina || /^(Etc\/|UTC$|GMT)/i.test(daMaquina) ? "America/Sao_Paulo" : daMaquina;
}

function fusoExiste(fuso: string): boolean {
  try {
    new Intl.DateTimeFormat("pt-BR", { timeZone: fuso });
    return true;
  } catch {
    return false;
  }
}

export function preferenciasPadrao(motorPadrao: MotorId = "claude"): Preferencias {
  return {
    nome: "",
    tema: "sistema",
    destaque: "bot",
    fuso: fusoInicial(),
    idioma: "pt-BR",
    notificacoes: true,
    sons: true,
    enviarComEnter: true,
    corretor: true,
    lateral: "aberta",
    motorPadrao,
    // Conversa pede resposta rápida e gasta a cota da assinatura: começa no meio termo, dá para trocar por bot.
    modeloPadrao: motorPadrao === "claude" ? "sonnet" : null,
    esforcoPadrao: motorPadrao === "claude" ? "low" : null,
    autoRevisao: true,
    travaDeDados: true,
    segundaIa: "avisar",
    // Vem ligada. De 3 em 3 horas para não comer o limite do plano; em 0, desliga.
    iniciativaMinutos: 180,
    trocaAutomatica: true,
    reservas: [],
    boasVindasFeitas: false,
  };
}

interface LinhaBot {
  id: string;
  nome: string;
  forma: string;
  cor: string;
  principal: number;
  fixado: number;
  oculto: number;
  secao_id: string | null;
  ordem: number;
  resumo: string;
  instrucoes: string;
  regras: string;
  motor: string;
  modelo: string | null;
  esforco: string | null;
  voz: string;
  iniciativa: number;
  conectores: string;
  troca_ia: number;
  aprende: number;
  computador: string;
  nao_lidas: number;
  rascunho: string;
  modelo_origem: string | null;
  sugestoes: string;
  sessao_claude: string | null;
  sessao_codex: string | null;
  sessao_antigravity: string | null;
  criado_em: string;
}

interface LinhaGrupo {
  id: string;
  nome: string;
  membros: string;
  modo: string;
  lider_id: string | null;
  fixado: number;
  nao_lidas: number;
  rascunho: string;
  criado_em: string;
}

export class RepoBots {
  private readonly estados = new EstadosVivos();
  readonly conversas: RepoConversas;

  constructor(private readonly db: DatabaseSync) {
    this.conversas = new RepoConversas(db, this.estados);
  }

  botDaConversa(conversaId: string): Bot | null {
    if (!conversaId.startsWith("c_")) return this.buscar(conversaId);
    const dona = this.conversas.buscar(conversaId);
    return dona ? this.buscar(dona.botId) : null;
  }

  estadoVivo(botId: string, conversaId?: string): EstadoVivoBot {
    return this.estados.obter(botId, conversaId && this.estados.chave(botId, conversaId));
  }

  definirEstadoVivo(botId: string, estado: EstadoBot, atividade: string | null = null, conversaId?: string): Bot | null {
    const chave = this.estados.chave(botId, conversaId);
    this.estados.definir(botId, chave, { estado, atividade });
    if (chave.startsWith("c_")) this.conversas.avisar(chave);
    return this.buscar(botId);
  }

  limparEstadoVivo(botId: string): void {
    this.estados.esquecer(botId);
  }

  obterPreferencias(motorPadrao: MotorId = "claude"): Preferencias {
    const padrao = preferenciasPadrao(motorPadrao);
    const row = this.db.prepare("SELECT dados FROM preferencias WHERE id = 1").get() as
      | { dados: string }
      | undefined;
    if (!row) {
      this.db.prepare("INSERT INTO preferencias (id, dados) VALUES (1, ?)").run(JSON.stringify(padrao));
      return padrao;
    }
    return { ...padrao, ...lerJson<Partial<Preferencias>>(row.dados, {}) };
  }

  /** Guarda só o que existe em `Preferencias`, com o tipo certo. O resto do pedido é ignorado. */
  atualizarPreferencias(parcial: Partial<Preferencias>): Preferencias {
    const atual = this.obterPreferencias() as unknown as Record<string, unknown>;
    const pedido = parcial as Record<string, unknown>;
    const campos = Object.entries(preferenciasPadrao()).map(([chave, padrao]) => {
      const valor = pedido[chave];
      const serve =
        chave === "modeloPadrao" || chave === "esforcoPadrao"
          ? valor === null || typeof valor === "string"
          : chave === "reservas"
            ? Array.isArray(valor)
            : chave === "segundaIa"
              ? valor === "desligada" || valor === "avisar" || valor === "decidir"
            : typeof valor === typeof padrao && (chave !== "fuso" || fusoExiste(String(valor)));
      return [chave, serve ? valor : atual[chave]];
    });
    const proximo = Object.fromEntries(campos) as Preferencias;
    this.db
      .prepare(
        "INSERT INTO preferencias (id, dados) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET dados = excluded.dados",
      )
      .run(JSON.stringify(proximo));
    return proximo;
  }

  listar(): Bot[] {
    const linhas = this.db
      .prepare("SELECT * FROM bots ORDER BY principal DESC, ordem ASC, criado_em ASC")
      .all() as unknown as LinhaBot[];
    return linhas.map((l) => this.mapearBot(l));
  }

  buscar(id: string): Bot | null {
    const linha = this.db.prepare("SELECT * FROM bots WHERE id = ?").get(id) as unknown as LinhaBot | undefined;
    return linha ? this.mapearBot(linha) : null;
  }

  buscarPrincipal(): Bot | null {
    const linha = this.db
      .prepare("SELECT * FROM bots WHERE principal = 1 ORDER BY criado_em ASC LIMIT 1")
      .get() as unknown as LinhaBot | undefined;
    if (linha) return this.mapearBot(linha);
    const primeiro = this.db.prepare("SELECT * FROM bots ORDER BY ordem ASC, criado_em ASC LIMIT 1").get() as
      | LinhaBot
      | undefined;
    return primeiro ? this.mapearBot(primeiro) : null;
  }

  sugestoesDoBot(id: string): string[] {
    const row = this.db.prepare("SELECT sugestoes FROM bots WHERE id = ?").get(id) as
      | { sugestoes: string }
      | undefined;
    return row ? lerJson<string[]>(row.sugestoes, []) : [];
  }

  sessaoDoBot(id: string, motor: MotorId): string | null {
    const col = this.colunaSessao(motor);
    if (!col) return null;
    const row = this.db.prepare(`SELECT ${col} AS s FROM bots WHERE id = ?`).get(id) as
      | { s: string | null }
      | undefined;
    return row?.s ?? null;
  }

  salvarSessao(id: string, motor: MotorId, sessao: string | null): void {
    const col = this.colunaSessao(motor);
    if (!col) return;
    this.db.prepare(`UPDATE bots SET ${col} = ? WHERE id = ?`).run(sessao, id);
  }

  criar(dados: {
    id?: string;
    nome: string;
    forma?: string;
    cor?: string;
    principal?: boolean;
    fixado?: boolean;
    oculto?: boolean;
    secaoId?: string | null;
    ordem?: number;
    resumo?: string;
    instrucoes?: string;
    regras?: string[];
    motor?: MotorId;
    modelo?: string | null;
    esforco?: Esforco | null;
    voz?: Partial<Voz>;
    iniciativa?: boolean;
    conectores?: string[];
    trocaIa?: boolean;
    aprende?: boolean;
    computador?: TipoComputador;
    modeloOrigem?: string | null;
    sugestoes?: string[];
  }): Bot {
    const id = dados.id ?? `b_${crypto.randomBytes(6).toString("hex")}`;
    const prefs = this.obterPreferencias();
    const maxOrdem = (
      this.db.prepare("SELECT COALESCE(MAX(ordem), -1) AS m FROM bots").get() as { m: number }
    ).m;
    const existeAlgum = (this.db.prepare("SELECT COUNT(*) AS c FROM bots").get() as { c: number }).c > 0;
    const principal = dados.principal ?? !existeAlgum;
    const voz: Voz = { ...VOZ_PADRAO, ...(dados.voz ?? {}) };
    const criadoEm = agoraIso();

    if (principal) {
      this.db.prepare("UPDATE bots SET principal = 0 WHERE principal = 1").run();
    }

    this.db
      .prepare(
        `INSERT INTO bots (
          id, nome, forma, cor, principal, fixado, oculto, secao_id, ordem,
          resumo, instrucoes, regras, motor, modelo, esforco, voz,
          iniciativa, conectores, troca_ia, aprende, computador, nao_lidas, rascunho, modelo_origem, sugestoes, criado_em
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?, ?)`,
      )
      .run(
        id,
        dados.nome.trim() || "Novo bot",
        dados.forma ?? "bolinha",
        dados.cor ?? "preto",
        principal ? 1 : 0,
        dados.fixado ? 1 : 0,
        dados.oculto ? 1 : 0,
        dados.secaoId ?? null,
        dados.ordem ?? maxOrdem + 1,
        dados.resumo ?? "",
        dados.instrucoes ?? "",
        JSON.stringify(dados.regras ?? []),
        dados.motor ?? prefs.motorPadrao,
        dados.modelo ?? (dados.motor && dados.motor !== prefs.motorPadrao ? null : prefs.modeloPadrao),
        dados.esforco ?? (dados.motor && dados.motor !== prefs.motorPadrao ? null : prefs.esforcoPadrao),
        JSON.stringify(voz),
        dados.iniciativa ? 1 : 0,
        JSON.stringify(dados.conectores ?? []),
        dados.trocaIa === false ? 0 : 1,
        dados.aprende === false ? 0 : 1,
        dados.computador ?? "completo",
        dados.modeloOrigem ?? null,
        JSON.stringify(dados.sugestoes ?? []),
        criadoEm,
      );

    return this.buscar(id)!;
  }

  atualizar(
    id: string,
    parcial: Partial<{
      nome: string;
      forma: string;
      cor: string;
      fixado: boolean;
      oculto: boolean;
      secaoId: string | null;
      ordem: number;
      resumo: string;
      instrucoes: string;
      regras: string[];
      motor: MotorId;
      modelo: string | null;
      esforco: Esforco | null;
      voz: Partial<Voz>;
      iniciativa: boolean;
      conectores: string[];
      trocaIa: boolean;
      aprende: boolean;
      computador: TipoComputador;
      sugestoes: string[];
    }>,
  ): Bot | null {
    const atual = this.buscar(id);
    if (!atual) return null;

    const campos: string[] = [];
    const valores: Array<string | number | null> = [];
    const add = (col: string, val: string | number | null) => {
      campos.push(`${col} = ?`);
      valores.push(val);
    };

    if (parcial.nome !== undefined) add("nome", parcial.nome.trim() || atual.nome);
    if (parcial.forma !== undefined) add("forma", parcial.forma);
    if (parcial.cor !== undefined) add("cor", parcial.cor);
    if (parcial.fixado !== undefined) add("fixado", parcial.fixado ? 1 : 0);
    if (parcial.oculto !== undefined) add("oculto", parcial.oculto ? 1 : 0);
    if (parcial.secaoId !== undefined) add("secao_id", parcial.secaoId);
    if (parcial.ordem !== undefined) add("ordem", parcial.ordem);
    if (parcial.resumo !== undefined) add("resumo", parcial.resumo);
    if (parcial.instrucoes !== undefined) add("instrucoes", parcial.instrucoes);
    if (parcial.regras !== undefined) add("regras", JSON.stringify(parcial.regras));
    if (parcial.motor !== undefined) add("motor", parcial.motor);
    if (parcial.motor && parcial.motor !== atual.motor) {
      if (parcial.modelo === undefined) add("modelo", null);
      if (parcial.esforco === undefined) add("esforco", null);
    }
    if (parcial.modelo !== undefined) add("modelo", parcial.modelo);
    if (parcial.esforco !== undefined) add("esforco", parcial.esforco);
    if (parcial.voz !== undefined) add("voz", JSON.stringify({ ...atual.voz, ...parcial.voz }));
    if (parcial.iniciativa !== undefined) add("iniciativa", parcial.iniciativa ? 1 : 0);
    if (parcial.conectores !== undefined) add("conectores", JSON.stringify(parcial.conectores));
    if (parcial.trocaIa !== undefined) add("troca_ia", parcial.trocaIa ? 1 : 0);
    if (parcial.aprende !== undefined) add("aprende", parcial.aprende ? 1 : 0);
    if (parcial.computador !== undefined) add("computador", parcial.computador);
    if (parcial.sugestoes !== undefined) add("sugestoes", JSON.stringify(parcial.sugestoes));

    if (campos.length > 0) {
      valores.push(id);
      this.db.prepare(`UPDATE bots SET ${campos.join(", ")} WHERE id = ?`).run(...valores);
    }

    return this.buscar(id);
  }

  definirPrincipal(id: string): { anterior: Bot | null; novo: Bot } | null {
    const alvo = this.buscar(id);
    if (!alvo) return null;
    const anterior = this.buscarPrincipal();
    this.db.prepare("UPDATE bots SET principal = 0").run();
    this.db.prepare("UPDATE bots SET principal = 1 WHERE id = ?").run(id);
    return {
      anterior: anterior && anterior.id !== id ? this.buscar(anterior.id) : null,
      novo: this.buscar(id)!,
    };
  }

  reordenar(itens: Array<{ id: string; ordem: number; secaoId?: string | null }>): Bot[] {
    const atualizados: Bot[] = [];
    for (const item of itens) {
      if (item.secaoId !== undefined) {
        this.db
          .prepare("UPDATE bots SET ordem = ?, secao_id = ? WHERE id = ?")
          .run(item.ordem, item.secaoId, item.id);
      } else {
        this.db.prepare("UPDATE bots SET ordem = ? WHERE id = ?").run(item.ordem, item.id);
      }
      const b = this.buscar(item.id);
      if (b) atualizados.push(b);
    }
    return atualizados;
  }

  remover(id: string): { removido: boolean; novoPrincipal: Bot | null } {
    const alvo = this.buscar(id);
    if (!alvo) return { removido: false, novoPrincipal: null };
    this.conversas.limparBot(id);
    this.db.prepare("DELETE FROM bots WHERE id = ?").run(id);
    this.estados.esquecer(id);

    // Retira o bot de eventuais grupos em que era membro.
    const grupos = this.listarGrupos();
    for (const g of grupos) {
      if (g.membros.includes(id)) {
        const restantes = g.membros.filter((m) => m !== id);
        this.db.prepare("UPDATE grupos SET membros = ? WHERE id = ?").run(JSON.stringify(restantes), g.id);
      }
    }

    let novoPrincipal: Bot | null = null;
    if (alvo.principal) {
      const outro = this.buscarPrincipal();
      if (outro) {
        this.db.prepare("UPDATE bots SET principal = 1 WHERE id = ?").run(outro.id);
        novoPrincipal = this.buscar(outro.id);
      }
    }
    return { removido: true, novoPrincipal };
  }

  atualizarNaoLidas(id: string, valor: number) {
    return this.mudarLeitura(id, "nao_lidas = ?", Math.max(0, Math.floor(valor)));
  }

  incrementarNaoLidas(id: string) {
    return this.mudarLeitura(id, "nao_lidas = nao_lidas + ?", 1);
  }

  atualizarRascunho(id: string, texto: string) {
    return this.mudarLeitura(id, "rascunho = ?", texto);
  }

  private mudarLeitura(id: string, campo: string, valor: number | string): Bot | Grupo | Conversa | null {
    const tabela = id.startsWith("g_") ? "grupos" : id.startsWith("c_") ? "conversas" : "bots";
    this.db.prepare(`UPDATE ${tabela} SET ${campo} WHERE id = ?`).run(valor, id);
    if (tabela === "grupos") return this.buscarGrupo(id);
    return tabela === "conversas" ? this.conversas.buscar(id) : this.buscar(id);
  }

  // --- Grupos ---

  listarGrupos(): Grupo[] {
    const linhas = this.db.prepare("SELECT * FROM grupos ORDER BY criado_em ASC").all() as unknown as LinhaGrupo[];
    return linhas.map((l) => this.mapearGrupo(l));
  }

  buscarGrupo(id: string): Grupo | null {
    const linha = this.db.prepare("SELECT * FROM grupos WHERE id = ?").get(id) as unknown as LinhaGrupo | undefined;
    return linha ? this.mapearGrupo(linha) : null;
  }

  criarGrupo(dados: {
    nome: string;
    membros: string[];
    fixado?: boolean;
    modo?: Grupo["modo"];
    liderId?: string | null;
  }): Grupo {
    const id = `g_${crypto.randomBytes(6).toString("hex")}`;
    const criadoEm = agoraIso();
    this.db
      .prepare(
        `INSERT INTO grupos (id, nome, membros, fixado, modo, lider_id, nao_lidas, rascunho, criado_em)
         VALUES (?, ?, ?, ?, ?, ?, 0, '', ?)`,
      )
      .run(
        id,
        dados.nome.trim() || "Grupo",
        JSON.stringify(dados.membros),
        dados.fixado ? 1 : 0,
        dados.modo ?? "todos",
        dados.liderId ?? null,
        criadoEm,
      );
    return this.buscarGrupo(id)!;
  }

  atualizarGrupo(
    id: string,
    parcial: Partial<{ nome: string; membros: string[]; fixado: boolean; modo: Grupo["modo"]; liderId: string | null }>,
  ): Grupo | null {
    const atual = this.buscarGrupo(id);
    if (!atual) return null;
    const nome = parcial.nome !== undefined ? parcial.nome.trim() || atual.nome : atual.nome;
    const membros = parcial.membros !== undefined ? parcial.membros : atual.membros;
    const fixado = parcial.fixado !== undefined ? parcial.fixado : atual.fixado;
    const modo = parcial.modo ?? atual.modo;
    const pedido = parcial.liderId !== undefined ? parcial.liderId : atual.liderId;
    // Quem saiu do grupo não coordena mais.
    const liderId = pedido && membros.includes(pedido) ? pedido : null;
    this.db
      .prepare("UPDATE grupos SET nome = ?, membros = ?, fixado = ?, modo = ?, lider_id = ? WHERE id = ?")
      .run(nome, JSON.stringify(membros), fixado ? 1 : 0, modo, liderId, id);
    return this.buscarGrupo(id);
  }

  removerGrupo(id: string): boolean {
    const res = this.db.prepare("DELETE FROM grupos WHERE id = ?").run(id);
    if (res.changes > 0) {
      this.db.prepare("DELETE FROM mensagens WHERE conversa_id = ?").run(id);
      return true;
    }
    return false;
  }

  // --- Seções ---

  listarSecoes(): Secao[] {
    return this.db
      .prepare("SELECT id, nome, ordem FROM secoes ORDER BY ordem ASC, nome ASC")
      .all() as unknown as Secao[];
  }

  criarSecao(nome: string, ordem?: number): Secao {
    const id = `s_${crypto.randomBytes(5).toString("hex")}`;
    const maxOrdem = (
      this.db.prepare("SELECT COALESCE(MAX(ordem), -1) AS m FROM secoes").get() as { m: number }
    ).m;
    const ord = ordem ?? maxOrdem + 1;
    this.db.prepare("INSERT INTO secoes (id, nome, ordem) VALUES (?, ?, ?)").run(id, nome.trim() || "Seção", ord);
    return { id, nome: nome.trim() || "Seção", ordem: ord };
  }

  atualizarSecao(id: string, parcial: Partial<{ nome: string; ordem: number }>): Secao | null {
    const atual = this.db.prepare("SELECT id, nome, ordem FROM secoes WHERE id = ?").get(id) as
      | Secao
      | undefined;
    if (!atual) return null;
    const nome = parcial.nome !== undefined ? parcial.nome.trim() || atual.nome : atual.nome;
    const ordem = parcial.ordem !== undefined ? parcial.ordem : atual.ordem;
    this.db.prepare("UPDATE secoes SET nome = ?, ordem = ? WHERE id = ?").run(nome, ordem, id);
    return { id, nome, ordem };
  }

  removerSecao(id: string): boolean {
    const res = this.db.prepare("DELETE FROM secoes WHERE id = ?").run(id);
    return res.changes > 0;
  }

  private mapearBot(l: LinhaBot): Bot {
    const vivo = this.estadoVivo(l.id);
    return {
      id: l.id,
      nome: l.nome,
      forma: l.forma,
      cor: l.cor,
      principal: l.principal === 1,
      fixado: l.fixado === 1,
      oculto: l.oculto === 1,
      secaoId: l.secao_id,
      ordem: l.ordem,
      resumo: l.resumo,
      instrucoes: l.instrucoes,
      regras: lerJson<string[]>(l.regras, []),
      motor: l.motor as MotorId,
      modelo: l.modelo,
      esforco: (l.esforco as Esforco | null) ?? null,
      voz: { ...VOZ_PADRAO, ...lerJson<Partial<Voz>>(l.voz, {}) },
      iniciativa: l.iniciativa === 1,
      conectores: lerJson<string[]>(l.conectores, []),
      trocaIa: l.troca_ia === 1,
      aprende: l.aprende === 1,
      computador: l.computador as TipoComputador,
      estado: vivo.estado,
      atividade: vivo.atividade,
      estadoPrincipal: this.estados.obter(l.id, l.id).estado,
      atividadePrincipal: this.estados.obter(l.id, l.id).atividade,
      naoLidasPrincipal: l.nao_lidas,
      naoLidas: l.nao_lidas + Number(this.db.prepare("SELECT SUM(nao_lidas) AS n FROM conversas WHERE bot_id=?").get(l.id)?.n ?? 0),
      rascunho: l.rascunho,
      ultima: this.conversas.ultimaMensagem(l.id),
      modeloOrigem: l.modelo_origem,
      criadoEm: l.criado_em,
    };
  }

  private mapearGrupo(l: LinhaGrupo): Grupo {
    return {
      id: l.id,
      nome: l.nome,
      membros: lerJson<string[]>(l.membros, []),
      modo: l.modo as Grupo["modo"],
      liderId: l.lider_id,
      fixado: l.fixado === 1,
      naoLidas: l.nao_lidas,
      rascunho: l.rascunho,
      ultima: this.conversas.ultimaMensagem(l.id),
      criadoEm: l.criado_em,
    };
  }

  private colunaSessao(motor: MotorId): string | null {
    if (motor === "claude") return "sessao_claude";
    if (motor === "codex") return "sessao_codex";
    if (motor === "antigravity") return "sessao_antigravity";
    return null;
  }
}
