import fs from "node:fs";
import path from "node:path";
import { caminhoNaPastaDoBot, gravarNoBot, lerDoBot } from "../../computador/arquivos.ts";
import type { ConteudoDeFerramenta, FerramentaDoMotor } from "../tipos.ts";
import { lerPaginaWeb, type OpcoesWeb } from "./web.ts";

export { lerPaginaWeb };

const MAX_BYTES_ARQUIVO_LEITURA = 512 * 1024;
const MAX_BYTES_ARQUIVO_TROCA = 5 * 1024 * 1024;
const MAX_LINHAS_LEITURA_PADRAO = 300;
const MAX_ITENS_LISTA_PADRAO = 200;

const MENSAGEM_FORA_DA_PASTA = "Acesso negado: o caminho fica fora da pasta deste bot.";

export interface OpcoesLocais extends OpcoesWeb {
  /** Sem quem confira a trava e a permissão, `web_ler` não é oferecida. */
  conferirWeb?: (url: string, sinal: AbortSignal) => Promise<{ permitir: boolean; motivo?: string }>;
}

export interface ConjuntoFerramentasLocais {
  listar(): FerramentaDoMotor[];
  possui(nome: string): boolean;
  ehSomenteLeitura(nome: string): boolean;
  chamar(
    nome: string,
    argumentos: Record<string, unknown>,
    sinal: AbortSignal,
  ): Promise<{ conteudo: ConteudoDeFerramenta[]; erro: boolean }>;
}

const FERRAMENTAS_LOCAIS_DEFINICOES: FerramentaDoMotor[] = [
  {
    nome: "arquivo_ler",
    descricao: "Lê o conteúdo de um arquivo de texto dentro da pasta do bot.",
    esquema: {
      type: "object",
      properties: {
        caminho: { type: "string", description: "Caminho do arquivo dentro da pasta do bot." },
        inicio: { type: "integer", description: "Linha inicial (1-indexed), opcional." },
        limite: { type: "integer", description: "Quantidade máxima de linhas para ler, opcional." },
      },
      required: ["caminho"],
    },
  },
  {
    nome: "arquivo_listar",
    descricao: "Lista arquivos e pastas dentro da pasta do bot.",
    esquema: {
      type: "object",
      properties: {
        caminho: { type: "string", description: "Subpasta relativa para listar. Vazio lista a raiz do bot." },
        recursivo: { type: "boolean", description: "Quando verdadeiro, lista também subpastas." },
        limite: { type: "integer", description: "Quantidade máxima de itens retornados." },
      },
    },
  },
  {
    nome: "arquivo_escrever",
    descricao: "Cria ou sobrescreve um arquivo de texto dentro da pasta do bot.",
    esquema: {
      type: "object",
      properties: {
        caminho: { type: "string", description: "Caminho do arquivo dentro da pasta do bot." },
        conteudo: { type: "string", description: "Conteúdo completo do arquivo." },
      },
      required: ["caminho", "conteudo"],
    },
  },
  {
    nome: "arquivo_trocar_trecho",
    descricao: "Substitui um trecho exato em um arquivo de texto dentro da pasta do bot.",
    esquema: {
      type: "object",
      properties: {
        caminho: { type: "string", description: "Caminho do arquivo dentro da pasta do bot." },
        antigo: { type: "string", description: "Trecho exato atual que será substituído." },
        novo: { type: "string", description: "Novo texto que entra no lugar do trecho antigo." },
        todos: { type: "boolean", description: "Quando verdadeiro, troca todas as ocorrências." },
      },
      required: ["caminho", "antigo", "novo"],
    },
  },
  {
    nome: "web_ler",
    descricao: "Baixa uma página pública na web e devolve o texto limpo.",
    esquema: {
      type: "object",
      properties: {
        endereco: { type: "string", description: "Endereço completo http:// ou https:// da página pública." },
      },
      required: ["endereco"],
    },
  },
];

const NOMES_LOCAIS = new Set(FERRAMENTAS_LOCAIS_DEFINICOES.map((f) => f.nome));
const LOCAIS_SO_LEITURA = new Set(["arquivo_ler", "arquivo_listar", "web_ler"]);

