import type { Ficha } from "../../../compartilhado/aplicativos.ts";

export const design: Ficha[] = [
  {
    marca: "canva", nome: "Canva", descricao: "Criar e exportar artes",
    exemplos: ["Crie uma apresentação com este roteiro", "Encontre a última arte do evento"],
    documentacao: "https://www.canva.dev/docs/mcp", apelidos: ["posts"],
  },
  {
    marca: "figma", nome: "Figma", descricao: "Ler telas e componentes",
    exemplos: ["Quais cores aparecem nesta tela?", "Liste os componentes do formulário"],
    documentacao: "https://developers.figma.com/docs/figma-mcp-server", apelidos: ["protótipo"],
  },
  {
    marca: "miro", nome: "Miro", descricao: "Organizar ideias em quadros",
    exemplos: ["Agrupe as notas por assunto", "Resuma o quadro de planejamento"],
    documentacao: "https://developers.miro.com", apelidos: ["mapa mental"],
  },
  {
    marca: "lucid", nome: "Lucid", descricao: "Ler diagramas e fluxogramas",
    exemplos: ["Resuma o fluxo de compras", "Mostre as etapas sem responsável"],
    documentacao: "https://developer.lucid.co", apelidos: ["Lucidchart"],
  },
  {
    marca: "gamma", nome: "Gamma", descricao: "Criar apresentações e materiais",
    exemplos: ["Monte uma apresentação de vendas", "Transforme este roteiro em slides"],
    documentacao: "https://developers.gamma.app", apelidos: ["slides"],
  },
  {
    marca: "adobe", nome: "Adobe", descricao: "Trabalhar com imagens e documentos",
    exemplos: ["Separe os arquivos da campanha por formato", "Liste os PDFs da coleção"],
    documentacao: "https://developer.adobe.com", apelidos: ["Adobe for creativity", "Express"],
  },
  {
    marca: "elevenlabs", nome: "ElevenLabs", descricao: "Gerar locuções e transcrições",
    exemplos: ["Liste as vozes disponíveis", "Transcreva o áudio da entrevista"],
    documentacao: "https://elevenlabs.io/docs", apelidos: ["voz"],
  },
  {
    marca: "descript", nome: "Descript", descricao: "Organizar projetos de áudio e vídeo",
    exemplos: ["Liste meus projetos recentes", "Resuma a transcrição da entrevista"],
    documentacao: "https://help.descript.com/api-and-mcp/mcp", apelidos: ["podcast"],
  },
  {
    marca: "runway", nome: "Runway", descricao: "Criar vídeos a partir de imagens",
    exemplos: ["Anime esta foto do produto", "Consulte o andamento do vídeo"],
    documentacao: "https://docs.dev.runwayml.com", apelidos: ["vídeo"],
  },
  {
    marca: "cloudinary", nome: "Cloudinary", descricao: "Organizar arquivos de mídia",
    exemplos: ["Liste as imagens da coleção de verão", "Encontre os vídeos mais pesados"],
    documentacao: "https://cloudinary.com/documentation", apelidos: ["imagens"],
  },
  {
    marca: "wordpress", nome: "WordPress", descricao: "Consultar publicações do blog",
    exemplos: ["Liste os rascunhos pendentes", "Resuma os últimos artigos"],
    documentacao: "https://developer.wordpress.org", apelidos: ["WP"],
  },
  {
    marca: "wix", nome: "Wix", descricao: "Administrar sites e conteúdo",
    exemplos: ["Liste as páginas do site", "Quais produtos estão publicados?"],
    documentacao: "https://dev.wix.com", apelidos: ["sites"],
  },
  {
    marca: "webflow", nome: "Webflow", descricao: "Atualizar páginas e coleções",
    exemplos: ["Liste os artigos da coleção", "Encontre páginas sem descrição"],
    documentacao: "https://developers.webflow.com/mcp", apelidos: ["sites"],
  },
  {
    marca: "sanity", nome: "Sanity", descricao: "Consultar conteúdo do site",
    exemplos: ["Liste os artigos recentes", "Encontre textos sem autor"],
    documentacao: "https://www.sanity.io/docs", apelidos: ["CMS"],
  },
  {
    marca: "contentful", nome: "Contentful", descricao: "Organizar conteúdo em vários idiomas",
    exemplos: ["Quais textos faltam traduzir?", "Liste as entradas em rascunho"],
    documentacao: "https://www.contentful.com/developers/docs", apelidos: ["CMS"],
  },
];
