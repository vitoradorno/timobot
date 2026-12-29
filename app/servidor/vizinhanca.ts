import fs from "node:fs/promises";
import type { Socket } from "node:net";

/**
 * Escutar só em 127.0.0.1 não basta numa máquina com mais de um usuário: num servidor dividido, outro usuário
 * também alcança o localhost. O Linux publica de quem é cada conexão, e o Timobot só atende o próprio dono.
 */

const TABELAS = ["/proc/net/tcp", "/proc/net/tcp6"];
const ESTABELECIDA = "01";

interface Pontas {
  enderecoDele: string;
  portaDele: number;
  enderecoNosso: string;
  portaNossa: number;
}

/** 127.0.0.1 vira 0100007F, que é como o Linux escreve; o prefixo ::ffff: some porque a comparação é pelo final. */
function emHexa(endereco: string): string | null {
  const partes = endereco.replace(/^::ffff:/i, "").split(".").map(Number);
  if (partes.length !== 4 || partes.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return partes.reverse().map((n) => n.toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** Usuário dono da outra ponta, ou null se ela não está na tabela com a conexão aberta. */
export function donoNaTabela(tabela: string, pontas: Pontas): number | null {
  const dele = emHexa(pontas.enderecoDele);
  const nosso = emHexa(pontas.enderecoNosso);
  if (!dele || !nosso) return null;

  for (const linha of tabela.split("\n").slice(1)) {
    const [, local, remoto, estado, , , , uid] = linha.trim().split(/\s+/);
    if (!local || !remoto || !uid || estado !== ESTABELECIDA) continue;
    const [endLocal, portaLocal] = local.split(":");
    const [endRemoto, portaRemota] = remoto.split(":");
    if (
      Number.parseInt(portaLocal, 16) === pontas.portaDele &&
      Number.parseInt(portaRemota, 16) === pontas.portaNossa &&
      endLocal.endsWith(dele) &&
      endRemoto.endsWith(nosso)
    ) {
      return Number.parseInt(uid, 10);
    }
  }
  return null;
}

async function conferir(socket: Socket): Promise<boolean> {
  if (!process.getuid) return true;
  const { remoteAddress, remotePort, localAddress, localPort } = socket;
  if (!remoteAddress || !remotePort || !localAddress || !localPort) return false;
  const pontas = { enderecoDele: remoteAddress, portaDele: remotePort, enderecoNosso: localAddress, portaNossa: localPort };

  // A tabela é lida aos pedaços enquanto muda: uma segunda leitura evita recusar o dono por azar.
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    for (const arquivo of TABELAS) {
      let tabela: string;
      try {
        tabela = await fs.readFile(arquivo, "utf8");
      } catch {
        // Sem essa tabela (Mac, Windows) não há como saber: vale a regra de só escutar na própria máquina.
        if (arquivo === TABELAS[0]) return true;
        continue;
      }
      const dono = donoNaTabela(tabela, pontas);
      if (dono !== null) return dono === process.getuid();
    }
  }
  return false;
}

const conferidas = new WeakMap<Socket, Promise<boolean>>();

/** Uma conferência por conexão; os pedidos seguintes na mesma conexão reaproveitam a resposta. */
export function ehDoMesmoDono(socket: Socket): Promise<boolean> {
  let resposta = conferidas.get(socket);
  if (!resposta) {
    resposta = conferir(socket);
    conferidas.set(socket, resposta);
  }
  return resposta;
}
