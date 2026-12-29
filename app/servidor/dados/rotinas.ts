import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Conferencia, ExecucaoDaRotina, Gatilho } from "../../compartilhado/rotina.ts";
import type { EstadoRodada, Rotina } from "../../compartilhado/tipos.ts";
import { agoraIso, lerJson } from "./banco.ts";

export interface LinhaRotina {
  id: string;
  bot_id: string;
  nome: string;
  instrucoes: string;
  cron: string;
  fuso: string;
  quando: string;
  ativa: number;
  proxima_em: string | null;
  ultima_em: string | null;
  ultimo_estado: string | null;
  gatilho: string;
  conferencia: string | null;
  conferencia_marca: string | null;
  codigo_chamada: string | null;
  uteis: number;
  nao_uteis: number;
  pausada_por: string | null;
  criada_por: string | null;
  escrita_por: string | null;
  criada_em: string;
}

interface LinhaExecucao {
  rodada_id: string | null;
  em: string;
  resultado: string;
  texto: string;
  mensagem_id: string | null;
}

/** Estado interno da rotina guardado em `conferencia_marca` (JSON), sem exigir migração extra. */
export interface EstadoInternoRotina {
  conferenciaHash?: string | null;
  conferenciaTexto?: string | null;
  conferenciaErrosSeguidos?: number;
  /** o que a conferência achou e o bot ainda não recebeu (IA no limite, rodada que falhou) */
  novidadePendente?: string | null;
  falhasSeguidas?: number;
  adiadaEm?: string | null;
  adiadaVoltaEm?: string | null;
  ultimaChamadaEm?: string | null;
}

export interface CriarRotinaRepo {
  botId: string;
  nome: string;
  instrucoes: string;
  cron: string;
  fuso: string;
  quando: string;
  ativa?: boolean;
  proximaEm?: string | null;
  gatilho?: Gatilho;
  conferencia?: Conferencia | null;
  pausadaPor?: string | null;
  criadaPor?: string | null;
}

export type AtualizarRotinaRepo = Partial<{
  nome: string;
  instrucoes: string;
  cron: string;
  fuso: string;
  quando: string;
  ativa: boolean;
  proximaEm: string | null;
  ultimaEm: string | null;
  ultimoEstado: EstadoRodada | null;
  gatilho: Gatilho;
  conferencia: Conferencia | null;
  pausadaPor: string | null;
  uteis: number;
  naoUteis: number;
  regenerarChamada: boolean;
  /** quem está mudando; só passa a responder pela rotina se mudar o que ela faz */
  escritaPor: string | null;
}>;

const LETRAS = "abcdefghijklmnopqrstuvwxyz";
const TAMANHO_CODIGO_CHAMADA = 32;
const LIMITE_HISTORICO_EXECUCOES = 100;

/** Gera um código secreto de 32 letras minúsculas com distribuição uniforme. */
export function gerarCodigoChamada(): string {
  const saida: string[] = [];
  // 26 * 9 = 234: rejeita bytes >= 234 para evitar viés de módulo.
  const limite = 234;
  while (saida.length < TAMANHO_CODIGO_CHAMADA) {
    const bytes = crypto.randomBytes(48);
    for (let i = 0; i < bytes.length && saida.length < TAMANHO_CODIGO_CHAMADA; i++) {
      if (bytes[i] < limite) saida.push(LETRAS[bytes[i] % 26]);
    }
  }
  return saida.join("");
}

export function hashCodigoChamada(codigo: string): string {
  return crypto.createHash("sha256").update(codigo, "utf8").digest("hex");
}

export function formatoCodigoChamadaValido(codigo: string): boolean {
  return /^[a-z]{32}$/.test(codigo);
}

