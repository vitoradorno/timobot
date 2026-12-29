import { createHash } from "node:crypto";
import { setTimeout as esperar } from "node:timers/promises";
import { cifrar, type Chaves } from "./cifrar.ts";
import { autorizar, type Par } from "./vapid.ts";

export function validarEndereco(valor: string) {
  const url = new URL(valor);
  const permitido = url.hostname === "fcm.googleapis.com" ||
    /^([a-z0-9-]+\.)+(push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/.test(url.hostname);
  if (!permitido || url.protocol !== "https:" || url.port || url.username || url.password || url.hash || valor.length > 4096)
    throw new Error("Serviço de avisos desconhecido.");
  return url;
}

export interface Inscricao { id: string; endereco: string; chaves: Chaves }
export interface Aviso {
  titulo: string; texto: string; tag: string; destino: string; som: boolean;
  pedido?: boolean; aprovar?: boolean; agrupar?: string;
}

export async function enviar(inscricao: Inscricao, par: Par, aviso: Aviso, remover: () => void,
  opcoes: { contato?: string; buscar?: typeof fetch; pausa?: (ms: number) => Promise<void>; vigente?: () => boolean } = {}) {
  const url = validarEndereco(inscricao.endereco);
  const body = new Uint8Array(cifrar(JSON.stringify(aviso), inscricao.chaves));
  const headers = {
    Authorization: autorizar(par, url, opcoes.contato),
    "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
    TTL: "1800", Urgency: aviso.pedido ? "high" : "normal",
    Topic: createHash("sha256").update(aviso.tag).digest("base64url").slice(0, 32),
  };
  for (let i = 0; i <= 3; i++) {
    if (opcoes.vigente && !opcoes.vigente()) return false;
    const resposta = await (opcoes.buscar ?? fetch)(url, {
      method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    await resposta?.body?.cancel().catch(() => {});
    if (resposta?.ok) return true;
    if (resposta?.status === 404 || resposta?.status === 410) remover();
    if (i === 3 || (resposta && resposta.status < 500 && resposta.status !== 429)) return false;
    const prazo = resposta?.headers.get("retry-after") ?? "0";
    const ms = /^\d+$/.test(prazo) ? Number(prazo) * 1000 : Date.parse(prazo) - Date.now();
    if (ms > 1800000) return false;
    await (opcoes.pausa ?? esperar)(Math.max(1000 * 2 ** i, ms || 0));
  }
  return false;
}
