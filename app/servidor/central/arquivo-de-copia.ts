import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable, Transform } from "node:stream";
import zlib from "node:zlib";

/**
 * O arquivo de uma cópia é um `.tar.gz` comum, que dá para abrir com qualquer programa. O último item, `MANIFESTO.json`,
 * guarda o SHA-256 de cada arquivo: sem ele ou com soma diferente, a cópia veio cortada ou alterada.
 *
 * Com senha, o `.tar.gz` inteiro vai cifrado: `TIMOCIFRA1`, sal (16), vetor (12), dados, selo (16). scrypt + AES-256-GCM.
 */
export const MANIFESTO = "MANIFESTO.json";
const MARCA = Buffer.from("TIMOCIFRA1");
const BLOCO = 512;
const CABECALHO_CIFRADO = MARCA.length + 16 + 12;
/** Sem seguir atalho e sem ficar preso num cano. */
export const SO_LER_SEM_SEGUIR = fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK;

/** O Windows não tem `O_NOFOLLOW` e abriria o alvo do atalho: lá, olha antes de abrir. */
export function recusarAtalho(caminho: string): void {
  if (!fs.constants.O_NOFOLLOW && fs.lstatSync(caminho).isSymbolicLink()) throw Object.assign(new Error("Atalho não se segue."), { code: "ELOOP" });
}

/** Ao abrir uma cópia, o que o disco precisa continuar tendo livre. */
const FOLGA_AO_ABRIR = 100 * 1024 ** 2;
/** A lista de uma cópia e o nome longo de um item cabem com muita sobra; acima disso, o arquivo foi montado para estourar. */
const MAIOR_LISTA = 64 * 1024 ** 2;

export interface Manifesto {
  formato: 1;
  versao: string;
  criadaEm: string;
  motivo: string;
  /** versão do formato de cada banco, para saber se uma versão mais antiga do app consegue abrir */
  bancos: Record<string, number>;
  arquivos: Record<string, string>;
}

export interface Item {
  /** caminho dentro da cópia, com `/` */
  nome: string;
  /** onde o conteúdo está agora */
  origem: string;
  /** tamanho de quando foi preso: menor que isso na leitura, o arquivo foi reescrito */
  tamanho?: number;
}

export class CopiaEstragada extends Error {}
export class ArquivoMudou extends Error {}

