import type { IncomingMessage } from "node:http";
import { BlockList, isIP } from "node:net";
import type { ConfigServidor } from "../config.ts";

export const COOKIE = "timobot_sessao";

/** Confere de onde o pedido vem, antes de qualquer rota. */
export class Portaria {
  private publico: URL | null = null;
  /** proxies em outra máquina ou contêiner, declarados em `TIMOBOT_PROXY`: só deles o endereço repassado vale */
  private readonly proxies = new BlockList();

  constructor(
    config: ConfigServidor,
    private readonly obterPorta: () => number,
  ) {
    this.publicar(config.endereco);
    for (const faixa of config.proxies) {
      const [ip, bits] = faixa.split("/");
      const tipo = isIP(ip) === 6 ? "ipv6" : "ipv4";
      if (bits === undefined) this.proxies.addAddress(ip, tipo);
      else this.proxies.addSubnet(ip, Number(bits), tipo);
    }
  }

  /** Muda o endereço de entrada com o servidor no ar (domínio próprio). */
  publicar(endereco: string | null): void {
    this.publico = endereco ? new URL(endereco) : null;
  }

  private deProxy(endereco: string): boolean {
    const limpo = endereco.replace(/^::ffff:(?=\d+\.)/i, "");
    const tipo = isIP(limpo);
    return ehLocal(endereco) || (tipo !== 0 && this.proxies.check(limpo, tipo === 6 ? "ipv6" : "ipv4"));
  }

  /** Há um endereço para outras pessoas entrarem. Sem ele, só o dono da máquina passa. */
  get exposto(): boolean {
    return this.publico !== null;
  }

  /** Começo dos links que a pessoa vai copiar. */
  get endereco(): string {
    return this.publico?.origin ?? `http://localhost:${this.obterPorta()}`;
  }

  hostLocal(host: string | undefined): boolean {
    const limpo = host?.trim().toLowerCase();
    return limpo === `localhost:${this.obterPorta()}` || limpo === `127.0.0.1:${this.obterPorta()}`;
  }

  hostAutorizado(host: string | undefined): boolean {
    return this.hostLocal(host) || (this.publico !== null && host?.trim().toLowerCase() === this.publico.host);
  }

  /** Sem `Origin` é programa, não site: quem manda é o cookie, que outro site não consegue mandar. */
  origemAutorizada(origem: string | null | undefined): boolean {
    if (!origem) return true;
    const porta = this.obterPorta();
    return [`http://localhost:${porta}`, `http://127.0.0.1:${porta}`, this.publico?.origin].includes(origem.trim().toLowerCase());
  }

  /** Leitura pedida por outro site: o navegador conta isso em `Sec-Fetch-Site`. */
  leituraAutorizada(veioDe: string | null | undefined): boolean {
    return !veioDe || veioDe === "same-origin" || veioDe === "none";
  }

  /** O cookie só anda por https quando a pessoa entrou por https. Pelo localhost não há https. */
  cookieSeguro(host: string | null | undefined): boolean {
    return this.publico?.protocol === "https:" && host?.trim().toLowerCase() === this.publico.host;
  }

  /**
   * Endereço de quem pede. O que o proxy conta só vale quando a conexão vem da própria máquina ou de um proxy declarado,
   * e só o último da lista: os anteriores são escritos por quem pede.
   */
  enderecoDe(req: IncomingMessage): string {
    const direto = req.socket.remoteAddress ?? "";
    if (!this.exposto || !this.deProxy(direto)) return direto;
    const contado = [req.headers["x-forwarded-for"]].flat().join(",").split(",").at(-1)?.trim();
    return contado || direto;
  }
}

export function ehLocal(endereco: string): boolean {
  const limpo = endereco.replace(/^::ffff:/i, "");
  return limpo === "::1" || limpo.startsWith("127.");
}

export function lerCookie(cabecalho: string | null | undefined): string | null {
  for (const par of cabecalho?.split(";") ?? []) {
    const [nome, valor] = par.trim().split("=");
    if (nome === COOKIE && valor) return valor;
  }
  return null;
}

export function escreverCookie(codigo: string, opcoes: { seguro: boolean; validadeMs: number | null }): string {
  const partes = [`${COOKIE}=${codigo}`, "Path=/", "HttpOnly", "SameSite=Lax"];
  if (opcoes.seguro) partes.push("Secure");
  if (opcoes.validadeMs !== null) partes.push(`Max-Age=${Math.floor(opcoes.validadeMs / 1000)}`);
  return partes.join("; ");
}
