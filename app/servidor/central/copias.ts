import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { CopiaGuardada, MotivoDaCopia } from "../../compartilhado/instalacao.ts";
import { ArquivoMudou, estaCifrada, fixarPasta, gravarCopia, type Item, lerCopia, type Manifesto, recusarAtalho, SO_LER_SEM_SEGUIR } from "./arquivo-de-copia.ts";

/**
 * Cópias de segurança dos dados. Ficam em `<dados>/copias`, e cada uma leva a chave do cofre: o arquivo é secreto.
 */
export const PASTA_DAS_COPIAS = "copias";

const DIAS_GUARDADOS = 7;
const SEMANAS_GUARDADAS = 4;
const ANTES_GUARDADAS = 3;
export const MANUAIS_GUARDADAS = 5;
const LIMITE_PADRAO = 5 * 1024 ** 3;
const FOLGA_NO_DISCO = 300 * 1024 ** 2;
const HORA = 3_600_000;
const NOME = /^timobot-(\d{8})-(\d{6})-(automatica|manual|antes-de-atualizar|antes-de-restaurar)(-\d+)?\.tar\.gz(\.cifrado)?$/;

/** Perfis de navegador guardam logins e pesam; prévias se refazem; o resto aqui é da própria instalação. */
const FORA_DA_RAIZ = new Set([PASTA_DAS_COPIAS, "computadores", "previas", "https", "atualizacao"]);
const FORA_DO_ESPACO = new Set(["computadores", "previas"]);
/** Anota uma troca de dados em andamento: se o processo morrer no meio, é por ela que os dados de antes voltam. */
const ANOTACAO = ".restauracao.json";
/** O que fica no lugar na hora de restaurar: não está na cópia e não é para sumir. */
const FICA_NA_RESTAURACAO = new Set([PASTA_DAS_COPIAS, "computadores", "https", "atualizacao"]);

export function pastaDasCopias(pastaDados: string): string {
  return path.join(pastaDados, PASTA_DAS_COPIAS);
}

function ehBanco(relativo: string): boolean {
  return /^(central\.db|timobot\.db|espacos\/[^/]+\/timobot\.db)$/.test(relativo);
}

function fica(relativo: string, pasta: boolean): boolean {
  const partes = relativo.split("/");
  const [primeiro, segundo, terceiro] = partes;
  if (/\.(restaurando|parcial|tmp)$/.test(relativo) || primeiro.startsWith(".restaurando-") || primeiro.startsWith(ANOTACAO)) return false;
  if (partes.length === 1 && pasta && FORA_DA_RAIZ.has(primeiro)) return false;
  if (primeiro === "espacos" && segundo === ".apagados") return false;
  if (primeiro === "espacos" && partes.length === 3 && pasta && FORA_DO_ESPACO.has(terceiro)) return false;
  if (partes.includes("ia") && /(^|\/)ia\/detectar-/.test(relativo)) return false;
  // Os arquivos de apoio do banco só valem junto do banco aberto; a cópia leva um retrato dele.
  return !ehBanco(relativo.replace(/-(wal|shm|journal)$/, "")) || ehBanco(relativo);
}

function listarDados(pastaDados: string, dentro = ""): string[] {
  const achados: string[] = [];
  let entradas: fs.Dirent[];
  try {
    entradas = fs.readdirSync(path.join(pastaDados, dentro), { withFileTypes: true });
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw erro;
  }
  for (const entrada of entradas) {
    const relativo = dentro ? `${dentro}/${entrada.name}` : entrada.name;
    // Atalho, soquete e afins ficam de fora: seguir um atalho traria para a cópia o que está fora dos dados.
    if (entrada.isDirectory()) {
      if (fica(relativo, true)) achados.push(...listarDados(pastaDados, relativo));
    } else if (entrada.isFile() && fica(relativo, false)) {
      achados.push(relativo);
    }
  }
  return achados;
}

/** Retrato de um banco que pode estar sendo escrito: uma leitura só, inteira e coerente. */
function retratar(origem: string, destino: string): number {
  const db = new DatabaseSync(origem);
  try {
    db.exec("PRAGMA busy_timeout = 10000;");
    db.prepare("VACUUM INTO ?").run(destino);
  } finally {
    db.close();
  }
  return formatoDoBanco(destino);
}

