import type { Bot, Grupo, Mensagem, Preferencias, Secao } from "@comum/tipos";
import type { EntradaParaVoce } from "@comum/paravoce";

const cena = () => typeof location === "undefined" ? "" : new URLSearchParams(location.search).get("exemplo") ?? "";

export function exemploDaLateral(bots: Bot[], grupos: Grupo[], secoes: Secao[], preferencias: Preferencias,
  conversas: Record<string, Mensagem[]>) {
  if (!cena().startsWith("paravoce")) return;
  preferencias.tema = "sistema";
  if (cena().includes("trilho")) preferencias.lateral = "trilho";
  const total = Number(cena().split("-")[1] ?? 3);
  for (const bot of bots) {
    bot.estado = "parado";
    bot.rascunho = "";
  }
  bots[1].estado = total ? "esperando" : "parado";
  bots[2].estado = "trabalhando";
  bots[2].atividade = "Somando as vendas por região";
  if (total === 40) bots[2].estado = bots[3].estado = "esperando";
  if (total === 40) {
    secoes.push({ id: "loja", nome: "Operações da loja", ordem: 1 });
    for (let i = 0; i < 32; i++) {
      const nome = ["Júlia de Albuquerque e Vasconcelos", "FinanceiroDaLojaDoBairroDasFlores", "Nuno", "Manu"][i % 4];
      bots.push({ ...bots[2], id: "extra_" + i, nome: nome + " " + (i + 1), cor: i % 2 ? "azul" : "verde",
        fixado: false, estado: "parado", secaoId: "loja", ordem: i, naoLidas: i % 3 ? 0 : 1240,
        ultima: { autor: "bot", texto: "Separei as notas da semana.", em: new Date().toISOString() } });
    }
    grupos.push({ ...grupos[0], id: "g_loja", nome: "Lançamento da campanha de fim de ano da loja", naoLidas: 77 });
  }
  for (const item of exemploParaVoce(bots)) {
    if (item.mensagem && item.conversaId) (conversas[item.conversaId] ??= []).push(item.mensagem);
  }
}

export function exemploParaVoce(bots: Bot[]): EntradaParaVoce[] {
  if (!cena().startsWith("paravoce")) return [];
  const n = Number(cena().split("-")[1] ?? 3);
  const textos = [
    ["Resumo da semana", "As vendas cresceram 18%. A região Sul teve o maior aumento."],
    ["Agenda de hoje", "A reunião com a gráfica passou para as 14h."],
    ["Orçamento da campanha", "Ajustei os valores e deixei a planilha na conversa."],
    ["Entrega confirmada", "Chegaram os materiais para a inauguração."],
    ["Notas de dezembro", "O arquivo NotasFiscaisDaPrimeiraQuinzenaDeDezembroDaLojaDoBairroDasFlores está pronto."],
  ];
  return Array.from({ length: n }, (_, i) => {
    const pedido = i === 0 || (n === 40 && (i === 1 || i === 2));
    const bot = bots[(i + 1) % Math.min(8, bots.length)];
    const criadoEm = new Date(Date.now() - (4 + i * 13) * 60000).toISOString();
    const [titulo, texto] = textos[i % textos.length];
    const pergunta = i === 1 && pedido ? { titulo: "Qual período uso no relatório?", multipla: false, respostas: null,
      opcoes: [{ id: "1", rotulo: "Últimos 7 dias" }, { id: "2", rotulo: "Mês inteiro" }] } : null;
    const mensagem: Mensagem | null = pedido ? {
      id: "pedido_" + i, conversaId: bot.id, autor: "bot", botId: bot.id, tipo: pergunta ? "pergunta" : "aprovacao",
      texto: "", citacao: null, anexos: [], pergunta, aprovacao: pergunta ? null : {
        ferramenta: "enviar_email", titulo: i ? "Enviar o relatório à equipe?" : "Enviar o orçamento para a gráfica?",
        detalhe: i ? "O resumo das vendas vai para equipe@loja.example." : "Vou mandar Orçamento.pdf para contato@grafica.example.",
        decisao: "pendente", entrada: null, alcances: [],
      }, itemId: null, evento: null, cartao: null, pessoa: null, canal: null, reacao: null, rodadaId: null,
      parcial: false, criadaEm: criadoEm,
    } : null;
    return { id: "para_" + i, tipo: pergunta ? "pergunta" : pedido ? "aprovacao" : "aviso", botId: bot.id,
      conversaId: bot.id, mensagemId: mensagem?.id ?? null, rotinaId: null, titulo: mensagem?.aprovacao?.titulo ?? pergunta?.titulo ?? titulo,
      texto, estado: "aberto", util: null, criadoEm, resolvidoEm: null, mensagem, respondidoPor: null, sugerirPausa: false };
  });
}
