import { execFileSync, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { chmod, cp, mkdir, mkdtemp, realpath, rm, statfs } from "node:fs/promises";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir, userInfo } from "node:os";
import type { PedidoDeCaixa } from "./tipos.ts";

const pasta = join(import.meta.dirname, "imagem");
const dono = process.getuid?.() || 1000;
/** Muda quando a montagem daqui de baixo muda e o conteúdo da pasta não. */
const RECEITA = "2";
const DIAS_DO_NAVEGADOR = 14;
const daImagem = (arquivo: string) => arquivo.endsWith("Dockerfile") || arquivo.endsWith(".py");

function resumo(arquivos: string[]) {
  const hash = createHash("sha256").update(RECEITA).update(String(dono));
  for (const arquivo of arquivos) hash.update(arquivo).update(readFileSync(join(pasta, arquivo)));
  return hash.digest("hex").slice(0, 16);
}

export const versao = () => resumo(readdirSync(pasta).filter(daImagem).sort());

export function progresso(linha: string) {
  const etapas = [
    ["ETAPA_MESA", 0.05, "Área de trabalho"],
    ["ETAPA_FERRAMENTAS", 0.35, "Ferramentas"],
    ["ETAPA_FONTES", 0.66, "Fontes"],
    ["ETAPA_TEMA", 0.7, "Aparência"],
    ["ETAPA_CHROME", 0.78, "Navegador"],
    ["ETAPA_PROVA", 0.92, "Conferindo a tela"],
  ] as const;
  const etapa = etapas.find(([chave]) => linha.includes(chave));
  return etapa && { andamento: etapa[1], passo: etapa[2] };
}

function iniciar(comando: string, args: string[]) {
  if (comando === "sg docker -c" || comando === "sg docker") {
    const linha = args.map((arg) => "'" + arg.replaceAll("'", "'\\''") + "'").join(" ");
    return spawn("sg", ["docker", "-c", "exec docker " + linha]);
  }
  const [nome, ...antes] = comando.split(/\s+/);
  return spawn(nome, [...antes, ...args], { windowsHide: true });
}

async function chamar(comando: string, args: string[], informar?: (texto: string) => void) {
  const proc = iniciar(comando, args);
  proc.stdin.end();
  let texto = "";
  for (const fluxo of [proc.stdout, proc.stderr]) {
    fluxo.setEncoding("utf8").on("data", (parte: string) => {
      texto = (texto + parte).slice(-32768);
      informar?.(parte);
    });
  }
  return new Promise<string>((resolve, reject) => {
    const tempo = setTimeout(() => proc.kill(), informar ? 3600000 : 15000);
    proc.once("error", reject);
    proc.once("close", (codigo) => {
      clearTimeout(tempo);
      if (codigo === 0) resolve(texto.trim());
      else reject(new Error("O Docker não concluiu a operação. Confira o acesso e o espaço em disco."));
    });
  });
}

