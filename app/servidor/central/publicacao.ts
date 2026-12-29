// O que há publicado no GitHub: a última versão, as notas dela e o pacote. Só pergunta; não conta nada sobre esta
// instalação além do que o próprio pedido leva.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface Publicada {
  versao: string;
  notas: string;
  pacote: { nome: string; endereco: string; soma: string } | null;
}

export class SemAcesso extends Error {}

export interface Consulta {
  repositorio: string;
  chave: string | null;
  /** `https://api.github.com`, ou o de um teste */
  api?: string;
  buscar?: typeof fetch;
}

const LIMITE_DO_PACOTE = 500 * 1024 ** 2;

export const repositorioValido = (texto: string) => /^[\w.-]+\/[\w.-]+$/.test(texto);

/** A variável ganha; sem ela vale o que quem publicou escreveu no `package.json` do pacote. */
export function repositorioDe(pastaPrograma: string, env: NodeJS.ProcessEnv): string | null {
  let gravado: unknown = null;
  try {
    gravado = (JSON.parse(fs.readFileSync(path.join(pastaPrograma, "package.json"), "utf8")) as { repositorio?: unknown }).repositorio;
  } catch {
    // Sem package.json legível não há de onde tirar.
  }
  const achado = env.TIMOBOT_REPOSITORIO?.trim() || (typeof gravado === "string" ? gravado.trim() : "");
  return repositorioValido(achado) ? achado : null;
}

/** `1.10.0` vem depois de `1.9.0`; `1.1.0-rc.1` vem antes de `1.1.0`. */
export function compararVersoes(a: string, b: string): number {
  const partir = (v: string) => {
    const [numeros, ...ensaio] = v.replace(/^v/, "").split("-");
    return { numeros: numeros.split(".").map((n) => Number.parseInt(n, 10) || 0), ensaio: ensaio.join("-") };
  };
  const x = partir(a);
  const y = partir(b);
  for (let i = 0; i < 3; i++) {
    const d = (x.numeros[i] ?? 0) - (y.numeros[i] ?? 0);
    if (d) return Math.sign(d);
  }
  if (x.ensaio === y.ensaio) return 0;
  if (!x.ensaio || !y.ensaio) return x.ensaio ? -1 : 1;
  return Math.sign(x.ensaio.localeCompare(y.ensaio, "en", { numeric: true }));
}

/** Texto puro para a tela: sem HTML, imagem, endereço nem marcação. */
export function limparNotas(bruto: string): string {
  return bruto
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]*>/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^\s{0,3}#{1,6}\s*/gm, "")
    .replace(/^\s*[*+]\s+/gm, "- ")
    .replace(/(\*\*|__|`)/g, "")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 4000);
}

const api = (c: Consulta) => (c.api ?? "https://api.github.com").replace(/\/+$/, "");

async function pedir(c: Consulta, endereco: string, aceita: string, limiteMs: number): Promise<Response> {
  const cabecalho: Record<string, string> = { "User-Agent": "timobot", Accept: aceita };
  // A chave só vai para o GitHub: um endereço de arquivo apontando para fora não a leva junto.
  if (c.chave && endereco.startsWith(`${api(c)}/`)) cabecalho.Authorization = `Bearer ${c.chave}`;
  let resposta: Response;
  try {
    resposta = await (c.buscar ?? fetch)(endereco, { headers: cabecalho, signal: AbortSignal.timeout(limiteMs) });
  } catch {
    throw new Error("Não consegui falar com o GitHub. Confira a internet.");
  }
  if (resposta.status === 401) throw new SemAcesso("A chave do GitHub não vale mais. Crie outra e cole aqui.");
  // Repositório particular sem chave responde como se não existisse.
  if (resposta.status === 404) throw new SemAcesso("Não achei versões publicadas. Se o repositório é particular, falta a chave.");
  const esperar = resposta.status === 429 || resposta.headers.has("retry-after") || resposta.headers.get("x-ratelimit-remaining") === "0";
  if (esperar && !resposta.ok) throw new Error("O GitHub pediu para esperar. Tente de novo mais tarde.");
  if (resposta.status === 403) throw new SemAcesso("Esta chave do GitHub não pode ler o repositório. Crie outra e cole aqui.");
  if (!resposta.ok) throw new Error(`O GitHub respondeu com o erro ${resposta.status}. Tente mais tarde.`);
  return resposta;
}

interface Anexo {
  name: string;
  url: string;
}

export async function consultarUltima(c: Consulta): Promise<Publicada> {
  const resposta = await pedir(c, `${api(c)}/repos/${c.repositorio}/releases/latest`, "application/vnd.github+json", 15_000);
  const corpo = (await resposta.json()) as { tag_name?: string; body?: string; assets?: Anexo[] };
  const versao = String(corpo.tag_name ?? "").replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+[\w.-]*$/.test(versao)) throw new Error("A última versão publicada tem um número que não entendo.");
  const anexos = corpo.assets ?? [];
  const nome = `timobot-${versao}.tgz`;
  const pacote = anexos.find((a) => a.name === nome);
  const soma = anexos.find((a) => a.name === `${nome}.sha256`);
  return { versao, notas: limparNotas(String(corpo.body ?? "")), pacote: pacote && soma ? { nome, endereco: pacote.url, soma: soma.url } : null };
}

/** Baixa o pacote para `pasta`, confere o SHA-256 e devolve o caminho. */
export async function baixarPacote(c: Consulta, publicada: Publicada, pasta: string): Promise<string> {
  const { pacote } = publicada;
  if (!pacote) throw new Error("A versão publicada ainda não tem o pacote. Espere alguns minutos.");
  const bytes = async (endereco: string, limite: number) => {
    const resposta = await pedir(c, endereco, "application/octet-stream", 15 * 60_000);
    const leitor = resposta.body?.getReader();
    if (!leitor) throw new Error("O download veio vazio. Tente de novo.");
    const partes: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) return Buffer.concat(partes, total);
      total += value.byteLength;
      if (total > limite) {
        await leitor.cancel().catch(() => {});
        throw new Error("O arquivo baixado é grande demais. Confira a versão publicada.");
      }
      partes.push(value);
    }
  };
  const esperada = (await bytes(pacote.soma, 4096)).toString("utf8").trim().split(/\s+/)[0];
  const conteudo = await bytes(pacote.endereco, LIMITE_DO_PACOTE);
  if (crypto.createHash("sha256").update(conteudo).digest("hex") !== esperada) {
    throw new Error("O pacote baixado não confere com o publicado. Tente de novo.");
  }
  fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
  // Só o pacote da vez fica guardado.
  for (const antigo of fs.readdirSync(pasta)) if (/^timobot-.*\.tgz(\.sha256)?$/.test(antigo)) fs.rmSync(path.join(pasta, antigo), { force: true });
  const arquivo = path.join(pasta, pacote.nome);
  fs.writeFileSync(arquivo, conteudo, { mode: 0o600 });
  fs.writeFileSync(`${arquivo}.sha256`, `${esperada}  ${pacote.nome}\n`, { mode: 0o600 });
  return arquivo;
}
