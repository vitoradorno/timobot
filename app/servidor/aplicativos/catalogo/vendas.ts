import type { Ficha } from "../../../compartilhado/aplicativos.ts";

export const vendas: Ficha[] = [
  {
    marca: "hubspot", nome: "HubSpot", descricao: "Consultar contatos, empresas e negócios",
    exemplos: ["Liste os negócios sem próxima ação", "Quais clientes estão perto de fechar?"],
    documentacao: "https://developers.hubspot.com", apelidos: ["Hub Spot", "funil"],
  },
  {
    marca: "pipedrive", nome: "Pipedrive", descricao: "Acompanhar negócios e atividades",
    exemplos: ["Quais negócios estão parados há dez dias?", "Some o valor das propostas abertas"],
    documentacao: "https://developers.pipedrive.com", apelidos: ["funil"],
  },
  {
    marca: "kommo", nome: "Kommo", descricao: "Organizar leads e negociações",
    exemplos: ["Separe os leads por vendedor", "Quais negociações vencem amanhã?"],
    documentacao: "https://developers.kommo.com", apelidos: ["amoCRM"],
  },
  {
    marca: "salesforce", nome: "Salesforce", descricao: "Consultar contas e oportunidades",
    exemplos: ["Liste as oportunidades do trimestre", "Quem está cuidando das maiores contas?"],
    documentacao: "https://developer.salesforce.com/docs", apelidos: ["Sales Cloud"],
  },
  {
    marca: "attio", nome: "Attio", descricao: "Consultar empresas e relacionamentos",
    exemplos: ["Liste as empresas adicionadas ontem", "Encontre contatos sem e-mail"],
    documentacao: "https://docs.attio.com", apelidos: ["contatos"],
  },
  {
    marca: "close", nome: "Close", descricao: "Acompanhar leads e chamadas",
    exemplos: ["Mostre os leads sem retorno", "Resuma as ligações de ontem"],
    documentacao: "https://developer.close.com", apelidos: ["Close CRM"],
  },
  {
    marca: "apollo", nome: "Apollo.io", descricao: "Encontrar empresas e possíveis clientes",
    exemplos: ["Busque agências com sede em Recife", "Liste cargos de marketing nestas empresas"],
    documentacao: "https://docs.apollo.io", apelidos: ["prospecção"],
  },
  {
    marca: "gong", nome: "Gong", descricao: "Analisar conversas de vendas",
    exemplos: ["Resuma as objeções da última reunião", "Liste próximos passos combinados com clientes"],
    documentacao: "https://help.gong.io", apelidos: ["ligações"],
  },
  {
    marca: "calendly", nome: "Calendly", descricao: "Consultar reuniões marcadas",
    exemplos: ["Quem agendou uma demonstração?", "Liste os cancelamentos da semana"],
    documentacao: "https://developer.calendly.com", apelidos: ["agenda"],
  },
  {
    marca: "cal", nome: "Cal.com", descricao: "Ver horários e reservas",
    exemplos: ["Liste os horários livres de terça", "Quem marcou uma conversa esta semana?"],
    documentacao: "https://cal.com/docs", apelidos: ["agenda"],
  },
  {
    marca: "typeform", nome: "Typeform", descricao: "Consultar formulários e respostas",
    exemplos: ["Resuma as avaliações do evento", "Quais respostas mencionam preço?"],
    documentacao: "https://www.typeform.com/developers", apelidos: ["pesquisa"],
  },
  {
    marca: "jotform", nome: "Jotform", descricao: "Buscar inscrições e respostas",
    exemplos: ["Liste as inscrições de hoje", "Agrupe as respostas por cidade"],
    documentacao: "https://www.jotform.com/developers", apelidos: ["formulário"],
  },
  {
    marca: "tally", nome: "Tally", descricao: "Ler respostas de formulários",
    exemplos: ["Conte as respostas por opção", "Resuma as dúvidas enviadas ontem"],
    documentacao: "https://developers.tally.so", apelidos: ["pesquisa"],
  },
];
