import path from "node:path";
import type { MessageEnvelopeObject } from "imapflow";
import PostalMime, { type Attachment, type Email } from "postal-mime";
import type { GatilhoEmail } from "../../compartilhado/email.ts";
import { criarPastaNoBot, ErroArquivo, salvarUploadNoBot } from "../computador/arquivos.ts";
import { envolverDadoExterno } from "./contratos.ts";
import { limparCaracteresInvisiveis, limparHtmlParaTexto, normalizarEspacos } from "./email-html.ts";

export { limparHtmlParaTexto };

export const LIMITE_TEXTO_EMAIL = 16_000;
export const LIMITE_ANEXO_BYTES = 10 * 1024 * 1024;
export const LIMITE_TOTAL_ANEXOS_BYTES = 20 * 1024 * 1024;
export const MAX_ANEXOS_EMAIL = 10;
const LIMITE_TEXTO_LIDO = 500_000;

const EXTENSOES_PERMITIDAS = new Set([
  ".pdf", ".txt", ".csv", ".tsv", ".md", ".json", ".xml",
  ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".ods", ".odp", ".rtf",
  ".png", ".jpg", ".jpeg", ".webp", ".gif",
  ".eml", ".ics", ".vcf",
]);

const RESERVADOS_WINDOWS = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

export interface AnexoEmailBruto {
  nome: string;
  mime: string;
  conteudo: Buffer;
}

export interface EmailInterpretado {
  remetenteEndereco: string;
  remetenteExibicao: string;
  assunto: string;
  dataIso: string;
  textoLimpo: string;
  cortado: boolean;
  anexos: AnexoEmailBruto[];
  /** só o começo foi baixado: o texto pode estar pela metade e os anexos ficaram de fora */
  grandeDemais?: boolean;
}

export interface AnexoSalvo {
  nome: string;
  caminhoRelativo: string;
  tamanho: number;
}

export interface ResultadoAnexos {
  salvos: AnexoSalvo[];
  recusados: Array<{ nome: string; motivo: string }>;
}

