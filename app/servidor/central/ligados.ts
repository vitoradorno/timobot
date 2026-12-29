import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Espaco, Papel } from "../../compartilhado/contas.ts";
import { type ConfigServidor, configDoEspaco } from "../config.ts";
import { lerJson } from "../dados/banco.ts";
import { contarEsperando, contarNaoLidas } from "../dados/leitura.ts";
import { abrirEspaco, type EspacoLigado } from "../espaco.ts";
import { type Contas, resumir } from "./contas.ts";
import { ErroDaCentral } from "./comum.ts";
import type { Espacos, RegistroEspaco } from "./espacos.ts";
import type { Passes } from "./passe.ts";

export interface OpcoesLigados {
  bancoAvisos?: DatabaseSync;
  detectarMotores?: boolean;
  /** só para testes: endereços internos (host:porta) que o computador do bot pode abrir */
  computadorLiberados?: string[];
}

type Contagens = Pick<Espaco, "naoLidas" | "esperando">;

/** Junta as mudanças de contagem de uma rajada de mensagens num aviso só. */
const JUNTA_AVISOS_MS = 400;

/** Os espaços que estão funcionando neste processo. Um espaço liga quando alguém o usa ou quando tem rotina, e fica. */
export class EspacosLigados {
  private readonly ligados = new Map<string, EspacoLigado>();
  private readonly abrindo = new Map<string, Promise<EspacoLigado>>();
  /** contagens de quem está desligado: não mudam até ligar */
  private readonly paradas = new Map<string, Map<string, Contagens>>();
  private readonly avisos = new Map<string, NodeJS.Timeout>();
  private encerrado = false;

  constructor(
    private readonly config: ConfigServidor,
    private readonly obterPorta: () => number,
    private readonly espacos: Espacos,
    private readonly contas: Contas,
    private readonly passes: Passes,
    private readonly opcoes: OpcoesLigados,
  ) {}

  pasta(espaco: RegistroEspaco): string {
    return path.join(this.config.pastaDados, espaco.pasta);
  }

  agora(id: string): EspacoLigado | null {
    return this.ligados.get(id) ?? null;
  }

  abrir(id: string): Promise<EspacoLigado> {
    const pronto = this.ligados.get(id);
    if (pronto) return Promise.resolve(pronto);
    let abrindo = this.abrindo.get(id);
    if (!abrindo) {
      abrindo = this.ligar(id).finally(() => this.abrindo.delete(id));
      this.abrindo.set(id, abrindo);
    }
    return abrindo;
  }

  /** Na partida: rotina não espera alguém abrir o app. */
  async ligarOsQueTrabalham(): Promise<void> {
    for (const espaco of this.espacos.listar()) {
      if (!this.espiar(espaco, temTrabalho, false)) continue;
      // Um espaço com defeito não impede os outros de ligar.
      await this.abrir(espaco.id).catch((erro: unknown) => console.error(`Não consegui ligar o espaço ${espaco.id}:`, erro));
    }
  }

  async fechar(id: string): Promise<void> {
    await this.abrindo.get(id)?.catch(() => null);
    const espaco = this.ligados.get(id);
    this.ligados.delete(id);
    clearTimeout(this.avisos.get(id));
    this.avisos.delete(id);
    await espaco?.fechar();
  }

  async fecharTodos(): Promise<void> {
    this.encerrado = true;
    await Promise.allSettled(this.abrindo.values());
    await Promise.all([...this.ligados.keys()].map((id) => this.fechar(id)));
  }

  /** O espaço como a pessoa o vê. */
  verComo(espaco: RegistroEspaco, papel: Papel, contaId: string): Espaco {
    const { id, nome, tipo, cor, criadoEm } = espaco;
    return { id, nome, tipo, cor, papel, pessoas: this.espacos.idsDosMembros(id).length, ...this.contagens(espaco, contaId), criadoEm };
  }

  espacosDe(contaId: string): Espaco[] {
    return this.espacos.daConta(contaId).map((e) => this.verComo(e, e.papel, contaId));
  }

  /** Nome, foto, papel ou gente nova: todo mundo com o espaço aberto fica sabendo. */
  avisarPessoas(espacoId: string): void {
    this.ligados.get(espacoId)?.barramento.emitir({ tipo: "pessoas", pessoas: this.espacos.membros(espacoId).map(resumir) });
  }

