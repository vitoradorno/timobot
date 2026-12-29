import type { RepoConhecimento } from "../dados/conhecimento.ts";
import type { Fato } from "../dados/revisoes.ts";

const DIA = 86_400_000;
export function normalizar(texto: string) {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[\s.,;!?]+/g, " ").trim();
}

export function priorizar(a: Fato, b: Fato) {
  return Number(!!b.fixada) - Number(!!a.fixada) || (b.usos ?? 0) - (a.usos ?? 0) ||
    (b.usadaEm ?? b.criadaEm).localeCompare(a.usadaEm ?? a.criadaEm);
}

export function instrucoes(fatos: Fato[], limite = 5000) {
  return fatos.sort(priorizar).filter(m => {
    const tamanho = m.id.length + m.texto.length + 6;
    if (tamanho > limite) return false;
    limite -= tamanho;
    return true;
  });
}

export function fazerCuradoria(repo: RepoConhecimento, botId: string, data = Date.now()) {
  const ultima = repo.revisoes.ultimaCuradoria(botId);
  if (ultima && data - Date.parse(ultima) < 7 * DIA) return 0;
  const vistas = new Set<string>();
  const fatos = repo.listarMemorias(botId).sort(priorizar);
  let total = 0;
  const registrar = () => repo.revisoes.registrar(botId, { origem: "curadoria" }, new Date(data).toISOString());
  for (const m of fatos) {
    const chave = normalizar(m.texto).replace(/^(?:a pessoa |o usuario |a usuaria )/, "");
    const antiga = data - Date.parse(m.usadaEm ?? m.criadaEm) >= 90 * DIA;
    if (!m.fixada && (antiga || vistas.has(chave))) {
      if (repo.revisoes.concluir(registrar(), { tipo: "memoria", antes: m, depois: null }, false)) total++;
    } else vistas.add(chave);
  }
  if (!total) registrar();
  return total;
}