function compararSeguro(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export interface MarcaEmailRotina {
  uidValidity: string;
  ultimoUid: number;
  /** conta e pasta de onde saiu o número: em outra caixa ele não quer dizer nada */
  caixa?: string;
}

export class RepoRotinas {
  constructor(
    private readonly db: DatabaseSync,
    /** começo do endereço que outros sistemas chamam: "https://bots.acme.com/e/e_abc" */
    private readonly enderecoPublico: () => string = () => "",
  ) {}

  banco(): DatabaseSync {
    return this.db;
  }

  montarEnderecoChamada(codigo: string): string {
    const base = this.enderecoPublico().replace(/\/+$/, "");
    return `${base}/gatilhos/${codigo}`;
  }

  listar(botId?: string): Rotina[] {
    const linhas = (
      botId
        ? this.db.prepare("SELECT * FROM rotinas WHERE bot_id = ? ORDER BY criada_em ASC").all(botId)
        : this.db.prepare("SELECT * FROM rotinas ORDER BY criada_em ASC").all()
    ) as unknown as LinhaRotina[];
    return linhas.map((l) => this.mapear(l));
  }

  buscar(id: string): Rotina | null {
    const l = this.db.prepare("SELECT * FROM rotinas WHERE id = ?").get(id) as unknown as LinhaRotina | undefined;
    return l ? this.mapear(l) : null;
  }

  /** Conta de quem escreveu por último o que a rotina faz; null quando não dá para saber. */
  escritaPor(id: string): string | null {
    const l = this.db.prepare("SELECT escrita_por FROM rotinas WHERE id = ?").get(id) as { escrita_por: string | null } | undefined;
    return l?.escrita_por ?? null;
  }

  /** Procura a rotina pelo código secreto de 32 letras, comparando só o hash em tempo constante. */
  buscarPorCodigoChamada(codigo: string): Rotina | null {
    if (!formatoCodigoChamadaValido(codigo)) return null;
    const hash = hashCodigoChamada(codigo);
    const l = this.db.prepare("SELECT * FROM rotinas WHERE codigo_chamada = ?").get(hash) as unknown as
      | LinhaRotina
      | undefined;
    if (!l || !l.codigo_chamada) return null;
    if (!compararSeguro(l.codigo_chamada, hash)) return null;
    return this.mapear(l);
  }

  listarPorGatilho(tipo: Gatilho["tipo"]): Rotina[] {
    return this.listar().filter((r) => r.gatilho.tipo === tipo);
  }

  listarDependentesDeRotina(rotinaOrigemId: string): Rotina[] {
    return this.listar().filter(
      (r) => r.ativa && r.gatilho.tipo === "rotina" && r.gatilho.rotinaId === rotinaOrigemId,
    );
  }

  criar(dados: CriarRotinaRepo): Rotina {
    const id = `rt_${crypto.randomBytes(6).toString("hex")}`;
    const criadaEm = agoraIso();
    const gatilho: Gatilho = dados.gatilho ?? { tipo: "horario" };
    const conferencia = dados.conferencia ?? null;

    let codigoEmClaro: string | null = null;
    let hashChamada: string | null = null;
    if (gatilho.tipo === "chamada") {
      codigoEmClaro = gerarCodigoChamada();
      hashChamada = hashCodigoChamada(codigoEmClaro);
    }

    this.db
      .prepare(
        `INSERT INTO rotinas (
          id, bot_id, nome, instrucoes, cron, fuso, quando, ativa, proxima_em,
          ultima_em, ultimo_estado, gatilho, conferencia, conferencia_marca,
          codigo_chamada, uteis, nao_uteis, pausada_por, criada_por, escrita_por, criada_em
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, NULL, ?, 0, 0, ?, ?, ?, ?)`,
      )
      .run(
        id,
        dados.botId,
        dados.nome.trim() || "Rotina",
        dados.instrucoes,
        dados.cron,
        dados.fuso,
        dados.quando,
        dados.ativa === false ? 0 : 1,
        dados.proximaEm ?? null,
        JSON.stringify(gatilho),
        conferencia ? JSON.stringify(conferencia) : null,
        hashChamada,
        dados.pausadaPor ?? null,
        dados.criadaPor ?? null,
        dados.criadaPor ?? null,
        criadaEm,
      );

    const criada = this.buscar(id)!;
    // O código em claro só é mostrado uma vez, no retorno da criação.
    return codigoEmClaro ? { ...criada, enderecoChamada: this.montarEnderecoChamada(codigoEmClaro) } : criada;
  }

  atualizar(id: string, parcial: AtualizarRotinaRepo): Rotina | null {
    const linhaAtual = this.db.prepare("SELECT * FROM rotinas WHERE id = ?").get(id) as unknown as
      | LinhaRotina
      | undefined;
    if (!linhaAtual) return null;
    const atual = this.mapear(linhaAtual);

    const gatilhoFinal: Gatilho = parcial.gatilho ?? atual.gatilho;
    const conferenciaFinal: Conferencia | null =
      parcial.conferencia !== undefined ? parcial.conferencia : atual.conferencia;

    let codigoEmClaro: string | null = null;
    let hashChamada: string | null = linhaAtual.codigo_chamada;

    if (gatilhoFinal.tipo === "chamada") {
      if (!hashChamada || parcial.regenerarChamada) {
        codigoEmClaro = gerarCodigoChamada();
        hashChamada = hashCodigoChamada(codigoEmClaro);
      }
    } else {
      hashChamada = null;
    }

    const ativaFinal = parcial.ativa ?? atual.ativa;
    let pausadaPorFinal = parcial.pausadaPor !== undefined ? parcial.pausadaPor : atual.pausadaPor;
    let estadoInterno = lerJson<EstadoInternoRotina>(linhaAtual.conferencia_marca, {});
    let mudouEstadoInterno = false;

    // Religa a rotina: limpa motivo de pausa automática e zera contagem de falhas seguidas.
    if (parcial.ativa === true && parcial.pausadaPor === undefined) {
      pausadaPorFinal = null;
      if (estadoInterno.falhasSeguidas) {
        estadoInterno = { ...estadoInterno, falhasSeguidas: 0 };
        mudouEstadoInterno = true;
      }
    }

    // Se a conferência mudou, reinicia a marca anterior para não comparar saídas de fontes distintas.
    if (
      parcial.conferencia !== undefined &&
      JSON.stringify(parcial.conferencia) !== JSON.stringify(atual.conferencia)
    ) {
      estadoInterno = {
        ...estadoInterno,
        conferenciaHash: null,
        conferenciaTexto: null,
        novidadePendente: null,
        conferenciaErrosSeguidos: 0,
      };
      mudouEstadoInterno = true;
    }

    const mudouOQueFaz =
      parcial.escritaPor !== undefined &&
      ((parcial.nome !== undefined && parcial.nome.trim() !== atual.nome) ||
        (parcial.instrucoes !== undefined && parcial.instrucoes !== atual.instrucoes) ||
        JSON.stringify(gatilhoFinal) !== JSON.stringify(atual.gatilho) ||
        JSON.stringify(conferenciaFinal) !== JSON.stringify(atual.conferencia));

    this.db
      .prepare(
        `UPDATE rotinas SET
          nome = ?, instrucoes = ?, cron = ?, fuso = ?, quando = ?,
          ativa = ?, proxima_em = ?, ultima_em = ?, ultimo_estado = ?,
          gatilho = ?, conferencia = ?, conferencia_marca = ?, codigo_chamada = ?,
          uteis = ?, nao_uteis = ?, pausada_por = ?, escrita_por = ?
         WHERE id = ?`,
      )
      .run(
        parcial.nome !== undefined ? parcial.nome.trim() || atual.nome : atual.nome,
        parcial.instrucoes ?? atual.instrucoes,
        parcial.cron ?? atual.cron,
        parcial.fuso ?? atual.fuso,
        parcial.quando ?? atual.quando,
        ativaFinal ? 1 : 0,
        parcial.proximaEm !== undefined ? parcial.proximaEm : atual.proximaEm,
        parcial.ultimaEm !== undefined ? parcial.ultimaEm : atual.ultimaEm,
        parcial.ultimoEstado !== undefined ? parcial.ultimoEstado : atual.ultimoEstado,
        JSON.stringify(gatilhoFinal),
        conferenciaFinal ? JSON.stringify(conferenciaFinal) : null,
        mudouEstadoInterno ? JSON.stringify(estadoInterno) : linhaAtual.conferencia_marca,
        hashChamada,
        parcial.uteis ?? atual.uteis,
        parcial.naoUteis ?? atual.naoUteis,
        pausadaPorFinal,
        mudouOQueFaz ? (parcial.escritaPor ?? null) : linhaAtual.escrita_por,
        id,
      );

    const salva = this.buscar(id)!;
    return codigoEmClaro ? { ...salva, enderecoChamada: this.montarEnderecoChamada(codigoEmClaro) } : salva;
  }

  remover(id: string): Rotina | null {
    const atual = this.buscar(id);
    if (!atual) return null;
    this.db.prepare("DELETE FROM rotinas WHERE id = ?").run(id);
    return atual;
  }

  buscarTexto(q: string, limite = 20): Rotina[] {
    const t = `%${q}%`;
    const linhas = this.db
      .prepare(
        "SELECT * FROM rotinas WHERE nome LIKE ? OR instrucoes LIKE ? OR quando LIKE ? ORDER BY criada_em DESC LIMIT ?",
      )
      .all(t, t, t, limite) as unknown as LinhaRotina[];
    return linhas.map((l) => this.mapear(l));
  }

  obterEstadoInterno(id: string): EstadoInternoRotina {
    const l = this.db.prepare("SELECT conferencia_marca FROM rotinas WHERE id = ?").get(id) as
      | { conferencia_marca: string | null }
      | undefined;
    return lerJson<EstadoInternoRotina>(l?.conferencia_marca, {});
  }

  salvarEstadoInterno(id: string, estado: EstadoInternoRotina): void {
    this.db.prepare("UPDATE rotinas SET conferencia_marca = ? WHERE id = ?").run(JSON.stringify(estado), id);
  }

  obterMarcaEmail(id: string): MarcaEmailRotina | null {
    const l = this.db.prepare("SELECT email_marca FROM rotinas WHERE id = ?").get(id) as
      | { email_marca: string | null }
      | undefined;
    if (!l?.email_marca) return null;
    const parsed = lerJson<Partial<MarcaEmailRotina> | null>(l.email_marca, null);
    if (!parsed || typeof parsed.uidValidity !== "string" || typeof parsed.ultimoUid !== "number") return null;
    return {
      uidValidity: parsed.uidValidity,
      ultimoUid: parsed.ultimoUid,
      ...(typeof parsed.caixa === "string" ? { caixa: parsed.caixa } : {}),
    };
  }

  salvarMarcaEmail(id: string, marca: MarcaEmailRotina | null): void {
    this.db
      .prepare("UPDATE rotinas SET email_marca = ? WHERE id = ?")
      .run(marca ? JSON.stringify(marca) : null, id);
  }

  registrarExecucao(rotinaId: string, execucao: ExecucaoDaRotina): ExecucaoDaRotina {
    this.db
      .prepare(
        `INSERT INTO execucoes_rotina (rotina_id, rodada_id, em, resultado, texto, mensagem_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        rotinaId,
        execucao.rodadaId,
        execucao.em,
        execucao.resultado,
        execucao.texto,
        execucao.mensagemId,
      );

    // Mantém apenas as últimas 100 execuções por rotina.
    this.db
      .prepare(
        `DELETE FROM execucoes_rotina
         WHERE rotina_id = ?
           AND id NOT IN (
             SELECT id FROM execucoes_rotina
             WHERE rotina_id = ?
             ORDER BY em DESC, id DESC
             LIMIT ?
           )`,
      )
      .run(rotinaId, rotinaId, LIMITE_HISTORICO_EXECUCOES);

    return execucao;
  }

  listarExecucoes(rotinaId: string, limite = LIMITE_HISTORICO_EXECUCOES): ExecucaoDaRotina[] {
    const lim = Math.max(1, Math.min(LIMITE_HISTORICO_EXECUCOES, Math.floor(limite)));
    const linhas = this.db
      .prepare(
        `SELECT rodada_id, em, resultado, texto, mensagem_id
         FROM execucoes_rotina
         WHERE rotina_id = ?
         ORDER BY em DESC, id DESC
         LIMIT ?`,
      )
      .all(rotinaId, lim) as unknown as LinhaExecucao[];
    return linhas.map((l) => ({
      rodadaId: l.rodada_id,
      em: l.em,
      resultado: l.resultado as ExecucaoDaRotina["resultado"],
      texto: l.texto,
      mensagemId: l.mensagem_id,
    }));
  }

  private mapear(l: LinhaRotina): Rotina {
    return {
      id: l.id,
      botId: l.bot_id,
      nome: l.nome,
      instrucoes: l.instrucoes,
      cron: l.cron,
      fuso: l.fuso,
      quando: l.quando,
      ativa: l.ativa === 1,
      proximaEm: l.proxima_em,
      ultimaEm: l.ultima_em,
      ultimoEstado: (l.ultimo_estado as EstadoRodada | null) ?? null,
      gatilho: lerJson<Gatilho>(l.gatilho, { tipo: "horario" }),
      conferencia: lerJson<Conferencia | null>(l.conferencia, null),
      // O código secreto só é devolvido uma vez na criação ou regeneração; no banco fica apenas o hash.
      enderecoChamada: null,
      uteis: l.uteis,
      naoUteis: l.nao_uteis,
      pausadaPor: l.pausada_por,
      criadaEm: l.criada_em,
    };
  }
}