  /** A lista de espaços de cada pessoa, em qualquer janela dela, esteja em que espaço estiver. */
  avisarEspacos(contaIds: string[]): void {
    for (const contaId of new Set(contaIds)) {
      const onde = [...this.ligados.values()].filter((e) => e.barramento.presentes().has(contaId));
      if (onde.length === 0) continue;
      const espacos = this.espacosDe(contaId);
      for (const espaco of onde) espaco.barramento.emitirPara(contaId, { tipo: "espacos", espacos });
    }
  }

  private async ligar(id: string): Promise<EspacoLigado> {
    const registro = this.espacos.buscar(id);
    if (!registro || this.encerrado) throw new ErroDaCentral(404, "Espaço não encontrado.");
    const donos = this.espacos.membros(id).filter((m) => m.papel === "dono");
    const pessoal = registro.tipo === "pessoal";
    const espaco = await abrirEspaco({
      bancoAvisos: this.opcoes.bancoAvisos,
      id,
      tipo: registro.tipo,
      config: configDoEspaco(this.config, {
        base: `/e/${id}`,
        pastaDados: this.pasta(registro),
        contaDaMaquina: pessoal && donos.some((d) => this.contas.buscar(d.id)?.administraInstalacao),
        passe: (itemId) => this.passes.criar(id, itemId),
      }),
      nomeDaPessoa: pessoal ? donos[0]?.nome : undefined,
      obterPorta: this.obterPorta,
      membros: () => this.espacos.idsDosMembros(id),
      pessoas: () => this.espacos.membros(id).map(resumir),
      pessoa: (contaId) => this.contas.resumo(contaId),
      verComo: (contaId) => {
        const atual = this.espacos.buscar(id);
        const papel = this.espacos.papelDe(id, contaId);
        return atual && papel && this.verComo(atual, papel, contaId);
      },
      preferencias: this.contas,
      aoMudarContagens: () => this.agendarAviso(id),
      detectarMotores: this.opcoes.detectarMotores,
      computadorLiberados: this.opcoes.computadorLiberados,
    });
    this.ligados.set(id, espaco);
    this.paradas.delete(id);
    espaco.comecar();
    return espaco;
  }

  private agendarAviso(id: string): void {
    if (this.avisos.has(id) || !this.ligados.has(id)) return;
    const aviso = setTimeout(() => {
      this.avisos.delete(id);
      this.avisarEspacos(this.espacos.idsDosMembros(id));
    }, JUNTA_AVISOS_MS);
    aviso.unref();
    this.avisos.set(id, aviso);
  }

  private contagens(espaco: RegistroEspaco, contaId: string): Contagens {
    const contar = (db: DatabaseSync): Contagens => ({ naoLidas: contarNaoLidas(db, contaId), esperando: contarEsperando(db) });
    const ligado = this.ligados.get(espaco.id);
    if (ligado) return contar(ligado.db);
    const guardadas = this.paradas.get(espaco.id) ?? new Map<string, Contagens>();
    this.paradas.set(espaco.id, guardadas);
    const antes = guardadas.get(contaId);
    if (antes) return antes;
    const novas = this.espiar(espaco, contar, { naoLidas: 0, esperando: 0 });
    guardadas.set(contaId, novas);
    return novas;
  }

  /** Lê o banco de um espaço desligado sem ligá-lo. Banco que ainda não existe ou é de outra versão responde o padrão. */
  private espiar<T>(espaco: RegistroEspaco, ler: (db: DatabaseSync) => T, padrao: T): T {
    const caminho = path.join(this.pasta(espaco), "timobot.db");
    if (!fs.existsSync(caminho)) return padrao;
    let db: DatabaseSync | null = null;
    try {
      db = new DatabaseSync(caminho, { readOnly: true });
      return ler(db);
    } catch {
      return padrao;
    } finally {
      db?.close();
    }
  }
}

/** O espaço tem algo que acontece sem ninguém olhando: rotina ligada, canal ligado ou bot que puxa assunto. */
function temTrabalho(db: DatabaseSync): boolean {
  const existe = (sql: string) => db.prepare(sql).get() !== undefined;
  if (existe("SELECT 1 FROM rotinas WHERE ativa = 1 LIMIT 1")) return true;
  const linha = db.prepare("SELECT dados FROM preferencias WHERE id = 1").get() as { dados: string } | undefined;
  if (lerJson<{ iniciativaMinutos?: number }>(linha?.dados, {}).iniciativaMinutos) return true;
  return existe("SELECT 1 FROM canais WHERE ativo = 1 LIMIT 1");
}
