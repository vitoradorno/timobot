// O que se pergunta à internet para o domínio próprio: o IP desta máquina, para onde o nome aponta e se o HTTPS
// responde. As perguntas de DNS vão direto a servidores públicos, sem o cache do roteador.
import { Resolver } from "node:dns/promises";
import https from "node:https";
import { BlockList, isIP, isIPv4 } from "node:net";
import os from "node:os";
import type { RegistroDeDns } from "../../compartilhado/instalacao.ts";

export interface IpsDaMaquina {
  v4: string | null;
  v6: string | null;
}

export type ProvaDoHttps = "ok" | "certificado" | "sem_resposta" | "outro";

export interface Rede {
  ipsDaMaquina(): Promise<IpsDaMaquina>;
  resolver(nome: string): Promise<{ a: string[]; aaaa: string[] }>;
  zona(nome: string): Promise<string>;
  /** pede `/api/saude` por https com o nome do domínio; `conectarEm` fixa para onde a conexão vai */
  provarHttps(dominio: string, porta: number, conectarEm?: string): Promise<ProvaDoHttps>;
}

const PUBLICOS = ["1.1.1.1", "8.8.8.8", "9.9.9.9"];
/** Terminações de duas partes: `empresa.com.br` é uma zona, `com.br` não. */
const SUFIXO = /^((com|net|org|gov|edu|adv|art|blog|dev|eco|eng|ind|inf|med|tec|vet|wiki|app|log)\.br|(co|org|net|gov|ac)\.(uk|nz|za|jp|il)|(com|net|org)\.(ar|au|co|mx|pe|py|uy|ve|pt|es))$/;

function resolvedor(servidor: string): Resolver {
  const r = new Resolver({ timeout: 3000, tries: 2 });
  r.setServers([servidor]);
  return r;
}

const semResposta = (erro: unknown) => ["ENODATA", "ENOTFOUND", "NXDOMAIN"].includes((erro as NodeJS.ErrnoException).code ?? "");

async function perguntar(servidor: string, nome: string, tipo: "a" | "aaaa"): Promise<string[] | null> {
  try {
    const r = resolvedor(servidor);
    return await (tipo === "a" ? r.resolve4(nome) : r.resolve6(nome));
  } catch (erro) {
    return semResposta(erro) ? [] : null;
  }
}

/** Junta o que cada servidor respondeu: um deles pode ainda estar com a resposta antiga. */
async function juntar(nome: string, tipo: "a" | "aaaa"): Promise<string[]> {
  const respostas = (await Promise.all(PUBLICOS.map((s) => perguntar(s, nome, tipo)))).filter((r) => r !== null);
  if (!respostas.length) throw new Error("Não consegui consultar o DNS agora. Confira a internet desta máquina.");
  return [...new Set(respostas.flat())].sort();
}

function v6DaPlaca(): string | null {
  for (const placa of Object.values(os.networkInterfaces())) {
    const achado = placa?.find((e) => e.family === "IPv6" && !e.internal && /^[23]/.test(e.address));
    if (achado) return achado.address;
  }
  return null;
}

async function ipv4Publico(): Promise<string | null> {
  const porDns = await perguntar("208.67.222.222", "myip.opendns.com", "a");
  if (porDns?.length && isIPv4(porDns[0])) return porDns[0];
  try {
    const texto = await (await fetch("https://cloudflare.com/cdn-cgi/trace", { signal: AbortSignal.timeout(5000) })).text();
    const ip = /^ip=(.+)$/m.exec(texto)?.[1] ?? "";
    return isIPv4(ip) ? ip : null;
  } catch {
    return null;
  }
}

/** Só vale o IPv6 que a internet devolve e que está numa placa daqui: atrás de tradução, o nome não chegaria. */
async function ipv6Publico(): Promise<string | null> {
  const porDns = await perguntar("2620:119:35::35", "myip.opendns.com", "aaaa");
  return porDns?.[0] ?? v6DaPlaca();
}

const CLOUDFLARE = new BlockList();
for (const faixa of [
  "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18",
  "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
  "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
  "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32", "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32",
]) {
  const [rede, bits] = faixa.split("/");
  CLOUDFLARE.addSubnet(rede, Number(bits), rede.includes(":") ? "ipv6" : "ipv4");
}

export const ehDaCloudflare = (ip: string) => isIP(ip) !== 0 && CLOUDFLARE.check(ip, isIPv4(ip) ? "ipv4" : "ipv6");