/** A central conta o formato em `user_version`; o banco de um espaço, na tabela `migracoes`. */
export function formatoDoBanco(caminho: string): number {
  const db = new DatabaseSync(caminho, { readOnly: true });
  try {
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'migracoes'").get()) {
      return (db.prepare("SELECT COALESCE(MAX(versao), 0) AS v FROM migracoes").get() as { v: number }).v;
    }
    return (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
  } finally {
    db.close();
  }
}

export function formatosDosDados(pastaDados: string): Record<string, number> {
  return Object.fromEntries(listarDados(pastaDados).filter(ehBanco).map((b) => [b, formatoDoBanco(path.join(pastaDados, b))]));
}

export interface PedidoDeCopia {
  motivo: MotivoDaCopia;
  versao: string;
  senha?: string;
  agora?: Date;
  limiteEmBytes?: number;
}

export async function criarCopia(pastaDados: string, pedido: PedidoDeCopia): Promise<CopiaGuardada> {
  retomarRestauracao(pastaDados);
  const destino = pastaDasCopias(pastaDados);
  fs.mkdirSync(destino, { recursive: true, mode: 0o700 });
  fs.chmodSync(destino, 0o700);
  limparSobrasDeCopias(destino);
  const arquivos = listarDados(pastaDados);
  if (!arquivos.some(ehBanco)) throw new Error("Ainda não há nada para copiar nesta pasta.");

  const tamanho = arquivos.reduce((total, a) => total + (fs.statSync(path.join(pastaDados, a), { throwIfNoEntry: false })?.size ?? 0), 0);
  const disco = fs.statfsSync(destino);
  if (disco.bavail * disco.bsize < tamanho + FOLGA_NO_DISCO) {
    throw new Error("Falta espaço no disco para a cópia de segurança. Libere espaço e tente de novo.");
  }

  for (let tentativa = 1; ; tentativa++) {
    const retratos = fs.mkdtempSync(path.join(destino, ".retratos-"));
    try {
      const { itens, bancos } = fixarDados(pastaDados, retratos);
      const quando = pedido.agora ?? new Date();
      const dados = { versao: pedido.versao, criadaEm: quando.toISOString(), motivo: pedido.motivo, bancos };
      const arquivo = await gravarSemRepetirNome(destino, quando, itens, dados, pedido.senha);
      limparCopias(pastaDados, pedido.limiteEmBytes);
      return listarCopias(pastaDados).find((c) => c.arquivo === arquivo)!;
    } catch (erro) {
      // Um arquivo foi reescrito durante a cópia: tira outro retrato. As cópias anteriores continuam lá.
      if (!(erro instanceof ArquivoMudou)) throw erro;
      if (tentativa === 3) throw new Error("Os arquivos estão mudando enquanto a cópia é feita. Tente de novo em instantes.");
    } finally {
      fs.rmSync(retratos, { recursive: true, force: true });
    }
  }
}

/**
 * Prende o conteúdo de agora antes de começar a gravar: um segundo nome para cada arquivo (apagar o original não o
 * tira daqui) e um retrato de cada banco. A segunda passada pega o que nasceu enquanto os bancos eram lidos.
 */
function fixarDados(pastaDados: string, retratos: string): { itens: Item[]; bancos: Record<string, number> } {
  const presos = new Map<string, Item>();
  const bancos: Record<string, number> = {};
  for (let passada = 0; passada < 2; passada++) {
    for (const nome of listarDados(pastaDados)) {
      if (presos.has(nome)) continue;
      const origem = path.join(retratos, `${presos.size}`);
      const fonte = path.join(pastaDados, nome);
      try {
        if (ehBanco(nome)) {
          bancos[nome] = retratar(fonte, origem);
          presos.set(nome, { nome, origem });
        } else {
          try {
            fs.linkSync(fonte, origem);
          } catch (erro) {
            if ((erro as NodeJS.ErrnoException).code === "ENOENT") throw erro;
            // Disco sem segundo nome, ou arquivo de outro dono (criado no contêiner do bot).
            copiarSemSeguir(fonte, origem);
          }
          const preso = fs.lstatSync(origem);
          // Trocado por atalho depois da lista: fica de fora, como os que já eram atalho.
          if (preso.isFile()) presos.set(nome, { nome, origem, tamanho: preso.size });
          else fs.rmSync(origem);
        }
      } catch (erro) {
        // Apagado entre a lista e aqui: os bancos fotografados depois já não contam com ele.
        if (!["ENOENT", "ELOOP"].includes((erro as NodeJS.ErrnoException).code ?? "")) throw erro;
      }
    }
  }
  return { itens: [...presos.values()], bancos };
}