function normalizarBusca(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function formatarRemetente(from: Email["from"]): { endereco: string; exibicao: string } {
  const endereco = limparCaracteresInvisiveis(from?.address ?? "").trim().toLowerCase();
  const nomeBruto = limparCaracteresInvisiveis(from?.name ?? "").trim();
  if (!nomeBruto || !endereco) return { endereco, exibicao: endereco || nomeBruto || "(desconhecido)" };
  // Nome bonito que tenta se passar por outro endereço de e-mail ou domínio é descartado.
  const pareceOutroEmail = /@/.test(nomeBruto) && nomeBruto.toLowerCase() !== endereco;
  if (pareceOutroEmail) {
    return { endereco, exibicao: endereco };
  }
  return { endereco, exibicao: `${nomeBruto} <${endereco}>` };
}

function extrairAnexos(lista: Attachment[] | undefined, html: string): AnexoEmailBruto[] {
  if (!Array.isArray(lista)) return [];
  const saida: AnexoEmailBruto[] = [];
  for (const a of lista) {
    // Imagem que faz parte do texto (logotipo da assinatura, rastreador) não é anexo para quem lê.
    if (a.disposition === "inline" && !a.filename) continue;
    const codigo = a.contentId?.replace(/^<|>$/g, "");
    if (codigo && a.mimeType?.startsWith("image/") && html.includes(`cid:${codigo}`)) continue;
    const buf =
      typeof a.content === "string"
        ? Buffer.from(a.content, "utf8")
        : a.content instanceof ArrayBuffer
          ? Buffer.from(new Uint8Array(a.content))
          : Buffer.from(a.content);
    saida.push({
      nome: a.filename?.trim() || "anexo",
      mime: a.mimeType || "application/octet-stream",
      conteudo: buf,
    });
  }
  return saida;
}

function dataEmIso(data: string | Date | undefined): string {
  const lida = data ? new Date(data) : null;
  return (lida && !Number.isNaN(lida.getTime()) ? lida : new Date()).toISOString();
}

const limparAssunto = (assunto: string | undefined) =>
  normalizarEspacos(limparCaracteresInvisiveis(assunto ?? "")).slice(0, 500).toWellFormed();

/** Interpreta o MIME bruto de um e-mail com limpeza de HTML, remetente real e corte de tamanho. */
export async function interpretarEmailBruto(
  raw: Buffer | Uint8Array | string,
  opcoes: { grandeDemais?: boolean } = {},
): Promise<EmailInterpretado> {
  const parsed = await PostalMime.parse(raw);
  const rem = formatarRemetente(parsed.from);

  // Com HTML, vale o que a pessoa enxerga: a versão em texto puro pode trazer o que o HTML escondia.
  const base = parsed.html
    ? limparHtmlParaTexto(parsed.html)
    : normalizarEspacos(limparCaracteresInvisiveis((parsed.text ?? "").slice(0, LIMITE_TEXTO_LIDO)));

  const cortado = base.length > LIMITE_TEXTO_EMAIL;
  const textoLimpo = cortado
    ? `${base.slice(0, LIMITE_TEXTO_EMAIL).toWellFormed()}\n\n[texto cortado pelo limite]`
    : base;

  return {
    remetenteEndereco: rem.endereco,
    remetenteExibicao: rem.exibicao,
    assunto: limparAssunto(parsed.subject),
    dataIso: dataEmIso(parsed.date),
    textoLimpo,
    cortado,
    anexos: opcoes.grandeDemais ? [] : extrairAnexos(parsed.attachments, parsed.html ?? ""),
    ...(opcoes.grandeDemais ? { grandeDemais: true } : {}),
  };
}

/** O que dá para saber sem baixar o e-mail: remetente, assunto e data. */
export function emailDoEnvelope(envelope: MessageEnvelopeObject | undefined, texto = ""): EmailInterpretado {
  const de = envelope?.from?.[0];
  const rem = formatarRemetente(de ? { name: de.name ?? "", address: de.address ?? "" } : undefined);
  return {
    remetenteEndereco: rem.endereco,
    remetenteExibicao: rem.exibicao,
    assunto: limparAssunto(envelope?.subject),
    dataIso: dataEmIso(envelope?.date),
    textoLimpo: texto,
    cortado: false,
    anexos: [],
  };
}

/**
 * Remetente e assunto já vêm no envelope: um e-mail que não interessa nem é baixado.
 * Na dúvida (dois remetentes, assunto que não decodificou bem) devolve true, e quem decide é o e-mail inteiro.
 */
export function envelopePodePassar(
  envelope: MessageEnvelopeObject | undefined,
  filtro: Pick<GatilhoEmail, "de" | "assunto">,
): boolean {
  if (!envelope) return true;
  const email = emailDoEnvelope(envelope);
  const remetentes = envelope.from ?? [];
  if (remetentes.length === 1 && email.remetenteEndereco.includes("@") && !emailPassaNoFiltro(email, { de: filtro.de })) {
    return false;
  }
  const assuntoLegivel = Boolean(email.assunto) && !/=\?|\uFFFD|[ÃÂ][\u0080-\u00BF]/.test(email.assunto);
  return !assuntoLegivel || emailPassaNoFiltro(email, { assunto: filtro.assunto });
}

/** Confere se o e-mail passa nos filtros da rotina. Compara sempre o endereço real do remetente. */
export function emailPassaNoFiltro(
  email: Pick<EmailInterpretado, "remetenteEndereco" | "assunto" | "textoLimpo" | "anexos" | "grandeDemais">,
  filtro: Pick<GatilhoEmail, "de" | "assunto" | "corpo" | "comAnexo">,
): boolean {
  if (filtro.de && filtro.de.length > 0) {
    const remetente = email.remetenteEndereco.trim().toLowerCase();
    if (!remetente) return false;
    const bateuDe = filtro.de.some((regra) => {
      const limpo = regra.trim().toLowerCase();
      if (!limpo) return false;
      if (limpo.startsWith("@")) {
        return remetente.endsWith(limpo) && remetente.length > limpo.length;
      }
      return remetente === limpo;
    });
    if (!bateuDe) return false;
  }

  if (filtro.assunto && filtro.assunto.trim()) {
    if (!normalizarBusca(email.assunto).includes(normalizarBusca(filtro.assunto.trim()))) {
      return false;
    }
  }

  if (filtro.corpo && filtro.corpo.trim()) {
    if (!normalizarBusca(email.textoLimpo).includes(normalizarBusca(filtro.corpo.trim()))) {
      return false;
    }
  }

  if (filtro.comAnexo && email.anexos.length === 0 && !email.grandeDemais) {
    return false;
  }

  return true;
}

export function sanitizarNomeAnexo(nomeOriginal: string): { ok: true; nome: string } | { ok: false; motivo: string } {
  const semNulo = limparCaracteresInvisiveis(nomeOriginal).replace(/\0/g, "");
  // Pega só o nome final, bloqueando path traversal (`../`, `..\`, caminhos absolutos).
  const partes = semNulo.split(/[/\\]+/).filter(Boolean);
  const ultimo = partes.at(-1) ?? "";
  const limpo = ultimo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^\.+/, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 120);

  if (!limpo) return { ok: false, motivo: "nome de arquivo inválido" };

  const ext = path.extname(limpo).toLowerCase();
  if (!ext || !EXTENSOES_PERMITIDAS.has(ext)) {
    return { ok: false, motivo: "tipo de arquivo não permitido" };
  }

  const base = limpo.slice(0, -ext.length);
  const baseSegura = !base || RESERVADOS_WINDOWS.test(base) ? `anexo_${base || "arquivo"}` : base;
  return { ok: true, nome: `${baseSegura}${ext}` };
}

