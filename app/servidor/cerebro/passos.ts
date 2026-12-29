import path from "node:path";
import { descreverAplicativo } from "../aplicativos.ts";

/** "mcp__claude_ai_Google_Drive__search_files" vira "Google Drive". */
export function nomeDoServidorMcp(ferramenta: string): string | null {
  const m = ferramenta.match(/^(?:mcp__|app_)(.+?)__/);
  if (!m) return null;
  return descreverAplicativo(m[1].replace(/^claude_ai_/, "").replace(/[_-]+/g, " ").trim()).nome;
}

export function rotuloDoPasso(ferramenta: string, entrada: unknown): { rotulo: string; detalhe: string } {
  const obj = entrada && typeof entrada === "object" ? (entrada as Record<string, unknown>) : {};
  const limpa = ferramenta.replace(/^mcp__timobot__/, "");
  const caminho = [obj.caminho, obj.file_path, obj.path].find((v): v is string => typeof v === "string");
  const texto = [obj.query, obj.nome, obj.titulo].find((v): v is string => typeof v === "string") ?? "";
  let alvo = caminho ? path.basename(caminho) : texto;
  if (limpa === "web_ler" || limpa === "computador_abrir") {
    const url = String(obj.endereco ?? caminho ?? "");
    const completo = /^https?:/i.test(url) ? url : `https://${url}`;
    alvo = URL.canParse(completo) ? new URL(completo).hostname.replace(/^www\./, "") : "";
  }
  // O Codex manda a busca como texto solto, e não num objeto.
  if (limpa === "web_search" && typeof entrada === "string") alvo = entrada.slice(0, 80);
  const colega = typeof obj.para === "string" && !/^b_/.test(obj.para) ? obj.para : "";
  const mapa: Record<string, string> = {
    Read: alvo ? `Lendo ${alvo}` : "Lendo arquivo",
    Write: alvo ? `Escrevendo ${alvo}` : "Escrevendo arquivo",
    Edit: alvo ? `Editando ${alvo}` : "Editando arquivo",
    Glob: "Procurando arquivos",
    Grep: "Buscando no texto",
    WebSearch: alvo ? `Pesquisando "${alvo}"` : "Pesquisando na web",
    WebFetch: "Abrindo página na web",
    web_search: alvo ? `Pesquisando "${alvo}"` : "Pesquisando na web",
    file_change: "Mexendo num arquivo",
    command_execution: "Usando o terminal",
    perguntar: "Preparando pergunta",
    criar_rotina: alvo ? `Criando rotina ${alvo}` : "Criando rotina",
    editar_rotina: "Editando rotina",
    excluir_rotina: "Removendo rotina",
    listar_rotinas: "Consultando rotinas",
    listar_contas_email: "Vendo as contas de e-mail",
    testar_conferencia: "Testando a conferência",
    lembrar: "Guardando na memória",
    esquecer: "Atualizando memória",
    listar_memorias: "Consultando memórias",
    procurar_memoria: "Procurando na memória",
    adicionar_regra: "Guardando a regra",
    remover_regra: "Tirando a regra",
    criar_pagina: alvo ? `Criando página ${alvo}` : "Criando página",
    atualizar_pagina: "Atualizando página",
    pagina_dados: "Lendo os dados da página",
    guardar_arquivo: "Salvando arquivo na biblioteca",
    criar_habilidade: alvo ? `Salvando habilidade ${alvo}` : "Salvando habilidade",
    ler_habilidade: alvo ? `Lendo habilidade ${alvo}` : "Lendo habilidade",
    listar_bots: "Listando bots",
    criar_bot: alvo ? `Criando bot ${alvo}` : "Criando bot",
    falar_com_bot: "Conversando com outro bot",
    passar_a_vez: colega ? `Passando a vez para ${colega}` : "Passando a vez",
    notificar: "Enviando notificação",
    ficar_quieto: "Sem novidades",
    pedir_permissao: "Aguardando aprovação",
    computador_abrir: alvo ? `Abrindo ${alvo}` : "Abrindo no computador",
    computador_ler: "Lendo a página",
    computador_clicar: "Clicando na página",
    computador_digitar: "Digitando na página",
    computador_escolher: "Escolhendo uma opção",
    computador_rolar: "Rolando a página",
    computador_voltar: "Voltando uma página",
    computador_foto: "Olhando a tela",
    computador_entrar: "Entrando na conta",
    computador_terminal: typeof obj.titulo === "string" && obj.titulo.trim() ? obj.titulo.trim() : "Usando o terminal",
    computador_tela: "Olhando a tela",
    computador_mouse: "Movendo o mouse",
    computador_teclado: "Usando o teclado",
    computador_ajuda: "Pedindo sua ajuda",
    documento_ler: alvo ? `Lendo ${alvo}` : "Lendo documento",
    documento_criar: alvo ? `Criando ${alvo}` : "Criando documento",
    arquivo_ler: alvo ? `Lendo ${alvo}` : "Lendo arquivo",
    arquivo_escrever: alvo ? `Escrevendo ${alvo}` : "Escrevendo arquivo",
    arquivo_listar: "Olhando os arquivos",
    arquivo_editar: alvo ? `Editando ${alvo}` : "Editando arquivo",
    arquivo_trocar_trecho: alvo ? `Editando ${alvo}` : "Editando arquivo",
    web_ler: alvo ? `Abrindo ${alvo}` : "Abrindo página na web",
    ToolSearch: "Separando as ferramentas",
  };
  const servidor = nomeDoServidorMcp(limpa);
  const rotulo = mapa[limpa] ?? (servidor ? `Consultando ${servidor}` : "Usando uma ferramenta");
  return { rotulo, detalhe: alvo };
}