/** O contêiner do bot pode trocar o arquivo por um atalho para fora dos dados: atalho não se segue. */
function copiarSemSeguir(fonte: string, destino: string): void {
  recusarAtalho(fonte);
  const entrada = fs.openSync(fonte, SO_LER_SEM_SEGUIR);
  try {
    if (!fs.fstatSync(entrada).isFile()) throw Object.assign(new Error("Não é um arquivo."), { code: "ENOENT" });
    const saida = fs.openSync(destino, "wx", 0o600);
    try {
      const pedaco = Buffer.alloc(1 << 20);
      for (let lido; (lido = fs.readSync(entrada, pedaco)) > 0; ) fs.writeFileSync(saida, pedaco.subarray(0, lido));
    } finally {
      fs.closeSync(saida);
    }
  } finally {
    fs.closeSync(entrada);
  }
}

/** Sobras de uma cópia interrompida. Só as velhas: outra cópia pode estar saindo agora. */
function limparSobrasDeCopias(pasta: string): void {
  for (const nome of fs.readdirSync(pasta)) {
    if (!nome.startsWith(".retratos-") && !nome.endsWith(".parcial")) continue;
    const caminho = path.join(pasta, nome);
    const idade = Date.now() - (fs.statSync(caminho, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
    if (idade > 24 * HORA) fs.rmSync(caminho, { recursive: true, force: true });
  }
}

/** O nome sai do horário; duas cópias no mesmo segundo, mesmo de processos diferentes, ficam cada uma com o seu. */
async function gravarSemRepetirNome(
  pasta: string,
  quando: Date,
  itens: Item[],
  dados: Parameters<typeof gravarCopia>[2],
  senha?: string,
): Promise<string> {
  const dois = (n: number) => String(n).padStart(2, "0");
  const carimbo = `${quando.getFullYear()}${dois(quando.getMonth() + 1)}${dois(quando.getDate())}-${dois(quando.getHours())}${dois(quando.getMinutes())}${dois(quando.getSeconds())}`;
  const fim = `.tar.gz${senha ? ".cifrado" : ""}`;
  for (let n = 1; ; n++) {
    const nome = `timobot-${carimbo}-${dados.motivo}${n > 1 ? `-${n}` : ""}${fim}`;
    const caminho = path.join(pasta, nome);
    if (fs.existsSync(caminho) || fs.existsSync(`${caminho}.parcial`)) continue;
    try {
      await gravarCopia(caminho, itens, dados, senha);
      return nome;
    } catch (erro) {
      if ((erro as NodeJS.ErrnoException).code !== "EEXIST") throw erro;
    }
  }
}

/** Da mais nova para a mais antiga. */
export function listarCopias(pastaDados: string): CopiaGuardada[] {
  const pasta = pastaDasCopias(pastaDados);
  const nomes = fs.existsSync(pasta) ? fs.readdirSync(pasta) : [];
  return nomes
    .flatMap((arquivo) => {
      const achado = NOME.exec(arquivo);
      if (!achado) return [];
      const [, dia, hora, motivo, , cifrada] = achado;
      const criadaEm = new Date(
        Number(dia.slice(0, 4)), Number(dia.slice(4, 6)) - 1, Number(dia.slice(6)),
        Number(hora.slice(0, 2)), Number(hora.slice(2, 4)), Number(hora.slice(4)),
      ).toISOString();
      const tamanho = fs.statSync(path.join(pasta, arquivo), { throwIfNoEntry: false })?.size;
      return tamanho === undefined ? [] : [{ arquivo, criadaEm, tamanho, motivo: motivo as MotivoDaCopia, comSenha: Boolean(cifrada) }];
    })
    .sort((a, b) => b.criadaEm.localeCompare(a.criadaEm) || b.arquivo.localeCompare(a.arquivo));
}

function semanaDe(data: Date): string {
  const quinta = new Date(data.getFullYear(), data.getMonth(), data.getDate() - ((data.getDay() + 6) % 7) + 3);
  const primeira = new Date(quinta.getFullYear(), 0, 4);
  return `${quinta.getFullYear()}-${1 + Math.round(((quinta.getTime() - primeira.getTime()) / 86_400_000 - 3 + ((primeira.getDay() + 6) % 7)) / 7)}`;
}

/**
 * Quais ficam: das automáticas, a mais nova de cada um dos 7 últimos dias com cópia e a mais nova de mais 4 semanas;
 * das feitas à mão e das de segurança, as últimas de cada tipo, sem disputar lugar com as automáticas.
 */
export function escolherQuemFica(copias: CopiaGuardada[], limite = LIMITE_PADRAO): Set<string> {
  const ficam: CopiaGuardada[] = [];
  const dias = new Set<string>();
  const semanas = new Set<string>();
  const semanasDosDias = new Set<string>();
  let seguranca = 0;
  let manuais = 0;
  for (const copia of copias) {
    if (copia.motivo.startsWith("antes-")) {
      if (seguranca++ < ANTES_GUARDADAS) ficam.push(copia);
      continue;
    }
    if (copia.motivo === "manual") {
      if (manuais++ < MANUAIS_GUARDADAS) ficam.push(copia);
      continue;
    }
    const data = new Date(copia.criadaEm);
    const dia = data.toDateString();
    const semana = semanaDe(data);
    if (dias.has(dia)) continue;
    if (dias.size < DIAS_GUARDADOS) {
      dias.add(dia);
      semanasDosDias.add(semana);
      ficam.push(copia);
    } else if (!semanasDosDias.has(semana) && !semanas.has(semana) && semanas.size < SEMANAS_GUARDADAS) {
      semanas.add(semana);
      ficam.push(copia);
    }
  }
  let total = 0;
  const cabem = new Set<string>();
  const tipos = new Set<string>();
  // A mais nova de cada tipo fica sempre, mesmo maior que o limite: cópia nenhuma é pior que disco cheio.
  for (const copia of ficam) {
    total += copia.tamanho;
    const tipo = copia.motivo.startsWith("antes-") ? "antes" : copia.motivo;
    if (!tipos.has(tipo) || total <= limite) cabem.add(copia.arquivo);
    tipos.add(tipo);
  }
  return cabem;
}

/** A cópia de que o `timobot voltar` depende: a retenção não apaga, mesmo que haja outras mais novas. */
const PARA_VOLTAR = ".para-voltar";

export function lerParaVoltar(pastaDados: string): string | null {
  try {
    return fs.readFileSync(path.join(pastaDasCopias(pastaDados), PARA_VOLTAR), "utf8").trim() || null;
  } catch {
    return null;
  }
}

export function marcarParaVoltar(pastaDados: string, arquivo: string | null): void {
  const marca = path.join(pastaDasCopias(pastaDados), PARA_VOLTAR);
  if (!arquivo) return fs.rmSync(marca, { force: true });
  fs.mkdirSync(path.dirname(marca), { recursive: true, mode: 0o700 });
  fs.writeFileSync(`${marca}.novo`, arquivo, { mode: 0o600, flush: true });
  fs.renameSync(`${marca}.novo`, marca);
}

export function limparCopias(pastaDados: string, limite?: number): void {
  const copias = listarCopias(pastaDados);
  const ficam = escolherQuemFica(copias, limite);
  const paraVoltar = lerParaVoltar(pastaDados);
  if (paraVoltar) ficam.add(paraVoltar);
  for (const { arquivo } of copias) {
    if (!ficam.has(arquivo)) fs.rmSync(path.join(pastaDasCopias(pastaDados), arquivo), { force: true });
  }
}

export function caminhoDaCopia(pastaDados: string, arquivo: string): string | null {
  if (!NOME.test(arquivo)) return null;
  const caminho = path.join(pastaDasCopias(pastaDados), arquivo);
  return fs.existsSync(caminho) ? caminho : null;
}

export interface Restauracao {
  manifesto: Manifesto;
  /** o que havia antes, inteiro, ao lado da pasta de dados */
  guardadoEm: string;
}

interface Troca {
  guardadoEm: string;
  /** "guardando": só há dados de antes, parte aqui e parte guardada. "trocando": os daqui vieram da cópia. */
  fase: "guardando" | "trocando";
  processo: number;
  /** quando a máquina ligou: depois de reiniciar, o número do processo não vale mais */
  maquinaLigouEm: number;
}

/** A restauração falhou e a volta também: os dados estão nas duas pastas, e a anotação fica para tentar de novo. */
export class RestauracaoIncompleta extends Error {}

const maquinaLigouEm = () => Math.round(Date.now() / 1000 - os.uptime());

function anotar(pastaDados: string, guardadoEm: string, fase: Troca["fase"]): void {
  const troca: Troca = { guardadoEm, fase, processo: process.pid, maquinaLigouEm: maquinaLigouEm() };
  const arquivo = path.join(pastaDados, ANOTACAO);
  fs.writeFileSync(`${arquivo}.novo`, JSON.stringify(troca), { mode: 0o600, flush: true });
  fs.renameSync(`${arquivo}.novo`, arquivo);
  fixarPasta(pastaDados);
}

function esquecerTroca(pastaDados: string): void {
  fs.rmSync(path.join(pastaDados, ANOTACAO), { force: true });
  fixarPasta(pastaDados);
}

const daTroca = (nome: string) => !FICA_NA_RESTAURACAO.has(nome) && !nome.startsWith(".restaurando-") && !nome.startsWith(ANOTACAO);

/** Só move, nunca apaga. O que já existir no destino vai para `sobrou` em vez de ser passado por cima. */
function moverTudo(de: string, para: string, sobrou?: string): void {
  fs.mkdirSync(para, { recursive: true, mode: 0o700 });
  for (const nome of fs.readdirSync(de).filter(daTroca)) {
    if (sobrou && fs.existsSync(path.join(para, nome))) {
      fs.mkdirSync(sobrou, { recursive: true, mode: 0o700 });
      fs.renameSync(path.join(para, nome), path.join(sobrou, `${Date.now()}-${nome}`));
    }
    fs.renameSync(path.join(de, nome), path.join(para, nome));
  }
  fixarPasta(para);
  fixarPasta(de);
}

/** Volta os dados de antes a partir de onde a troca parou. Pode ser interrompida e chamada de novo. */
function desfazerTroca(pastaDados: string, guardadoEm: string, fase: Troca["fase"]): void {
  if (!fs.existsSync(guardadoEm)) {
    throw new Error(`Uma restauração parou no meio e não achei os dados de antes em ${guardadoEm}. Devolva essa pasta ao lugar.`);
  }
  // O que veio da cópia, e o que o app criou enquanto era conferido, sai inteiro antes de os dados de antes voltarem.
  const daCopia = `${guardadoEm}-falhou`;
  if (fase === "trocando") {
    anotar(pastaDados, guardadoEm, "trocando");
    devolverPerfis(pastaDados, guardadoEm);
    moverTudo(pastaDados, daCopia);
  }
  anotar(pastaDados, guardadoEm, "guardando");
  moverTudo(guardadoEm, pastaDados, `${guardadoEm}-sobrou`);
  esquecerTroca(pastaDados);
  fs.rmSync(daCopia, { recursive: true, force: true });
  if (!fs.readdirSync(guardadoEm).length) fs.rmdirSync(guardadoEm);
}

/** Antes de abrir os dados: se uma restauração morreu no meio (queda de energia, processo encerrado), desfaz. */
export function retomarRestauracao(pastaDados: string): void {
  let texto: string;
  try {
    texto = fs.readFileSync(path.join(pastaDados, ANOTACAO), "utf8");
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === "ENOENT") return;
    throw erro;
  }
  const troca = JSON.parse(texto) as Troca;
  if (troca.processo !== process.pid && Math.abs(troca.maquinaLigouEm - maquinaLigouEm()) < 120 && processoVivo(troca.processo)) {
    throw new Error("Há uma restauração em andamento. Espere ela terminar e tente de novo.");
  }
  desfazerTroca(pastaDados, troca.guardadoEm, troca.fase);
  for (const nome of fs.readdirSync(pastaDados)) {
    if (nome.startsWith(".restaurando-")) fs.rmSync(path.join(pastaDados, nome), { recursive: true, force: true });
  }
}

function processoVivo(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Troca os dados pelos da cópia. O servidor precisa estar desligado. Nada é tocado antes de a cópia inteira ser
 * conferida, e se algo falhar no meio (ou em `conferirDepois`) os dados de antes voltam.
 */
export async function restaurarCopia(
  pastaDados: string,
  arquivo: string,
  /** `manterAcessos` é só para desfazer uma atualização, com a cópia feita agora há pouco e o app parado desde então. */
  opcoes: { senha?: string; conferirDepois?: () => Promise<void>; manterAcessos?: boolean } = {},
): Promise<Restauracao> {
  fs.mkdirSync(pastaDados, { recursive: true, mode: 0o700 });
  retomarRestauracao(pastaDados);
  const chegada = fs.mkdtempSync(path.join(pastaDados, ".restaurando-"));
  try {
    const manifesto = await lerCopia(arquivo, { senha: opcoes.senha, destino: chegada });
    for (const banco of Object.keys(manifesto.bancos)) conferirBanco(path.join(chegada, banco));
    if (!opcoes.manterAcessos) encerrarAcessos(chegada);

    const carimbo = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
    let guardadoEm = `${path.resolve(pastaDados)}-antes-de-restaurar-${carimbo}`;
    for (let n = 2; fs.existsSync(guardadoEm); n++) guardadoEm = `${path.resolve(pastaDados)}-antes-de-restaurar-${carimbo}-${n}`;
    fs.mkdirSync(guardadoEm, { mode: 0o700 });

    let fase: Troca["fase"] = "guardando";
    try {
      anotar(pastaDados, guardadoEm, fase);
      moverTudo(pastaDados, guardadoEm);
      fase = "trocando";
      anotar(pastaDados, guardadoEm, fase);
      moverTudo(chegada, pastaDados);
      devolverPerfis(guardadoEm, pastaDados);
      // Daqui em diante os dados estão inteiros: quem ligar o app para conferir não deve desfazer nada.
      esquecerTroca(pastaDados);
      await opcoes.conferirDepois?.();
    } catch (erro) {
      try {
        desfazerTroca(pastaDados, guardadoEm, fase);
      } catch (falha) {
        throw new RestauracaoIncompleta(
          `A restauração falhou e não consegui devolver os dados de antes (${(falha as Error).message}).\n` +
            `Nada foi apagado: eles estão em ${guardadoEm}. Rode o comando de novo.`,
        );
      }
      throw erro;
    }
    return { manifesto, guardadoEm };
  } finally {
    fs.rmSync(chegada, { recursive: true, force: true });
  }
}

/** Os perfis de navegador de cada espaço não vão na cópia: seguem com o espaço que voltou. */
function devolverPerfis(de: string, para: string): void {
  const antes = path.join(de, "espacos");
  if (!fs.existsSync(antes)) return;
  for (const espaco of fs.readdirSync(antes)) {
    const perfis = path.join(antes, espaco, "computadores");
    const destino = path.join(para, "espacos", espaco);
    if (fs.existsSync(perfis) && fs.existsSync(destino) && !fs.existsSync(path.join(destino, "computadores"))) {
      fs.renameSync(perfis, path.join(destino, "computadores"));
    }
  }
}

function conferirBanco(caminho: string): void {
  // Aberto para escrita para os arquivos de apoio sumirem ao fechar.
  const db = new DatabaseSync(caminho);
  try {
    const { quick_check: resultado } = db.prepare("PRAGMA quick_check").get() as { quick_check: string };
    if (resultado !== "ok") throw new Error("Um banco de dados da cópia está estragado. Use outra cópia.");
  } finally {
    db.close();
  }
}

/** A cópia traz quem estava dentro naquele dia. O que foi encerrado ou cancelado depois não pode voltar a valer. */
function encerrarAcessos(pasta: string): void {
  const caminho = path.join(pasta, "central.db");
  if (!fs.existsSync(caminho)) return;
  const db = new DatabaseSync(caminho);
  try {
    const existe = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?");
    for (const [tabela, quais] of [["sessoes", ""], ["redefinicoes", ""], ["convites", " WHERE usado_em IS NULL"]]) {
      if (existe.get(tabela)) db.exec(`DELETE FROM ${tabela}${quais}`);
    }
  } finally {
    db.close();
  }
}

export async function conferirCopia(arquivo: string, senha?: string): Promise<Manifesto> {
  return lerCopia(arquivo, { senha });
}

export { estaCifrada };

// --- A cópia de todo dia ---

const HORAS_DE_PREFERENCIA = [3, 4, 2, 5, 1, 0, 23, 6, 22, 12, 13, 21, 7, 20, 8, 19, 14, 11, 15, 18, 16, 17, 9, 10];

/** A hora do dia com menos mensagens nas duas últimas semanas; empate fica de madrugada. */
export function horaMaisQuieta(pastaDados: string, agora = new Date()): number {
  const porHora = new Array<number>(24).fill(0);
  const desde = new Date(agora.getTime() - 14 * 24 * HORA).toISOString();
  for (const banco of listarDados(pastaDados).filter((a) => ehBanco(a) && a.endsWith("timobot.db"))) {
    try {
      const db = new DatabaseSync(path.join(pastaDados, banco), { readOnly: true });
      try {
        for (const linha of db.prepare("SELECT criada_em AS quando FROM mensagens WHERE criada_em > ?").iterate(desde)) {
          porHora[new Date(String(linha.quando)).getHours()]++;
        }
      } finally {
        db.close();
      }
    } catch {
      // Banco sem a tabela ou ocupado: não muda a escolha.
    }
  }
  const menor = Math.min(...porHora);
  return HORAS_DE_PREFERENCIA.find((h) => porHora[h] === menor) ?? 3;
}

export function estaNaHora(ultimaAutomatica: string | null, agora: Date, horaQuieta: number): boolean {
  if (!ultimaAutomatica) return true;
  const idade = agora.getTime() - Date.parse(ultimaAutomatica);
  // Máquina que passa a hora quieta desligada não pode ficar sem cópia.
  return idade >= 36 * HORA || (idade >= 20 * HORA && agora.getHours() === horaQuieta);
}

export class AgendaDeCopias {
  private relogio: NodeJS.Timeout | null = null;
  private fazendo: Promise<CopiaGuardada> | null = null;
  ultimoErro: string | null = null;

  constructor(
    private readonly pastaDados: string,
    private readonly versao: string,
    /** só há o que proteger depois da primeira conta */
    private readonly temConta: () => boolean,
    private readonly tempos = { primeiraEm: 2 * 60_000, confereACada: 10 * 60_000 },
  ) {}

  ultima(): string | null {
    return listarCopias(this.pastaDados)[0]?.criadaEm ?? null;
  }

  ligar(): void {
    const conferir = () => void this.conferir().catch(() => {});
    const depois = (ms: number) => {
      this.relogio = setTimeout(() => {
        conferir();
        depois(this.tempos.confereACada);
      }, ms);
      this.relogio.unref();
    };
    depois(this.tempos.primeiraEm);
  }

  async desligar(): Promise<void> {
    if (this.relogio) clearTimeout(this.relogio);
    this.relogio = null;
    await this.fazendo?.catch(() => {});
  }

  async conferir(agora = new Date()): Promise<void> {
    if (!this.temConta()) return;
    const ultima = listarCopias(this.pastaDados).find((c) => c.motivo === "automatica")?.criadaEm ?? null;
    if (estaNaHora(ultima, agora, horaMaisQuieta(this.pastaDados, agora))) await this.copiar("automatica", { agora });
  }

  /** Um pedido enquanto outra cópia está saindo recebe a mesma. */
  copiar(motivo: MotivoDaCopia, opcoes: { senha?: string; agora?: Date } = {}): Promise<CopiaGuardada> {
    this.fazendo ??= criarCopia(this.pastaDados, { motivo, versao: this.versao, ...opcoes })
      .then((copia) => {
        this.ultimoErro = null;
        return copia;
      })
      .catch((erro: unknown) => {
        this.ultimoErro = erro instanceof Error ? erro.message : "A cópia não saiu.";
        console.error("Falha na cópia de segurança:", this.ultimoErro);
        throw erro;
      })
      .finally(() => (this.fazendo = null));
    return this.fazendo;
  }
}
