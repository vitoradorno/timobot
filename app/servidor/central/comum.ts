import crypto from "node:crypto";

/** Erro que a pessoa pode ler: a frase vai inteira para a tela. */
export class ErroDaCentral extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 429,
    mensagem: string,
    /** campos a mais na resposta */
    readonly extra: Record<string, unknown> = {},
  ) {
    super(mensagem);
  }
}

export const DIA_MS = 24 * 60 * 60 * 1000;

export function novoId(prefixo: string): string {
  return `${prefixo}_${crypto.randomBytes(6).toString("hex")}`;
}

/** Código secreto de sessão, convite ou link de senha. No banco só entra o hash dele. */
export function novoCodigo(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashDoCodigo(codigo: string): string {
  return crypto.createHash("sha256").update(codigo).digest("hex");
}

export function iguais(a: string, b: string): boolean {
  return crypto.timingSafeEqual(Buffer.from(hashDoCodigo(a)), Buffer.from(hashDoCodigo(b)));
}

export function daqui(ms: number): string {
  return new Date(Date.now() + ms).toISOString();
}

export const CORES = [
  "preto", "marrom", "vermelho", "laranja", "ambar", "verde", "turquesa", "azul", "roxo", "rosa", "cinza",
] as const;

export function lerCor(valor: unknown): string {
  if (typeof valor === "string" && (CORES as readonly string[]).includes(valor)) return valor;
  throw new ErroDaCentral(400, "Escolha uma das cores da lista.");
}

/** Cor inicial sem preto nem cinza, que se confundem com o fundo. */
export function sortearCor(): string {
  const vivas = CORES.filter((c) => c !== "preto" && c !== "cinza");
  return vivas[crypto.randomInt(vivas.length)];
}

export function lerNome(valor: unknown, vazio: string): string {
  const nome = typeof valor === "string" ? valor.replace(/\s+/g, " ").trim() : "";
  if (!nome) throw new ErroDaCentral(400, vazio);
  if (nome.length > 80) throw new ErroDaCentral(400, "Use um nome com até 80 letras.");
  return nome;
}

export function lerEmail(valor: unknown): string {
  const email = typeof valor === "string" ? valor.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]+$/.test(email)) {
    throw new ErroDaCentral(400, "Confira o e-mail: ele precisa ser como nome@empresa.com.br.");
  }
  return email;
}

/** Fuso das horas escritas para pessoas. Servidor em nuvem costuma estar em UTC, que não é a hora de ninguém. */
export function fusoDaTela(): string {
  const daMaquina = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return !daMaquina || /^(Etc\/|UTC$|GMT)/i.test(daMaquina) ? "America/Sao_Paulo" : daMaquina;
}
