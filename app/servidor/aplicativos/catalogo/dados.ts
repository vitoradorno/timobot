import type { Ficha } from "../../../compartilhado/aplicativos.ts";

export const dados: Ficha[] = [
  {
    marca: "power-bi", nome: "Power BI", descricao: "Consultar relatórios e indicadores",
    exemplos: ["Compare a receita por região", "Liste os relatórios do time"],
    documentacao: "https://learn.microsoft.com/power-bi", apelidos: ["PowerBI"],
  },
  {
    marca: "looker-studio", nome: "Looker Studio", descricao: "Organizar relatórios e fontes de dados",
    exemplos: ["Liste os relatórios compartilhados", "Identifique as fontes de cada painel"],
    documentacao: "https://developers.google.com/looker-studio", apelidos: ["Google Data Studio"],
  },
  {
    marca: "google-bigquery", nome: "BigQuery", descricao: "Consultar conjuntos de dados",
    exemplos: ["Some a receita por estado", "Liste as tabelas de pedidos"],
    documentacao: "https://cloud.google.com/bigquery/docs", apelidos: ["Google BigQuery", "SQL"],
  },
  {
    marca: "supabase", nome: "Supabase", descricao: "Consultar tabelas e projetos",
    exemplos: ["Liste as tabelas do projeto", "Conte os cadastros de ontem"],
    documentacao: "https://supabase.com/docs/guides/getting-started/mcp", apelidos: ["Postgres"],
  },
  {
    marca: "posthog", nome: "PostHog", descricao: "Analisar o uso do produto",
    exemplos: ["Onde os usuários abandonam o cadastro?", "Compare os acessos por dispositivo"],
    documentacao: "https://posthog.com/docs", apelidos: ["eventos"],
  },
  {
    marca: "mixpanel", nome: "Mixpanel", descricao: "Comparar eventos e retenção",
    exemplos: ["Quantas pessoas voltaram na segunda semana?", "Compare os cadastros por canal"],
    documentacao: "https://docs.mixpanel.com", apelidos: ["funil"],
  },
  {
    marca: "amplitude", nome: "Amplitude", descricao: "Medir comportamento no aplicativo",
    exemplos: ["Compare as ações antes da compra", "Qual etapa tem mais desistências?"],
    documentacao: "https://amplitude.com/docs", apelidos: ["eventos"],
  },
  {
    marca: "himetrica", nome: "HiMetrica", descricao: "Analisar métricas do site",
    exemplos: ["Quais páginas receberam mais visitas?", "Separe o tráfego por origem"],
    documentacao: "https://himetrica.com", apelidos: ["analytics"],
  },
  {
    marca: "hex", nome: "Hex", descricao: "Consultar análises e projetos",
    exemplos: ["Encontre as análises de receita", "Resuma o projeto de retenção"],
    documentacao: "https://learn.hex.tech", apelidos: ["relatórios"],
  },
  {
    marca: "clickhouse", nome: "ClickHouse", descricao: "Consultar eventos e tabelas",
    exemplos: ["Conte os eventos por hora", "Quais tabelas ocupam mais espaço?"],
    documentacao: "https://clickhouse.com/docs", apelidos: ["SQL"],
  },
  {
    marca: "motherduck", nome: "MotherDuck", descricao: "Explorar bancos de dados",
    exemplos: ["Liste as colunas da tabela de clientes", "Compare os pedidos por mês"],
    documentacao: "https://motherduck.com/docs", apelidos: ["DuckDB"],
  },
  {
    marca: "neon", nome: "Neon", descricao: "Consultar bancos e projetos",
    exemplos: ["Liste os bancos do projeto", "Mostre as tabelas de produção"],
    documentacao: "https://neon.com/docs", apelidos: ["Postgres"],
  },
  {
    marca: "prisma", nome: "Prisma Postgres", descricao: "Organizar bancos de dados",
    exemplos: ["Liste meus projetos", "Mostre os bancos de teste"],
    documentacao: "https://www.prisma.io/docs", apelidos: ["SQL"],
  },
  {
    marca: "planetscale", nome: "PlanetScale", descricao: "Consultar bancos e versões",
    exemplos: ["Liste os bancos da equipe", "Quais versões estão em uso?"],
    documentacao: "https://planetscale.com/docs", apelidos: ["SQL"],
  },
];
