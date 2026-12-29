import type { SkillDoBot } from "@comum/skills";

const TODAS: SkillDoBot[] = [
  { id: "sk_1", apelido: "relatorio-mensal", nome: "Relatório mensal", descricao: "Quando pedirem o fechamento do mês com vendas, custos e o que mudou.", ligada: true },
  { id: "sk_2", apelido: "ata-de-reuniao", nome: "Ata de reunião", descricao: "Para transformar anotação ou gravação em decisões e tarefas com responsável.", ligada: true },
  { id: "sk_3", apelido: "revisar-texto", nome: "Revisar texto na voz da marca", descricao: "Antes de publicar qualquer texto da padaria.", ligada: true },
];

/** No exemplo, o primeiro bot tem as três e os outros, uma: dá para ver a barra cheia e a barra quase vazia. */
export const skillsDeExemplo = (botId: string): SkillDoBot[] => (botId.length % 2 === 0 ? TODAS : TODAS.slice(1, 2));
