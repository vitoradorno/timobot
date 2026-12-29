import fs from "node:fs";
import path from "node:path";
import { apagarPasta } from "../../apagar.ts";
import type { AuthenticationCreds, AuthenticationState, SignalDataSet, SignalDataTypeMap } from "baileys";
import { cifrarBuffer, decifrarBuffer } from "../cifra.ts";

export interface AdaptadorJsonBaileys {
  replacer: (key: string, value: unknown) => unknown;
  reviver: (key: string, value: unknown) => unknown;
}

export interface FerramentasSessaoBaileys {
  initAuthCreds: () => AuthenticationCreds;
  bufferJson: AdaptadorJsonBaileys;
  reviverAppStateSyncKey?: (valor: unknown) => SignalDataTypeMap["app-state-sync-key"];
}

function nomeArquivoSeguro(nome: string): string {
  return `${nome.replace(/\//g, "__").replace(/:/g, "-")}.enc`;
}

/**
 * Estado de autenticação multi-arquivo para o Baileys, com cada arquivo cifrado em AES-256-GCM
 * pela mesma chave do cofre (`cofre.chave`) e gravado de forma atômica (`.tmp` + `rename`).
 */
export async function criarEstadoSessaoCifrada(
  pastaSessao: string,
  chave: Buffer,
  ferramentas: FerramentasSessaoBaileys,
): Promise<{ state: AuthenticationState; saveCreds: () => Promise<void> }> {
  fs.mkdirSync(pastaSessao, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(pastaSessao, 0o700);
  } catch {
    // Ignora em sistemas sem permissão POSIX.
  }

  const caminhoDe = (nome: string) => path.join(pastaSessao, nomeArquivoSeguro(nome));

  const lerArquivo = <T>(nome: string): T | null => {
    const caminho = caminhoDe(nome);
    if (!fs.existsSync(caminho)) return null;
    const cifrado = fs.readFileSync(caminho);
    const aberto = decifrarBuffer(chave, cifrado).toString("utf8");
    return JSON.parse(aberto, ferramentas.bufferJson.reviver) as T;
  };

  const gravarArquivo = (nome: string, valor: unknown): void => {
    const caminho = caminhoDe(nome);
    const temporario = `${caminho}.${process.pid}.${Date.now()}.tmp`;
    const json = JSON.stringify(valor, ferramentas.bufferJson.replacer);
    const cifrado = cifrarBuffer(chave, Buffer.from(json, "utf8"));
    fs.writeFileSync(temporario, cifrado, { mode: 0o600 });
    fs.renameSync(temporario, caminho);
    try {
      fs.chmodSync(caminho, 0o600);
    } catch {
      // Ignora em sistemas sem permissão POSIX.
    }
  };

  const removerArquivo = (nome: string): void => {
    const caminho = caminhoDe(nome);
    if (fs.existsSync(caminho)) {
      fs.rmSync(caminho, { force: true });
    }
  };

  const creds = lerArquivo<AuthenticationCreds>("creds") ?? ferramentas.initAuthCreds();

  const state: AuthenticationState = {
    creds,
    keys: {
      get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
        const dados: Record<string, SignalDataTypeMap[T]> = {};
        for (const id of ids) {
          let valor = lerArquivo<SignalDataTypeMap[T]>(`${type}-${id}`);
          if (type === "app-state-sync-key" && valor && ferramentas.reviverAppStateSyncKey) {
            valor = ferramentas.reviverAppStateSyncKey(valor) as SignalDataTypeMap[T];
          }
          if (valor !== null) {
            dados[id] = valor;
          }
        }
        return dados;
      },
      set: async (conjunto: SignalDataSet) => {
        for (const categoria of Object.keys(conjunto) as Array<keyof SignalDataSet>) {
          const entradas = conjunto[categoria];
          if (!entradas) continue;
          for (const [id, valor] of Object.entries(entradas)) {
            const chaveArquivo = `${categoria}-${id}`;
            if (valor === null || valor === undefined) {
              removerArquivo(chaveArquivo);
            } else {
              gravarArquivo(chaveArquivo, valor);
            }
          }
        }
      },
      clear: async () => {
        limparPastaSessao(pastaSessao);
        fs.mkdirSync(pastaSessao, { recursive: true, mode: 0o700 });
      },
    },
  };

  return {
    state,
    saveCreds: async () => {
      gravarArquivo("creds", state.creds);
    },
  };
}

export function limparPastaSessao(pastaSessao: string): void {
  if (fs.existsSync(pastaSessao)) {
    apagarPasta(pastaSessao);
  }
}
