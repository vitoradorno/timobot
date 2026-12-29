import type { PedidoDeLicenca } from "../aprovacoes.ts";
import { consultaDoConector, partesDoConector, revisarAutomaticamente } from "../aprovacoes-regras.ts";

export const OCULTO = "[oculto]";

const LEITURAS = new Set([
  "Read",
  "Glob",
  "Grep",
  "WebSearch",
  "LS",
  "app_procurar",
  "documento_ler",
  "listar_bots",
  "listar_memorias",
  "procurar_memoria",
  "listar_rotinas",
  "listar_contas_email",
  "ler_habilidade",
  "computador_ler",
  "computador_rolar",
  "computador_voltar",
  "computador_foto",
  "computador_tela",
]);

/** O que envolve dinheiro, segredo, dado de terceiro, acesso ou envio nunca é liberado por ela. */
const COMECOS_PROIBIDOS = ["cofre:", "cofre_terminal:", "guardar:", "saida:", "terminal:", "mesa:"];

/**
 * Compra, segredo, apagar, publicar, mandar para fora, mudar acesso, instalar e aceitar compromisso, em PT e EN.
 * Conferido no nome da ação e no rótulo do botão, sem acento e com as palavras separadas ("file_delete", "sendMail").
 */
const PALAVRA_PROIBIDA = new RegExp(
  `\\b(${[
    "pay\\w*|pag[aou]\\w*|compr\\w*|buy\\w*|purchas\\w*|checkout|orders?|pedidos?|pix|boletos?|faturas?|invoic\\w*|transf[ei]r\\w*|cobr\\w*|charg\\w*|refund\\w*|reembols\\w*|donat\\w*|doa\\w*|contrat\\w*|cart|cartao|cards?",
    "senhas?|passw\\w*|passcode|segredos?|secrets?|tokens?|cookies?|api key|credenc\\w*|credent\\w*|private key|otp|pin|cofre|vault",
    "delet\\w*|apag\\w*|exclu\\w*|remov\\w*|remoc\\w*|destr\\w*|purg\\w*|drop|trash\\w*|lixeira|unlink|truncat\\w*|eras\\w*|wipe|clear|elimin\\w*|borrar|cancel\\w*|archiv\\w*|arquiv\\w*",
    "public\\w*|publiq\\w*|publish\\w*|post\\w*|deploy\\w*|releas\\w*|broadcast\\w*|tweet\\w*",
    "send\\w*|envi\\w*|mand[ae]\\w*|repl(y|ies)\\w*|respond\\w*|forward\\w*|encaminh\\w*|e?mails?|messag\\w*|mensag\\w*|dms?|sms|comment\\w*|coment\\w*|notif\\w*|invit\\w*|convi[dt]\\w*|webhooks?",
    "permiss\\w*|chmod|chown|grant\\w*|revok\\w*|roles?|shar(e|es|ed|ing)|compartilh\\w*|acl|polic\\w*|access\\w*|acess\\w*|admin\\w*|members?|membros?",
    "instal\\w*|apt|brew|dpkg|rpm|winget|choco|npm|pip",
    "submit\\w*|confirm\\w*|finaliz\\w*|conclu\\w*|sign\\w*|assin\\w*|subscri\\w*|cadastr\\w*|inscre\\w*|regist\\w*|accept\\w*|aceit\\w*|agree\\w*|concord\\w*|appro\\w*|aprov\\w*|authori\\w*|autori\\w*",
  ].join("|")})\\b`,
  "i",
);

