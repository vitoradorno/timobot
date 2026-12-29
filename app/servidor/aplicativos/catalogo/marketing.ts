import type { Ficha } from "../../../compartilhado/aplicativos.ts";

export const marketing: Ficha[] = [
  {
    marca: "meta-ads", nome: "Meta Ads", descricao: "Comparar custos e resultados dos anúncios",
    exemplos: ["Compare o custo por lead deste mês com o anterior", "Quais campanhas gastaram mais sem gerar vendas?"],
    documentacao: "https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-get-started", apelidos: ["Facebook Ads", "Instagram Ads", "tráfego pago"],
  },
  {
    marca: "google-ads", nome: "Google Ads", descricao: "Analisar anúncios e termos de pesquisa",
    exemplos: ["Liste os anúncios com mais conversões", "Compare o custo por clique de cada campanha"],
    documentacao: "https://developers.google.com/google-ads/api", apelidos: ["AdWords", "tráfego pago"],
  },
  {
    marca: "google-analytics", nome: "Google Analytics", descricao: "Medir visitas e conversões por canal",
    exemplos: ["Compare o tráfego orgânico e o pago", "Quais páginas mais geraram vendas ontem?"],
    documentacao: "https://developers.google.com/analytics/devguides/reporting/data/v1", apelidos: ["GA4", "Analytics"],
  },
  {
    marca: "google-search-console", nome: "Google Search Console", descricao: "Ver buscas e cliques no Google",
    exemplos: ["Quais buscas perderam cliques em abril?", "Liste as páginas com mais impressões"],
    documentacao: "https://developers.google.com/webmaster-tools", apelidos: ["GSC", "SEO", "Webmaster Tools"],
  },
  {
    marca: "instagram", nome: "Instagram", descricao: "Acompanhar publicações e alcance",
    exemplos: ["Quais posts tiveram maior alcance?", "Liste os vídeos publicados na semana"],
    documentacao: "https://developers.facebook.com/docs/instagram-platform", apelidos: ["Insta", "Reels", "redes sociais"],
  },
  {
    marca: "linkedin", nome: "LinkedIn", descricao: "Acompanhar publicações da empresa",
    exemplos: ["Mostre os últimos posts da página", "Compare as reações de cada publicação"],
    documentacao: "https://learn.microsoft.com/linkedin", apelidos: ["redes sociais"],
  },
  {
    marca: "tiktok-ads", nome: "TikTok Ads", descricao: "Comparar anúncios e públicos do TikTok",
    exemplos: ["Quais vídeos geraram mais cliques?", "Some o gasto por campanha"],
    documentacao: "https://business-api.tiktok.com/portal/docs", apelidos: ["TikTok for Business"],
  },
  {
    marca: "youtube", nome: "YouTube", descricao: "Pesquisar vídeos e organizar canais",
    exemplos: ["Liste os vídeos recentes do canal", "Quais vídeos têm mais visualizações?"],
    documentacao: "https://developers.google.com/youtube", apelidos: ["YT", "Shorts"],
  },
  {
    marca: "semrush", nome: "Semrush", descricao: "Analisar concorrentes e palavras-chave",
    exemplos: ["Compare meus concorrentes na busca orgânica", "Quais palavras têm baixa concorrência?"],
    documentacao: "https://developer.semrush.com", apelidos: ["SEO", "SEM Rush"],
  },
  {
    marca: "ahrefs", nome: "Ahrefs", descricao: "Pesquisar palavras-chave e links externos",
    exemplos: ["Quem criou links para meu site?", "Quais páginas atraem mais visitas orgânicas?"],
    documentacao: "https://docs.ahrefs.com", apelidos: ["SEO", "backlinks"],
  },
  {
    marca: "mlabs", nome: "mLabs", descricao: "Organizar o calendário de redes sociais",
    exemplos: ["Liste os posts previstos para sexta", "Separe as publicações por rede social"],
    documentacao: "https://ajuda.mlabs.com.br", apelidos: ["posts", "social media"],
  },
  {
    marca: "rd-station", nome: "RD Station", descricao: "Acompanhar leads e campanhas de e-mail",
    exemplos: ["Quantos leads vieram da página de inscrição?", "Separe os novos contatos por origem"],
    documentacao: "https://developers.rdstation.com", apelidos: ["RD Marketing", "Resultados Digitais"],
  },
  {
    marca: "mailchimp", nome: "Mailchimp", descricao: "Comparar envios de e-mail e públicos",
    exemplos: ["Qual campanha teve mais cliques?", "Liste os novos inscritos da semana"],
    documentacao: "https://mailchimp.com/developer", apelidos: ["newsletter", "Mail Chimp"],
  },
  {
    marca: "activecampaign", nome: "ActiveCampaign", descricao: "Consultar automações e contatos",
    exemplos: ["Quem entrou na sequência de boas-vindas?", "Liste as campanhas com mais aberturas"],
    documentacao: "https://developers.activecampaign.com", apelidos: ["Active Campaign", "email"],
  },
  {
    marca: "klaviyo", nome: "Klaviyo", descricao: "Analisar campanhas e fluxos da loja",
    exemplos: ["Compare a receita dos últimos envios", "Quais fluxos recuperaram mais carrinhos?"],
    documentacao: "https://developers.klaviyo.com", apelidos: ["email"],
  },
  {
    marca: "customerio", nome: "Customer.io", descricao: "Consultar jornadas e mensagens",
    exemplos: ["Liste as jornadas ativas", "Qual mensagem teve mais cliques?"],
    documentacao: "https://docs.customer.io", apelidos: ["customer io"],
  },
  {
    marca: "dataforseo", nome: "DataForSEO", descricao: "Consultar posições e volume de busca",
    exemplos: ["Compare o volume destas palavras no Brasil", "Liste os dez primeiros resultados para café"],
    documentacao: "https://docs.dataforseo.com", apelidos: ["SEO"],
  },
  {
    marca: "similarweb", nome: "Similarweb", descricao: "Comparar audiência de sites",
    exemplos: ["Compare as visitas destes domínios", "Quais canais levam tráfego ao concorrente?"],
    documentacao: "https://developers.similarweb.com", apelidos: ["SEO"],
  },
  {
    marca: "millionsend", nome: "MillionSend", descricao: "Acompanhar campanhas de prospecção",
    exemplos: ["Liste as campanhas ativas", "Compare as respostas por campanha"],
    documentacao: "https://millionsend.com", apelidos: ["email"],
  },
];
