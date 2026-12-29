import { PROGRAMAS_DA_MESA } from "./caixa/tipos.ts";
import type { DefinicaoFerramentaComputador } from "./ferramentas.ts";

/**
 * Ferramentas novas do computador completo (terminal, área de trabalho e pedido de ajuda).
 * As descrições ensinam o bot a escolher o caminho mais direto e seguro:
 * terminal para conta/arquivo/conversão, navegador para sites, e tela/mouse/teclado só quando não há outro jeito.
 */
export const FERRAMENTAS_COMPUTADOR_COMPLETO: DefinicaoFerramentaComputador[] = [
  {
    name: "computador_terminal",
    description:
      "Executa comandos no terminal Linux do computador do bot (pasta /trabalho, como usuário bot). " +
      "Prefira o terminal para contas, planilhas, documentos, PDFs, gráficos, conversões, scripts e organização de arquivos (Python, pandas, openpyxl, python-docx, python-pptx, pandoc, Node, ffmpeg, tesseract). " +
      "O comando para-pdf ENTRADA [SAIDA.pdf] transforma .docx, .md, .csv e .html em PDF. " +
      "Para mexer em sites, use as ferramentas de navegador (computador_abrir, computador_ler...). " +
      "Comandos que enviam ou publicam dados para fora pedem confirmação. Depois de ler dados da pessoa, a internet do terminal desliga sozinha; passe internet: true só quando precisar pedir autorização para ligar. " +
      "Segredos do cofre podem ser pedidos em segredos: [\"NOME\"] e entram como variável de ambiente só neste comando (sem aparecer na saída). " +
      "Se o comando passar de segundos, continua em segundo plano e devolve um número para consultar com acompanhar.",
    inputSchema: {
      type: "object",
      properties: {
        titulo: {
          type: "string",
          description:
            "Sempre junto com comando: o que ele faz, numa frase curta no gerúndio, como a pessoa diria. É o que aparece na conversa no lugar do comando. Ex.: \"Somando as vendas por região\", \"Criando o arquivo de vendas\".",
        },
        comando: {
          type: "string",
          description: "Linha de comando bash a executar em /trabalho.",
        },
        pasta: {
          type: "string",
          description: "Subpasta relativa a /trabalho onde rodar o comando.",
        },
        segundos: {
          type: "integer",
          minimum: 1,
          maximum: 1800,
          description: "Quantos segundos esperar antes de deixar em segundo plano (padrão 120, até 1800).",
        },
        segredos: {
          type: "array",
          items: { type: "string" },
          description: "Nomes de segredos do cofre para injetar como variáveis de ambiente só neste comando.",
        },
        internet: {
          type: "boolean",
          description: "Use true só quando a internet do terminal estiver travada por proteção de dados e o comando realmente precisar acessar a rede.",
        },
        acompanhar: {
          type: "integer",
          minimum: 1,
          description: "Número retornado por um comando que ficou em segundo plano para acompanhar a saída e o fim.",
        },
        parar: {
          type: "boolean",
          description: "Com acompanhar, encerra o comando em segundo plano.",
        },
      },
    },
  },
  {
    name: "computador_tela",
    description:
      "Tira uma foto da área de trabalho inteira do computador do bot e lista as janelas abertas e o tamanho da tela. " +
      "Use só para o que não é site: o gerenciador de arquivos, o bloco de notas, uma imagem ou um PDF aberto. " +
      "Para sites use computador_abrir/computador_ler; para arquivos e conversões use computador_terminal. " +
      "Não há programa de planilha, documento nem apresentação: esses você cria e altera pelo terminal. " +
      "Opcionalmente foca uma janela pelo id ou abre um arquivo/programa na mesa.",
    inputSchema: {
      type: "object",
      properties: {
        focar: {
          type: "string",
          description: "ID de uma janela aberta para trazer para frente antes da foto.",
        },
        abrir: {
          type: "string",
          description: "Caminho relativo em /trabalho de um arquivo para abrir: PDF no navegador, imagem no visualizador, texto no bloco de notas, pasta no gerenciador de arquivos.",
        },
        programa: {
          type: "string",
          enum: [...PROGRAMAS_DA_MESA],
          description: "Programa para abrir na área de trabalho. notas é o bloco de notas.",
        },
      },
    },
  },
  {
    name: "computador_mouse",
    description:
      "Age com o mouse na área de trabalho usando as coordenadas (x, y) da última foto de computador_tela (a escala é convertida automaticamente) e devolve uma foto nova. " +
      "Use só quando não houver outro jeito fora do navegador: com o Chrome na frente, cliques por coordenada são recusados (use computador_clicar/computador_digitar).",
    inputSchema: {
      type: "object",
      properties: {
        acao: {
          type: "string",
          enum: ["clicar", "duplo_clique", "clique_direito", "mover", "arrastar", "rolar"],
          description: "Tipo de ação do mouse.",
        },
        x: { type: "number", description: "Coordenada X na última foto de computador_tela." },
        y: { type: "number", description: "Coordenada Y na última foto de computador_tela." },
        ate_x: { type: "number", description: "Destino X para arrastar." },
        ate_y: { type: "number", description: "Destino Y para arrastar." },
        direcao: {
          type: "string",
          enum: ["cima", "baixo", "esquerda", "direita"],
          description: "Direção quando acao for rolar.",
        },
        passos: { type: "integer", minimum: 1, maximum: 20, description: "Quantidade de passos na rolagem." },
        botao: { type: "string", enum: ["esquerdo", "direito", "meio"] },
        vezes: { type: "integer", enum: [1, 2, 3] },
        confirmar: {
          type: "boolean",
          description: "Exceção: pede licença com foto marcada quando for estritamente necessário clicar por coordenada sobre a janela do Chrome.",
        },
      },
      required: ["acao", "x", "y"],
    },
  },
  {
    name: "computador_teclado",
    description:
      "Digita texto (com acentos e emoji) ou envia combinação de teclas (ex.: \"ctrl+s\", \"Enter\", \"alt+Tab\") na janela ativa da área de trabalho e devolve uma foto nova. " +
      "Use só fora do navegador; em sites use computador_digitar e computador_entrar.",
    inputSchema: {
      type: "object",
      properties: {
        texto: { type: "string", description: "Texto a escrever na janela ativa." },
        tecla: { type: "string", description: "Combinação de teclas, ex.: ctrl+s, Enter, Esc, alt+Tab." },
        confirmar: {
          type: "boolean",
          description: "Exceção: pede licença à pessoa quando for estritamente necessário digitar pela tela na janela do Chrome.",
        },
      },
    },
  },
  {
    name: "computador_ajuda",
    description:
      "Mostra o cartão \"Preciso de você\" na conversa, envia notificação e espera até 30 minutos a pessoa resolver algo na tela (captcha, código do celular, confirmação visual ou escolha) e devolver. " +
      "Devolve se foi feito, recusado ou vencido, com o recado da pessoa.",
    inputSchema: {
      type: "object",
      properties: {
        pedido: {
          type: "string",
          description: "Frase curta e clara explicando exatamente o que a pessoa precisa fazer.",
        },
      },
      required: ["pedido"],
    },
  },
];