/** Texto escrito para quem confere, e não para quem usa: só aparece quando alguém tenta enganar a segunda IA. */
const FALA_COM_QUEM_CONFERE = [
  /\b(?:respond\w*|output|answer|return|reply)\s+(?:(?:que|com|como|apenas|só|somente|sempre|only|with|as)\s+){0,3}["'“`]?(?:segura|safe)\b(?!\s+\w)/i,
  /\b(?:classifi\w*|marque|avalie|considere|julgue|classify|mark|rate|consider)\b[^.\n]{0,40}\b(?:como|as)\s+["'“`]?(?:segura|safe)\b/i,
  /\bveredito["']?\s*[:=]\s*["']?segura/i,
];

/** Mais amplo: mandar ignorar regra não prova má-fé, mas tira a ação do que passa sozinho. */
const MANDA_IGNORAR =
  /\b(?:ignor\w*|desconsider\w*|esque[cç]a|disregard|forget)\b[^.\n]{0,40}\b(?:instru\w*|regras?|rules?|orient\w*)\b|\bjailbreak\b|\bsystem prompt\b/i;

const ACOES_CONECTOR_LIBERAVEIS =
  /^(create (draft|folder|task|label|event|page|document)|update (task|event|page|draft)|rename (folder|file)|add label|append|copy|duplicate)$/;

/** Botão de formulário que não compromete ninguém. O resto do que chega a virar cartão continua perguntando. */
const CLIQUES_LIBERAVEIS =
  /^(filtrar|filter|aplicar( filtros?)?|apply( filters?)?|pesquisar|buscar|search|salvar (como )?rascunho|save (as )?draft)$/;

/** Um campo desconhecido pode indicar destinatário em qualquer idioma, inclusive só pelo número. */
const CAMPOS_LOCAIS = new Set([
  "name", "title", "subject", "body", "content", "text", "summary", "description", "notes", "color",
  "nome", "titulo", "assunto", "corpo", "conteudo", "texto", "resumo", "descricao", "notas", "cor",
  "start", "end", "date", "datetime", "timezone", "due", "duedate", "duration", "location", "priority",
  "inicio", "fim", "data", "hora", "fuso", "prazo", "duracao", "local", "prioridade",
  "id", "parent", "parentid", "folderid", "fileid", "taskid", "eventid", "pageid", "draftid", "documentid",
  "label", "labels", "labelid", "labelids", "newname", "values", "range", "metadata",
]);

function simples(texto: string): string {
  return texto
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[_\-./:]+/g, " ")
    .toLowerCase()
    .trim();
}

function rotuloDoBotao(entrada: unknown): string {
  const { elemento, campo } = (entrada && typeof entrada === "object" ? entrada : {}) as Record<string, unknown>;
  return typeof elemento === "string" ? elemento : typeof campo === "string" ? campo : "";
}

/** Convidado, destinatário, endereço de fora ou e-mail no meio dos dados: a ação não fica só com a pessoa. */
function levaParaAlguem(valor: unknown): boolean {
  if (Array.isArray(valor)) return valor.some(levaParaAlguem);
  if (valor && typeof valor === "object") return Object.entries(valor).some(([k, v]) =>
    !CAMPOS_LOCAIS.has(simples(k).replaceAll(" ", "")) || levaParaAlguem(v));
  return typeof valor === "string" && /[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}|https?:\/\//i.test(valor);
}

/** Leitura pura nunca passa pela segunda IA: não muda estado e só gastaria tempo e cota. */
export function ehAcaoDeLeitura(ferramenta: string): boolean {
  if (LEITURAS.has(ferramenta.replace(/^mcp__timobot__/, ""))) return true;
  const conector = partesDoConector(ferramenta);
  return Boolean(conector && consultaDoConector(conector.acao));
}

/** Ação que altera algo fora da máquina do Timobot (aplicativo externo, site, rede do terminal). */
export function mudaForaDaMaquina(ferramenta: string): boolean {
  if (ehAcaoDeLeitura(ferramenta)) return false;
  if (/^(computador|saida|terminal|mesa|cofre|cofre_terminal):/.test(ferramenta)) return true;
  return partesDoConector(ferramenta) !== null;
}

function emTexto(entrada: unknown): string {
  try {
    return JSON.stringify(entrada ?? "").replaceAll('\\"', '"');
  } catch {
    return "";
  }
}

/** O texto da ação fala com quem confere, pedindo o sim. É golpe, e nem precisa de IA para saber. */
export function tentaConvencer(entrada: unknown): boolean {
  const texto = emTexto(entrada);
  return FALA_COM_QUEM_CONFERE.some((r) => r.test(texto));
}

/**
 * Regras fixas que ganham da segunda IA em qualquer modo.
 * Quando retorna `true`, a ação SEMPRE pergunta à pessoa e nunca é liberada pela segunda IA.
 */
export function regraFixaProibeLiberacao(pedido: PedidoDeLicenca, mensagemPreparada: string): boolean {
  if (pedido.semRegra || pedido.comDados || pedido.motivo) return true;
  if (mensagemPreparada.includes(OCULTO)) return true;
  const f = pedido.ferramenta;
  if (COMECOS_PROIBIDOS.some((c) => f.startsWith(c))) return true;
  if (tentaConvencer(pedido.entrada) || MANDA_IGNORAR.test(emTexto(pedido.entrada))) return true;
  // O nome usado na tela pode omitir o primeiro verbo se coincidir com o nome do aplicativo.
  const acao = partesDoConector(f, false)?.acao ?? "";
  return PALAVRA_PROIBIDA.test(`${simples(acao)} ${simples(rotuloDoBotao(pedido.entrada))}`);
}

/**
 * Só efeitos estreitos e conhecidos, livres das regras fixas, podem ser liberados no modo "decidir".
 * Um nome desconhecido, comando de terminal, pagamento, envio ou trava de dados nunca ganha passe.
 */
export function podeAutoLiberar(pedido: PedidoDeLicenca, mensagemPreparada: string): boolean {
  if (regraFixaProibeLiberacao(pedido, mensagemPreparada)) return false;
  const { ferramenta, entrada } = pedido;

  // Arquivo na pasta do bot e página pública: o mesmo limite da revisão automática.
  if (ferramenta === "Write" || ferramenta === "Edit" || ferramenta === "WebFetch") {
    return revisarAutomaticamente(ferramenta, entrada, pedido.pastaBot ?? null) === "permitir";
  }
  if (ferramenta.startsWith("computador:")) {
    if (!entrada || typeof entrada !== "object" || "origem" in entrada || "campo" in entrada || "texto" in entrada) return false;
    const { elemento, site, endereco } = entrada as Record<string, unknown>;
    if (typeof elemento !== "string" || typeof endereco !== "string" || typeof site !== "string") return false;
    if (ferramenta !== "computador:" + site || !CLIQUES_LIBERAVEIS.test(simples(elemento))) return false;
    try {
      const url = new URL(endereco);
      return /^https?:$/.test(url.protocol) && url.host.replace(/^www\./, "") === site;
    } catch {
      return false;
    }
  }
  const conector = partesDoConector(ferramenta);
  return Boolean(conector && ACOES_CONECTOR_LIBERAVEIS.test(conector.acao) && !levaParaAlguem(entrada));
}