function estaDentroDaRaiz(alvo: string, raizReal: string): boolean {
  return alvo === raizReal || alvo.startsWith(raizReal + path.sep);
}

/**
 * Cerca estrita na pasta do bot: bloqueia `..`, caminho absoluto fora da pasta e symlinks
 * (inclusive symlinks quebrados ou em diretórios intermediários) que apontem para fora.
 */
export function resolverCaminhoSeguro(
  pastaRaiz: string,
  caminhoPedido: string,
  opcoes?: { permitirRaiz?: boolean; exigirExistencia?: boolean },
): string {
  if (typeof caminhoPedido !== "string" || caminhoPedido.includes("\0")) {
    throw new Error("Caminho de arquivo inválido.");
  }

  const raizReal = fs.realpathSync(pastaRaiz);
  const aparado = caminhoPedido.trim();

  if (!aparado || aparado === ".") {
    if (opcoes?.permitirRaiz) return raizReal;
    throw new Error("Informe o caminho do arquivo.");
  }

  // O terminal do bot chama a mesma pasta de "/trabalho": os dois jeitos valem.
  let candidato: string;
  try {
    candidato = path.join(raizReal, caminhoNaPastaDoBot(raizReal, aparado));
  } catch {
    throw new Error(MENSAGEM_FORA_DA_PASTA);
  }
  if (candidato === raizReal && !opcoes?.permitirRaiz) {
    throw new Error("Informe um arquivo dentro da pasta do bot, não a pasta raiz.");
  }

  // Usa lstat para detectar também symlink quebrado antes de tentar resolver.
  let statAlvo: fs.Stats | null = null;
  try {
    statAlvo = fs.lstatSync(candidato);
  } catch {
    statAlvo = null;
  }

  if (statAlvo) {
    let realAlvo: string;
    try {
      realAlvo = fs.realpathSync(candidato);
    } catch {
      throw new Error(MENSAGEM_FORA_DA_PASTA);
    }
    if (!estaDentroDaRaiz(realAlvo, raizReal)) {
      throw new Error(MENSAGEM_FORA_DA_PASTA);
    }
    if (realAlvo === raizReal && !opcoes?.permitirRaiz) {
      throw new Error("Informe um arquivo dentro da pasta do bot, não a pasta raiz.");
    }
    return realAlvo;
  }

  if (opcoes?.exigirExistencia) {
    throw new Error(`Arquivo ou pasta não encontrado: ${caminhoPedido}`);
  }

  // O arquivo ainda não existe: verifica o ancestral existente mais próximo contra escapes por symlink.
  let atual = path.dirname(candidato);
  const segmentosFaltando: string[] = [path.basename(candidato)];
  while (true) {
    try {
      const realAncestral = fs.realpathSync(atual);
      if (!estaDentroDaRaiz(realAncestral, raizReal)) {
        throw new Error(MENSAGEM_FORA_DA_PASTA);
      }
      const destinoFinal = path.join(realAncestral, ...segmentosFaltando.reverse());
      if (!estaDentroDaRaiz(destinoFinal, raizReal)) {
        throw new Error(MENSAGEM_FORA_DA_PASTA);
      }
      return destinoFinal;
    } catch (erro) {
      if (erro instanceof Error && erro.message === MENSAGEM_FORA_DA_PASTA) {
        throw erro;
      }
      const pai = path.dirname(atual);
      if (pai === atual || !estaDentroDaRaiz(atual, raizReal)) {
        throw new Error(MENSAGEM_FORA_DA_PASTA);
      }
      segmentosFaltando.push(path.basename(atual));
      atual = pai;
    }
  }
}

