import type { CartaoMensagem } from "@comum/computador";
import type { Aprovacao, Bot, Mensagem, NavegacaoConversa, ResumoComputador, Segredo } from "@comum/tipos";

const LOJA = "papelaria-aurora.com.br";

interface Exemplo {
  bots: Bot[];
  mensagensPorConversa: Record<string, Mensagem[]>;
  resumos: Record<string, ResumoComputador>;
  segredos: Segredo[];
}

/**
 * O que os bots fazem no navegador deles, para o modo ?exemplo: cartão vivo, parado e com erro, pedido com
 * foto e com motivo, e login. A loja é inventada e as fotos ficam em public/exemplo. O Téo mostra o resto do
 * computador: terminal, arquivos, pedido de ajuda e troca de IA.
 */
export function criarExemploDoNavegador(min: (n: number) => string): Exemplo {
  const bot = (dados: Pick<Bot, "id" | "nome" | "forma" | "cor" | "ordem" | "resumo" | "estado" | "atividade"> & { previa: string }): Bot => {
    const { previa, ...resto } = dados;
    return {
      principal: false,
      fixado: false,
      oculto: false,
      secaoId: null,
      instrucoes: "",
      regras: ["Pedir aprovação antes de enviar qualquer mensagem para fora"],
      motor: "claude",
      modelo: "sonnet",
      esforco: "medium",
      voz: { nome: "Brisa", velocidade: 1, idioma: "auto" },
      iniciativa: false,
      conectores: [],
      trocaIa: true,
      aprende: true,
      computador: "completo",
      naoLidas: 0,
      rascunho: "",
      ultima: { texto: previa, autor: "bot", em: min(1) },
      modeloOrigem: null,
      criadoEm: min(4000),
      ...resto,
    };
  };

  const mensagem = (conversaId: string, id: string, minutos: number, dados: Partial<Mensagem>): Mensagem => ({
    id,
    conversaId,
    autor: "bot",
    botId: dados.autor === "voce" ? null : conversaId,
    tipo: "texto",
    texto: "",
    citacao: null,
    anexos: [],
    pergunta: null,
    aprovacao: null,
    itemId: null,
    evento: null,
    cartao: null,
    pessoa: null,
    canal: null,
    reacao: null,
    rodadaId: null,
    parcial: false,
    criadaEm: min(minutos),
    ...dados,
  });
  const voce = (texto: string): Partial<Mensagem> => ({ autor: "voce", texto });
  const navegou = (estado: NavegacaoConversa["estado"], sites: string[], atividade = ""): Partial<Mensagem> => ({
    tipo: "navegador",
    navegador: { estado, atividade, sites, terminadoEm: estado === "trabalhando" ? null : min(1) },
  });
  const pediu = (aprovacao: Aprovacao): Partial<Mensagem> => ({ tipo: "aprovacao", aprovacao });
  const mostrou = (cartao: CartaoMensagem): Partial<Mensagem> => ({ tipo: "cartao", cartao });
  const as18h40 = new Date();
  as18h40.setHours(18, 40, 0, 0);
  const computador = (botId: string, caminho: string): ResumoComputador => ({
    botId,
    tipo: "completo",
    estado: "ativo",
    gravando: false,
    controle: "bot",
    titulo: "Papelaria Aurora",
    endereco: `https://${LOJA}${caminho}`,
    erro: null,
    atualizadoEm: min(1),
  });

  return {
    bots: [
      bot({
        id: "bot_nina",
        nome: "Nina",
        forma: "favo",
        cor: "verde",
        ordem: 3,
        resumo: "Compara preços e acompanha o que você quer comprar.",
        estado: "trabalhando",
        atividade: `Abrindo ${LOJA}`,
        previa: "Vou abrir a vitrine agora e conferir se o preço ainda é esse.",
      }),
      bot({
        id: "bot_lia",
        nome: "Lia",
        forma: "coracao",
        cor: "rosa",
        ordem: 4,
        resumo: "Cuida dos pedidos e avisa quando a entrega atrasa.",
        estado: "esperando",
        atividade: "Esperando você",
        previa: `Entrar em ${LOJA}`,
      }),
      bot({
        id: "bot_max",
        nome: "Max",
        forma: "palheta",
        cor: "roxo",
        ordem: 5,
        resumo: "Resolve pendências com lojas pelo formulário de contato.",
        estado: "esperando",
        atividade: "Esperando você",
        previa: "Confirmar clique no site",
      }),
      bot({
        id: "bot_teo",
        nome: "Téo",
        forma: "caixa",
        cor: "azul",
        ordem: 6,
        resumo: "Monta planilhas e fecha os números do mês.",
        estado: "trabalhando",
        atividade: "Montando o gráfico por região",
        previa: "Agora vou montar o gráfico para a reunião.",
      }),
    ],

    mensagensPorConversa: {
      bot_nina: [
        mensagem("bot_nina", "mn_1", 64, voce("quanto está a agenda semanal 2027 nas lojas que eu te passei?")),
        mensagem("bot_nina", "mn_2", 62, navegou("concluido", [LOJA, "papelariacentraldesaojosedoscampos.com.br", "livraria-do-largo.com.br"])),
        mensagem("bot_nina", "mn_3", 62, {
          texto: "Achei nas três: **R$ 72,00** na Papelaria Aurora, R$ 79,90 na Central e R$ 84,00 na Livraria do Largo. Só a Aurora entrega antes de sexta.",
        }),
        mensagem("bot_nina", "mn_4", 2, voce("boa. fica de olho na Aurora e me avisa se baixar de 70")),
        mensagem("bot_nina", "mn_5", 1, { texto: "Combinado. Vou abrir a vitrine agora e conferir se o preço ainda é esse." }),
        mensagem("bot_nina", "mn_6", 1, navegou("trabalhando", [LOJA], `Abrindo ${LOJA}`)),
      ],
      bot_lia: [
        mensagem("bot_lia", "ml_1", 190, voce("vê no site da transportadora onde está o meu pacote")),
        mensagem("bot_lia", "ml_2", 189, navegou("erro", ["rastreio.transportadoravaledoparaiba.com.br"], "A página não abriu")),
        mensagem("bot_lia", "ml_3", 189, { texto: "O site da transportadora está fora do ar. Quer que eu veja pela loja?" }),
        mensagem("bot_lia", "ml_4", 2, voce("pode ser, o pedido é o 48213")),
        mensagem("bot_lia", "ml_5", 1, navegou("trabalhando", [LOJA], `Entrando em ${LOJA}`)),
        mensagem(
          "bot_lia",
          "ml_6",
          1,
          pediu({
            ferramenta: "computador_entrar",
            titulo: `Entrar em ${LOJA}`,
            detalhe: "Digite aqui, e não na conversa. Vai direto para a página, e o bot não vê.",
            entrada: { site: LOJA },
            decisao: "pendente",
            foto: { alvo: null },
            login: { site: LOJA, usuario: "", aviso: null },
          }),
        ),
      ],
      bot_max: [
        mensagem("bot_max", "mx_1", 50, voce("avisa a Papelaria Aurora que veio faltando o kit de marcadores")),
        mensagem("bot_max", "mx_2", 49, navegou("parado", [LOJA], "Você parou a tarefa")),
        mensagem("bot_max", "mx_3", 3, voce("agora sim, o número do pedido está na nota fiscal. pode mandar")),
        mensagem(
          "bot_max",
          "mx_4",
          2,
          pediu({
            ferramenta: "computador_abrir",
            titulo: `Abrir ${LOJA}`,
            detalhe: `Max quer abrir ${LOJA}/contato.`,
            entrada: { endereco: `https://${LOJA}/contato`, site: LOJA },
            decisao: "permitida",
            alcance: "vez",
          }),
        ),
        mensagem("bot_max", "mx_5", 1, navegou("trabalhando", [LOJA], 'Clicando em "Enviar mensagem"')),
        mensagem(
          "bot_max",
          "mx_6",
          1,
          pediu({
            ferramenta: "computador_clicar",
            titulo: "Confirmar clique no site",
            detalhe: `Max quer clicar em "Enviar mensagem" no site ${LOJA}.`,
            motivo: "Max já leu o anexo nota-fiscal-48213.pdf. Depois disso, nada sai daqui sem você deixar.",
            entrada: { elemento: "Enviar mensagem", site: LOJA, endereco: `https://${LOJA}/contato` },
            decisao: "pendente",
            alcances: [
              { id: "tarefa", rotulo: `Em ${LOJA}, nesta tarefa` },
              { id: "sempre", rotulo: `Sempre em ${LOJA}` },
            ],
            // onde está o botão em public/exemplo/contato.jpg
            foto: { alvo: { x: 0.3438, y: 0.5225, largura: 0.1431, altura: 0.0575 } },
          }),
        ),
      ],
      bot_teo: [
        mensagem("bot_teo", "mt_1", 34, voce("fecha as vendas de novembro por região? o csv está na sua pasta")),
        mensagem(
          "bot_teo",
          "mt_2",
          32,
          mostrou({
            tipo: "terminal",
            estado: "concluido",
            comandos: [
              {
                titulo: "Lendo o arquivo de vendas",
                comando: "head -3 vendas-novembro.csv",
                saida: "Produto;Região;Unidades;Preço;Total\nAgenda semanal 2027 com elástico;Sudeste;412;72,00;29.664,00\nCaderno pautado de capa dura, 192 folhas;Sudeste;388;48,90;18.973,20",
                codigo: 0,
                duracaoMs: 900,
              },
              {
                titulo: "Conferindo se há pedidos repetidos ou com o valor em branco",
                comando: "python3 conferir.py vendas-novembro.csv --coluna Total --sem-repetidos",
                saida: "",
                codigo: 0,
                duracaoMs: 2400,
              },
              {
                titulo: "Somando as vendas por região",
                comando: "python3 somar_por_regiao.py",
                saida: "Sudeste        R$ 62.582,00\nSul            R$ 47.547,20\nNordeste       R$ 26.235,00\nCentro-Oeste   R$ 11.774,00\nNorte          R$  3.045,80",
                codigo: 0,
                duracaoMs: 8700,
              },
            ],
          }),
        ),
        mensagem("bot_teo", "mt_3", 31, {
          texto: "Novembro fechou em **R$ 151,2 mil**. O Sudeste puxou o mês, com R$ 62,6 mil, e o Nordeste passou o Centro-Oeste pela primeira vez no ano.",
        }),
        mensagem(
          "bot_teo",
          "mt_4",
          31,
          mostrou({
            tipo: "arquivos",
            itens: [
              { itemId: "item_planilha", nome: "vendas-novembro-2026.xlsx", mime: "", tamanho: 48_120 },
              { itemId: "item_documento", nome: "vendas-novembro.docx", mime: "", tamanho: 96_240 },
              { itemId: "item_slides", nome: "reuniao-de-resultados-do-ultimo-trimestre-versao-para-a-diretoria.pptx", mime: "", tamanho: 1_340_000 },
              { itemId: "item_pacote", nome: "notas-fiscais.zip", mime: "", tamanho: 18_400_000 },
            ],
          }),
        ),
        mensagem("bot_teo", "mt_5", 9, voce("perfeito. agora entra no sistema do banco e confere se o total bate")),
        mensagem("bot_teo", "mt_6", 8, mostrou({ tipo: "troca", de: "Claude", para: "Codex", motivo: "O limite de 5 horas do plano acabou.", voltaEm: as18h40.toISOString() })),
        mensagem(
          "bot_teo",
          "mt_7",
          7,
          mostrou({
            tipo: "ajuda",
            pedido: "O banco quer confirmar que é você. Aprove o acesso no aplicativo do celular.",
            estado: "feito",
            recado: "aprovei, pode seguir",
          }),
        ),
        mensagem("bot_teo", "mt_8", 3, { texto: "Bateu: a diferença é zero. Agora vou montar o gráfico para a reunião." }),
        mensagem("bot_teo", "mt_9", 1, navegou("trabalhando", [], "Montando o gráfico por região")),
      ],
    },

    resumos: {
      bot_teo: { ...computador("bot_teo", ""), titulo: "Vendas de novembro", endereco: "https://planilhas.estudioaurora.com.br/vendas-novembro-2026" },
      bot_nina: computador("bot_nina", "/"),
      bot_lia: computador("bot_lia", "/entrar"),
      bot_max: computador("bot_max", "/contato"),
    },

    segredos: [
      { id: "seg_2", nome: LOJA, descricao: "", site: LOJA, usuario: "maria.fernanda@exemplo.com.br", atualizadoEm: min(9000) },
      {
        id: "seg_3",
        nome: "Central, conta da empresa",
        descricao: "",
        site: "papelariacentraldesaojosedoscampos.com.br",
        usuario: "compras.maria.fernanda.de.albuquerque@exemplo.com.br",
        atualizadoEm: min(30000),
      },
    ],
  };
}
