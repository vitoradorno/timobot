// Pôr uma versão nova no lugar sem perder nada: instala ao lado, ensaia com uma cópia dos dados, troca o atalho e,
// se algo falhar, volta para a versão e os dados de antes.
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { abrirBanco } from "../dados/banco.ts";
import { lerCopia } from "./arquivo-de-copia.ts";
import { caminhoDaCopia, criarCopia, formatosDosDados, lerParaVoltar, marcarParaVoltar, pastaDasCopias, restaurarCopia } from "./copias.ts";
import { esperarSaude, lerConfiguracao, type Lugares, type Servico } from "./servico.ts";

export const ARQUIVO_DA_CONFERENCIA = "conferencia.sha256";
const VERSOES_GUARDADAS = 2;

export type Avisar = (frase: string) => void;

export interface Versao {
  pasta: string;
  versao: string;
}

function versaoDaPasta(pasta: string): Versao | null {
  try {
    const pacote = JSON.parse(fs.readFileSync(path.join(pasta, "package.json"), "utf8")) as { name?: string; version?: string };
    return pacote.name === "timobot" && pacote.version ? { pasta, versao: pacote.version } : null;
  } catch {
    return null;
  }
}

/** Para onde o atalho aponta. */
function doAtalho(pastaApp: string, nome: "atual" | "anterior"): Versao | null {
  try {
    return versaoDaPasta(fs.realpathSync(path.join(pastaApp, nome)));
  } catch {
    return null;
  }
}

export const versaoAtual = (pastaApp: string) => doAtalho(pastaApp, "atual");
export const versaoAnterior = (pastaApp: string) => doAtalho(pastaApp, "anterior");

/** Troca o atalho num passo só: quem olha vê o antigo ou o novo, nunca nenhum. */
export function apontar(pastaApp: string, nome: "atual" | "anterior", pasta: string): void {
  const atalho = path.join(pastaApp, nome);
  const provisorio = `${atalho}.novo`;
  fs.rmSync(provisorio, { force: true });
  fs.symlinkSync(path.relative(pastaApp, pasta) || ".", provisorio);
  fs.renameSync(provisorio, atalho);
}

function arquivosDe(raiz: string, dentro = ""): string[] {
  return fs.readdirSync(path.join(raiz, dentro), { withFileTypes: true }).flatMap((e) => {
    const aqui = dentro ? `${dentro}/${e.name}` : e.name;
    if (e.isDirectory()) return arquivosDe(raiz, aqui);
    if (!e.isFile()) throw new Error(`O pacote traz um atalho ou arquivo especial (${aqui}). Baixe o pacote de novo.`);
    return [aqui];
  });
}

const sha256 = (bytes: Buffer) => crypto.createHash("sha256").update(bytes).digest("hex");

/** Cada arquivo do pacote tem que bater com a lista, e nenhum pode sobrar. */
export function conferirPasta(pasta: string): void {
  const estragado = () => new Error("O pacote está incompleto ou foi alterado. Baixe de novo.");
  let lista: string;
  try {
    lista = fs.readFileSync(path.join(pasta, ARQUIVO_DA_CONFERENCIA), "utf8");
  } catch {
    throw estragado();
  }
  const somas = new Map(lista.trim().split("\n").map((l) => [l.slice(66), l.slice(0, 64)]));
  const arquivos = arquivosDe(pasta).filter((a) => a !== ARQUIVO_DA_CONFERENCIA);
  if (arquivos.length !== somas.size || arquivos.some((a) => somas.get(a) !== sha256(fs.readFileSync(path.join(pasta, a))))) throw estragado();
}

/** Os nomes de dentro são conferidos antes de abrir: nada pode cair fora da pasta provisória. */
function extrair(pacote: string, destino: string): void {
  const vizinho = `${pacote}.sha256`;
  // A pasta de downloads pode mudar entre a conferência, a listagem e a extração.
  const input = fs.readFileSync(pacote);
  if (fs.existsSync(vizinho) && fs.readFileSync(vizinho, "utf8").trim().split(/\s+/)[0] !== sha256(input)) {
    throw new Error("O SHA-256 do pacote não confere. Baixe o pacote e o arquivo .sha256 de novo.");
  }
  let nomes: string[];
  try {
    nomes = execFileSync("tar", ["-tzf", "-"], { input, maxBuffer: 64 * 1024 * 1024, stdio: "pipe", windowsHide: true }).toString().split("\n").filter(Boolean);
  } catch {
    throw new Error("O pacote está incompleto ou foi alterado. Baixe de novo.");
  }
  if (nomes.some((n) => path.isAbsolute(n) || n.split("/").includes("..") || !/^timobot-[\w.-]+(\/|$)/.test(n))) {
    throw new Error("Este arquivo não é um pacote do Timobot.");
  }
  execFileSync("tar", ["-xzf", "-", "-C", destino, "--strip-components", "1"], { input, stdio: "pipe", windowsHide: true });
}

