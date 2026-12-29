import fs from "node:fs";
import path from "node:path";
import { agoraIso } from "../dados/banco.ts";

export const MAX_VERSOES_PAGINA = 20;

export interface VersaoPagina {
  numero: number;
  nome: string;
  descricao: string;
  tamanho: number;
  criadaEm: string;
  salvaEm: string;
}

interface RegistroVersao extends VersaoPagina {
  arquivo: string;
}

interface IndiceVersoes {
  proximoNumero: number;
  versoes: RegistroVersao[];
}

function pastaVersoes(pastaItem: string): string {
  return path.join(pastaItem, "versoes");
}

function caminhoIndice(pastaItem: string): string {
  return path.join(pastaVersoes(pastaItem), "indice.json");
}

function lerIndice(pastaItem: string): IndiceVersoes {
  const arquivo = caminhoIndice(pastaItem);
  if (!fs.existsSync(arquivo)) return reconstruirIndice(pastaItem);
  try {
    const bruto = JSON.parse(fs.readFileSync(arquivo, "utf8")) as Partial<IndiceVersoes>;
    const versoes = Array.isArray(bruto.versoes) ? bruto.versoes : [];
    const maior = versoes.reduce((acc, v) => Math.max(acc, Number(v.numero) || 0), 0);
    return {
      proximoNumero: Math.max(Number(bruto.proximoNumero) || 1, maior + 1),
      versoes,
    };
  } catch {
    return reconstruirIndice(pastaItem);
  }
}

/** Índice sumido ou cortado: os arquivos das versões continuam lá, e a numeração segue depois deles. */
function reconstruirIndice(pastaItem: string): IndiceVersoes {
  const dir = pastaVersoes(pastaItem);
  const nomes = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const versoes = nomes
    .flatMap((arquivo): RegistroVersao[] => {
      const numero = Number(/^v(\d+)\.html$/.exec(arquivo)?.[1] ?? 0);
      if (!numero) return [];
      const st = fs.statSync(path.join(dir, arquivo));
      const em = st.mtime.toISOString();
      return [{ numero, nome: "", descricao: "", tamanho: st.size, criadaEm: em, salvaEm: em, arquivo }];
    })
    .sort((a, b) => a.numero - b.numero);
  return { proximoNumero: (versoes.at(-1)?.numero ?? 0) + 1, versoes };
}

/** Grava ao lado e troca de nome: interrompida no meio, a escrita deixa o arquivo anterior inteiro. */
export function gravarInteiro(caminho: string, conteudo: string | Uint8Array): void {
  const provisorio = `${caminho}.tmp`;
  try {
    fs.writeFileSync(provisorio, conteudo);
    fs.renameSync(provisorio, caminho);
  } catch (erro) {
    fs.rmSync(provisorio, { force: true });
    throw erro;
  }
}

function salvarIndice(pastaItem: string, indice: IndiceVersoes): void {
  const dir = pastaVersoes(pastaItem);
  fs.mkdirSync(dir, { recursive: true });
  gravarInteiro(caminhoIndice(pastaItem), JSON.stringify(indice, null, 2));
}

export function listarVersoesPagina(pastaItem: string): VersaoPagina[] {
  return lerIndice(pastaItem)
    .versoes
    .map(({ numero, nome, descricao, tamanho, criadaEm, salvaEm }) => ({
      numero,
      nome,
      descricao,
      tamanho,
      criadaEm,
      salvaEm,
    }))
    .sort((a, b) => b.numero - a.numero);
}

/**
 * Guarda a versão atual da página antes de substituí-la, mantendo no máximo 20 anteriores.
 */
export function arquivarVersaoAtual(
  pastaItem: string,
  atual: { nome: string; descricao: string; arquivo: string; atualizadoEm: string },
): VersaoPagina | null {
  const caminhoAtual = path.join(pastaItem, atual.arquivo);
  if (!fs.existsSync(caminhoAtual) || !fs.statSync(caminhoAtual).isFile()) return null;

  const bytes = fs.readFileSync(caminhoAtual);
  const dir = pastaVersoes(pastaItem);
  fs.mkdirSync(dir, { recursive: true });

  const indice = lerIndice(pastaItem);
  const numero = indice.proximoNumero;
  const nomeArquivo = `v${numero}.html`;
  gravarInteiro(path.join(dir, nomeArquivo), bytes);

  const registro: RegistroVersao = {
    numero,
    nome: atual.nome,
    descricao: atual.descricao,
    tamanho: bytes.length,
    criadaEm: atual.atualizadoEm,
    salvaEm: agoraIso(),
    arquivo: nomeArquivo,
  };

  indice.proximoNumero = numero + 1;
  indice.versoes.push(registro);

  const antigas = indice.versoes.splice(0, Math.max(0, indice.versoes.length - MAX_VERSOES_PAGINA));
  salvarIndice(pastaItem, indice);
  // Só depois de o índice novo estar salvo.
  for (const antiga of antigas) fs.rmSync(path.join(dir, path.basename(antiga.arquivo)), { force: true });
  const { arquivo: _arq, ...publica } = registro;
  return publica;
}

export function lerHtmlVersaoPagina(
  pastaItem: string,
  numero: number,
): { versao: VersaoPagina; html: string } | null {
  if (!Number.isInteger(numero) || numero <= 0) return null;
  const indice = lerIndice(pastaItem);
  const reg = indice.versoes.find((v) => v.numero === numero);
  if (!reg) return null;

  const dir = path.resolve(pastaVersoes(pastaItem));
  const caminho = path.resolve(dir, path.basename(reg.arquivo));
  if (!caminho.startsWith(dir + path.sep) || !fs.existsSync(caminho)) return null;

  const html = fs.readFileSync(caminho, "utf8");
  const { arquivo: _arq, ...versao } = reg;
  return { versao, html };
}
