// Adaptado de OpenMausBot (Apache-2.0): server/zip-archive.ts
import { crc32, inflateRawSync } from "node:zlib";
export interface ZipMember {
  name: string;
  compression: 0 | 8;
  crc: number;
  compressedBytes: number;
  uncompressedBytes: number;
  localHeaderOffset: number;
  externalAttributes: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const MAX_EOCD_BYTES = 22 + 0xffff;
const UNIX_TYPE_MASK = 0o170000;
const UNIX_FILE = 0o100000;
const UNIX_DIRECTORY = 0o040000;

export interface ZipRecord {
  name: string;
  uncompressedBytes: number;
  member: ZipMember | null;
}

function endOfDirectory(tail: Buffer, tailOffset: number): { entryCount: number; directoryBytes: number; directoryOffset: number } {
  let eocd = -1;
  for (let cursor = tail.length - 22; cursor >= 0; cursor -= 1) {
    if (
      tail.readUInt32LE(cursor) === EOCD_SIGNATURE
      && cursor + 22 + tail.readUInt16LE(cursor + 20) === tail.length
    ) {
      eocd = cursor;
      break;
    }
  }
  if (eocd < 0) throw new Error("The verified archive has no valid ZIP directory.");
  const disk = tail.readUInt16LE(eocd + 4);
  const directoryDisk = tail.readUInt16LE(eocd + 6);
  const diskEntries = tail.readUInt16LE(eocd + 8);
  const entryCount = tail.readUInt16LE(eocd + 10);
  const directoryBytes = tail.readUInt32LE(eocd + 12);
  const directoryOffset = tail.readUInt32LE(eocd + 16);
  if (
    disk !== 0 || directoryDisk !== 0 || diskEntries !== entryCount
    || directoryBytes === 0xffffffff || directoryOffset === 0xffffffff
    || directoryOffset + directoryBytes > tailOffset + eocd
  ) throw new Error("The verified archive uses an unsupported ZIP layout.");
  return { entryCount, directoryBytes, directoryOffset };
}

/** At most `limit` records from the start of a central directory. */
function directoryRecords(directory: Buffer, limit: number): ZipRecord[] {
  const records: ZipRecord[] = [];
  let cursor = 0;
  while (cursor < directory.length && records.length < limit) {
    if (cursor + 46 > directory.length || directory.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
      throw new Error("The verified archive directory is invalid.");
    }
    const flags = directory.readUInt16LE(cursor + 8);
    const compression = directory.readUInt16LE(cursor + 10);
    const compressedBytes = directory.readUInt32LE(cursor + 20);
    const uncompressedBytes = directory.readUInt32LE(cursor + 24);
    const nameBytes = directory.readUInt16LE(cursor + 28);
    const extraBytes = directory.readUInt16LE(cursor + 30);
    const commentBytes = directory.readUInt16LE(cursor + 32);
    const startDisk = directory.readUInt16LE(cursor + 34);
    const externalAttributes = directory.readUInt32LE(cursor + 38);
    const localHeaderOffset = directory.readUInt32LE(cursor + 42);
    const next = cursor + 46 + nameBytes + extraBytes + commentBytes;
    if (next > directory.length) throw new Error("The verified archive directory is invalid.");
    const name = directory.subarray(cursor + 46, cursor + 46 + nameBytes).toString("utf8");
    const plain = startDisk === 0 && (flags & 1) === 0
      && compressedBytes !== 0xffffffff && uncompressedBytes !== 0xffffffff
      && localHeaderOffset !== 0xffffffff;
    records.push({
      name,
      uncompressedBytes,
      member: plain && (compression === 0 || compression === 8)
        ? { name, crc: directory.readUInt32LE(cursor + 16), compression, compressedBytes, uncompressedBytes, localHeaderOffset, externalAttributes }
        : null,
    });
    cursor = next;
  }
  return records;
}

function localHeaderLengths(header: Buffer, entry: ZipMember): { nameBytes: number; extraBytes: number } {
  if (
    header.readUInt32LE(0) !== LOCAL_SIGNATURE
    || header.readUInt16LE(8) !== entry.compression
    || (header.readUInt16LE(6) & 1) !== 0
  ) throw new Error("A verified archive member header is invalid.");
  return { nameBytes: header.readUInt16LE(26), extraBytes: header.readUInt16LE(28) };
}
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|conin\$|conout\$|clock\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3]) *(?:\..*)?$/iu;
// A backslash, `:` (a drive or an NTFS stream) and the other characters Windows refuses in a name.
const UNSAFE_CHARACTER = /[\\:<>"|?*]/u;

/** A relative, `/`-separated path every platform can hold as plain files: no empty, `.` or `..` segment, no drive,
 * stream, device name or Windows-forbidden character, and no segment ending in a dot or a space. */
export function safeArchivePath(name: string): boolean {
  if (!name || name.startsWith("/") || UNSAFE_CHARACTER.test(name)) return false;
  if ([...name].some((character) => (character.codePointAt(0) ?? 0) < 0x20)) return false;
  return name.split("/").every((segment) => segment !== "" && segment !== "." && segment !== ".."
    && !segment.endsWith(".") && !segment.endsWith(" ") && !WINDOWS_DEVICE.test(segment));
}

export type Arquivos = Map<string, Buffer>;
export const MB = 1024 ** 2;

export function abrirZip(zip: Buffer, github = false, pasta = ""): Arquivos {
  try {
    const inicio = Math.max(0, zip.length - MAX_EOCD_BYTES);
    const { entryCount, directoryBytes, directoryOffset } = endOfDirectory(zip.subarray(inicio), inicio);
    const limite = github ? 20_000 : 400;
    if (entryCount > limite || directoryBytes > 4 * MB || zip.length > (github ? 64 : 16) * MB) throw Error();
    const entradas = directoryRecords(zip.subarray(directoryOffset, directoryOffset + directoryBytes), limite + 1);
    if (entradas.length !== entryCount) throw Error();
    const raizes = new Set(entradas.filter(e => /\/SKILL\.md$/i.test(e.name)).map(e => e.name.slice(0,-8)));
    const vistos = new Set<string>();
    const arquivos: Arquivos = new Map();
    let total = 0;
    for (const { member: item } of entradas) {
      if (!item) throw Error();
      const dir = item.name.endsWith("/");
      const nome = dir ? item.name.slice(0, -1) : item.name;
      const tipo = (item.externalAttributes >>> 16) & UNIX_TYPE_MASK;
      const chave = nome.normalize().toLowerCase();
      if (!safeArchivePath(nome) || vistos.has(chave) || (tipo && tipo !== (dir ? UNIX_DIRECTORY : UNIX_FILE))) throw Error();
      vistos.add(chave);
      if (dir || /(^|\/)(__MACOSX|\.DS_Store)(\/|$)/.test(nome)) continue;
      const caminho = github ? nome.split("/").slice(1).join("/") : nome;
      if (pasta && !caminho.startsWith(pasta + "/")) continue;
      // Repositórios também trazem vídeos, documentação e código que não fazem parte das skills.
      if (github) {
        let pai = nome.slice(0, nome.lastIndexOf("/") + 1);
        while (pai && !raizes.has(pai)) pai = pai.slice(0,pai.lastIndexOf("/",pai.length-2)+1);
        if (!pai) continue;
      }
      total += item.uncompressedBytes;
      if (nome.length > 2048 || item.uncompressedBytes > 2 * MB || total > (github ? 64 : 16) * MB || (!github && arquivos.size >= 200)) throw Error();
      const pos = item.localHeaderOffset;
      const { nameBytes, extraBytes } = localHeaderLengths(zip.subarray(pos, pos + 30), item);
      if (zip.subarray(pos + 30, pos + 30 + nameBytes).toString() !== item.name) throw Error();
      const de = pos + 30 + nameBytes + extraBytes;
      if (de + item.compressedBytes > directoryOffset) throw Error();
      const dados = zip.subarray(de, de + item.compressedBytes);
      const bytes = item.compression === 8 ? inflateRawSync(dados, { maxOutputLength: Math.max(1, item.uncompressedBytes) }) : dados;
      if (bytes.length !== item.uncompressedBytes || crc32(bytes) !== item.crc) throw Error();
      // Uma prévia pequena não deve manter o ZIP inteiro na memória.
      arquivos.set(caminho, item.compression === 0 ? Buffer.from(bytes) : bytes);
    }
    return arquivos;
  } catch {
    throw Error("Pacote inválido ou inseguro. Use até 200 arquivos, 2 MB por arquivo e 16 MB no total, sem atalhos.");
  }
}
