import type { Ficha } from "../../../compartilhado/aplicativos.ts";

export const produtividade: Ficha[] = [
  {
    marca: "notion", nome: "Notion", descricao: "Buscar páginas e atualizar bases",
    exemplos: ["Resuma o plano de lançamento", "Crie uma nota com as decisões de hoje"],
    documentacao: "https://developers.notion.com/guides/mcp/get-started-with-mcp", apelidos: ["wiki"],
  },
  {
    marca: "agenda", nome: "Google Agenda", descricao: "Ver compromissos e marcar horários",
    exemplos: ["O que tenho amanhã?", "Encontre uma hora livre na sexta"],
    documentacao: "https://developers.google.com/workspace/guides/configure-mcp-servers", apelidos: ["Google Calendar", "Google Workspace", "calendário"],
  },
  {
    marca: "drive", nome: "Google Drive", descricao: "Encontrar arquivos e pastas",
    exemplos: ["Ache a proposta mais recente", "Liste os arquivos da pasta de contratos"],
    documentacao: "https://developers.google.com/workspace/guides/configure-mcp-servers", apelidos: ["Google Workspace", "arquivos"],
  },
  {
    marca: "google-docs", nome: "Google Docs", descricao: "Ler e editar documentos",
    exemplos: ["Resuma o documento da campanha", "Revise o texto da proposta"],
    documentacao: "https://developers.google.com/workspace/guides/configure-mcp-servers", apelidos: ["Documentos Google", "Google Workspace"],
  },
  {
    marca: "google-sheets", nome: "Google Planilhas", descricao: "Ler e atualizar células",
    exemplos: ["Some as vendas da coluna C", "Encontre cadastros duplicados na planilha"],
    documentacao: "https://developers.google.com/workspace/guides/configure-mcp-servers", apelidos: ["Google Sheets", "Google Workspace"],
  },
  {
    marca: "google-slides", nome: "Google Apresentações", descricao: "Consultar e editar apresentações",
    exemplos: ["Revise os títulos dos slides", "Resuma a apresentação da reunião"],
    documentacao: "https://developers.google.com/workspace/guides/configure-mcp-servers", apelidos: ["Google Slides", "Google Workspace"],
  },
  {
    marca: "google-tasks", nome: "Google Tarefas", descricao: "Organizar listas e pendências",
    exemplos: ["Liste as tarefas de amanhã", "Crie uma tarefa para revisar o contrato"],
    documentacao: "https://developers.google.com/workspace/guides/configure-mcp-servers", apelidos: ["Google Tasks", "Google Workspace"],
  },
  {
    marca: "trello", nome: "Trello", descricao: "Organizar cartões e quadros",
    exemplos: ["Liste os cartões atrasados", "Mova os concluídos para a lista de revisão"],
    documentacao: "https://developer.atlassian.com/cloud/trello", apelidos: ["kanban"],
  },
  {
    marca: "asana", nome: "Asana", descricao: "Acompanhar projetos e prazos",
    exemplos: ["Quais tarefas estão atrasadas?", "Separe as entregas por pessoa"],
    documentacao: "https://developers.asana.com", apelidos: ["projetos"],
  },
  {
    marca: "clickup", nome: "ClickUp", descricao: "Organizar listas e tarefas",
    exemplos: ["Liste as entregas desta semana", "Quais tarefas estão sem responsável?"],
    documentacao: "https://developer.clickup.com", apelidos: ["Click Up"],
  },
  {
    marca: "monday", nome: "monday.com", descricao: "Consultar quadros e responsáveis",
    exemplos: ["Resuma o quadro de produção", "Quais entregas vencem na sexta?"],
    documentacao: "https://developer.monday.com", apelidos: ["Monday"],
  },
  {
    marca: "airtable", nome: "Airtable", descricao: "Consultar e atualizar registros",
    exemplos: ["Liste os registros sem telefone", "Agrupe os contatos por cidade"],
    documentacao: "https://airtable.com/developers", apelidos: ["base de dados"],
  },
  {
    marca: "todoist", nome: "Todoist", descricao: "Planejar tarefas por prioridade",
    exemplos: ["Liste minhas tarefas urgentes", "Organize a semana por prazo"],
    documentacao: "https://developer.todoist.com", apelidos: ["lista"],
  },
  {
    marca: "basecamp", nome: "Basecamp", descricao: "Reunir tarefas e avisos de projetos",
    exemplos: ["Resuma os avisos do projeto", "Quem tem entregas atrasadas?"],
    documentacao: "https://github.com/basecamp/bc3-api", apelidos: ["equipes"],
  },
  {
    marca: "box", nome: "Box", descricao: "Encontrar e ler arquivos",
    exemplos: ["Ache o contrato de prestação de serviços", "Liste os arquivos recentes"],
    documentacao: "https://developer.box.com", apelidos: ["armazenamento"],
  },
  {
    marca: "dropbox", nome: "Dropbox", descricao: "Buscar pastas e documentos",
    exemplos: ["Ache o arquivo final da campanha", "Liste os PDFs da pasta comercial"],
    documentacao: "https://www.dropbox.com/developers", apelidos: ["armazenamento"],
  },
  {
    marca: "egnyte", nome: "Egnyte", descricao: "Pesquisar arquivos do time",
    exemplos: ["Encontre as propostas em PDF", "Liste os documentos da pasta de vendas"],
    documentacao: "https://developers.egnyte.com", apelidos: ["arquivos"],
  },
  {
    marca: "claude", nome: "Claude Docs", descricao: "Organizar documentos da conta Claude",
    exemplos: ["Resuma o documento da proposta", "Revise o texto de apresentação"],
    documentacao: "https://support.claude.com", apelidos: ["Claude"],
  },
];