function executarArquivoLer(pastaRaiz: string, args: Record<string, unknown>): string {
  const caminho = typeof args.caminho === "string" ? args.caminho : "";
  const destino = resolverCaminhoSeguro(pastaRaiz, caminho, { exigirExistencia: true });
  const stat = fs.statSync(destino);
  if (stat.isDirectory()) {
    throw new Error("O caminho informado é uma pasta. Use arquivo_listar para ver o conteúdo dela.");
  }
  if (stat.size > MAX_BYTES_ARQUIVO_LEITURA) {
    throw new Error("O arquivo é grande demais para leitura direta (limite de 512 KB).");
  }

  const bytes = lerDoBot(pastaRaiz, caminhoNaPastaDoBot(pastaRaiz, destino), MAX_BYTES_ARQUIVO_LEITURA);
  if (bytes.subarray(0, 8192).includes(0)) {
    throw new Error("Este arquivo parece ser binário e não pode ser lido como texto.");
  }

  const texto = bytes.toString("utf8");
  const linhas = texto.split(/\r?\n/);
  const inicio = typeof args.inicio === "number" && Number.isInteger(args.inicio) && args.inicio > 0 ? args.inicio : 1;
  const limite =
    typeof args.limite === "number" && Number.isInteger(args.limite) && args.limite > 0
      ? Math.min(args.limite, 1000)
      : MAX_LINHAS_LEITURA_PADRAO;

  const fatia = linhas.slice(inicio - 1, inicio - 1 + limite);
  const numeradas = fatia.map((l, idx) => `${inicio + idx}: ${l}`).join("\n");
  if (inicio - 1 + limite < linhas.length) {
    return `${numeradas}\n\n[Mostrando linhas ${inicio} a ${inicio - 1 + fatia.length} de ${linhas.length}.]`;
  }
  return numeradas;
}

function executarArquivoListar(pastaRaiz: string, args: Record<string, unknown>): string {
  const caminho = typeof args.caminho === "string" ? args.caminho : "";
  const recursivo = args.recursivo === true;
  const limite =
    typeof args.limite === "number" && Number.isInteger(args.limite) && args.limite > 0
      ? Math.min(args.limite, 500)
      : MAX_ITENS_LISTA_PADRAO;

  const raizReal = fs.realpathSync(pastaRaiz);
  const pastaAlvo = resolverCaminhoSeguro(pastaRaiz, caminho, { permitirRaiz: true, exigirExistencia: true });
  if (!fs.statSync(pastaAlvo).isDirectory()) {
    throw new Error("O caminho informado não é uma pasta.");
  }

  const itens: string[] = [];
  const visitados = new Set<string>([pastaAlvo]);

  const percorrer = (dir: string) => {
    if (itens.length >= limite) return;
    const entradas = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entradas) {
      if (itens.length >= limite) break;
      const completo = path.join(dir, ent.name);
      let realItem: string;
      try {
        realItem = fs.realpathSync(completo);
      } catch {
        continue;
      }
      if (!estaDentroDaRaiz(realItem, raizReal)) {
        continue;
      }
      const stat = fs.statSync(realItem);
      const relativo = path.relative(raizReal, completo).replaceAll(path.sep, "/");
      if (stat.isDirectory()) {
        itens.push(`${relativo}/`);
        if (recursivo && !visitados.has(realItem)) {
          visitados.add(realItem);
          percorrer(realItem);
        }
      } else {
        itens.push(relativo);
      }
    }
  };

  percorrer(pastaAlvo);
  if (itens.length === 0) return "(pasta vazia)";
  return itens.join("\n");
}

function executarArquivoEscrever(pastaRaiz: string, args: Record<string, unknown>): string {
  const caminho = typeof args.caminho === "string" ? args.caminho : "";
  const conteudo = typeof args.conteudo === "string" ? args.conteudo : null;
  if (conteudo === null) {
    throw new Error("Informe o conteúdo de texto para gravar no arquivo.");
  }

  const relativo = caminhoNaPastaDoBot(pastaRaiz, resolverCaminhoSeguro(pastaRaiz, caminho));
  gravarNoBot(pastaRaiz, relativo, conteudo);
  return `Arquivo salvo: ${relativo} (${Buffer.byteLength(conteudo, "utf8")} bytes).`;
}

