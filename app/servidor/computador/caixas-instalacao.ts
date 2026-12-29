import path from "node:path";
import type { GerenciadorDeCaixas } from "./caixa/tipos.ts";

/**
 * Registro por pasta raiz de dados para que `index.ts` crie um único `GerenciadorDeCaixas`
 * e cada espaço aberto em `espaco.ts` encontre a mesma instância sem mexer em `central/ligados.ts`.
 */
const porPasta = new Map<string, GerenciadorDeCaixas>();

export function registrarCaixasDaInstalacao(pastaDados: string, caixas: GerenciadorDeCaixas): () => void {
  const chave = path.resolve(pastaDados);
  porPasta.set(chave, caixas);
  return () => {
    if (porPasta.get(chave) === caixas) porPasta.delete(chave);
  };
}

export function obterCaixasDaInstalacao(pastaDados: string): GerenciadorDeCaixas | null {
  let atual = path.resolve(pastaDados);
  for (let i = 0; i < 4; i++) {
    const achada = porPasta.get(atual);
    if (achada) return achada;
    const pai = path.dirname(atual);
    if (pai === atual) break;
    atual = pai;
  }
  return null;
}
