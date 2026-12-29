import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { ArquivoDoComputador, PastaDoComputador } from "../../compartilhado/computador.ts";
import { inferirMime } from "../biblioteca.ts";
import { pastaDoBotVazia } from "./pasta-dados.ts";

export const LIMITE_ENVIO_ARQUIVO_BYTES = 25 * 1024 * 1024;
const MAX_ITENS_PASTA = 500;

export class ErroArquivo extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409 | 413,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

/**
 * Quebra um caminho relativo (`a/b/c.pdf`) em partes seguras.
 * Recusa caminho absoluto, barra invertida, byte nulo, `.` ou `..`.
 */
export function partesDoCaminho(bruto: string, opcoes: { permitirRaiz?: boolean } = {}): string[] {
  if (bruto.includes("\0")) throw new ErroArquivo(400, "Nome de caminho inválido.");
  if (bruto.startsWith("/") || bruto.startsWith("\\") || bruto.includes("\\")) {
    throw new ErroArquivo(403, "Use um caminho dentro da pasta do bot.");
  }
  const limpo = bruto.replace(/\/+$/, "");
  if (!limpo) {
    if (opcoes.permitirRaiz) return [];
    throw new ErroArquivo(400, "Informe o caminho do arquivo ou pasta.");
  }
  const partes = limpo.split("/");
  for (const parte of partes) {
    if (!parte || parte === "." || parte === "..") {
      throw new ErroArquivo(403, "Caminho fora da pasta do bot não é permitido.");
    }
  }
  return partes;
}

/**
 * O bot escreve o caminho do jeito que ele enxerga: "./x", "/trabalho/x" (dentro do computador dele)
 * ou o endereço completo da pasta. Aqui tudo vira o mesmo caminho relativo, com "/". Vazio é a raiz.
 */
export function caminhoNaPastaDoBot(pastaBot: string, bruto: string): string {
  const limpo = bruto.trim();
  if (limpo.includes("\0")) throw new ErroArquivo(400, "Nome de caminho inválido.");
  const semCaixa = /^\/trabalho(?=\/|$)/.test(limpo) ? limpo.slice("/trabalho".length).replace(/^\/+/, "") : limpo;
  const raizes = [path.resolve(pastaBot)];
  try {
    raizes.push(fs.realpathSync(pastaBot));
  } catch {
    // A pasta ainda não existe: vale só o endereço dado.
  }
  for (const raiz of raizes) {
    const alvo = path.resolve(raiz, semCaixa || ".");
    if (estaDentro(raiz, alvo)) return path.relative(raiz, alvo).split(path.sep).join("/");
  }
  throw new ErroArquivo(403, "Caminho fora da pasta do bot não é permitido.");
}

function raizRealDoBot(pastaBot: string): string {
  fs.mkdirSync(pastaBot, { recursive: true });
  return fs.realpathSync(pastaBot);
}

function estaDentro(raizReal: string, caminho: string): boolean {
  return caminho === raizReal || caminho.startsWith(raizReal + path.sep);
}

/**
 * Percorre cada componente dentro da raiz sem seguir nenhum atalho (symlink).
 * Evita que um atalho criado pelo bot escape da pasta.
 */
function percorrerSemAtalho(raizReal: string, partes: string[]): string {
  let atual = raizReal;
  for (const parte of partes) {
    const proximo = path.join(atual, parte);
    let st: fs.Stats;
    try {
      st = fs.lstatSync(proximo);
    } catch {
      throw new ErroArquivo(404, "Arquivo ou pasta não encontrado.");
    }
    if (st.isSymbolicLink()) {
      throw new ErroArquivo(403, "Atalhos simbólicos não podem ser acessados fora da pasta do bot.");
    }
    const real = fs.realpathSync(proximo);
    if (!estaDentro(raizReal, real)) {
      throw new ErroArquivo(403, "Caminho fora da pasta do bot não é permitido.");
    }
    atual = real;
  }
  return atual;
}

