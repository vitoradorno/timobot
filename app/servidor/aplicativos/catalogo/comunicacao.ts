import type { Ficha } from "../../../compartilhado/aplicativos.ts";

export const comunicacao: Ficha[] = [
  {
    marca: "google-contacts", nome: "Google Contatos", descricao: "Buscar telefones e endereços de e-mail",
    exemplos: ["Encontre os contatos da agência", "Qual é o e-mail da gráfica?"],
    documentacao: "https://developers.google.com/people/api/mcp", apelidos: ["Google Contacts", "People API", "Google Workspace"],
  },
  {
    marca: "whatsapp-business", nome: "WhatsApp Business", descricao: "Consultar contas e modelos de mensagem",
    exemplos: ["Liste os modelos aprovados", "Quais modelos ainda estão em análise?"],
    documentacao: "https://developers.facebook.com/docs/whatsapp", apelidos: ["WhatsApp Business Platform", "WABA", "zap"],
  },
  {
    marca: "gmail", nome: "Gmail", descricao: "Encontrar e-mails e preparar respostas",
    exemplos: ["Resuma os e-mails sem resposta", "Prepare um rascunho para o último orçamento"],
    documentacao: "https://developers.google.com/workspace/guides/configure-mcp-servers", apelidos: ["Google Mail", "Google Workspace", "email"],
  },
  {
    marca: "microsoft", nome: "Microsoft 365", descricao: "Consultar e-mails, arquivos e reuniões",
    exemplos: ["Resuma os e-mails de hoje no Outlook", "Localize a proposta no OneDrive"],
    documentacao: "https://learn.microsoft.com/graph", apelidos: ["Office 365", "Teams", "Outlook", "OneDrive", "SharePoint"],
  },
  {
    marca: "slack", nome: "Slack", descricao: "Buscar conversas e mensagens",
    exemplos: ["Resuma o canal de vendas", "Encontre o anúncio do lançamento"],
    documentacao: "https://docs.slack.dev", apelidos: ["canais"],
  },
  {
    marca: "google-chat", nome: "Google Chat", descricao: "Consultar espaços e mensagens",
    exemplos: ["Resuma as mensagens de hoje", "Encontre a conversa sobre a entrega"],
    documentacao: "https://developers.google.com/workspace/guides/configure-mcp-servers", apelidos: ["Google Workspace", "Hangouts"],
  },
  {
    marca: "intercom", nome: "Intercom", descricao: "Consultar conversas de atendimento",
    exemplos: ["Liste as conversas em aberto", "Quais dúvidas mais se repetem?"],
    documentacao: "https://developers.intercom.com", apelidos: ["suporte"],
  },
  {
    marca: "helpscout", nome: "Help Scout", descricao: "Organizar solicitações de suporte",
    exemplos: ["Liste os pedidos mais antigos", "Resuma os chamados de troca"],
    documentacao: "https://developer.helpscout.com", apelidos: ["HelpScout"],
  },
  {
    marca: "gorgias", nome: "Gorgias", descricao: "Analisar atendimento da loja",
    exemplos: ["Quais pedidos geraram reclamações?", "Liste os chamados sem resposta"],
    documentacao: "https://developers.gorgias.com", apelidos: ["suporte"],
  },
  {
    marca: "pylon", nome: "Pylon", descricao: "Consultar chamados de clientes",
    exemplos: ["Liste os chamados urgentes", "Quais clientes aguardam retorno?"],
    documentacao: "https://docs.usepylon.com", apelidos: ["suporte"],
  },
  {
    marca: "resend", nome: "Resend", descricao: "Consultar envios e domínios de e-mail",
    exemplos: ["Quais domínios estão verificados?", "Liste as falhas de entrega"],
    documentacao: "https://resend.com/docs", apelidos: ["email"],
  },
  {
    marca: "inbox-zero", nome: "Inbox Zero", descricao: "Organizar a caixa de entrada",
    exemplos: ["Separe os boletins dos demais e-mails", "Liste os remetentes mais frequentes"],
    documentacao: "https://docs.getinboxzero.com", apelidos: ["email"],
  },
  {
    marca: "granola", nome: "Granola", descricao: "Resumir notas de reuniões",
    exemplos: ["Quais decisões tomamos na última reunião?", "Liste as tarefas combinadas com o time"],
    documentacao: "https://help.granola.ai", apelidos: ["atas"],
  },
  {
    marca: "fireflies", nome: "Fireflies", descricao: "Buscar transcrições de chamadas",
    exemplos: ["Resuma a demonstração de ontem", "Quem ficou de enviar a proposta?"],
    documentacao: "https://docs.fireflies.ai", apelidos: ["reuniões"],
  },
  {
    marca: "otter", nome: "Otter", descricao: "Ler transcrições de reuniões",
    exemplos: ["Quais datas o cliente mencionou?", "Resuma os pontos em aberto"],
    documentacao: "https://help.otter.ai", apelidos: ["atas"],
  },
  {
    marca: "readai", nome: "Read AI", descricao: "Consultar resumos de reuniões",
    exemplos: ["Liste os compromissos assumidos na reunião", "Resuma a conversa sobre orçamento"],
    documentacao: "https://support.read.ai", apelidos: ["Read.ai"],
  },
];
