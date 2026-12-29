import type { Ficha } from "../../../compartilhado/aplicativos.ts";

export const outros: Ficha[] = [
  {
    marca: "treg", nome: "Treg", descricao: "Pesquisar serviços de dados pagos",
    exemplos: ["Quais serviços consultam dados de empresas?", "Confira o custo desta consulta antes de executar"],
    documentacao: "https://docs.treg.to", apelidos: ["API"],
  },
  {
    marca: "composio", nome: "Composio", descricao: "Ligar contas e ações de vários aplicativos",
    exemplos: ["Quais ações estão disponíveis para o Gmail?", "Busque eventos da agenda conectada"],
    documentacao: "https://docs.composio.dev", apelidos: ["ponte", "automação"],
  },
  {
    marca: "zapier", nome: "Zapier", descricao: "Usar ações de aplicativos conectados",
    exemplos: ["Liste as ações disponíveis", "Crie um cartão com os dados do formulário"],
    documentacao: "https://zapier.com/mcp", apelidos: ["ponte", "automação"],
  },
  {
    marca: "make", nome: "Make", descricao: "Executar cenários de automação",
    exemplos: ["Liste os cenários disponíveis", "Execute o cenário de resumo diário"],
    documentacao: "https://developers.make.com/mcp-server", apelidos: ["Integromat", "ponte"],
  },
  {
    marca: "n8n", nome: "n8n", descricao: "Acionar fluxos de trabalho",
    exemplos: ["Liste os fluxos disponíveis", "Execute o fluxo de relatório semanal"],
    documentacao: "https://docs.n8n.io", apelidos: ["automação"],
  },
];
