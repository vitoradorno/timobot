import { partesDoConector } from "./aprovacoes-regras.ts";

const PALAVRAS_DE_ACAO: Record<string, string> = {
  add: "adicionar", append: "acrescentar", apply: "aplicar", archive: "arquivar", cancel: "cancelar", complete: "concluir",
  copy: "copiar", create: "criar", delete: "apagar", download: "baixar", duplicate: "duplicar", edit: "editar",
  export: "exportar", forward: "encaminhar", generate: "gerar", insert: "inserir", mark: "marcar", move: "mover",
  post: "publicar", publish: "publicar", remove: "remover", rename: "renomear", reply: "responder", restore: "restaurar",
  schedule: "agendar", send: "enviar", share: "compartilhar", trash: "mandar para a lixeira", update: "atualizar", upload: "enviar",
  board: "quadro", calendar: "agenda", comment: "comentário", contact: "contato", database: "base", document: "documento",
  draft: "rascunho", email: "e-mail", event: "evento", file: "arquivo", folder: "pasta", image: "imagem", label: "marcador",
  message: "mensagem", page: "página", pages: "páginas", project: "projeto", record: "registro", records: "registros",
  report: "relatório", site: "site", task: "tarefa", tasks: "tarefas", thread: "conversa", video: "vídeo",
};

/** "create event" vira "criar evento"; se alguma palavra for desconhecida, fica o nome original entre aspas. */
export function acaoEmPortugues(acao: string): string {
  const palavras = acao.split(" ").map((p) => PALAVRAS_DE_ACAO[p]);
  return palavras.every(Boolean) ? palavras.join(" ") : `executar "${acao}"`;
}

export function descreverAcao(ferramenta: string, entrada: unknown): { titulo: string; detalhe: string } {
  const obj = entrada && typeof entrada === "object" ? (entrada as Record<string, unknown>) : {};
  const caminho =
    typeof obj.file_path === "string"
      ? obj.file_path
      : typeof obj.path === "string"
        ? obj.path
        : typeof obj.url === "string"
          ? obj.url
          : null;

  switch (ferramenta) {
    case "Write":
      return {
        titulo: "Criar ou sobrescrever arquivo",
        detalhe: caminho ? `O bot quer gravar em ${caminho}.` : "O bot quer gravar um arquivo na pasta dele.",
      };
    case "Edit":
      return {
        titulo: "Editar arquivo",
        detalhe: caminho ? `O bot quer alterar o arquivo ${caminho}.` : "O bot quer editar um arquivo.",
      };
    case "WebFetch":
      return {
        titulo: "Abrir endereço na web",
        detalhe: caminho ? `O bot quer acessar ${caminho}.` : "O bot quer ler o conteúdo de uma página na web.",
      };
    case "WebSearch": {
      const termos = typeof obj.query === "string" ? obj.query.trim() : "";
      const curto = termos.length > 80 ? `${termos.slice(0, 79).trimEnd()}…` : termos;
      return {
        titulo: curto ? `Pesquisar "${curto}" na web?` : "Pesquisar na web",
        detalhe: termos ? `O bot quer pesquisar na web:\n${termos}` : "O bot quer fazer uma pesquisa na web.",
      };
    }
    default: {
      const conector = partesDoConector(ferramenta);
      if (conector) {
        return {
          titulo: `Agir no ${conector.app}`,
          detalhe: `O bot quer ${acaoEmPortugues(conector.acao)} no ${conector.app}. Confira os dados antes de permitir.`,
        };
      }
      return {
        titulo: `Usar ${ferramenta}`,
        detalhe: caminho
          ? `O bot pediu permissão para executar ${ferramenta} em ${caminho}.`
          : `O bot pediu permissão para executar a ação ${ferramenta}.`,
      };
    }
  }
}

export function nomeParaRegra(ferramenta: string, titulo: string): string {
  const [, tipo, resto] = ferramenta.match(/^(computador|saida|cofre|cofre_terminal|terminal|mesa):(.+)$/) ?? [];
  if (tipo === "computador") return `cliques e envios em ${resto}`;
  if (tipo === "saida") return `abrir e preencher ${resto} depois de ler dados seus`;
  // "cofre:<id>@<site>": o nome da conta só está no título do cartão.
  if (tipo === "cofre") return `${titulo.charAt(0).toLowerCase()}${titulo.slice(1)}`;
  if (tipo === "cofre_terminal") {
    const [segredo, hosts] = resto.split("@");
    return hosts ? `usar o segredo ${segredo} em ${hosts} no terminal` : `usar o segredo ${resto} no terminal`;
  }
  if (tipo === "terminal") return `comandos de ${resto} no terminal`;
  if (tipo === "mesa") return `ações pela tela em ${resto}`;
  const conector = partesDoConector(ferramenta);
  return conector ? `${acaoEmPortugues(conector.acao)} no ${conector.app}` : ferramenta;
}
