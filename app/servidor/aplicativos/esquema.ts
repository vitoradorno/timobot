import type { FerramentaBruta } from "./cliente.ts";
import { objeto } from "./rede.ts";
import type { FerramentaExterna, FerramentaResumo } from "./tipos.ts";

export const MAX_DESCRICAO = 400;
const MAX_ESQUEMA_BYTES = 16 * 1024;

const VERBOS_DE_LEITURA = new Set([
  "get", "list", "search", "read", "fetch", "find", "query", "view",
  "describe", "lookup", "count", "check", "show", "inspect", "resolve",
  "retrieve", "browse", "whoami", "status", "info", "ping",
]);

/** Qualquer ocorrência de um verbo destes no nome força confirmação, mesmo com `readOnlyHint: true`. */
const VERBOS_DE_ESCRITA = new Set([
  "send", "create", "update", "delete", "remove", "post", "put", "patch",
  "write", "edit", "publish", "share", "invite", "archive", "trash", "cancel",
  "execute", "run", "trigger", "deploy", "transfer", "pay", "charge", "approve",
  "merge", "close", "assign", "add", "append", "insert", "set", "move", "copy",
  "upload", "reply", "forward", "schedule", "comment", "grant", "revoke", "reset",
  "drop", "modify", "mutate", "submit", "notify", "broadcast", "push", "commit",
  "ban", "kick", "block", "destroy", "purge", "clear", "wipe", "replace",
  "overwrite", "rename", "start", "stop", "restart", "enable", "disable", "toggle",
  "connect", "disconnect", "register", "sign", "refund", "complete", "reopen",
  "lock", "unlock", "book", "reserve", "buy", "purchase", "order", "checkout",
  "emit", "dispatch", "invoke", "call", "email", "mail",
]);

const TRADUCAO_PALAVRAS: Record<string, string> = {
  get: "ver", list: "listar", search: "buscar", read: "ler", fetch: "buscar",
  find: "encontrar", query: "consultar", view: "ver", describe: "detalhar",
  lookup: "consultar", count: "contar", check: "conferir", show: "mostrar",
  add: "adicionar", append: "acrescentar", archive: "arquivar", assign: "atribuir",
  cancel: "cancelar", close: "fechar", comment: "comentar", complete: "concluir",
  copy: "copiar", create: "criar", delete: "apagar", edit: "editar",
  export: "exportar", forward: "encaminhar", generate: "gerar", insert: "inserir",
  invite: "convidar", mark: "marcar", merge: "mesclar", move: "mover",
  post: "publicar", publish: "publicar", remove: "remover", rename: "renomear",
  reply: "responder", restore: "restaurar", run: "executar", schedule: "agendar",
  send: "enviar", set: "definir", share: "compartilhar", trash: "mandar para a lixeira",
  trigger: "disparar", update: "atualizar", upload: "enviar", write: "escrever",
  account: "conta", board: "quadro", boards: "quadros", calendar: "agenda",
  channel: "canal", channels: "canais", comments: "comentários", contact: "contato",
  contacts: "contatos", customer: "cliente", customers: "clientes", database: "base",
  databases: "bases", design: "design", designs: "designs", doc: "documento",
  docs: "documentos", document: "documento", documents: "documentos", draft: "rascunho",
  email: "e-mail", emails: "e-mails", event: "evento", events: "eventos",
  file: "arquivo", files: "arquivos", folder: "pasta", folders: "pastas",
  image: "imagem", invoice: "fatura", invoices: "faturas", issue: "tarefa",
  issues: "tarefas", item: "item", items: "itens", label: "etiqueta",
  message: "mensagem", messages: "mensagens", note: "nota", notes: "notas",
  page: "página", pages: "páginas", payment: "pagamento", payments: "pagamentos",
  profile: "perfil", project: "projeto", projects: "projetos", record: "registro",
  records: "registros", repo: "repositório", repos: "repositórios", report: "relatório",
  site: "site", sites: "sites", task: "tarefa", tasks: "tarefas", team: "time",
  thread: "conversa", threads: "conversas", ticket: "chamado", tickets: "chamados",
  user: "usuário", users: "usuários", video: "vídeo", workspace: "espaço",
};

