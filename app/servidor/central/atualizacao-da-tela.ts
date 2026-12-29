// "Saiu a versão X" e "Atualizar agora". Quem troca é o mesmo `timobot atualizar` do terminal (cópia, ensaio e volta
// sozinho), rodando fora do serviço para não morrer junto com o servidor que ele desliga.
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { EstadoDaVersao, ModoDeAtualizar } from "../../compartilhado/instalacao.ts";
import { gravarAndamento, lerAndamento, pastaDaAtualizacao, versaoAtual } from "./atualizacao.ts";
import { baixarPacote, compararVersoes, type Consulta, consultarUltima, type Publicada, repositorioDe, SemAcesso } from "./publicacao.ts";
import { lerConfiguracao, type Lugares } from "./servico.ts";

const UM_DIA = 24 * 3_600_000;
/** Passou disto sem notícia, o comando morreu no caminho. */
const ANDAMENTO_VENCE_MS = 45 * 60_000;

export class Recusa extends Error {}

interface Guardado {
  procurar: boolean;
  chave: string | null;
  conferidaEm: string | null;
  publicada: Publicada | null;
  erro: string | null;
  semAcesso: boolean;
}

export interface OpcoesDoAtualizador {
  pastaDados: string;
  porta: number;
  versao: string;
  /** o mesmo arquivo da chave do cofre */
  arquivoDaChave: string;
  pastaPrograma: string;
  env?: NodeJS.ProcessEnv;
  buscar?: typeof fetch;
  lancar?: (lugares: Lugares, pacote: string) => void;
  agora?: () => number;
}

/** A pasta do programa instalado (`~/.timobot-app`), quando é dela que este servidor está rodando. */
export function pastaDaInstalacao(pastaPrograma: string): string | null {
  const acima = path.dirname(pastaPrograma);
  const atual = versaoAtual(acima);
  try {
    return atual && atual.pasta === fs.realpathSync(pastaPrograma) ? acima : null;
  } catch {
    return null;
  }
}

export function modoDe(pastaPrograma: string, env: NodeJS.ProcessEnv): ModoDeAtualizar {
  if (env.TIMOBOT_APLICATIVO === "1") return "aplicativo";
  if (env.TIMOBOT_CONTEINER) return "docker";
  return pastaDaInstalacao(pastaPrograma) ? "clique" : "arquivo";
}

function lancarFora(lugares: Lugares, pacote: string, env: NodeJS.ProcessEnv): void {
  const args = ["--disable-warning=ExperimentalWarning", path.join(lugares.pastaApp, "atual/bin/timobot.mjs"), "atualizar", pacote];
  const levar: Record<string, string> = { TIMOBOT_APP: lugares.pastaApp };
  for (const nome of ["HOME", "PATH", "TIMOBOT_DADOS"]) if (env[nome]) levar[nome] = env[nome];
  // No systemd, desligar o serviço mata tudo que nasceu dele: o comando precisa de uma unidade própria.
  if (process.platform === "linux") {
    try {
      execFileSync("systemd-run", ["--user", "--collect", "--quiet", `--unit=${lugares.nomeDoServico}-atualizar`,
        ...Object.entries(levar).map(([k, v]) => `--setenv=${k}=${v}`), lugares.node, ...args], { stdio: "pipe", timeout: 30_000 });
      return;
    } catch (erro) {
      // Dentro de um serviço do systemd, um processo solto morreria no meio da troca. Melhor não começar.
      if (env.INVOCATION_ID) throw new Recusa(`Não consegui começar. No terminal desta máquina, rode: timobot atualizar ${pacote}`, { cause: erro });
    }
  }
  spawn(lugares.node, args, { detached: true, stdio: "ignore", env: { ...env, ...levar }, windowsHide: true }).unref();
}

export class Atualizador {
  private readonly env: NodeJS.ProcessEnv;
  private conferindo: Promise<void> | null = null;

  constructor(private readonly o: OpcoesDoAtualizador) {
    this.env = o.env ?? process.env;
  }