function garantirPasta(pastaBot: string, caminho: string): void {
  try {
    criarPastaNoBot(pastaBot, caminho);
  } catch (erro) {
    // Já existia. Se for um atalho deixado pelo bot, quem recusa é a gravação, que não segue nenhum.
    if (!(erro instanceof ErroArquivo) || erro.status !== 409) throw erro;
  }
}

/** Salva os anexos seguros na pasta do bot, rejeitando tipos perigosos, traversal e arquivos grandes. */
export function salvarAnexosSeguros(
  pastaBot: string | null,
  subpastaId: string,
  anexos: AnexoEmailBruto[],
  aoEscrever?: (caminhoRelativo: string) => void,
): ResultadoAnexos {
  const salvos: AnexoSalvo[] = [];
  const recusados: Array<{ nome: string; motivo: string }> = [];
  if (!pastaBot || anexos.length === 0) return { salvos, recusados };

  const destino = `emails/${subpastaId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 60) || "email"}`;
  let totalBytes = 0;

  for (const anexo of anexos) {
    const nome = limparCaracteresInvisiveis(anexo.nome).slice(0, 120).toWellFormed() || "anexo";
    const recusar = (motivo: string) => recusados.push({ nome, motivo });
    if (salvos.length >= MAX_ANEXOS_EMAIL) {
      recusar(`limite de ${MAX_ANEXOS_EMAIL} anexos por e-mail`);
      continue;
    }
    if (anexo.conteudo.byteLength > LIMITE_ANEXO_BYTES) {
      recusar("passa do limite de 10 MB");
      continue;
    }
    if (totalBytes + anexo.conteudo.byteLength > LIMITE_TOTAL_ANEXOS_BYTES) {
      recusar("passa do limite total de 20 MB");
      continue;
    }
    const check = sanitizarNomeAnexo(anexo.nome);
    if (!check.ok) {
      recusar(check.motivo);
      continue;
    }

    try {
      garantirPasta(pastaBot, "emails");
      garantirPasta(pastaBot, destino);
      const salvo = salvarUploadNoBot(pastaBot, destino, check.nome, anexo.conteudo);
      aoEscrever?.(salvo.caminho);
      totalBytes += anexo.conteudo.byteLength;
      salvos.push({ nome: salvo.nome, caminhoRelativo: salvo.caminho, tamanho: anexo.conteudo.byteLength });
    } catch {
      recusar("não consegui gravar na pasta do bot");
    }
  }

  return { salvos, recusados };
}

/** Monta o bloco envolto em `<dados_externos origem="email">` para entregar ao bot. */
export function montarContextoEmail(email: EmailInterpretado, anexos: ResultadoAnexos): string {
  const linhas: string[] = [
    `De: ${email.remetenteExibicao}`,
    `Endereço real: ${email.remetenteEndereco || "(desconhecido)"}`,
    `Assunto: ${email.assunto || "(sem assunto)"}`,
    `Data: ${email.dataIso}`,
  ];

  if (anexos.salvos.length > 0) {
    linhas.push(
      "Anexos salvos na pasta do bot:",
      ...anexos.salvos.map((a) => `- ${a.caminhoRelativo} (${a.tamanho} bytes)`),
    );
  }
  if (anexos.recusados.length > 0) {
    linhas.push(
      "Anexos ignorados por segurança:",
      ...anexos.recusados.map((a) => `- ${a.nome}: ${a.motivo}`),
    );
  }

  if (email.grandeDemais) {
    linhas.push("Este e-mail passa de 30 MB: só o começo do texto foi lido, e os anexos não foram baixados.");
  }

  linhas.push("", email.textoLimpo || "(e-mail sem texto)");

  return envolverDadoExterno("email", linhas.join("\n"), {
    de: email.remetenteEndereco || "desconhecido",
    assunto: email.assunto.slice(0, 120).toWellFormed(),
  });
}