/** Remove caracteres de controle e tags Unicode invisíveis de textos de servidor externo. */
export function limparTextoExterno(texto: string | undefined, limite = MAX_DESCRICAO): string {
  if (!texto) return "";
  const limpo = texto
    .replace(/[\u{E0000}-\u{E007F}\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu, "")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return limpo.length > limite ? `${limpo.slice(0, limite - 1)}…` : limpo;
}

const ESQUEMA_VAZIO: Record<string, unknown> = { type: "object", properties: {} };
const CHAVES_MAPA_ESQUEMA = new Set(["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"]);

function normalizarNoEsquema(no: unknown, profundidade: number, raiz: boolean): unknown {
  if (profundidade > 8) return {};
  if (Array.isArray(no)) {
    return no.slice(0, 50).map((item) => normalizarNoEsquema(item, profundidade + 1, false));
  }
  if (!objeto(no)) return no;

  const saida: Record<string, unknown> = {};
  for (const [chave, valor] of Object.entries(no)) {
    if (chave === "$schema" || chave === "$id") continue;
    if (CHAVES_MAPA_ESQUEMA.has(chave) && objeto(valor)) {
      const destinoChave = chave === "definitions" ? "$defs" : chave;
      const mapa: Record<string, unknown> = {};
      for (const [nomeProp, sub] of Object.entries(valor)) {
        mapa[nomeProp] = normalizarNoEsquema(sub, profundidade + 1, false);
      }
      saida[destinoChave] = mapa;
    } else if (chave === "description" && typeof valor === "string") {
      saida[chave] = limparTextoExterno(valor, 240);
    } else {
      saida[chave] = normalizarNoEsquema(valor, profundidade + 1, false);
    }
  }

  if (typeof saida.$ref === "string" && saida.$ref.startsWith("#/definitions/")) {
    saida.$ref = `#/$defs/${saida.$ref.slice("#/definitions/".length)}`;
  }

  if (raiz || "properties" in saida || "type" in no) {
    if (!saida.type && (raiz || "properties" in saida || "required" in saida)) {
      saida.type = "object";
    }
    if (saida.type === "object") {
      const props = objeto(saida.properties) ? saida.properties : {};
      saida.properties = props;
      if (Array.isArray(saida.required)) {
        saida.required = saida.required.filter((r): r is string => typeof r === "string" && r in props);
      }
    }
  }

  return saida;
}

export function normalizarEsquema(bruto: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!bruto || !objeto(bruto)) return { ...ESQUEMA_VAZIO };
  try {
    const limpo = normalizarNoEsquema(bruto, 0, true);
    if (!objeto(limpo) || limpo.type !== "object") return { ...ESQUEMA_VAZIO };
    if (JSON.stringify(limpo).length > MAX_ESQUEMA_BYTES) {
      return { ...ESQUEMA_VAZIO };
    }
    return limpo;
  } catch {
    return { ...ESQUEMA_VAZIO };
  }
}

export function limparFerramentaBruta(bruta: FerramentaBruta): FerramentaExterna {
  const titulo = limparTextoExterno(bruta.annotations?.title ?? bruta.title, 100) || undefined;
  return {
    nome: bruta.name.trim(),
    titulo,
    descricao: limparTextoExterno(bruta.description),
    esquema: normalizarEsquema(bruta.inputSchema),
    somenteLeitura: typeof bruta.annotations?.readOnlyHint === "boolean" ? bruta.annotations.readOnlyHint : undefined,
    destrutiva: typeof bruta.annotations?.destructiveHint === "boolean" ? bruta.annotations.destructiveHint : undefined,
  };
}

function palavrasDaFerramenta(nome: string, nomeApp?: string): string[] {
  const separada = nome
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .toLowerCase();
  const lista = separada.split(/\s+/).filter(Boolean);
  if (nomeApp && lista.length > 1) {
    const appPalavras = nomeApp
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    if (appPalavras.includes(lista[0])) {
      return lista.slice(1);
    }
  }
  return lista;
}

/**
 * Classifica se a ferramenta é só de leitura.
 * As marcas do servidor (`readOnlyHint`, `destructiveHint`) só servem para ficar MAIS cuidadoso, nunca menos.
 */
export function ehFerramentaDeLeitura(ferramenta: FerramentaExterna, nomeApp?: string): boolean {
  if (ferramenta.destrutiva === true) return false;
  if (ferramenta.somenteLeitura === false) return false;

  const palavras = palavrasDaFerramenta(ferramenta.nome, nomeApp);
  if (palavras.length === 0) return false;
  if (palavras.some((p) => VERBOS_DE_ESCRITA.has(p))) return false;
  return VERBOS_DE_LEITURA.has(palavras[0]);
}

export function rotuloHumanoFerramenta(ferramenta: FerramentaExterna, nomeApp?: string): string {
  const palavras = palavrasDaFerramenta(ferramenta.nome, nomeApp);
  if (palavras.length > 0) {
    const traduzidas = palavras.map((p) => TRADUCAO_PALAVRAS[p]);
    if (traduzidas.every(Boolean)) {
      const frase = traduzidas.join(" ");
      return frase.charAt(0).toUpperCase() + frase.slice(1);
    }
  }
  if (ferramenta.titulo) return ferramenta.titulo;
  if (palavras.length > 0) {
    const frase = palavras.join(" ");
    return frase.charAt(0).toUpperCase() + frase.slice(1);
  }
  return ferramenta.nome;
}

export function resumirFerramenta(ferramenta: FerramentaExterna, nomeApp: string): FerramentaResumo {
  return {
    nome: ferramenta.nome,
    rotulo: rotuloHumanoFerramenta(ferramenta, nomeApp),
    descricao: ferramenta.descricao,
    tipo: ehFerramentaDeLeitura(ferramenta, nomeApp) ? "ver" : "mexer",
  };
}