/** Abre o pacote (o `.tgz`, ou a pasta já aberta pelo instalar.sh) num lugar provisório e confere. Quem chama move ou apaga. */
export function abrirPacote(pacote: string, pastaApp: string): Versao {
  if (!fs.existsSync(pacote)) throw new Error(`Não achei o arquivo ${pacote}.`);
  fs.mkdirSync(pastaApp, { recursive: true, mode: 0o700 });
  const provisoria = fs.mkdtempSync(path.join(pastaApp, ".chegando-"));
  try {
    if (fs.statSync(pacote).isDirectory()) fs.cpSync(pacote, provisoria, { recursive: true, verbatimSymlinks: true });
    else extrair(pacote, provisoria);
    conferirPasta(provisoria);
    const lida = versaoDaPasta(provisoria);
    if (!lida || !/^[\w.-]+$/.test(lida.versao)) throw new Error("Este arquivo não é um pacote do Timobot.");
    return lida;
  } catch (erro) {
    fs.rmSync(provisoria, { recursive: true, force: true });
    throw erro;
  }
}

const mesmoConteudo = (a: string, b: string) => {
  const ler = (p: string) => fs.readFileSync(path.join(p, ARQUIVO_DA_CONFERENCIA), "utf8");
  try {
    return ler(a) === ler(b);
  } catch {
    return false;
  }
};

// O Docker preserva as permissões ao copiar o programa para o computador de outro usuário.
// Só percorremos versões já conferidas, sem atalhos. Dados e configuração continuam privados.
function liberarPrograma(pasta: string): void {
  fs.chmodSync(pasta, 0o755);
  for (const entrada of fs.readdirSync(pasta, { withFileTypes: true })) {
    const arquivo = path.join(pasta, entrada.name);
    if (entrada.isDirectory()) liberarPrograma(arquivo);
    else if (entrada.isFile()) fs.chmodSync(arquivo, 0o644);
    else throw new Error("O programa contém um atalho inesperado. Baixe de novo.");
  }
}

/** Dá à pasta que chegou o nome da versão, sem passar por cima de nenhuma que já está em uso. */
export function assentar(chegada: Versao, pastaApp: string): Versao {
  let destino = path.join(pastaApp, chegada.versao);
  for (let n = 2; fs.existsSync(destino); n++) {
    if (mesmoConteudo(destino, chegada.pasta) && intacta(destino)) {
      fs.rmSync(chegada.pasta, { recursive: true, force: true });
      liberarPrograma(destino);
      return { pasta: destino, versao: chegada.versao };
    }
    destino = path.join(pastaApp, `${chegada.versao}-${n}`);
  }
  liberarPrograma(chegada.pasta);
  fs.renameSync(chegada.pasta, destino);
  return { pasta: destino, versao: chegada.versao };
}

function intacta(pasta: string): boolean {
  try {
    conferirPasta(pasta);
    return true;
  } catch {
    return false;
  }
}

const portaLivre = () =>
  new Promise<number>((ok, falha) => {
    const s = net.createServer();
    s.once("error", falha);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => ok(port));
    });
  });

/**
 * Liga a versão nova numa porta de ensaio, com uma cópia dos dados. Em modo de ensaio ela abre e atualiza os bancos,
 * e não liga rotina, canal, computador nem domínio.
 */
