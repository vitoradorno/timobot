import type { Conector } from "./tipos.ts";

export type Grupo = Conector["categoria"] | "marketing" | "loja" | "busca";
export interface Ficha {
  marca: string;
  nome: string;
  descricao: string;
  exemplos: [string, string];
  documentacao: string;
  apelidos: string[];
}
export interface GuiaAplicativo extends Partial<Pick<Ficha, "exemplos" | "documentacao" | "apelidos">> {
  grupo?: Grupo;
  passos?: string[];
  avisoRetorno?: string;
}
export interface ServidorExterno {
  nome: string;
  dominio: string;
  endereco: string;
}

export const rotulosEntrada = {
  oauth: "Um clique",
  aberto: "Um clique",
  chave: "Precisa de chave",
  oauth_cliente: "Precisa de um cadastro seu",
  ponte: "Por uma ponte",
};

export function lerConfiguracao(texto: string) {
  const invalido = new Error("Cole a configuração completa de um servidor remoto com https.");
  const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  let dados: unknown;
  try {
    dados = JSON.parse(texto);
  } catch {
    throw invalido;
  }
  if (!objeto(dados)) throw invalido;
  const entradas = objeto(dados.mcpServers) ? Object.entries(dados.mcpServers) : [["", dados] as const];
  if (entradas.length !== 1) throw new Error("Cole apenas um servidor de cada vez.");
  const [nome, item] = entradas[0];
  if (!objeto(item)) throw invalido;
  if ("command" in item) throw new Error("Essa configuração inicia um programa local. Aqui só entra servidor remoto. Procure a opção com https.");
  if (typeof item.url !== "string" || !URL.canParse(item.url)) throw invalido;
  const url = new URL(item.url);
  if (url.protocol !== "https:" || url.username || url.password || url.hash) throw invalido;
  if ("headers" in item && !objeto(item.headers)) throw invalido;
  const campos = objeto(item.headers) ? Object.entries(item.headers) : [];
  if (campos.length > 1) throw new Error("Só cabe um cabeçalho de acesso. Confira qual chave o aplicativo exige.");
  const [cabecalhoNome, cabecalhoValor] = campos[0] ?? ["Authorization", ""];
  if (!/^[\w-]+$/.test(cabecalhoNome) || typeof cabecalhoValor !== "string" || /[\r\n]/.test(cabecalhoValor)) throw invalido;
  return { nome, endereco: url.href, cabecalhoNome, cabecalhoValor };
}