/** Fora do grupo, o `sg` pede uma senha no terminal e fica esperando. */
function estaNoGrupoDocker(): boolean {
  try {
    return execFileSync("id", ["-nG", userInfo().username], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split(" ").includes("docker");
  } catch {
    return false;
  }
}

const versaoDoDocker = async (c: string) =>
  c.startsWith("sg ") && !estaNoGrupoDocker() ? "" : chamar(c, ["version", "--format", "{{.Server.Version}}"]);

export async function descobrirDocker(configurado = process.env.TIMOBOT_DOCKER, testar = versaoDoDocker) {
  for (const comando of new Set([configurado?.trim(), "docker", "sg docker -c", "sudo -n docker"])) {
    if (!comando) continue;
    try {
      if (await testar(comando)) return comando;
    } catch { /* O próximo pode ter acesso ao serviço. */ }
  }
  return null;
}

export class Docker {
  private comando = "";
  readonly codigo: string;
  readonly versao = versao();
  readonly imagem: string;
  readonly rotulo: string;
  readonly base: string;
  /** a imagem nova fica com este nome até provar que a tela abre */
  readonly prova: string;

  constructor(instalacao: string) {
    this.codigo = /^[a-z0-9_-]{1,32}$/.test(instalacao) ? instalacao :
      createHash("sha256").update(instalacao).digest("hex").slice(0, 16);
    this.base = `timobot-computador:${this.codigo}-base-${resumo(["Dockerfile"])}`;
    this.rotulo = "timobot.instalacao=" + this.codigo;
    this.imagem = `timobot-computador:${this.codigo}-${this.versao}`;
    this.prova = `timobot-computador:${this.codigo}-prova-${this.versao}`;
  }

  async verificar() {
    this.comando = await descobrirDocker() ?? "";
    if (!this.comando) return "sem_docker";
    const imagens = await this.listarImagens();
    return imagens.includes(this.imagem) ? "pronta" : "falta_preparar";
  }

  private async listarImagens() {
    const texto = await chamar(this.comando, ["image", "ls", "--filter", "reference=timobot-computador:*",
      "--filter", "label=" + this.rotulo, "--format", "{{.Repository}}:{{.Tag}}"]);
    return texto.split("\n").filter((nome) => nome.startsWith("timobot-computador:" + this.codigo + "-"));
  }

  /** A imagem desta instalação já existiu em outra versão: quem atualizou o Timobot não precisa pedir para preparar. */
  async temVersaoAnterior() {
    return (await this.listarImagens()).some((nome) => nome !== this.imagem && nome !== this.base && nome !== this.prova);
  }

  /** O Chrome sai com correção de segurança quase toda semana, e quem fica para trás é barrado por alguns sites. */
  async navegadorVencido() {
    const data = await chamar(this.comando, ["image", "inspect", "--format", '{{index .Config.Labels "timobot.navegador"}}', this.imagem]);
    return !(Date.now() - Date.parse(data) < DIAS_DO_NAVEGADOR * 86_400_000);
  }

  /** Quem já usa o Chrome não passa para o Chromium só porque o endereço do Chrome falhou nesta hora. */
  private async temChrome() {
    if (!(await this.listarImagens()).includes(this.imagem)) return false;
    return chamar(this.comando, ["run", "--rm", "--network", "none", "--entrypoint", "test", this.imagem, "-e", "/usr/bin/google-chrome"])
      .then(() => true, () => false);
  }

  /** Monta a imagem, prova que a tela abre e só então a põe no lugar da que está em uso. Serve também para renovar o Chrome. */
  async preparar(informar: (linha: string) => void, provar?: (imagem: string) => Promise<void>) {
    const espaco = await statfs(tmpdir());
    if (espaco.bavail * espaco.bsize < 6 * 1024 ** 3) throw new Error("Libere 6 GB no disco e tente de novo.");
    const dir = await mkdtemp(join(tmpdir(), "timobot-imagem-"));
    try {
      await mkdir(join(dir, "fontes"));
      const levar = async (de: string, para: string) => {
        await cp(de, join(dir, para));
        // O Docker copia a permissão do arquivo daqui. Instalado com umask 077, ninguém lá dentro conseguiria ler.
        await chmod(join(dir, para), 0o644);
      };
      for (const arquivo of readdirSync(pasta).filter(daImagem)) await levar(join(pasta, arquivo), arquivo);
      for (const nome of ["geist", "geist-mono"]) {
        const fonte = join(import.meta.dirname, "../../../node_modules/@fontsource-variable", nome);
        await levar(join(fonte, "files", nome + "-latin-wght-normal.woff2"), "fontes/" + nome + "-latin-wght-normal.woff2");
        await levar(join(fonte, "LICENSE"), "fontes/" + nome + ".LICENSE");
      }
      await chmod(join(dir, "fontes"), 0o755);
      let resto = "";
      const montar = (nome: string, receita: string, opcoes: string[]) => chamar(this.comando, ["build", "--force-rm",
        ...opcoes, "--label", this.rotulo, "-t", nome, "-f", join(dir, receita), dir], (parte) => {
        const linhas = (resto + parte).split(/[\r\n]/);
        resto = linhas.pop() ?? "";
        linhas.forEach(informar);
      });
      // O construtor clássico pode descartar todas as camadas intermediárias ao remover uma versão.
      if (!(await this.listarImagens()).includes(this.base)) {
        await montar(this.base, "Dockerfile", ["--build-arg", "DONO=" + dono]);
      }
      const hoje = new Date().toISOString().slice(0, 10);
      await montar(this.prova, "Navegador.Dockerfile", ["--build-arg", "BASE=" + this.base, "--build-arg", "NAVEGADOR_DE=" + hoje,
        "--build-arg", "ACEITAR_CHROMIUM=" + (await this.temChrome() ? 0 : 1), "--label", "timobot.navegador=" + hoje]);
      if (!(await this.listarImagens()).includes(this.prova)) throw new Error("A imagem não ficou pronta. Tente preparar de novo.");
      informar("ETAPA_PROVA");
      await provar?.(this.prova);
      await chamar(this.comando, ["tag", this.prova, this.imagem]);
    } finally {
      await chamar(this.comando, ["image", "rm", this.prova]).catch(() => {});
      await rm(dir, { recursive: true, force: true });
    }
  }

  /** Apaga o que sobrou de outras versões desta instalação. O que ainda está em uso o Docker não deixa apagar. */
  async limpar() {
    const sobras = (await this.listarImagens()).filter((nome) => ![this.imagem, this.base, this.prova].includes(nome));
    const soltas = await chamar(this.comando, ["image", "ls", "-q", "--filter", "dangling=true", "--filter", "label=" + this.rotulo]);
    for (const imagem of [...sobras, ...new Set(soltas.split("\n").filter(Boolean))]) {
      await chamar(this.comando, ["image", "rm", imagem]).catch(() => {});
    }
  }

  nome(espaco: string, bot: string) {
    const chave = createHash("sha256").update(JSON.stringify([espaco, bot])).digest("hex").slice(0, 24);
    return `timobot-${this.codigo}-${chave}`;
  }

  private async pertence(nome: string) {
    const volumes = await chamar(this.comando, ["volume", "ls", "--filter", "name=^" + nome + "$",
      "--filter", "label=" + this.rotulo, "--format", "{{.Name}}"]);
    return volumes.split("\n").includes(nome);
  }

  async esquecer(espaco: string, bot: string) {
    const nome = this.nome(espaco, bot);
    if (!this.comando) await this.verificar();
    if (!this.comando) throw new Error("Ligue o Docker para apagar os dados do computador.");
    if (await this.pertence(nome)) await chamar(this.comando, ["volume", "rm", nome]);
  }

  /** Quem reabre o app logo depois de fechar ainda encontra o contêiner antigo, e o nome é o mesmo. */
  private async tirarSobra(nome: string) {
    const filtros = ["ps", "-aq", "--filter", "name=^/" + nome + "$", "--filter", "label=" + this.rotulo];
    if (!await chamar(this.comando, filtros)) return;
    // Com --rm o próprio Docker pode estar apagando: o que vale é o nome ficar livre.
    await chamar(this.comando, ["rm", "-f", nome]).catch(() => {});
    for (let i = 0; i < 100 && await chamar(this.comando, filtros); i += 1) {
      await new Promise((pronto) => setTimeout(pronto, 100));
    }
  }

  async iniciar(p: PedidoDeCaixa) {
    const nome = this.nome(p.espacoId, p.botId);
    const trabalho = await realpath(p.pastaTrabalho);
    if (trabalho.includes(",")) throw new Error("Use uma pasta sem vírgula no caminho.");
    await chamar(this.comando, ["volume", "create", "--label", this.rotulo, nome]);
    if (!await this.pertence(nome) || !(await this.listarImagens()).includes(this.imagem)) {
      throw new Error("O computador pertence a outra instalação. Confira o Docker.");
    }
    await this.tirarSobra(nome);
    return this.ligar(nome, this.imagem, p.fuso, ["type=bind,src=" + trabalho + ",dst=/trabalho", "type=volume,src=" + nome + ",dst=/home"]);
  }

  /** Uma caixa descartável para provar a imagem. As duas pastas são volumes sem nome, que somem junto com ela. */
  iniciarProva(imagem: string, fuso: string) {
    const nome = this.nome("prova", randomUUID());
    return { proc: this.ligar(nome, imagem, fuso, ["type=volume,dst=/trabalho", "type=volume,dst=/home"]), apagar: () => this.tirarSobra(nome) };
  }

  private ligar(nome: string, imagem: string, fuso: string, pastas: string[]) {
    return iniciar(this.comando, ["run", "--rm", "-i", "--init", "--name", nome, "--label", this.rotulo,
      // O que passa por aqui é a tela e o teclado: o Docker guardaria tudo num registro que só cresce.
      "--log-driver", "none",
      "--network", "none", "--read-only", "--security-opt", "no-new-privileges", "--cap-drop", "ALL",
      "--cap-add", "SETUID", "--cap-add", "SETGID", "--cap-add", "KILL", "--cap-add", "CHOWN",
      "--memory", "2560m", "--memory-swap", "2560m", "--pids-limit", "512", "--cpus", "2", "--cpu-shares", "256",
      "--tmpfs", "/tmp:rw,nosuid,nodev,size=768m,mode=1777", "--tmpfs", "/run:rw,nosuid,nodev,size=32m",
      "--shm-size", "256m", ...pastas.flatMap((p) => ["--mount", p]), "-e", "TZ=" + fuso, imagem]);
  }
}
