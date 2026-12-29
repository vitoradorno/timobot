import { Unzip, UnzipInflate, UnzipPassThrough } from "fflate";
import { ErroDocumento } from "./erros.ts";

export const MAX_ENTRADAS_ZIP = 2_000;
export const MAX_ARQUIVO_BYTES = 100 * 1024 * 1024;
export const MOTIVO_ARQUIVO_GRANDE = "Arquivo maior que 100 MB. Baixe para abrir no seu computador.";
export const MAX_BYTES_DESCOMPRIMIDOS = 200 * 1024 * 1024;
const ASSINATURA_OLE2 = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const MARCA_CRIPTOGRAFIA_UTF16 = Buffer.from("EncryptedPackage", "utf16le");
const MARCA_INFO_CRIPTO_UTF16 = Buffer.from("EncryptionInfo", "utf16le");

export interface ArquivoZipSeguro {
  entradas: Map<string, Uint8Array>;
  lerTexto(caminho: string): string | null;
  lerBytes(caminho: string): Uint8Array | null;
  listar(prefixo?: string): string[];
}

export function ehOle2(bytes: Uint8Array): boolean {
  if (bytes.length < ASSINATURA_OLE2.length) return false;
  for (let i = 0; i < ASSINATURA_OLE2.length; i++) {
    if (bytes[i] !== ASSINATURA_OLE2[i]) return false;
  }
  return true;
}

export function pareceCriptografadoOle2(bytes: Uint8Array): boolean {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return buf.includes(MARCA_CRIPTOGRAFIA_UTF16) || buf.includes(MARCA_INFO_CRIPTO_UTF16);
}

/** Valida e normaliza um caminho interno do ZIP. Recusa qualquer tentativa de sair da raiz. */
export function validarCaminhoZip(bruto: string): string {
  if (!bruto || bruto.includes("\0")) {
    throw new ErroDocumento("seguranca", "Este arquivo tem caminhos inválidos e foi bloqueado por segurança.");
  }
  const normalizado = bruto.replace(/\\/g, "/");
  if (normalizado.startsWith("/") || /^[a-zA-Z]:/.test(normalizado)) {
    throw new ErroDocumento("seguranca", "Este arquivo tem um caminho fora da pasta e foi bloqueado por segurança.");
  }
  const partes = normalizado.split("/");
  const limpas: string[] = [];
  for (const parte of partes) {
    if (!parte || parte === ".") continue;
    if (parte === "..") {
      throw new ErroDocumento("seguranca", "Este arquivo tenta sair da pasta interna e foi bloqueado por segurança.");
    }
    limpas.push(parte);
  }
  return limpas.join("/");
}

/** Inspeciona o diretório central do ZIP antes de descomprimir para barrar senha, zip bomba e caminhos perigosos. */
function inspecionarDiretorioCentral(bytes: Uint8Array, maxEntradas: number, maxBytes: number): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 22) {
    throw new ErroDocumento("invalido", "O arquivo está incompleto ou corrompido.");
  }

  // Procura End of Central Directory (0x06054b50) nos últimos 65 KB.
  const minPos = Math.max(0, bytes.length - 65_557);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new ErroDocumento("invalido", "O arquivo não tem estrutura válida ou está corrompido.");
  }

  const totalEntradas = view.getUint16(eocd + 10, true);
  const tamanhoCd = view.getUint32(eocd + 12, true);
  const offsetCd = view.getUint32(eocd + 16, true);

  if (totalEntradas > maxEntradas) {
    throw new ErroDocumento(
      "seguranca",
      `Este arquivo tem mais de ${maxEntradas.toLocaleString("pt-BR")} partes internas e não pode ser aberto.`,
    );
  }
  if (offsetCd > bytes.length || offsetCd + tamanhoCd > bytes.length) {
    throw new ErroDocumento("invalido", "A estrutura interna do arquivo está corrompida.");
  }

  const decodificador = new TextDecoder("utf-8", { fatal: false });
  let pos = offsetCd;
  let entradasVistas = 0;
  let totalDeclarado = 0;

  while (pos + 46 <= offsetCd + tamanhoCd && entradasVistas < totalEntradas) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const flags = view.getUint16(pos + 8, true);
    if ((flags & 0x0001) !== 0) {
      throw new ErroDocumento("senha", "Este arquivo tem senha.");
    }
    const tamanhoDescomprimido = view.getUint32(pos + 24, true);
    const tamNome = view.getUint16(pos + 28, true);
    const tamExtra = view.getUint16(pos + 30, true);
    const tamComentario = view.getUint16(pos + 32, true);
    const fimHeader = pos + 46 + tamNome + tamExtra + tamComentario;
    if (fimHeader > bytes.length) {
      throw new ErroDocumento("invalido", "A estrutura interna do arquivo está corrompida.");
    }

    const nome = decodificador.decode(bytes.subarray(pos + 46, pos + 46 + tamNome));
    if (nome && !nome.endsWith("/")) {
      validarCaminhoZip(nome);
    }

    totalDeclarado += tamanhoDescomprimido;
    if (totalDeclarado > maxBytes) {
      throw new ErroDocumento(
        "seguranca",
        "Este arquivo expande além do limite de segurança de 200 MB e foi bloqueado.",
      );
    }

    entradasVistas++;
    pos = fimHeader;
  }

  if (entradasVistas > maxEntradas) {
    throw new ErroDocumento("seguranca", "Este arquivo tem partes demais e foi bloqueado.");
  }
}

