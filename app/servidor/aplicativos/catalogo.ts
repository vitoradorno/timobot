import type { Conector } from "../../compartilhado/tipos.ts";
import type { Grupo } from "../../compartilhado/aplicativos.ts";
import type { ConectorDetalhado } from "./tipos.ts";
import { categorias } from "./catalogo/indice.ts";
import { type AplicativoCatalogo, montar } from "./catalogo/entrada.ts";

export type { AplicativoCatalogo };
export const PAGINA_DE_CONECTORES = "https://claude.ai/settings/connectors";
export const CATALOGO_OFICIAL = Object.entries(categorias).flatMap(([grupo, fichas]) =>
  fichas.map(ficha => montar(ficha, grupo as Grupo)),
);

const POR_NOME = new Map<string, AplicativoCatalogo>();
const POR_MARCA = new Map<string, AplicativoCatalogo>();
for (const app of CATALOGO_OFICIAL) {
  POR_MARCA.set(app.marca.toLowerCase(), app);
  POR_NOME.set(app.nome.toLowerCase(), app);
  // Palavras de busca genéricas como "contatos" não identificam uma conta.
  for (const nome of app.apelidos) {
    if (["Google Calendar", "Google Sheets", "Google Slides", "Google Tasks", "Atlassian", "Atlassian Rovo",
      "Jira", "Confluence", "Adobe for creativity", "Office 365", "AdWords"].includes(nome)) POR_NOME.set(nome.toLowerCase(), app);
  }
}

export function buscarNoCatalogo(marcaOuNome: string): AplicativoCatalogo | null {
  const chave = marcaOuNome.trim().toLowerCase();
  return POR_MARCA.get(chave) ?? POR_NOME.get(chave) ?? null;
}

/** Um nome copiado do registro externo não torna o servidor oficial. */
export function reconhecerServidor(marcaOuNome: string, endereco: string) {
  const app = buscarNoCatalogo(marcaOuNome);
  return app?.endereco && new URL(app.endereco).href === endereco ? app : null;
}

export function descreverAplicativo(
  nomeNaConta: string,
): Pick<Conector, "nome" | "descricao" | "categoria"> & { marca: string | null } {
  const nome = nomeNaConta.replace(/^claude\.ai\s+/i, "").trim();
  const app = POR_NOME.get(nome.toLowerCase()) ?? POR_MARCA.get(nome.toLowerCase());
  return app
    ? { nome: app.nome, descricao: app.descricao, categoria: app.categoria, marca: app.marca }
    : { nome, descricao: "Aplicativo ligado na sua conta Claude", categoria: "outros", marca: null };
}

/** O que ainda dá para ligar, sem repetir o que já está no espaço ou na conta Claude. */
export function catalogoSem(jaPresentes: Conector[]): ConectorDetalhado[] {
  const nomes = new Set(jaPresentes.map((c) => c.nome.toLowerCase()));
  const marcas = new Set(jaPresentes.map((c) => c.marca?.toLowerCase()).filter(Boolean));
  return CATALOGO_OFICIAL.filter((a) => !nomes.has(a.nome.toLowerCase()) && !marcas.has(a.marca.toLowerCase())).map((a) => ({
    ...a,
    id: `cat:${a.marca}`,
    estado: "disponivel",
    origem: "catalogo",
  }));
}

/**
 * Lê a saída de `claude mcp list`, uma linha por aplicativo:
 * `claude.ai Google Calendar: https://… - ✔ Connected`.
 * Os que vêm de plugin ficam de fora, porque os bots não carregam plugins.
 */
export function lerListaDoClaude(saida: string): Conector[] {
  const lista: Conector[] = [];
  for (const linha of saida.split(/\r?\n/)) {
    const partes = linha.trim().match(/^(.+?):\s+(.+)$/);
    if (!partes || partes[1].startsWith("plugin:")) continue;
    const situacao = partes[2].slice(partes[2].lastIndexOf(" - ") + 1);
    const estado: Conector["estado"] = /needs auth|not authenticated|login required/i.test(situacao)
      ? "precisa_entrar"
      : /✔|✓|\bconnected\b/i.test(situacao) && !/✘|✗|fail|disconnect/i.test(situacao)
        ? "conectado"
        : "erro";
    lista.push({
      id: `claude:${partes[1]}`,
      ...descreverAplicativo(partes[1]),
      estado,
      origem: "claude",
      endereco: estado === "conectado" ? null : PAGINA_DE_CONECTORES,
    });
  }
  const posicao = (c: Conector) => {
    const i = CATALOGO_OFICIAL.findIndex((a) => a.marca === c.marca);
    return i < 0 ? CATALOGO_OFICIAL.length : i;
  };
  return lista.sort((a, b) => posicao(a) - posicao(b));
}

/** O Claude Code troca por "_" tudo o que não pode aparecer em nome de ferramenta. */
export function nomeDeServidor(nome: string): string {
  const limpo = nome.replace(/[^a-zA-Z0-9_-]/g, "_");
  return nome.startsWith("claude.ai ") ? limpo.replace(/_+/g, "_").replace(/^_|_$/g, "") : limpo;
}

/** Nome curto e seguro para um servidor MCP do espaço. */
export function nomeDeServidorProprio(conector: { id: string; nome: string }): string {
  const base = conector.nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  // "timobot" é o servidor do próprio aplicativo e passa sem confirmação: ninguém mais pode usar esse nome.
  return !base || base === "timobot" ? `app_${conector.id.replace(/[^a-zA-Z0-9-]/g, "_")}` : base;
}

/** Começo do nome das ferramentas no Claude Code (`mcp__claude_ai_Gmail__` ou `mcp__meu_app__`). */
export function prefixoDasFerramentas(conector: { id: string; nome: string }): string {
  const servidor = conector.id.startsWith("claude:")
    ? nomeDeServidor(conector.id.slice("claude:".length))
    : nomeDeServidorProprio(conector);
  return `mcp__${servidor}__`;
}

/** Começo do nome das ferramentas expostas pelo nosso MCP para qualquer IA (`app_notion__`). */
export function prefixoFerramentaApp(conector: { id: string; nome: string }): string {
  return `app_${nomeDeServidorProprio(conector)}__`;
}
