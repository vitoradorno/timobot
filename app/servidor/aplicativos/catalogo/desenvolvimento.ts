import type { Ficha } from "../../../compartilhado/aplicativos.ts";

export const desenvolvimento: Ficha[] = [
  {
    marca: "github", nome: "GitHub", descricao: "Revisar código e acompanhar tarefas",
    exemplos: ["Liste as revisões pendentes", "Resuma as mudanças da última versão"],
    documentacao: "https://github.com/github/github-mcp-server", apelidos: ["pull requests"],
  },
  {
    marca: "linear", nome: "Linear", descricao: "Organizar tarefas de produto",
    exemplos: ["Liste os erros em aberto", "Resuma as entregas do ciclo"],
    documentacao: "https://linear.app/docs/mcp", apelidos: ["issues"],
  },
  {
    marca: "jira", nome: "Jira e Confluence", descricao: "Buscar tarefas e páginas da Atlassian",
    exemplos: ["Liste as tarefas do ciclo atual", "Encontre a página de requisitos"],
    documentacao: "https://support.atlassian.com", apelidos: ["Atlassian", "Atlassian Rovo", "Jira", "Confluence"],
  },
  {
    marca: "gitlab", nome: "GitLab", descricao: "Consultar projetos e revisões",
    exemplos: ["Quais mudanças aguardam revisão?", "Liste as tarefas do projeto"],
    documentacao: "https://docs.gitlab.com", apelidos: ["git"],
  },
  {
    marca: "vercel", nome: "Vercel", descricao: "Acompanhar publicações de sites",
    exemplos: ["Qual foi a última publicação?", "Resuma as falhas da compilação"],
    documentacao: "https://vercel.com/docs/mcp/vercel-mcp", apelidos: ["deploy"],
  },
  {
    marca: "render", nome: "Render", descricao: "Consultar serviços e publicações",
    exemplos: ["Liste os serviços em execução", "Resuma os erros da última publicação"],
    documentacao: "https://render.com/docs/mcp-server", apelidos: ["deploy"],
  },
  {
    marca: "netlify", nome: "Netlify", descricao: "Consultar sites e versões",
    exemplos: ["Liste os sites da equipe", "Qual publicação falhou?"],
    documentacao: "https://docs.netlify.com", apelidos: ["deploy"],
  },
  {
    marca: "railway", nome: "Railway", descricao: "Acompanhar ambientes e serviços",
    exemplos: ["Liste os ambientes do projeto", "Quais serviços foram publicados hoje?"],
    documentacao: "https://docs.railway.com", apelidos: ["deploy"],
  },
  {
    marca: "cloudflare", nome: "Cloudflare", descricao: "Administrar sites e serviços",
    exemplos: ["Liste os domínios da conta", "Confira os registros deste domínio"],
    documentacao: "https://developers.cloudflare.com/agents/model-context-protocol", apelidos: ["DNS"],
  },
  {
    marca: "sentry", nome: "Sentry", descricao: "Investigar erros do aplicativo",
    exemplos: ["Qual erro afetou mais pessoas?", "Resuma as falhas da última versão"],
    documentacao: "https://docs.sentry.io/product/sentry-mcp", apelidos: ["bugs"],
  },
  {
    marca: "datadog", nome: "Datadog", descricao: "Consultar métricas e alertas",
    exemplos: ["Quais alertas estão ativos?", "Compare a latência de ontem e hoje"],
    documentacao: "https://docs.datadoghq.com", apelidos: ["monitoramento"],
  },
  {
    marca: "grafana", nome: "Grafana", descricao: "Consultar painéis e alertas",
    exemplos: ["Encontre o painel de desempenho", "Liste os alertas em aberto"],
    documentacao: "https://grafana.com/docs", apelidos: ["monitoramento"],
  },
  {
    marca: "postman", nome: "Postman", descricao: "Explorar coleções de requisições",
    exemplos: ["Liste as coleções da equipe", "Encontre exemplos de consulta de clientes"],
    documentacao: "https://learning.postman.com/docs", apelidos: ["API"],
  },
  {
    marca: "expo", nome: "Expo", descricao: "Acompanhar versões de aplicativos",
    exemplos: ["Liste as compilações recentes", "Qual versão foi enviada para Android?"],
    documentacao: "https://docs.expo.dev", apelidos: ["mobile"],
  },
  {
    marca: "digitalocean", nome: "DigitalOcean", descricao: "Consultar servidores e projetos",
    exemplos: ["Liste os servidores ativos", "Agrupe os recursos por projeto"],
    documentacao: "https://docs.digitalocean.com", apelidos: ["nuvem"],
  },
  {
    marca: "jam", nome: "Jam", descricao: "Analisar relatos de falhas",
    exemplos: ["Resuma esta gravação do erro", "Liste os passos para reproduzir o problema"],
    documentacao: "https://jam.dev/docs", apelidos: ["bugs"],
  },
  {
    marca: "huggingface", nome: "Hugging Face", descricao: "Pesquisar modelos e dados",
    exemplos: ["Encontre modelos de tradução para português", "Busque conjuntos de dados de texto"],
    documentacao: "https://huggingface.co/docs", apelidos: ["IA"],
  },
  {
    marca: "launchdarkly", nome: "LaunchDarkly", descricao: "Acompanhar recursos em teste",
    exemplos: ["Quais recursos estão ativos em produção?", "Liste os testes em andamento"],
    documentacao: "https://launchdarkly.com/docs", apelidos: ["flags"],
  },
  {
    marca: "buildkite", nome: "Buildkite", descricao: "Acompanhar testes e compilações",
    exemplos: ["Liste as compilações que falharam", "Compare o tempo das últimas execuções"],
    documentacao: "https://buildkite.com/docs", apelidos: ["CI"],
  },
  {
    marca: "socket", nome: "Socket", descricao: "Consultar dependências de projetos",
    exemplos: ["Liste as dependências do projeto", "Resuma os alertas recentes"],
    documentacao: "https://docs.socket.dev", apelidos: ["pacotes"],
  },
  {
    marca: "honeycomb", nome: "Honeycomb", descricao: "Consultar o desempenho dos serviços",
    exemplos: ["Quais operações demoraram mais?", "Compare a latência por serviço"],
    documentacao: "https://docs.honeycomb.io", apelidos: ["monitoramento"],
  },
  {
    marca: "meta-developer-tools", nome: "Meta Developer Tools", descricao: "Consultar aplicativos e guias da Meta",
    exemplos: ["Liste os aplicativos da conta", "Busque a documentação de notificações"],
    documentacao: "https://developers.facebook.com/docs", apelidos: ["Facebook Developers"],
  },
  {
    marca: "cloudflare-workers", nome: "Cloudflare Workers", descricao: "Consultar recursos dos Workers",
    exemplos: ["Liste os bancos D1", "Quais filas estão configuradas?"],
    documentacao: "https://developers.cloudflare.com/workers", apelidos: ["bindings"],
  },
  {
    marca: "cloudflare-observability", nome: "Cloudflare Observability", descricao: "Analisar registros dos Workers",
    exemplos: ["Liste os erros de ontem", "Compare o tempo de resposta por rota"],
    documentacao: "https://developers.cloudflare.com/workers/observability", apelidos: ["logs"],
  },
  {
    marca: "cloudflare-browser", nome: "Cloudflare Browser", descricao: "Consultar páginas pelo navegador remoto",
    exemplos: ["Extraia o texto desta página", "Liste os links do site"],
    documentacao: "https://developers.cloudflare.com/browser-rendering", apelidos: ["navegador"],
  },
];