/** IPv6 escrito de jeitos diferentes é o mesmo endereço. */
export function mesmoIp(a: string, b: string): boolean {
  if (a === b) return true;
  if (isIP(a) !== 6 || isIP(b) !== 6) return false;
  const curto = (ip: string) => new URL(`http://[${ip}]`).hostname;
  return curto(a) === curto(b);
}

export function zonaPeloNome(nome: string): string {
  const partes = nome.split(".");
  const duas = partes.slice(-2).join(".");
  return SUFIXO.test(duas) && partes.length > 2 ? partes.slice(-3).join(".") : duas;
}

export function registrosDe(dominio: string, zona: string, ips: IpsDaMaquina): RegistroDeDns[] {
  const nome = dominio === zona ? "@" : dominio.slice(0, -(zona.length + 1));
  return [
    ...(ips.v4 ? [{ tipo: "A" as const, nome, valor: ips.v4 }] : []),
    ...(ips.v6 ? [{ tipo: "AAAA" as const, nome, valor: ips.v6 }] : []),
  ];
}

/** Aceita o que a pessoa colar: com `https://`, barra no fim, maiúscula ou acento. */
export function lerDominio(bruto: unknown): string {
  const texto = typeof bruto === "string" ? bruto.trim().replace(/^[a-z]+:\/\//i, "").replace(/\/.*$/, "").replace(/\.$/, "") : "";
  const recusa = () => new Error("Escreva um endereço como bots.suaempresa.com.br.");
  if (!texto || /[\s@:?#]/.test(texto)) throw recusa();
  let nome: string;
  try {
    nome = new URL(`http://${texto}`).hostname;
  } catch {
    throw recusa();
  }
  const partes = nome.split(".");
  const valido = partes.every((p) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(p)) && /^([a-z]{2,}|xn--.+)$/.test(partes.at(-1)!);
  if (partes.length < 2 || nome.length > 253 || isIP(nome) || !valido || /\.(local|localhost|internal|lan|home)$/.test(nome)) throw recusa();
  if (SUFIXO.test(nome)) throw recusa();
  return nome;
}

export const redeDeVerdade: Rede = {
  async ipsDaMaquina() {
    const [v4, v6] = await Promise.all([ipv4Publico(), ipv6Publico()]);
    return { v4, v6 };
  },

  async resolver(nome) {
    const [a, aaaa] = await Promise.all([juntar(nome, "a"), juntar(nome, "aaaa")]);
    return { a, aaaa };
  },

  async zona(nome) {
    const partes = nome.split(".");
    for (let i = 0; i < partes.length - 1; i++) {
      const candidata = partes.slice(i).join(".");
      if (SUFIXO.test(candidata)) break;
      try {
        if ((await resolvedor(PUBLICOS[0]).resolveNs(candidata)).length) return candidata;
      } catch {
        // Sem servidor próprio neste nível: sobe um.
      }
    }
    return zonaPeloNome(nome);
  },

  provarHttps: (dominio, porta, conectarEm) => provarHttps(dominio, porta, conectarEm),
};

export function provarHttps(dominio: string, porta: number, conectarEm?: string, ca?: string): Promise<ProvaDoHttps> {
  return new Promise((ok) => {
    const pedido = https.request(
      { host: conectarEm ?? dominio, servername: dominio, port: porta, path: "/api/saude", headers: { Host: porta === 443 ? dominio : `${dominio}:${porta}` }, ca, agent: false, timeout: 8000 },
      (res) => {
        let texto = "";
        res.on("data", (d: Buffer) => (texto = (texto + d.toString()).slice(0, 2000)));
        res.on("end", () => ok(res.statusCode === 200 && /"ok"\s*:\s*true/.test(texto) ? "ok" : "outro"));
      },
    );
    pedido.on("timeout", () => pedido.destroy(Object.assign(new Error("tempo"), { code: "ETIMEDOUT" })));
    pedido.on("error", (erro: NodeJS.ErrnoException) => {
      const codigo = erro.code ?? "";
      if (/CERT|SELF_SIGNED|UNABLE_TO|ERR_TLS|EPROTO|ERR_SSL/.test(codigo)) ok("certificado");
      else ok(/ETIMEDOUT|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ECONNRESET|ENOTFOUND/.test(codigo) ? "sem_resposta" : "outro");
    });
    pedido.end();
  });
}
