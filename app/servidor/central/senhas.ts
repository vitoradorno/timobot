import crypto from "node:crypto";
import { TAMANHO_MINIMO_SENHA } from "../../compartilhado/contas.ts";
import { ErroDaCentral } from "./comum.ts";

interface Custo {
  /** expoente de N: 15 usa 32 MB por conferência */
  n: number;
  r: number;
  p: number;
}

const CUSTO: Custo = { n: 15, r: 8, p: 3 };
const TAMANHO = 32;
const MAXIMO_DE_LETRAS = 200;

/** Cada conferência usa memória e um dos poucos fios do Node. Sem fila, uma rajada de tentativas travaria o app. */
const JUNTAS = 2;
let emCurso = 0;
const espera: Array<() => void> = [];

async function derivar(senha: string, sal: Buffer, custo: Custo): Promise<Buffer> {
  if (emCurso >= JUNTAS) await new Promise<void>((ok) => espera.push(ok));
  else emCurso++;
  try {
    return await new Promise<Buffer>((ok, falha) => {
      const N = 2 ** custo.n;
      const opcoes = { N, r: custo.r, p: custo.p, maxmem: 256 * N * custo.r };
      crypto.scrypt(senha.normalize("NFKC"), sal, TAMANHO, opcoes, (erro, chave) => (erro ? falha(erro) : ok(chave)));
    });
  } finally {
    // A vaga passa direto para o próximo da fila; só volta a sobrar quando não há ninguém.
    const proximo = espera.shift();
    if (proximo) proximo();
    else emCurso--;
  }
}

export async function guardarSenha(senha: string): Promise<string> {
  const sal = crypto.randomBytes(16);
  const chave = await derivar(senha, sal, CUSTO);
  return ["scrypt", CUSTO.n, CUSTO.r, CUSTO.p, sal.toString("base64url"), chave.toString("base64url")].join("$");
}

/** Conta que não existe confere contra isto, para a resposta demorar o mesmo tanto. */
const SENHA_DE_NINGUEM = [
  "scrypt", CUSTO.n, CUSTO.r, CUSTO.p, crypto.randomBytes(16).toString("base64url"), crypto.randomBytes(TAMANHO).toString("base64url"),
].join("$");

export async function conferirSenha(senha: string, guardada: string | null): Promise<boolean> {
  const [tipo, n, r, p, sal, chave] = (guardada ?? SENHA_DE_NINGUEM).split("$");
  if (tipo !== "scrypt" || !chave) return false;
  // Texto gigante nunca é senha de ninguém: recusa sem gastar mais do que uma conferência normal.
  const tentativa = await derivar(senha.slice(0, MAXIMO_DE_LETRAS + 1), Buffer.from(sal, "base64url"), {
    n: Number(n),
    r: Number(r),
    p: Number(p),
  });
  const certa = crypto.timingSafeEqual(tentativa, Buffer.from(chave, "base64url"));
  return certa && guardada !== null && senha.length <= MAXIMO_DE_LETRAS;
}

/** As mais usadas com dez letras ou mais, em português e em inglês. As mais curtas já caem pelo tamanho. */
const COMUNS = new Set([
  "1234567890", "12345678910", "123456789a", "0123456789", "0987654321", "9876543210", "1234512345", "1122334455", "1q2w3e4r5t",
  "1qaz2wsx3edc", "qwertyuiop", "qwerty1234", "qwerty12345", "qwerty123456", "asdfghjkl1", "asdfghjklç", "zxcvbnm123", "abcdefghij",
  "abc1234567", "abcd123456", "a123456789", "password12", "password123", "password1234", "passw0rd123", "iloveyou123", "letmein123",
  "welcome123", "welcome1234", "administrator", "administrador", "admin12345", "admin123456", "changeme123", "senha12345",
  "senha123456", "senha1234567", "minhasenha", "minhasenha1", "minhasenha123", "senhasenha", "mudar12345", "mudar123456",
  "trocar12345", "teste12345", "teste123456", "brasil2024", "brasil2025", "brasil2026", "brasil1234", "brasil12345", "flamengo10",
  "flamengo123", "corinthians", "corinthians1", "palmeiras1", "palmeiras123", "saopaulo123", "vascodagama", "gremio1903",
  "jesuscristo", "deusefiel1", "deuséfiel", "deusefiel123", "familia123", "euteamo123", "euteamo1234", "teamomuito", "princesa123",
  "timobot123", "timobot1234", "bemvindo123", "empresa123", "empresa1234", "football123", "superman123", "pokemon123",
]);

const FILEIRAS = ["01234567890123456789", "98765432109876543210", "abcdefghijklmnopqrstuvwxyz", "qwertyuiopasdfghjklzxcvbnm"];

export function conferirSenhaNova(senha: unknown, donos: string[] = []): string {
  if (typeof senha !== "string" || [...senha].length < TAMANHO_MINIMO_SENHA) {
    throw new ErroDaCentral(400, `Use uma senha com ${TAMANHO_MINIMO_SENHA} letras ou mais. Uma frase curta funciona bem.`);
  }
  if (senha.length > MAXIMO_DE_LETRAS) throw new ErroDaCentral(400, `Use uma senha com até ${MAXIMO_DE_LETRAS} letras.`);
  const simples = senha.normalize("NFKC").toLowerCase().trim();
  const facil =
    COMUNS.has(simples) ||
    new Set(simples).size <= 2 ||
    FILEIRAS.some((f) => f.includes(simples)) ||
    donos.some((d) => d.trim().length > 0 && d.trim().toLowerCase() === simples);
  if (facil) throw new ErroDaCentral(400, "Essa senha é fácil de adivinhar. Escolha outra, como uma frase curta que só você diria.");
  return senha;
}