/** Garante no disco os nomes criados ou movidos dentro da pasta. */
export function fixarPasta(pasta: string): void {
  // O Windows não deixa firmar uma pasta: o próprio NTFS guarda os nomes num diário.
  if (process.platform === "win32") return;
  const fd = fs.openSync(pasta, "r");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

export async function gravarCopia(
  destino: string,
  itens: Item[],
  dados: Omit<Manifesto, "arquivos" | "formato">,
  senha?: string,
): Promise<void> {
  const provisorio = `${destino}.parcial`;
  const manifesto: Manifesto = { formato: 1, ...dados, arquivos: {} };
  const gzip = zlib.createGzip({ level: 6 });
  // Fora do `try`: se já existe, é de outra cópia e não pode ser apagado aqui.
  const fd = fs.openSync(provisorio, "wx", 0o600);
  let saida: fs.WriteStream | null = null;
  try {
    if (fs.existsSync(destino)) throw Object.assign(new Error("Já existe uma cópia com este nome."), { code: "EEXIST" });
    saida = fs.createWriteStream(provisorio, { fd, flush: true });
    if (senha) {
      const sal = crypto.randomBytes(16);
      const vetor = crypto.randomBytes(12);
      const cifra = crypto.createCipheriv("aes-256-gcm", derivar(senha, sal), vetor);
      let comecou = false;
      const lacrar = new Transform({
        transform(pedaco: Buffer, _codificacao, pronto) {
          if (!comecou) this.push(Buffer.concat([MARCA, sal, vetor]));
          comecou = true;
          pronto(null, cifra.update(pedaco));
        },
        flush(pronto) {
          this.push(cifra.final());
          pronto(null, cifra.getAuthTag());
        },
      });
      await pipeline(Readable.from(tar(itens, manifesto)), gzip, lacrar, saida);
    } else {
      await pipeline(Readable.from(tar(itens, manifesto)), gzip, saida);
    }
    fs.renameSync(provisorio, destino);
    fixarPasta(path.dirname(destino));
  } catch (erro) {
    if (!saida) fs.closeSync(fd);
    fs.rmSync(provisorio, { force: true });
    throw erro;
  }
}

async function* tar(itens: Item[], manifesto: Manifesto): AsyncGenerator<Buffer> {
  for (const { nome, origem, tamanho: esperado = 0 } of itens) {
    recusarAtalho(origem);
    const arquivo = await fs.promises.open(origem, SO_LER_SEM_SEGUIR);
    try {
      const estado = await arquivo.stat();
      const { size, mtimeMs } = estado;
      if (!estado.isFile() || size < esperado) throw new ArquivoMudou(nome);
      yield* cabecalho(nome, size, mtimeMs);
      const soma = crypto.createHash("sha256");
      const pedaco = Buffer.alloc(1 << 20);
      for (let lido = 0; lido < size; ) {
        const quanto = Math.min(pedaco.length, size - lido);
        const { bytesRead } = await arquivo.read(pedaco, 0, quanto, lido);
        if (!bytesRead) throw new ArquivoMudou(nome);
        const parte = Buffer.from(pedaco.subarray(0, bytesRead));
        soma.update(parte);
        lido += parte.length;
        yield parte;
      }
      if (size % BLOCO) yield Buffer.alloc(BLOCO - (size % BLOCO));
      manifesto.arquivos[nome] = soma.digest("hex");
    } finally {
      await arquivo.close();
    }
  }
  const texto = Buffer.from(JSON.stringify(manifesto));
  yield* cabecalho(MANIFESTO, texto.length, Date.now());
  yield texto;
  if (texto.length % BLOCO) yield Buffer.alloc(BLOCO - (texto.length % BLOCO));
  yield Buffer.alloc(BLOCO * 2);
}

/** Nome que não cabe nos 100 bytes do formato antigo, ou que tem acento, vai num registro `x` (pax) antes. */
function* cabecalho(nome: string, tamanho: number, mtimeMs: number): Generator<Buffer> {
  const curto = Buffer.byteLength(nome) <= 100 && /^[\x20-\x7e]*$/.test(nome);
  if (!curto) {
    const registro = registroPax("path", nome);
    yield bloco("PaxHeader", registro.length, mtimeMs, "x");
    yield registro;
    if (registro.length % BLOCO) yield Buffer.alloc(BLOCO - (registro.length % BLOCO));
  }
  yield bloco(curto ? nome : "nome-no-pax", tamanho, mtimeMs, "0");
}

function registroPax(chave: string, valor: string): Buffer {
  const resto = ` ${chave}=${valor}\n`;
  let tamanho = Buffer.byteLength(resto);
  while (String(tamanho).length + Buffer.byteLength(resto) !== tamanho) tamanho = String(tamanho).length + Buffer.byteLength(resto);
  return Buffer.from(`${tamanho}${resto}`);
}

function bloco(nome: string, tamanho: number, mtimeMs: number, tipo: string): Buffer {
  const b = Buffer.alloc(BLOCO);
  const octal = (valor: number, inicio: number, largura: number) => b.write(valor.toString(8).padStart(largura - 1, "0"), inicio, "ascii");
  b.write(nome, 0, 100, "utf8");
  octal(0o600, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  octal(tamanho, 124, 12);
  octal(Math.floor(mtimeMs / 1000), 136, 12);
  b.fill(" ", 148, 156);
  b.write(tipo, 156, "ascii");
  b.write("ustar\u000000", 257, "ascii");
  const soma = b.reduce((total, byte) => total + byte, 0);
  b.write(`${soma.toString(8).padStart(6, "0")}\u0000 `, 148, "ascii");
  return b;
}

function derivar(senha: string, sal: Buffer): Buffer {
  return crypto.scryptSync(senha, sal, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

export function estaCifrada(arquivo: string): boolean {
  const comeco = Buffer.alloc(MARCA.length);
  const fd = fs.openSync(arquivo, "r");
  try {
    fs.readSync(fd, comeco, 0, comeco.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  return comeco.equals(MARCA);
}

/** O conteúdo decifrado. Com senha errada ou arquivo mexido, o erro só aparece no fim: nada se aproveita antes disso. */
function abrir(arquivo: string, senha?: string): { fontes: [fs.ReadStream, ...Transform[]] } {
  if (!estaCifrada(arquivo)) return { fontes: [fs.createReadStream(arquivo)] };
  if (!senha) throw new CopiaEstragada("Esta cópia tem senha. Informe a senha para abrir.");
  const tamanho = fs.statSync(arquivo).size;
  if (tamanho < CABECALHO_CIFRADO + 16) throw new CopiaEstragada("A cópia está incompleta.");
  const fd = fs.openSync(arquivo, "r");
  const inicio = Buffer.alloc(CABECALHO_CIFRADO);
  const selo = Buffer.alloc(16);
  try {
    fs.readSync(fd, inicio, 0, inicio.length, 0);
    fs.readSync(fd, selo, 0, selo.length, tamanho - selo.length);
  } finally {
    fs.closeSync(fd);
  }
  const sal = inicio.subarray(MARCA.length, MARCA.length + 16);
  const cifra = crypto.createDecipheriv("aes-256-gcm", derivar(senha, sal), inicio.subarray(MARCA.length + 16));
  cifra.setAuthTag(selo);
  return { fontes: [fs.createReadStream(arquivo, { start: CABECALHO_CIFRADO, end: tamanho - selo.length - 1 }), cifra] };
}

/**
 * Lê a cópia inteira, conferindo cada soma. Com `destino`, grava os arquivos ali (a pasta precisa estar vazia);
 * sem ele, só confere.
 */
export async function lerCopia(arquivo: string, opcoes: { senha?: string; destino?: string } = {}): Promise<Manifesto> {
  const somas = new Map<string, string>();
  let manifesto: Manifesto | null = null;
  // Poucos megas comprimidos podem virar o disco inteiro: o que vai ser gravado tem teto.
  let cabem = Infinity;
  if (opcoes.destino) {
    const disco = fs.statfsSync(opcoes.destino);
    cabem = disco.bavail * disco.bsize - FOLGA_AO_ABRIR;
  }

  const consumir = async (fluxo: AsyncIterable<Buffer>) => {
    const leitor = new Leitor(fluxo);
    let nomeLongo: string | null = null;
    for (;;) {
      const topo = await leitor.exatamente(BLOCO);
      if (topo.every((byte) => byte === 0)) break;
      const tamanho = Number.parseInt(topo.toString("ascii", 124, 136).replace(/\0.*$/, "").trim(), 8);
      const tipo = topo.toString("ascii", 156, 157);
      if (!Number.isSafeInteger(tamanho) || tamanho < 0) throw new CopiaEstragada("A cópia está estragada.");
      const sobra = tamanho % BLOCO ? BLOCO - (tamanho % BLOCO) : 0;
      if (tipo === "x") {
        if (tamanho > MAIOR_LISTA) throw new CopiaEstragada("A cópia está estragada.");
        const registro = (await leitor.exatamente(tamanho)).toString("utf8");
        await leitor.exatamente(sobra);
        nomeLongo = /^\d+ path=([^\n]*)\n/.exec(registro)?.[1] ?? null;
        continue;
      }
      const nome: string = nomeLongo ?? topo.toString("utf8", 0, 100).replace(/\0.*$/, "");
      nomeLongo = null;
      if (tipo !== "0" && tipo !== "\0") throw new CopiaEstragada(`A cópia traz um item que não é arquivo: ${nome}`);
      conferirNome(nome);
      if (nome === MANIFESTO) {
        if (tamanho > MAIOR_LISTA) throw new CopiaEstragada("A cópia está estragada.");
        manifesto = JSON.parse((await leitor.exatamente(tamanho)).toString("utf8")) as Manifesto;
        await leitor.exatamente(sobra);
        continue;
      }
      const soma = crypto.createHash("sha256");
      let saida: fs.promises.FileHandle | null = null;
      if (opcoes.destino) {
        cabem -= tamanho;
        if (cabem < 0) throw new CopiaEstragada("A cópia, depois de aberta, não cabe no disco. Libere espaço e tente de novo.");
        const alvo = path.join(opcoes.destino, nome);
        await fs.promises.mkdir(path.dirname(alvo), { recursive: true, mode: 0o700 });
        saida = await fs.promises.open(alvo, "wx", 0o600);
      }
      try {
        for (let falta = tamanho; falta > 0; ) {
          const parte = await leitor.ate(falta);
          soma.update(parte);
          await saida?.write(parte);
          falta -= parte.length;
        }
        await saida?.sync();
      } finally {
        await saida?.close();
      }
      await leitor.exatamente(sobra);
      somas.set(nome, soma.digest("hex"));
    }
    // O gzip e o selo da cifra só são conferidos quando o fluxo chega ao fim.
    await leitor.esgotar();
  };

  const { fontes } = abrir(arquivo, opcoes.senha);
  try {
    await pipeline([...fontes, zlib.createGunzip(), consumir] as unknown as [Readable, Transform]);
  } catch (erro) {
    if (erro instanceof CopiaEstragada) throw erro;
    const cifrada = fontes.length > 1;
    throw new CopiaEstragada(cifrada ? "A senha não confere, ou a cópia está estragada." : "A cópia está cortada ou estragada.");
  }

  const lido = manifesto as Manifesto | null;
  if (!lido || lido.formato !== 1) throw new CopiaEstragada("A cópia está incompleta: falta a lista do que ela deveria ter.");
  const esperados = Object.entries(lido.arquivos);
  if (esperados.length !== somas.size || esperados.some(([nome, soma]) => somas.get(nome) !== soma)) {
    throw new CopiaEstragada("A cópia está estragada: o conteúdo não bate com a lista.");
  }
  // Os bancos são abertos pelo caminho que a lista diz: só vale o de um arquivo que veio na cópia.
  for (const banco of Object.keys(lido.bancos ?? {})) {
    conferirNome(banco);
    if (!Object.hasOwn(lido.arquivos, banco)) throw new CopiaEstragada(`A cópia fala de um banco que não veio nela: ${banco}`);
  }
  return lido;
}

/** Nada de caminho que saia da pasta de destino. */
function conferirNome(nome: string): void {
  const partes = nome.split("/");
  if (!nome || path.isAbsolute(nome) || nome.includes("\\") || nome.includes("\0") || partes.some((p) => p === ".." || p === "." || p === "")) {
    throw new CopiaEstragada(`A cópia traz um caminho que não é aceito: ${nome}`);
  }
}

class Leitor {
  private resto: Buffer = Buffer.alloc(0);
  private readonly fonte: AsyncIterator<Buffer>;

  constructor(fluxo: AsyncIterable<Buffer>) {
    this.fonte = fluxo[Symbol.asyncIterator]();
  }

  private async encher(): Promise<void> {
    const { value, done } = await this.fonte.next();
    if (done) throw new CopiaEstragada("A cópia está cortada: acabou no meio.");
    this.resto = this.resto.length ? Buffer.concat([this.resto, value]) : value;
  }

  async exatamente(n: number): Promise<Buffer> {
    while (this.resto.length < n) await this.encher();
    const parte = this.resto.subarray(0, n);
    this.resto = this.resto.subarray(n);
    return parte;
  }

  async ate(n: number): Promise<Buffer> {
    if (!this.resto.length) await this.encher();
    return this.exatamente(Math.min(n, this.resto.length));
  }

  async esgotar(): Promise<void> {
    while (!(await this.fonte.next()).done) this.resto = Buffer.alloc(0);
  }
}