/**
 * Abre um ZIP (xlsx, docx, pptx) com travas reais de quantidade de entradas, tamanho descomprimido em fluxo,
 * proteção contra saída de pasta e detecção de senha.
 */
export function abrirZipSeguro(
  bytes: Uint8Array,
  opcoes?: { maxEntradas?: number; maxBytes?: number; extensao?: string },
): ArquivoZipSeguro {
  const maxEntradas = opcoes?.maxEntradas ?? MAX_ENTRADAS_ZIP;
  const maxBytes = opcoes?.maxBytes ?? MAX_BYTES_DESCOMPRIMIDOS;

  if (ehOle2(bytes)) {
    if (pareceCriptografadoOle2(bytes)) {
      throw new ErroDocumento("senha", "Este arquivo tem senha.");
    }
    const ext = (opcoes?.extensao ?? "").toLowerCase();
    if (ext === ".xls") {
      throw new ErroDocumento("antigo", "Formato antigo do Excel (.xls). Salve como .xlsx para ver aqui.");
    }
    if (ext === ".doc") {
      throw new ErroDocumento("antigo", "Formato antigo do Word (.doc). Salve como .docx para ver aqui.");
    }
    if (ext === ".ppt") {
      throw new ErroDocumento("antigo", "Formato antigo do PowerPoint (.ppt). Salve como .pptx para ver aqui.");
    }
    throw new ErroDocumento("invalido", "Este arquivo está em um formato antigo ou criptografado.");
  }

  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new ErroDocumento("invalido", "O arquivo está corrompido ou não corresponde ao formato esperado.");
  }

  inspecionarDiretorioCentral(bytes, maxEntradas, maxBytes);

  const entradas = new Map<string, Uint8Array>();
  let totalEntradas = 0;
  let totalBytes = 0;
  let erroEncontrado: Error | null = null;

  const unzip = new Unzip((arquivo) => {
    if (erroEncontrado) return;
    if (arquivo.name.endsWith("/")) return;

    totalEntradas++;
    if (totalEntradas > maxEntradas) {
      erroEncontrado = new ErroDocumento("seguranca", "Este arquivo tem partes demais e foi bloqueado.");
      return;
    }

    let caminhoSeguro: string;
    try {
      caminhoSeguro = validarCaminhoZip(arquivo.name);
    } catch (e) {
      erroEncontrado = e instanceof Error ? e : new ErroDocumento("seguranca", "Caminho inválido no arquivo.");
      return;
    }

    const pedacos: Uint8Array[] = [];
    let tamanhoArquivo = 0;
    arquivo.ondata = (err, pedaco, fim) => {
      if (erroEncontrado) return;
      if (err) {
        erroEncontrado = new ErroDocumento("invalido", "O arquivo está corrompido e não pôde ser descomprimido.");
        return;
      }
      totalBytes += pedaco.byteLength;
      tamanhoArquivo += pedaco.byteLength;
      if (totalBytes > maxBytes) {
        erroEncontrado = new ErroDocumento(
          "seguranca",
          "Este arquivo expande além do limite de segurança de 200 MB e foi bloqueado.",
        );
        return;
      }
      if (pedaco.byteLength > 0) {
        pedacos.push(pedaco);
      }
      if (fim) {
        const junto = new Uint8Array(tamanhoArquivo);
        let offset = 0;
        for (const p of pedacos) {
          junto.set(p, offset);
          offset += p.byteLength;
        }
        entradas.set(caminhoSeguro, junto);
      }
    };
    arquivo.start();
  });

  unzip.register(UnzipInflate);
  unzip.register(UnzipPassThrough);

  try {
    // Envia em fatias de 64 KB para interromper rápido se estourar o limite de descompressão.
    const fatia = 64 * 1024;
    for (let pos = 0; pos < bytes.length; pos += fatia) {
      if (erroEncontrado) break;
      const fim = pos + fatia >= bytes.length;
      unzip.push(bytes.subarray(pos, Math.min(pos + fatia, bytes.length)), fim);
    }
  } catch (e) {
    if (erroEncontrado) throw erroEncontrado;
    if (e instanceof ErroDocumento) throw e;
    throw new ErroDocumento("invalido", "O arquivo está corrompido e não pôde ser aberto.");
  }

  if (erroEncontrado) {
    throw erroEncontrado;
  }

  const decodificador = new TextDecoder("utf-8", { fatal: false });
  const mapaMinusculo = new Map<string, string>();
  for (const chave of entradas.keys()) {
    mapaMinusculo.set(chave.toLowerCase(), chave);
  }

  const resolver = (caminho: string): string | null => {
    const limpo = caminho.replace(/^\/+/, "");
    if (entradas.has(limpo)) return limpo;
    return mapaMinusculo.get(limpo.toLowerCase()) ?? null;
  };

  return {
    entradas,
    lerBytes(caminho: string): Uint8Array | null {
      const real = resolver(caminho);
      return real ? (entradas.get(real) ?? null) : null;
    },
    lerTexto(caminho: string): string | null {
      const b = this.lerBytes(caminho);
      if (!b) return null;
      return decodificador.decode(b);
    },
    listar(prefixo = ""): string[] {
      const pref = prefixo.toLowerCase();
      return [...entradas.keys()].filter((k) => !pref || k.toLowerCase().startsWith(pref));
    },
  };
}