/**
 * Chama `fazer` com um caminho que continua apontando para a pasta conferida, mesmo que o bot
 * a troque por um atalho no meio. No Linux o descritor aberto prende a pasta de verdade.
 */
function naPasta<T>(raizReal: string, partes: string[], fazer: (dir: string) => T): T {
  const dir = percorrerSemAtalho(raizReal, partes);
  if (process.platform !== "linux") return fazer(dir);
  let fd: number;
  try {
    fd = fs.openSync(dir, fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW);
  } catch (erro) {
    const cod = (erro as NodeJS.ErrnoException).code;
    if (cod === "ENOENT") throw new ErroArquivo(404, "Arquivo ou pasta não encontrado.");
    throw new ErroArquivo(400, "O caminho informado não é uma pasta.");
  }
  try {
    const preso = `/proc/self/fd/${fd}`;
    if (!estaDentro(raizReal, fs.readlinkSync(preso))) {
      throw new ErroArquivo(403, "Caminho fora da pasta do bot não é permitido.");
    }
    return fazer(preso);
  } finally {
    fs.closeSync(fd);
  }
}

function montarItem(partes: string[], st: fs.Stats): ArquivoDoComputador {
  const rel = partes.join("/");
  const nome = partes.at(-1)!;
  const pasta = st.isDirectory();
  return {
    caminho: rel,
    nome,
    tipo: pasta ? "pasta" : "arquivo",
    mime: pasta ? "inode/directory" : inferirMime(nome),
    tamanho: pasta ? 0 : st.size,
    alteradoEm: st.mtime.toISOString(),
  };
}

export function listarPastaBot(pastaBot: string, caminhoRelativo: string): PastaDoComputador {
  const raizReal = raizRealDoBot(pastaBot);
  const partes = partesDoCaminho(caminhoRelativo, { permitirRaiz: true });
  const itens: ArquivoDoComputador[] = [];
  let cortada = false;

  naPasta(raizReal, partes, (dir) => {
    for (const nome of fs.readdirSync(dir)) {
      let lst: fs.Stats;
      try {
        lst = fs.lstatSync(`${dir}/${nome}`);
      } catch {
        continue;
      }
      // Atalho nunca aparece: o app não segue nenhum, então abrir daria erro.
      if (!lst.isFile() && !lst.isDirectory()) continue;
      if (itens.length >= MAX_ITENS_PASTA) {
        cortada = true;
        break;
      }
      itens.push(montarItem([...partes, nome], lst));
    }
  });

  itens.sort((a, b) => {
    if (a.tipo !== b.tipo) return a.tipo === "pasta" ? -1 : 1;
    return a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" });
  });

  return { caminho: partes.join("/"), itens, cortada };
}

/**
 * Abre o arquivo com `O_NOFOLLOW` e confere o caminho real do próprio descritor (`/proc/self/fd`),
 * eliminando corrida entre conferir e abrir (TOCTOU).
 */
