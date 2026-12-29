import type { Ficha } from "../../../compartilhado/aplicativos.ts";

export const busca: Ficha[] = [
  {
    marca: "apify", nome: "Apify", descricao: "Executar coletores e consultar resultados",
    exemplos: ["Liste as últimas coletas", "Resuma os dados da coleta de produtos"],
    documentacao: "https://docs.apify.com", apelidos: ["scraping"],
  },
  {
    marca: "firecrawl", nome: "Firecrawl", descricao: "Extrair texto de páginas públicas",
    exemplos: ["Resuma a página de preços", "Liste os links desta página"],
    documentacao: "https://docs.firecrawl.dev", apelidos: ["scraping"],
  },
  {
    marca: "tavily", nome: "Tavily", descricao: "Pesquisar na internet com fontes",
    exemplos: ["Pesquise tendências de varejo no Brasil", "Compare as fontes sobre vendas online"],
    documentacao: "https://docs.tavily.com", apelidos: ["pesquisa"],
  },
  {
    marca: "exa", nome: "Exa", descricao: "Encontrar sites e textos relacionados",
    exemplos: ["Encontre sites parecidos com este", "Pesquise estudos sobre conversão"],
    documentacao: "https://docs.exa.ai", apelidos: ["pesquisa"],
  },
  {
    marca: "perplexity", nome: "Perplexity", descricao: "Pesquisar e resumir fontes da web",
    exemplos: ["Pesquise dados recentes de comércio eletrônico", "Resuma as fontes sobre o mercado de café"],
    documentacao: "https://docs.perplexity.ai", apelidos: ["pesquisa"],
  },
  {
    marca: "google-maps", nome: "Google Maps", descricao: "Encontrar lugares e trajetos",
    exemplos: ["Procure cafeterias no centro de Recife", "Compare os trajetos até o evento"],
    documentacao: "https://developers.google.com/maps", apelidos: ["mapas"],
  },
  {
    marca: "context7", nome: "Context7", descricao: "Buscar documentação de bibliotecas",
    exemplos: ["Encontre exemplos de formulários no React", "Consulte a documentação do Vite"],
    documentacao: "https://context7.com/docs", apelidos: ["código"],
  },
  {
    marca: "deepwiki", nome: "DeepWiki", descricao: "Entender repositórios públicos",
    exemplos: ["Explique a estrutura deste projeto", "Onde ficam os testes deste pacote?"],
    documentacao: "https://docs.devin.ai", apelidos: ["código"],
  },
  {
    marca: "microsoft-learn", nome: "Microsoft Learn", descricao: "Pesquisar guias da Microsoft",
    exemplos: ["Busque exemplos de fórmulas no Excel", "Como compartilhar um painel do Power BI?"],
    documentacao: "https://learn.microsoft.com", apelidos: ["documentação"],
  },
  {
    marca: "aws-knowledge", nome: "AWS Knowledge", descricao: "Pesquisar guias da Amazon Web Services",
    exemplos: ["Consulte os limites do S3", "Como programar uma cópia de segurança?"],
    documentacao: "https://docs.aws.amazon.com", apelidos: ["documentação"],
  },
  {
    marca: "cloudflare-docs", nome: "Cloudflare Docs", descricao: "Pesquisar guias da Cloudflare",
    exemplos: ["Como configurar um domínio?", "Busque os limites do Workers"],
    documentacao: "https://developers.cloudflare.com", apelidos: ["documentação"],
  },
];