function executarArquivoTrocarTrecho(pastaRaiz: string, args: Record<string, unknown>): string {
  const caminho = typeof args.caminho === "string" ? args.caminho : "";
  const antigo = typeof args.antigo === "string" ? args.antigo : "";
  const novo = typeof args.novo === "string" ? args.novo : null;
  const todos = args.todos === true;

  if (!antigo) {
    throw new Error("Informe o trecho antigo a substituir.");
  }
  if (novo === null) {
    throw new Error("Informe o novo texto de substituição.");
  }

  const destino = resolverCaminhoSeguro(pastaRaiz, caminho, { exigirExistencia: true });
  const stat = fs.statSync(destino);
  if (stat.isDirectory()) {
    throw new Error("O caminho informado é uma pasta.");
  }

  const relativo = caminhoNaPastaDoBot(pastaRaiz, destino);
  const atual = lerDoBot(pastaRaiz, relativo, MAX_BYTES_ARQUIVO_TROCA).toString("utf8");
  const partes = atual.split(antigo);
  const ocorrencias = partes.length - 1;
  if (ocorrencias === 0) {
    throw new Error("Trecho antigo não encontrado no arquivo.");
  }
  if (ocorrencias > 1 && !todos) {
    throw new Error(
      `O trecho antigo aparece ${ocorrencias} vezes no arquivo. Envie um trecho maior para ficar único ou use todos=true.`,
    );
  }

  const atualizado = todos ? partes.join(novo) : atual.replace(antigo, () => novo);
  gravarNoBot(pastaRaiz, relativo, atualizado);
  return `Trecho atualizado em ${caminho} (${todos ? ocorrencias : 1} substituição${todos && ocorrencias > 1 ? "ões" : ""}).`;
}

export function criarFerramentasLocais(pastaRaiz: string, opcoes?: OpcoesLocais): ConjuntoFerramentasLocais {
  const podeWeb = typeof opcoes?.conferirWeb === "function";
  return {
    listar(): FerramentaDoMotor[] {
      return podeWeb ? FERRAMENTAS_LOCAIS_DEFINICOES : FERRAMENTAS_LOCAIS_DEFINICOES.filter((f) => f.nome !== "web_ler");
    },
    possui(nome: string): boolean {
      return NOMES_LOCAIS.has(nome) && (podeWeb || nome !== "web_ler");
    },
    ehSomenteLeitura(nome: string): boolean {
      return LOCAIS_SO_LEITURA.has(nome);
    },
    async chamar(
      nome: string,
      argumentos: Record<string, unknown>,
      sinal: AbortSignal,
    ): Promise<{ conteudo: ConteudoDeFerramenta[]; erro: boolean }> {
      if (sinal.aborted) {
        return { conteudo: [{ type: "text", text: "Operação cancelada." }], erro: true };
      }
      try {
        let texto: string;
        switch (nome) {
          case "arquivo_ler":
            texto = executarArquivoLer(pastaRaiz, argumentos);
            break;
          case "arquivo_listar":
            texto = executarArquivoListar(pastaRaiz, argumentos);
            break;
          case "arquivo_escrever":
            texto = executarArquivoEscrever(pastaRaiz, argumentos);
            break;
          case "arquivo_trocar_trecho":
            texto = executarArquivoTrocarTrecho(pastaRaiz, argumentos);
            break;
          case "web_ler": {
            if (!opcoes?.conferirWeb) {
              return { conteudo: [{ type: "text", text: "A ferramenta web_ler não está disponível neste contexto." }], erro: true };
            }
            const endereco = typeof argumentos.endereco === "string" ? argumentos.endereco.trim() : "";
            if (!endereco) throw new Error("Endereço inválido. Use um endereço completo começando com http:// ou https://.");
            const decisao = await opcoes.conferirWeb(endereco, sinal);
            if (!decisao.permitir) {
              return {
                conteudo: [{ type: "text", text: decisao.motivo || "A pessoa recusou abrir este endereço." }],
                erro: true,
              };
            }
            texto = await lerPaginaWeb(endereco, sinal, opcoes);
            break;
          }
          default:
            return { conteudo: [{ type: "text", text: `Ferramenta local desconhecida: ${nome}` }], erro: true };
        }
        return { conteudo: [{ type: "text", text: texto }], erro: false };
      } catch (erro) {
        if (sinal.aborted) {
          return { conteudo: [{ type: "text", text: "Operação cancelada." }], erro: true };
        }
        const msg = erro instanceof Error ? erro.message : "Erro ao executar ferramenta local.";
        return { conteudo: [{ type: "text", text: msg }], erro: true };
      }
    },
  };
}
