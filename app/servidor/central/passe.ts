import crypto from "node:crypto";

const HORA = 60 * 60 * 1000;
export const VALIDADE_DO_PASSE_MS = 12 * HORA;

const FORMATO = /^([0-9a-z]{1,11})\.([A-Za-z0-9_-]{43})$/;

/**
 * Página feita por bot roda em quadro isolado, que não manda cookie. O passe vai no próprio endereço e abre só aquele
 * item, daquele espaço, por até 12 horas.
 */
export class Passes {
  constructor(private readonly chave: Buffer) {}

  /** A validade anda de hora em hora: dentro da mesma hora o endereço não muda, e a página aberta não recarrega. */
  criar(espacoId: string, itemId: string, agora = Date.now()): string {
    const expira = Math.floor(agora / HORA) * HORA + VALIDADE_DO_PASSE_MS;
    return `${expira.toString(36)}.${this.assinar(espacoId, itemId, expira)}`;
  }

  confere(passe: string, espacoId: string, itemId: string, agora = Date.now()): boolean {
    const [, prazo, assinatura] = FORMATO.exec(passe) ?? [];
    if (!prazo) return false;
    const expira = Number.parseInt(prazo, 36);
    const certa = this.assinar(espacoId, itemId, expira);
    return crypto.timingSafeEqual(Buffer.from(assinatura), Buffer.from(certa)) && expira > agora;
  }

  private assinar(espacoId: string, itemId: string, expira: number): string {
    return crypto.createHmac("sha256", this.chave).update(JSON.stringify([espacoId, itemId, expira])).digest("base64url");
  }
}

export function pareceUmPasse(trecho: string): boolean {
  return FORMATO.test(trecho);
}