export function abrirArquivoBotParaLeitura(
  pastaBot: string,
  caminhoRelativo: string,
): { fd: number; nome: string; mime: string; tamanho: number } {
  const raizReal = raizRealDoBot(pastaBot);
  const partes = partesDoCaminho(caminhoRelativo);
  const pastaPai = percorrerSemAtalho(raizReal, partes.slice(0, -1));
  const nome = partes.at(-1)!;
  const alvo = path.join(pastaPai, nome);

  let fd: number;
  try {
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0);
    // O Windows não tem `O_NOFOLLOW`: abriria o alvo do atalho.
    if (!fs.constants.O_NOFOLLOW && fs.lstatSync(alvo).isSymbolicLink()) throw Object.assign(new Error("atalho"), { code: "ELOOP" });
    fd = fs.openSync(alvo, flags);
  } catch (erro) {
    const cod = (erro as NodeJS.ErrnoException).code;
    if (cod === "ELOOP") throw new ErroArquivo(403, "Atalhos simbólicos não são permitidos aqui.");
    if (cod === "ENOENT") throw new ErroArquivo(404, "Arquivo não encontrado.");
    if (cod === "EISDIR") throw new ErroArquivo(400, "O caminho informado é uma pasta.");
    throw new ErroArquivo(403, "Não foi possível abrir este arquivo.");
  }

  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) throw new ErroArquivo(400, "Só dá para baixar arquivos.");
    if (process.platform === "linux") {
      const realDoFd = fs.readlinkSync(`/proc/self/fd/${fd}`);
      if (!realDoFd.startsWith(raizReal + path.sep)) {
        throw new ErroArquivo(403, "Arquivo fora da pasta do bot não pode ser lido.");
      }
    }
    return { fd, nome, mime: inferirMime(nome), tamanho: st.size };
  } catch (erro) {
    try {
      fs.closeSync(fd);
    } catch {
      // Descritor já fechado.
    }
    throw erro;
  }
}

function sanitizarNomeArquivo(nomeBruto: string): string {
  let nome = nomeBruto;
  try {
    nome = decodeURIComponent(nomeBruto);
  } catch {
    nome = nomeBruto;
  }
  nome = nome.replace(/[\x00-\x1f\x7f]/g, "").replace(/[/\\]/g, "_").trim();
  if (!nome || nome === "." || nome === "..") {
    throw new ErroArquivo(400, "Informe um nome de arquivo válido.");
  }
  return nome.slice(0, 200);
}

/**
 * O navegador e a mesa do computador do bot entram pelo grupo: o que chega fechado para ele não abre lá dentro.
 * Quem fecha para o resto da máquina é a pasta de dados, que só o dono do serviço atravessa.
 */
const ARQUIVO_DO_BOT = 0o660;
const PASTA_DO_BOT = 0o770;

/** Grava o arquivo enviado sem sobrescrever existentes (`nome (2).pdf`) e sem seguir atalhos. */
export function salvarUploadNoBot(
  pastaBot: string,
  caminhoPasta: string,
  nomeBruto: string,
  bytes: Buffer,
): ArquivoDoComputador {
  if (bytes.length > LIMITE_ENVIO_ARQUIVO_BYTES) {
    throw new ErroArquivo(413, "Envie arquivos de até 25 MB.");
  }
  const raizReal = raizRealDoBot(pastaBot);
  const partesPasta = partesDoCaminho(caminhoPasta, { permitirRaiz: true });
  const original = sanitizarNomeArquivo(nomeBruto);
  const ext = path.extname(original);
  const base = ext ? original.slice(0, -ext.length) : original;
  const flags = fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY | (fs.constants.O_NOFOLLOW ?? 0);

  return naPasta(raizReal, partesPasta, (dir) => {
    for (let tentativa = 1; tentativa <= 200; tentativa++) {
      const candidato = tentativa === 1 ? original : `${base} (${tentativa})${ext}`;
      let fd: number;
      try {
        fd = fs.openSync(`${dir}/${candidato}`, flags, ARQUIVO_DO_BOT);
      } catch (erro) {
        const cod = (erro as NodeJS.ErrnoException).code;
        if (cod === "EEXIST") continue;
        if (cod === "ELOOP") throw new ErroArquivo(403, "Destino bloqueado por atalho simbólico.");
        throw new ErroArquivo(400, "Não foi possível gravar o arquivo.");
      }
      try {
        fs.writeFileSync(fd, bytes);
        return montarItem([...partesPasta, candidato], fs.fstatSync(fd));
      } finally {
        fs.closeSync(fd);
      }
    }
    throw new ErroArquivo(409, "Já existem muitos arquivos com este nome nesta pasta.");
  });
}

/**
 * Para o resto do app trazer um arquivo da pasta do bot (entregar na biblioteca, converter).
 * Nunca `copyFileSync` direto: o bot cria atalho para qualquer lugar da máquina.
 */