export async function ensaiar(lugares: Lugares, nova: Versao, copia: string, limiteMs = 90_000): Promise<string | null> {
  const dados = fs.mkdtempSync(path.join(lugares.pastaApp, ".ensaio-"));
  let saida = "";
  try {
    await lerCopia(copia, { destino: dados });
    const porta = await portaLivre();
    const env: NodeJS.ProcessEnv = {};
    for (const [nome, valor] of Object.entries(process.env)) if (!nome.startsWith("TIMOBOT_")) env[nome] = valor;
    const filho = spawn(lugares.node, ["servidor/index.js"], {
      cwd: nova.pasta,
      env: { ...env, TIMOBOT_DADOS: dados, TIMOBOT_PORTA: String(porta), TIMOBOT_ENSAIO: "1", TIMOBOT_COMPUTADOR: "desligado" },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    for (const fluxo of [filho.stdout, filho.stderr]) fluxo.on("data", (d: Buffer) => (saida = (saida + d.toString()).slice(-4000)));
    let morreu = false;
    const fim = new Promise<void>((ok) => {
      filho.once("close", () => ((morreu = true), ok()));
      filho.once("error", () => ((morreu = true), ok()));
    });
    try {
      const respondeu = await esperarSaude(porta, { versao: nova.versao, limiteMs, desistir: () => morreu });
      if (respondeu === null) {
        const motivo = saida.split("\n").find((l) => /erro|error/i.test(l))?.trim().slice(0, 200);
        throw new Error(`A versão ${nova.versao} não ligou no ensaio${motivo ? `: ${motivo}` : "."}`);
      }
    } finally {
      if (!morreu) filho.kill("SIGKILL");
      await fim;
    }
    return codigoDaInstalacao(dados);
  } finally {
    fs.rmSync(dados, { recursive: true, force: true });
  }
}

/** Lido da cópia do ensaio, para não abrir o banco que está em uso. */
function codigoDaInstalacao(pastaDados: string): string | null {
  try {
    const db = new DatabaseSync(path.join(pastaDados, "central.db"), { readOnly: true });
    try {
      const linha = db.prepare("SELECT valor FROM instalacao WHERE chave = 'codigo'").get() as { valor?: string } | undefined;
      return linha?.valor ?? null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export const ROTEIRO_DO_COMPUTADOR = "servidor/computador/caixa/preparar-antes.js";

/**
 * Monta a imagem do computador da versão nova antes da troca, para os bots não ficarem sem ele. Se não der, a
 * atualização segue: ao ligar, o app prepara sozinho.
 */
export async function adiantarComputador(lugares: Lugares, nova: Versao, codigo: string | null, avisar: Avisar, limiteMs = 30 * 60_000): Promise<void> {
  const env: NodeJS.ProcessEnv = { ...lerConfiguracao(lugares.pastaApp), ...process.env };
  const tipo = env.TIMOBOT_COMPUTADOR?.trim() || "completo";
  if (!codigo || tipo !== "completo" || !fs.existsSync(path.join(nova.pasta, ROTEIRO_DO_COMPUTADOR))) return;
  const deuCerto = await new Promise<boolean>((ok) => {
    const filho = spawn(lugares.node, ["--disable-warning=ExperimentalWarning", ROTEIRO_DO_COMPUTADOR, codigo], {
      cwd: nova.pasta,
      env,
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    });
    const relogio = setTimeout(() => filho.kill("SIGKILL"), limiteMs);
    let resto = "";
    filho.stdout.on("data", (d: Buffer) => {
      const linhas = (resto + d.toString()).split("\n");
      resto = linhas.pop() ?? "";
      for (const linha of linhas) if (linha.trim()) avisar(linha.trim().slice(0, 160));
    });
    filho.once("error", () => (clearTimeout(relogio), ok(false)));
    filho.once("close", (saida) => (clearTimeout(relogio), ok(saida === 0)));
  });
  if (!deuCerto) avisar("Não consegui preparar o computador dos bots agora. A atualização continua, e o Timobot tenta de novo depois");
}

export interface Andamento {
  situacao: "andando" | "feita" | "falhou";
  texto: string;
  /** versão que se quer alcançar */
  para: string;
  quando: string;
}

/** Onde ficam o pacote baixado e o andamento. A pasta não entra nas cópias nem some ao restaurar uma. */
export const pastaDaAtualizacao = (pastaDados: string) => path.join(pastaDados, "atualizacao");

/** A tela lê daqui: o servidor cai no meio da troca, e quem conta o fim é o comando. */
export function gravarAndamento(pastaDados: string, andamento: Omit<Andamento, "quando">): void {
  const pasta = pastaDaAtualizacao(pastaDados);
  fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const arquivo = path.join(pasta, "andamento.json");
  fs.writeFileSync(`${arquivo}.novo`, JSON.stringify({ ...andamento, quando: new Date().toISOString() }), { mode: 0o600 });
  fs.renameSync(`${arquivo}.novo`, arquivo);
}

export function lerAndamento(pastaDados: string): Andamento | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(pastaDaAtualizacao(pastaDados), "andamento.json"), "utf8")) as Andamento;
  } catch {
    return null;
  }
}

/** No ensaio: abre o banco de cada espaço, o que aplica as mudanças de formato da versão nova. */
export function conferirDados(pastaDados: string, pastasDeEspaco: string[]): void {
  for (const pasta of pastasDeEspaco) {
    const banco = path.join(pastaDados, pasta, "timobot.db");
    if (fs.existsSync(banco)) abrirBanco(banco).close();
  }
}

interface Anotacao {
  copia: string;
  formatos: Record<string, number>;
}
const arquivoDaAnotacao = (pastaApp: string) => path.join(pastaApp, "anterior.json");

/** Por renomear: se a máquina desligar, fica a anotação de antes ou a nova, nunca metade. */
function gravarAnotacao(pastaApp: string, conteudo: string | Buffer): void {
  const arquivo = arquivoDaAnotacao(pastaApp);
  fs.writeFileSync(`${arquivo}.novo`, conteudo, { mode: 0o600, flush: true });
  fs.renameSync(`${arquivo}.novo`, arquivo);
}

function limparVersoes(pastaApp: string): void {
  const emUso = [versaoAtual(pastaApp)?.pasta, versaoAnterior(pastaApp)?.pasta];
  const outras = fs
    .readdirSync(pastaApp, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => path.join(fs.realpathSync(pastaApp), e.name))
    .filter((p) => !emUso.includes(p));
  for (const pasta of outras) {
    const nome = path.basename(pasta);
    // Só some o que este instalador criou: sobras de uma vinda pela metade e versões com a lista de conferência.
    const sobra = nome.startsWith(".chegando-") || nome.startsWith(".ensaio-");
    const versao = versaoDaPasta(pasta) && fs.existsSync(path.join(pasta, ARQUIVO_DA_CONFERENCIA));
    if (sobra || (versao && emUso.filter(Boolean).length >= VERSOES_GUARDADAS)) fs.rmSync(pasta, { recursive: true, force: true });
  }
}

export interface PedidoDeAtualizacao {
  lugares: Lugares;
  servico: Servico;
  pacote: string;
  avisar: Avisar;
  limiteMs?: number;
}

export interface Atualizacao {
  de: string;
  para: string;
  /** false quando o pacote é igual ao que já está em uso */
  mudou: boolean;
  /** o programa instalado estava incompleto e a mesma versão foi posta de novo */
  consertou?: boolean;
}

export class TrocaEmAndamento extends Error {}

/** A trava do SQLite vale entre processos e se solta mesmo se o comando morrer. */
async function comTrava<T>(lugares: Lugares, fazer: () => Promise<T>): Promise<T> {
  const pasta = pastaDaAtualizacao(lugares.pastaDados);
  fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const trava = new DatabaseSync(path.join(pasta, "troca.db"));
  try {
    try {
      trava.exec("BEGIN IMMEDIATE");
    } catch (erro) {
      if ((erro as { errcode?: number }).errcode === 5) throw new TrocaEmAndamento("Já há uma troca de versão em andamento.");
      throw erro;
    }
    return await fazer();
  } finally {
    trava.close();
  }
}

export function atualizar(pedido: PedidoDeAtualizacao): Promise<Atualizacao> {
  return comTrava(pedido.lugares, () => trocarVersao(pedido));
}

async function trocarVersao({ lugares, servico, pacote, avisar, limiteMs }: PedidoDeAtualizacao): Promise<Atualizacao> {
  const atual = versaoAtual(lugares.pastaApp);
  if (!atual) throw new Error("Não há Timobot instalado aqui. Use o instalar.sh.");
  avisar("Conferindo o pacote");
  const chegada = abrirPacote(pacote, lugares.pastaApp);
  const mesma = mesmoConteudo(chegada.pasta, atual.pasta);
  if (mesma && intacta(atual.pasta)) {
    liberarPrograma(atual.pasta);
    fs.rmSync(chegada.pasta, { recursive: true, force: true });
    return { de: atual.versao, para: atual.versao, mudou: false };
  }
  const nova = assentar(chegada, lugares.pastaApp);
  const temDados = fs.existsSync(path.join(lugares.pastaDados, "central.db"));
  const copiar = () => criarCopia(lugares.pastaDados, { motivo: "antes-de-atualizar", versao: atual.versao });

  let codigo: string | null = null;
  try {
    if (temDados) {
      avisar("Copiando os dados");
      const paraEnsaio = await copiar();
      avisar(`Ensaiando a versão ${nova.versao} numa cópia`);
      try {
        codigo = await ensaiar(lugares, nova, caminhoDaCopia(lugares.pastaDados, paraEnsaio.arquivo)!, limiteMs);
      } finally {
        // Só servia para o ensaio: guardada, tentativas repetidas empurrariam para fora a cópia da volta.
        fs.rmSync(path.join(pastaDasCopias(lugares.pastaDados), paraEnsaio.arquivo), { force: true });
      }
    }
  } catch (erro) {
    if (nova.pasta !== versaoAnterior(lugares.pastaApp)?.pasta) fs.rmSync(nova.pasta, { recursive: true, force: true });
    throw new Error(`${(erro as Error).message}\nNada mudou: você continua na versão ${atual.versao}.`);
  }

  await adiantarComputador(lugares, nova, codigo, avisar);
  avisar("Trocando de versão");
  const marcadaAntes = lerParaVoltar(lugares.pastaDados);
  const estavaLigado = servico.ligado();
  let volta: string | null = null;
  // Se a troca falhar, a "anterior" continua sendo a de antes desta tentativa.
  const anterior = versaoAnterior(lugares.pastaApp);
  const anotadoAntes = fs.existsSync(arquivoDaAnotacao(lugares.pastaApp)) ? fs.readFileSync(arquivoDaAnotacao(lugares.pastaApp)) : null;
  const desfazer: Array<() => void> = [];
  servico.desligar();
  try {
    // A cópia que vale para voltar é a de agora, com o app parado.
    const anotacao: Anotacao | null = temDados ? { copia: (await copiar()).arquivo, formatos: formatosDosDados(lugares.pastaDados) } : null;
    const copia = anotacao && caminhoDaCopia(lugares.pastaDados, anotacao.copia);
    // Num conserto não há versão nova: a volta continua sendo para a de antes, nunca para a pasta estragada.
    if (!mesma) {
      apontar(lugares.pastaApp, "anterior", atual.pasta);
      desfazer.push(() => {
        if (anterior) apontar(lugares.pastaApp, "anterior", anterior.pasta);
        else fs.rmSync(path.join(lugares.pastaApp, "anterior"), { force: true });
      });
      if (anotacao) {
        gravarAnotacao(lugares.pastaApp, JSON.stringify(anotacao));
        desfazer.push(() => {
          if (anotadoAntes) gravarAnotacao(lugares.pastaApp, anotadoAntes);
          else fs.rmSync(arquivoDaAnotacao(lugares.pastaApp), { force: true });
        });
        marcarParaVoltar(lugares.pastaDados, anotacao.copia);
        desfazer.push(() => marcarParaVoltar(lugares.pastaDados, marcadaAntes));
      }
    }
    apontar(lugares.pastaApp, "atual", nova.pasta);
    desfazer.push(() => apontar(lugares.pastaApp, "atual", atual.pasta));
    volta = copia;
    servico.ligar();
    if ((await esperarSaude(lugares.porta, { versao: nova.versao, limiteMs })) === null) {
      throw new Error(`A versão ${nova.versao} não respondeu depois da troca.`);
    }
  } catch (erro) {
    try {
      avisar("Deu errado. Voltando para a versão de antes");
    } catch {
      // Mesmo sem espaço para o registro, precisamos desfazer a troca.
    }
    servico.desligar();
    // Regravar um arquivo que nem chegou a mudar pode falhar outra vez pelo mesmo motivo.
    for (const reverter of desfazer.reverse()) reverter();
    if (nova.pasta !== anterior?.pasta) fs.rmSync(nova.pasta, { recursive: true, force: true });
    let guardado = "";
    if (volta) guardado = (await restaurarCopia(lugares.pastaDados, volta, { manterAcessos: true })).guardadoEm;
    if (estavaLigado) servico.ligar();
    const voltou = !estavaLigado || (await esperarSaude(lugares.porta, { versao: atual.versao, limiteMs })) !== null;
    throw new Error(
      `${(erro as Error).message}\n` +
        (voltou ? `Voltei para a versão ${atual.versao}, com os dados de antes.` : "A volta não respondeu. Rode: timobot diagnostico") +
        (guardado ? `\nO que a versão nova chegou a gravar ficou em ${guardado}` : ""),
    );
  }
  if (!estavaLigado) servico.desligar();
  limparVersoes(lugares.pastaApp);
  return { de: atual.versao, para: nova.versao, mudou: true, consertou: mesma };
}

export interface PlanoDeVolta {
  de: string;
  para: Versao;
  /** a versão de agora mudou o formato dos dados: voltar exige a cópia de antes, e o que veio depois fica de fora */
  precisaRestaurar: boolean;
  copia: string | null;
}

export function planejarVolta(lugares: Lugares): PlanoDeVolta {
  const atual = versaoAtual(lugares.pastaApp);
  const anterior = versaoAnterior(lugares.pastaApp);
  if (!atual || !anterior || anterior.pasta === atual.pasta) throw new Error("Não há versão anterior para voltar.");
  let anotacao: Anotacao | null = null;
  try {
    anotacao = JSON.parse(fs.readFileSync(arquivoDaAnotacao(lugares.pastaApp), "utf8")) as Anotacao;
  } catch {
    // Sem anotação não há como saber o formato: volta só o programa.
  }
  const agora = formatosDosDados(lugares.pastaDados);
  const precisaRestaurar = Object.entries(anotacao?.formatos ?? {}).some(([banco, formato]) => (agora[banco] ?? formato) > formato);
  const copia = anotacao ? caminhoDaCopia(lugares.pastaDados, anotacao.copia) : null;
  if (precisaRestaurar && !copia) throw new Error("A versão anterior não abre os dados de agora, e a cópia daquela época já não existe.");
  return { de: atual.versao, para: anterior, precisaRestaurar, copia };
}

export function voltar(lugares: Lugares, servico: Servico, plano: PlanoDeVolta, limiteMs?: number): Promise<{ guardadoEm: string | null }> {
  return comTrava(lugares, () => executarVolta(lugares, servico, plano, limiteMs));
}

async function executarVolta(lugares: Lugares, servico: Servico, plano: PlanoDeVolta, limiteMs?: number) {
  const agora = planejarVolta(lugares);
  if (agora.de !== plano.de || agora.para.pasta !== plano.para.pasta || agora.para.versao !== plano.para.versao ||
      agora.precisaRestaurar !== plano.precisaRestaurar || agora.copia !== plano.copia) {
    throw new Error("A instalação mudou. Rode timobot voltar de novo.");
  }
  conferirPasta(plano.para.pasta);
  liberarPrograma(plano.para.pasta);
  const atual = versaoAtual(lugares.pastaApp)!;
  const estavaLigado = servico.ligado();
  servico.desligar();
  let guardadoEm: string | null = null;
  const trocar = async () => {
    apontar(lugares.pastaApp, "atual", plano.para.pasta);
    servico.ligar();
    if ((await esperarSaude(lugares.porta, { versao: plano.para.versao, limiteMs })) === null) {
      servico.desligar();
      throw new Error(`A versão ${plano.para.versao} não respondeu.`);
    }
  };
  try {
    if (plano.precisaRestaurar) guardadoEm = (await restaurarCopia(lugares.pastaDados, plano.copia!, { conferirDepois: trocar })).guardadoEm;
    else await trocar();
  } catch (erro) {
    apontar(lugares.pastaApp, "atual", atual.pasta);
    if (estavaLigado) servico.ligar();
    throw new Error(`${(erro as Error).message}\nNada mudou: você continua na versão ${atual.versao}.`);
  }
  apontar(lugares.pastaApp, "anterior", atual.pasta);
  fs.rmSync(arquivoDaAnotacao(lugares.pastaApp), { force: true });
  marcarParaVoltar(lugares.pastaDados, null);
  if (!estavaLigado) servico.desligar();
  return { guardadoEm };
}
