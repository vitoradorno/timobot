// Adaptado de Rakazo (Apache-2.0): packages/core/src/integrations/integration-catalog-search.ts
import type { ServidorExterno } from "../../compartilhado/aplicativos.ts";
import { CATALOGO_OFICIAL } from "./catalogo.ts";
import { ehEnderecoInterno } from "../cerebro/aprovacoes.ts";
import { Aviso, lerJson, objeto, Rede, urlDe } from "./rede.ts";

const conhecidos = new Set(CATALOGO_OFICIAL.flatMap(app => app.endereco ? [new URL(app.endereco).href] : []));
const registro = "https://registry.modelcontextprotocol.io/v0.1/servers";
const cache = new Map<string, { ate: number; itens: ServidorExterno[] }>();
const falha = () => new Aviso("O registro não respondeu como esperado. Tente de novo em alguns minutos.");

export function extrairRemotos(dados: unknown): ServidorExterno[] {
  if (!objeto(dados) || !Array.isArray(dados.servers)) throw falha();
  const unicos = new Map<string, ServidorExterno>();
  for (const item of dados.servers) {
    if (!objeto(item) || !objeto(item.server)) continue;
    const { name, remotes } = item.server;
    if (typeof name !== "string" || !name.trim() || !Array.isArray(remotes)) continue;
    for (const remoto of remotes) {
      if (!objeto(remoto) || !["streamable-http", "sse"].includes(String(remoto.type))) continue;
      try {
        const url = urlDe(remoto.url);
        if (url.protocol !== "https:" || /[{}]|%7[bd]/i.test(url.href) || ehEnderecoInterno(url.href)) continue;
        if (conhecidos.has(url.href)) continue;
        unicos.set(url.href, { nome: name.slice(0, 120), dominio: url.host, endereco: url.href });
        if (unicos.size === 8) return [...unicos.values()];
      } catch {
        // Um endereço inválido não esconde os demais.
      }
    }
  }
  return [...unicos.values()];
}

export async function procurarRegistro(termo: string, rede = new Rede(registro)): Promise<ServidorExterno[]> {
  const busca = termo.trim();
  if (!busca) return [];
  if (busca.length > 100) throw new Aviso("Use até 100 caracteres na busca.");
  const anterior = cache.get(busca);
  if (anterior && anterior.ate > Date.now()) return anterior.itens;
  const url = new URL(registro);
  url.searchParams.set("search", busca);
  url.searchParams.set("version", "latest");
  url.searchParams.set("limit", "40");
  try {
    const res = await rede.abrir(url.href, {
      sinal: AbortSignal.timeout(5000),
      cabecalhos: { Accept: "application/json" },
      semRedirecionar: true,
    });
    if (res.statusCode !== 200) {
      res.destroy();
      throw falha();
    }
    const itens = extrairRemotos(await lerJson(res, 1_000_000));
    for (const [chave, valor] of cache) if (valor.ate <= Date.now()) cache.delete(chave);
    if (cache.size >= 100) cache.delete(cache.keys().next().value!);
    cache.set(busca, { ate: Date.now() + 300_000, itens });
    return itens;
  } catch {
    throw falha();
  }
}