export function copiarDoBot(
  pastaBot: string, caminhoRelativo: string, destino: string, limiteBytes = Infinity,
): { nome: string; tamanho: number } {
  const { fd, nome, tamanho } = abrirArquivoBotParaLeitura(pastaBot, caminhoRelativo);
  try {
    if (tamanho > limiteBytes) throw new ErroArquivo(413, "O arquivo é grande demais.");
    const saida = fs.openSync(destino, "w", 0o644);
    try {
      const bloco = Buffer.allocUnsafe(1 << 20);
      for (let n = fs.readSync(fd, bloco); n > 0; n = fs.readSync(fd, bloco)) fs.writeFileSync(saida, bloco.subarray(0, n));
    } finally {
      fs.closeSync(saida);
    }
  } finally {
    fs.closeSync(fd);
  }
  return { nome, tamanho };
}

/** Lê um arquivo da pasta do bot para a memória, sem seguir atalho e com limite de tamanho. */
export function lerDoBot(pastaBot: string, caminhoRelativo: string, limiteBytes: number): Buffer {
  const { fd, tamanho } = abrirArquivoBotParaLeitura(pastaBot, caminhoRelativo);
  try {
    if (tamanho > limiteBytes) throw new ErroArquivo(413, "O arquivo é grande demais.");
    return fs.readFileSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/** Cria as subpastas que faltam e chama `escrever` com um lugar livre, tudo sem seguir atalho. */
function substituirNoBot(pastaBot: string, caminhoRelativo: string, escrever: (alvo: string, modo: number) => void): void {
  const raizReal = raizRealDoBot(pastaBot);
  const partes = partesDoCaminho(caminhoRelativo);
  for (let i = 1; i < partes.length; i++) {
    naPasta(raizReal, partes.slice(0, i - 1), (pai) => {
      try {
        fs.mkdirSync(`${pai}/${partes[i - 1]}`, { mode: PASTA_DO_BOT });
      } catch (erro) {
        if ((erro as NodeJS.ErrnoException).code !== "EEXIST") throw erro;
      }
    });
  }
  naPasta(raizReal, partes.slice(0, -1), (dir) => {
    const alvo = `${dir}/${partes.at(-1)!}`;
    const antes = lstatOuNada(alvo);
    if (antes?.isDirectory()) throw new ErroArquivo(409, "Já existe uma pasta com este nome.");
    // Escreve ao lado e só então troca de nome: se a escrita falhar, o que já existia fica como estava. A troca
    // toma o lugar de um atalho (ou link duro) deixado ali, sem escrever através dele.
    const provisorio = `${dir}/.tb-${crypto.randomBytes(8).toString("hex")}.tmp`;
    try {
      escrever(provisorio, antes?.isFile() ? antes.mode & 0o777 : ARQUIVO_DO_BOT);
      fs.renameSync(provisorio, alvo);
    } catch (erro) {
      fs.rmSync(provisorio, { force: true });
      throw erro;
    }
  });
}

/** Para o resto do app pôr um arquivo na pasta do bot (anexo da pessoa): cria as subpastas sem seguir atalho. */
export function copiarParaBot(pastaBot: string, caminhoRelativo: string, origem: string): void {
  substituirNoBot(pastaBot, caminhoRelativo, (alvo, modo) => {
    fs.copyFileSync(origem, alvo, fs.constants.COPYFILE_EXCL);
    // A cópia herda a permissão da origem, que o serviço guarda só para ele. Pelo descritor, como em `gravarNoBot`.
    const fd = fs.openSync(alvo, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    try {
      fs.fchmodSync(fd, modo);
    } finally {
      fs.closeSync(fd);
    }
  });
}

/** O mesmo, com o conteúdo na mão. Um arquivo que já existia continua com as permissões dele. */
export function gravarNoBot(pastaBot: string, caminhoRelativo: string, conteudo: string | Uint8Array): void {
  substituirNoBot(pastaBot, caminhoRelativo, (alvo, modo) => {
    const fd = fs.openSync(alvo, "wx");
    try {
      fs.writeFileSync(fd, conteudo);
      // Pelo descritor: o bot poderia trocar o nome por um atalho entre a escrita e o ajuste.
      fs.fchmodSync(fd, modo);
    } finally {
      fs.closeSync(fd);
    }
  });
}

export function criarPastaNoBot(pastaBot: string, caminhoRelativo: string): ArquivoDoComputador {
  const raizReal = raizRealDoBot(pastaBot);
  const partes = partesDoCaminho(caminhoRelativo);
  return naPasta(raizReal, partes.slice(0, -1), (pai) => {
    const destino = `${pai}/${partes.at(-1)!}`;
    try {
      fs.mkdirSync(destino, { mode: PASTA_DO_BOT });
    } catch (erro) {
      if ((erro as NodeJS.ErrnoException).code === "EEXIST") {
        throw new ErroArquivo(409, "Já existe um arquivo ou pasta com este nome.");
      }
      throw new ErroArquivo(400, "Não foi possível criar a pasta.");
    }
    return montarItem(partes, fs.lstatSync(destino));
  });
}

function lstatOuNada(caminho: string): fs.Stats | null {
  try {
    return fs.lstatSync(caminho);
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw erro;
  }
}

export function moverNoBot(pastaBot: string, caminhoOrigem: string, caminhoDestino: string): ArquivoDoComputador {
  const raizReal = raizRealDoBot(pastaBot);
  const partesOrigem = partesDoCaminho(caminhoOrigem);
  const partesDestino = partesDoCaminho(caminhoDestino);
  return naPasta(raizReal, partesOrigem.slice(0, -1), (paiOrigem) =>
    naPasta(raizReal, partesDestino.slice(0, -1), (paiDestino) => {
      const origem = `${paiOrigem}/${partesOrigem.at(-1)!}`;
      const destino = `${paiDestino}/${partesDestino.at(-1)!}`;
      const st = lstatOuNada(origem);
      if (!st) throw new ErroArquivo(404, "Arquivo ou pasta não encontrado.");
      if (st.isSymbolicLink()) throw new ErroArquivo(403, "Atalhos simbólicos não podem ser movidos.");
      const de = partesOrigem.join("/");
      const para = partesDestino.join("/");
      if (de === para) return montarItem(partesOrigem, st);
      if (para.startsWith(`${de}/`)) throw new ErroArquivo(400, "Não dá para mover uma pasta para dentro dela mesma.");
      if (lstatOuNada(destino)) throw new ErroArquivo(409, "Já existe um arquivo ou pasta com este nome no destino.");
      fs.renameSync(origem, destino);
      return montarItem(partesDestino, fs.lstatSync(destino));
    }),
  );
}

export function apagarNoBot(pastaBot: string, caminhoRelativo: string): { pastaFicouVazia: boolean } {
  const raizReal = raizRealDoBot(pastaBot);
  const partes = partesDoCaminho(caminhoRelativo);
  naPasta(raizReal, partes.slice(0, -1), (pai) => {
    const alvo = `${pai}/${partes.at(-1)!}`;
    const st = lstatOuNada(alvo);
    if (!st) throw new ErroArquivo(404, "Arquivo ou pasta não encontrado.");
    if (st.isDirectory()) fs.rmSync(alvo, { recursive: true, force: false });
    else fs.unlinkSync(alvo);
  });
  return { pastaFicouVazia: pastaDoBotVazia(raizReal) };
}

/** Content-Disposition compatível com nomes com acento e espaços (RFC 5987). */
export function cabecalhoDownload(nome: string): string {
  const ascii = nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._ -]/g, "_")
    .replace(/["\\]/g, "_") || "arquivo";
  const utf8 = encodeURIComponent(nome).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}
