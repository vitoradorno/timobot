/** O computador de cada bot: área de trabalho, navegador, terminal e arquivos, isolados da máquina onde o Timobot roda. */

/**
 * completo: computador inteiro, num contêiner só dele.
 * navegador: só o navegador, quando a máquina não tem Docker.
 * desligado: a pessoa não quer que este bot use computador.
 */
export type TipoComputador = "completo" | "navegador" | "desligado";

/** Situação do computador completo na instalação. */
export interface EstadoDaCaixa {
  /**
   * sem_docker: a máquina não tem Docker, ou o Timobot não consegue falar com ele.
   * falta_preparar: o Docker responde, mas a imagem ainda não foi montada.
   * preparando: montando a imagem (alguns minutos, na instalação e em algumas atualizações).
   * pronta: é só ligar.
   */
  situacao: "sem_docker" | "falta_preparar" | "preparando" | "pronta" | "erro";
  /** frase para a tela */
  texto: string;
  /** 0 a 1 enquanto prepara */
  andamento: number | null;
  /** o que está instalando agora: "Navegador", "Ferramentas" */
  passo: string | null;
  versaoDaImagem: string | null;
  /** quantos ligam ao mesmo tempo */
  vagas: { usadas: number; total: number };
}

export interface ArquivoDoComputador {
  /** relativo à pasta de trabalho do bot, com barra normal: "relatorios/novembro.xlsx" */
  caminho: string;
  nome: string;
  tipo: "pasta" | "arquivo";
  mime: string;
  tamanho: number;
  alteradoEm: string;
}

export interface PastaDoComputador {
  caminho: string;
  itens: ArquivoDoComputador[];
  /** true quando havia mais do que cabe na lista */
  cortada: boolean;
}

/** Cartão vivo do terminal na conversa. Uma mensagem por sequência de comandos da mesma tarefa. */
export interface CartaoTerminal {
  tipo: "terminal";
  estado: "rodando" | "concluido" | "erro" | "parado";
  comandos: Array<{
    comando: string;
    /** frase curta do que o bot quis fazer: "Somando as vendas por região" */
    titulo: string;
    /** fim da saída, já sem cores de terminal e com segredos cobertos */
    saida: string;
    codigo: number | null;
    duracaoMs: number | null;
    /** só quando falhou: o porquê numa frase para a pessoa */
    motivo?: string;
  }>;
}

/** O bot chamou a pessoa para resolver algo na tela dele: captcha, código do celular, escolha. */
export interface CartaoAjuda {
  tipo: "ajuda";
  pedido: string;
  estado: "esperando" | "feito" | "recusado" | "vencido";
  /** o que a pessoa escreveu ao devolver */
  recado: string | null;
}

/** Arquivos que o bot entregou nesta resposta, com prévia e botão de baixar. */
export interface CartaoArquivos {
  tipo: "arquivos";
  itens: Array<{ itemId: string; nome: string; mime: string; tamanho: number }>;
}

/** Quando a IA do bot chegou no limite e outra assumiu. */
export interface CartaoTroca {
  tipo: "troca";
  de: string;
  para: string;
  motivo: string;
  /** quando a primeira volta, se ela informou */
  voltaEm: string | null;
}

export type CartaoMensagem = CartaoTerminal | CartaoAjuda | CartaoArquivos | CartaoTroca;

/** Tarefa que a pessoa mostra uma vez para o bot aprender. */
export interface Gravacao {
  id: string;
  botId: string;
  nome: string;
  estado: "gravando" | "escrevendo" | "pronta" | "erro";
  passos: Array<{
    em: string;
    /** "Clicou em Exportar" */
    texto: string;
    endereco: string | null;
    /** número da foto, em `/gravacoes/:id/fotos/:n` */
    foto: number | null;
  }>;
  duracaoMs: number;
  /** habilidade criada a partir dela */
  habilidadeId: string | null;
  erro: string | null;
  criadaEm: string;
}