  private get arquivo(): string {
    return path.join(pastaDaAtualizacao(this.o.pastaDados), "ajustes.json");
  }

  private ler(): Guardado {
    const vazio: Guardado = { procurar: true, chave: null, conferidaEm: null, publicada: null, erro: null, semAcesso: false };
    try {
      return { ...vazio, ...(JSON.parse(fs.readFileSync(this.arquivo, "utf8")) as Partial<Guardado>) };
    } catch {
      return vazio;
    }
  }

  private guardar(mudanca: Partial<Guardado>): void {
    const tudo = { ...this.ler(), ...mudanca };
    fs.mkdirSync(path.dirname(this.arquivo), { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${this.arquivo}.novo`, JSON.stringify(tudo), { mode: 0o600 });
    fs.renameSync(`${this.arquivo}.novo`, this.arquivo);
  }

  private segredo(): Buffer {
    if (!fs.existsSync(this.o.arquivoDaChave)) throw new Recusa("A chave do cofre ainda não existe. Abra um espaço e tente de novo.");
    return Buffer.from(crypto.hkdfSync("sha256", fs.readFileSync(this.o.arquivoDaChave), Buffer.alloc(0), "timobot:atualizacao", 32));
  }

  private cifrar(valor: string): string {
    const vetor = crypto.randomBytes(12);
    const cifra = crypto.createCipheriv("aes-256-gcm", this.segredo(), vetor);
    const dados = Buffer.concat([cifra.update(valor, "utf8"), cifra.final()]);
    return Buffer.concat([vetor, cifra.getAuthTag(), dados]).toString("base64");
  }

  private decifrar(texto: string): string | null {
    try {
      const bruto = Buffer.from(texto, "base64");
      const cifra = crypto.createDecipheriv("aes-256-gcm", this.segredo(), bruto.subarray(0, 12));
      cifra.setAuthTag(bruto.subarray(12, 28));
      return Buffer.concat([cifra.update(bruto.subarray(28)), cifra.final()]).toString("utf8");
    } catch {
      return null;
    }
  }

  /** A da variável, a que a pessoa colou ou a do `gh` já entrado nesta máquina. */
  private chave(): string | null {
    const informada = this.env.TIMOBOT_CHAVE_DE_ATUALIZACAO?.trim();
    if (informada) return informada;
    const guardada = this.ler().chave;
    if (guardada) return this.decifrar(guardada);
    if (this.env.TIMOBOT_GITHUB_API) return null;
    try {
      return execFileSync("gh", ["auth", "token"], { stdio: ["ignore", "pipe", "ignore"], timeout: 5000, env: this.env, windowsHide: true }).toString().trim() || null;
    } catch {
      return null;
    }
  }

  private consulta(): Consulta | null {
    const repositorio = repositorioDe(this.o.pastaPrograma, this.env);
    return repositorio ? { repositorio, chave: this.chave(), api: this.env.TIMOBOT_GITHUB_API?.trim() || undefined, buscar: this.o.buscar } : null;
  }

  private agora = () => (this.o.agora ?? Date.now)();

  async conferir(): Promise<void> {
    const consulta = this.consulta();
    if (!consulta) return;
    this.conferindo ??= (async () => {
      const conferidaEm = new Date(this.agora()).toISOString();
      try {
        this.guardar({ publicada: await consultarUltima(consulta), conferidaEm, erro: null, semAcesso: false });
      } catch (erro) {
        this.guardar({ conferidaEm, erro: (erro as Error).message, semAcesso: erro instanceof SemAcesso });
      }
    })().finally(() => {
      this.conferindo = null;
    });
    await this.conferindo;
  }

  /** Confere sozinho no máximo uma vez por dia. O aplicativo montado com endereço de atualização cuida das próprias versões. */
  async estado(): Promise<EstadoDaVersao> {
    const modo = modoDe(this.o.pastaPrograma, this.env);
    const seAtualiza = modo === "aplicativo" && this.env.TIMOBOT_APLICATIVO_SE_ATUALIZA === "1";
    let g = this.ler();
    const vencida = !g.conferidaEm || this.agora() - Date.parse(g.conferidaEm) > UM_DIA;
    if (!seAtualiza && g.procurar && vencida) {
      await this.conferir();
      g = this.ler();
    }
    const repositorio = repositorioDe(this.o.pastaPrograma, this.env);
    const nova = !seAtualiza && g.publicada && compararVersoes(g.publicada.versao, this.o.versao) > 0 ? g.publicada : null;
    return {
      atual: this.o.versao,
      modo,
      procurar: g.procurar,
      falta: !repositorio ? "repositorio" : g.semAcesso ? "chave" : null,
      nova: nova && { versao: nova.versao, notas: nova.notas },
      seAtualiza,
      pagina: repositorio && `https://github.com/${repositorio}/releases/latest`,
      conferidaEm: g.conferidaEm,
      erro: g.erro,
      andamento: this.andamento(),
      chaveGuardada: Boolean(g.chave),
    };
  }

  private andamento(): EstadoDaVersao["andamento"] {
    const a = lerAndamento(this.o.pastaDados);
    if (!a) return null;
    const idade = this.agora() - Date.parse(a.quando);
    if (a.situacao === "andando" && idade > ANDAMENTO_VENCE_MS) {
      return { situacao: "falhou", texto: "A atualização parou no meio. Veja com: timobot estado", para: a.para };
    }
    // O fim de uma atualização antiga não é notícia.
    if (a.situacao !== "andando" && idade > UM_DIA) return null;
    return { situacao: a.situacao, texto: a.texto, para: a.para };
  }

  async ajustar({ procurar, chave }: { procurar?: boolean; chave?: string | null }): Promise<void> {
    if (procurar !== undefined) this.guardar({ procurar });
    if (chave === undefined) return;
    const limpa = chave?.trim() ?? "";
    if (limpa && !/^[\w-]{20,255}$/.test(limpa)) throw new Recusa("Isto não parece uma chave do GitHub. Cole a chave inteira.");
    this.guardar({ chave: limpa ? this.cifrar(limpa) : null, erro: null, semAcesso: false, conferidaEm: null });
    if (limpa) await this.conferir();
  }

  /** Baixa, confere e passa para o comando. Volta logo; o andamento conta o resto. */
  async atualizar(): Promise<{ fim: Promise<void> }> {
    if (modoDe(this.o.pastaPrograma, this.env) !== "clique") throw new Recusa("Esta instalação não se atualiza por este botão.");
    if (this.andamento()?.situacao === "andando") throw new Recusa("Já há uma atualização em andamento.");
    const consulta = this.consulta();
    if (!consulta) throw new Recusa("Não sei de onde baixar. Use: timobot atualizar <arquivo>");
    const pastaApp = pastaDaInstalacao(this.o.pastaPrograma)!;
    const config = lerConfiguracao(pastaApp);
    const lugares: Lugares = {
      pastaApp,
      pastaDados: this.o.pastaDados,
      porta: this.o.porta,
      node: process.execPath,
      nomeDoServico: this.env.TIMOBOT_NOME_DO_SERVICO?.trim() || config.TIMOBOT_NOME_DO_SERVICO || "timobot",
    };
    const para = this.ler().publicada?.versao ?? "";
    const anotar = (situacao: "andando" | "falhou", texto: string) => gravarAndamento(this.o.pastaDados, { situacao, texto, para });
    anotar("andando", "Baixando a versão nova");
    const fim = (async () => {
      try {
        const publicada = await consultarUltima(consulta);
        if (compararVersoes(publicada.versao, this.o.versao) <= 0) throw new Recusa("Você já está na versão mais nova.");
        const pacote = await baixarPacote(consulta, publicada, pastaDaAtualizacao(this.o.pastaDados));
        anotar("andando", "Começando a atualização");
        (this.o.lancar ?? ((l, p) => lancarFora(l, p, this.env)))(lugares, pacote);
      } catch (erro) {
        try {
          anotar("falhou", (erro as Error).message);
        } catch {
          console.error("Não consegui gravar a falha da atualização. Confira o espaço em disco.");
        }
      }
    })();
    return { fim };
  }
}
