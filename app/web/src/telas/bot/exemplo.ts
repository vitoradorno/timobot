import type { Bot, Referencia } from "@comum/tipos";
import type { Fato, Guia, Revisao } from "../../../../servidor/dados/revisoes";

export function exemploConhecimento(bots: Bot[], memorias: Record<string, Fato[]>, habilidades: Record<string, Guia[]>,
  referencias: Record<string, Referencia[]>) {
  if (typeof location === "undefined") return;
  const p = new URLSearchParams(location.search);
  if (p.get("exemplo") !== "grupos") return;
  const bot = bots[0];
  const botId = bot.id;
  const n = Math.min(40, Math.max(0, Number(p.get("itens") ?? 3)));
  bot.nome = "Timo das entregas e parcerias do Estúdio Aurora";
  const textos = [
    "A revisão das propostas acontece às quintas, antes da reunião de criação.",
    "A pasta de originais se chama ArquivosFinaisDaCampanhaDeInvernoVersãoDoisSemRecortesAindaEmRevisão.",
    "O time de criação só recebe a lista depois que a gráfica confirma os prazos.",
  ];
  const criadaEm = "2026-11-12T12:00:00Z";
  memorias[botId] = Array.from({ length: n }, (_, i) => ({
    id: "mem_teste" + i, botId, texto: textos[i % 3] + (i > 2 ? " Lote " + i : ""), criadaEm,
    origem: i % 2 ? "voce" : "bot", fixada: !i, usos: i === 0 ? 12_345 : i % 2,
  }));
  habilidades[botId] = Array.from({ length: n }, (_, i) => ({
    id: "hab_teste" + i, botId, nome: ["Preparar a prova de impressão", "Conferir o orçamento da gráfica", "Revisar a entrega"][i % 3],
    descricao: "Antes de mandar a arte final para a gráfica.", criadaEm, origem: "voce", usos: 8, conversaId: botId,
    conteudo: "1. Confira o tamanho das páginas e a ordem das capas.\n2. Compare a lista de arquivos com a última versão aprovada pela equipe.\n3. Separe uma cópia em baixa resolução para a revisão.",
  }));
  if (!n) referencias[botId] = [];
}

export function historicoExemplo(botId: string, fatos: Fato[]) {
  const revisoes: Revisao[] = fatos.filter(m => m.origem === "bot").map((m,i) => ({
    botId, origem: "conversa", id: "rev_ex" + i, em: m.criadaEm, desfeitaEm: null,
    mudanca: { tipo: "memoria", antes: null, depois: m },
  }));
  return { revisoes, perfil: fatos.length ? "Prefiro resumos curtos, com as datas por extenso." : "" };
}
