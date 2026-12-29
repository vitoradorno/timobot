import { TAMANHO_MINIMO_SENHA } from "@comum/contas";

export const AJUDA_DA_SENHA = `Pelo menos ${TAMANHO_MINIMO_SENHA} caracteres.`;

export function erroDoNome(nome: string): string | null {
  return nome.trim() ? null : "Escreva o seu nome.";
}

export function erroDoEmail(email: string): string | null {
  const limpo = email.trim();
  if (!limpo) return "Escreva o seu e-mail.";
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(limpo) ? null : "Confira o e-mail: falta alguma parte.";
}

export function erroDaSenhaNova(senha: string): string | null {
  if (!senha) return "Escolha uma senha.";
  const faltam = TAMANHO_MINIMO_SENHA - [...senha].length;
  if (faltam <= 0) return null;
  return faltam === 1 ? "Falta 1 caractere." : `Faltam ${faltam} caracteres.`;
}

export const primeiroNome = (nome: string) => nome.trim().split(/\s+/)[0] ?? "";

/** "14h32" */
export function horaCurta(iso: string): string {
  const d = new Date(iso);
  return `${d.getHours()}h${String(d.getMinutes()).padStart(2, "0")}`;
}

/** "4:07", para contar para trás */
export function contagem(segundos: number): string {
  const s = Math.max(0, Math.ceil(segundos));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "Entrar no Timobot da Acme", ou "Entrar em Estúdio Aurora" quando o nome é outro. */
export const tituloDeEntrada = (instalacao: string) =>
  /^timobot\b/i.test(instalacao.trim()) ? `Entrar no ${instalacao.trim()}` : `Entrar em ${instalacao.trim() || "Timobot"}`;
