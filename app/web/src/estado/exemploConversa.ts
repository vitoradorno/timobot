/**
 * Conversas bagunçadas do modo ?exemplo: resposta comprida com tabela e código, imagens, cartões, erro, resposta
 * parada no meio e um grupo do time com colegas. É daqui que saem as fotos da tela de conversa.
 */
import type { PessoaResumo } from "@comum/contas";
import type { Grupo, Mensagem } from "@comum/tipos";

type Parte = Partial<Mensagem> & Pick<Mensagem, "id" | "criadaEm">;

const nova = (conversaId: string) => (parte: Parte): Mensagem => ({
  conversaId,
  autor: "bot",
  botId: conversaId,
  tipo: "texto",
  texto: "",
  citacao: null,
  anexos: [],
  pergunta: null,
  aprovacao: null,
  itemId: null,
  evento: null,
  navegador: null,
  cartao: null,
  pessoa: null,
  canal: null,
  reacao: null,
  rodadaId: null,
  parcial: false,
  ...parte,
});

/** Desenho de mentira no lugar de foto: não sai da máquina e tem proporção de foto. */
const foto = (de: string, para: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${de}"/><stop offset="1" stop-color="${para}"/></linearGradient></defs><rect width="480" height="360" fill="url(#g)"/><circle cx="350" cy="110" r="56" fill="#fff" opacity=".55"/><path d="M0 290 130 170l90 85 80-60 180 120v45H0z" fill="#000" opacity=".22"/></svg>`,
  )}`;

const imagem = (id: string, nome: string, de: string, para: string) => ({
  id,
  nome,
  mime: "image/png",
  tamanho: 214_000,
  url: foto(de, para),
});

const RELATORIO = `## O que aconteceu em novembro

As vendas fecharam em **R$ 184.320,00**, 12% acima de outubro. Quase todo o ganho veio de duas coisas: o kit de presente e a entrega no mesmo dia.

| Canal | Pedidos | Receita | Ticket médio | Custo de anúncio | Retorno sobre anúncio | Observação |
|---|---:|---:|---:|---:|---:|---|
| Loja virtual | 612 | R$ 98.410,00 | R$ 160,80 | R$ 12.300,00 | 8,0x | Kit de presente puxou |
| WhatsApp | 301 | R$ 51.220,00 | R$ 170,17 | R$ 2.100,00 | 24,4x | Atendimento da tarde |
| Marketplace | 188 | R$ 22.940,00 | R$ 122,02 | R$ 4.980,00 | 4,6x | Frete comeu a margem |
| Balcão | 97 | R$ 11.750,00 | R$ 121,13 | R$ 0,00 | — | Sem anúncio |

### O que eu faria em dezembro

1. Repetir o kit de presente com duas faixas de preço.
2. Levar o atendimento do WhatsApp até as 21h nas duas primeiras semanas.
3. Tirar do marketplace os itens com margem abaixo de 18%:
   - sacola de pano
   - adesivo avulso

> Atenção: o frete do marketplace subiu duas vezes em novembro. Se subir de novo, o canal passa a dar prejuízo nos itens pequenos.

Para refazer a conta quando chegarem os dados de dezembro, é só rodar:

\`\`\`python
import pandas as pd

vendas = pd.read_excel("vendas-novembro.xlsx")
# margem por canal, já sem o frete
resumo = vendas.groupby("canal")[["receita", "frete", "anuncio"]].sum()
resumo["margem"] = (resumo["receita"] - resumo["frete"] - resumo["anuncio"]) / resumo["receita"]
print(resumo.sort_values("margem", ascending=False).round(3))
\`\`\`

A planilha completa está em [painel de vendas](https://docs.exemplo.com.br/planilhas/vendas-novembro-2026).`;

export function exemploDeConversas(min: (n: number) => string, pessoas: PessoaResumo[]) {
  const [eu, rafael, beatriz] = pessoas;
  const dia = 24 * 60;

  const c = nova("bot_clara");
  const clara: Mensagem[] = [
    c({ id: "cx_1", autor: "voce", botId: null, pessoa: eu, criadaEm: min(dia + 300), texto: "Clara, junta as vendas de novembro e me diz o que fazer em dezembro. Pode ser direto." }),
    c({ id: "cx_2", criadaEm: min(dia + 299), rodadaId: "rx_1", texto: "Fechado. Vou abrir a planilha e somar por canal." }),
    c({
      id: "cx_3a",
      criadaEm: min(dia + 299.5),
      rodadaId: "rx_1",
      tipo: "navegador",
      navegador: {
        estado: "concluido",
        atividade: "Conferiu o preço do frete no painel do marketplace",
        sites: ["painel.marketplace-exemplo.com.br"],
        terminadoEm: min(dia + 299.3),
      },
    }),
    c({
      id: "cx_3b",
      criadaEm: min(dia + 299),
      rodadaId: "rx_1",
      tipo: "cartao",
      cartao: {
        tipo: "terminal",
        estado: "erro",
        comandos: [{ comando: "python3 ler.py --aba frete", titulo: "Lendo a aba de frete", saida: "KeyError: frete", codigo: 1, duracaoMs: 900 }],
      },
    }),
    c({
      id: "cx_3",
      rodadaId: "rx_1",
      criadaEm: min(dia + 298),
      tipo: "cartao",
      cartao: {
        tipo: "terminal",
        estado: "concluido",
        comandos: [
          { comando: "python3 ler.py", titulo: "Lendo a planilha de vendas", saida: "4 abas, 1.198 linhas", codigo: 0, duracaoMs: 1800 },
          { comando: "python3 soma.py", titulo: "Somando as vendas por canal", saida: "ok", codigo: 0, duracaoMs: 4200 },
        ],
      },
    }),
    c({ id: "cx_4", criadaEm: min(dia + 297), rodadaId: "rx_1", texto: RELATORIO }),
    c({
      id: "cx_5",
      criadaEm: min(dia + 296),
      tipo: "cartao",
      cartao: {
        tipo: "arquivos",
        itens: [
          { itemId: "item_x1", nome: "resumo-de-novembro-com-um-nome-bem-comprido-que-nao-cabe.xlsx", mime: "", tamanho: 48_120 },
          { itemId: "item_x2", nome: "plano-de-dezembro.docx", mime: "", tamanho: 21_300 },
        ],
      },
    }),
    c({ id: "cx_6", autor: "voce", botId: null, pessoa: eu, criadaEm: min(90), texto: "Ficou ótimo. Essas são as fotos do kit, escolhe a melhor para o anúncio.", anexos: [imagem("ax_1", "kit-mesa.png", "#f4a261", "#e76f51"), imagem("ax_2", "kit-janela.png", "#8ecae6", "#219ebc"), imagem("ax_3", "kit-caixa.png", "#b7e4c7", "#2d6a4f")] }),
    c({ id: "cx_7", criadaEm: min(89), rodadaId: "rx_2", texto: "A segunda. É a única em que a caixa aparece inteira, e a luz da janela deixa a cor do papel fiel." , reacao: "👍" }),
    c({ id: "cx_8", criadaEm: min(89), rodadaId: "rx_2", texto: "Se quiser, eu recorto ela em 4 por 5 para o Instagram." }),
    c({ id: "cx_9", autor: "voce", botId: null, pessoa: eu, criadaEm: min(40), texto: "quero sim", citacao: { mensagemId: "cx_8", texto: "Se quiser, eu recorto ela em 4 por 5 para o Instagram." } }),
    c({
      id: "cx_10",
      criadaEm: min(39),
      tipo: "cartao",
      cartao: { tipo: "troca", de: "Claude", para: "Codex", motivo: "Limite da janela de 5 horas", voltaEm: new Date(Date.now() + 2 * 3_600_000).toISOString() },
    }),
    c({ id: "cx_11", criadaEm: min(38), tipo: "erro", texto: "O programa de imagens não abriu o arquivo. Mande a foto de novo, em PNG ou JPG." }),
    c({ id: "cx_12", autor: "voce", botId: null, pessoa: eu, criadaEm: min(30), texto: "Enquanto isso, escreve o texto do anúncio." }),
    c({ id: "cx_13", criadaEm: min(29), rodadaId: "rx_3", texto: "Claro. Aqui vai a primeira versão:\n\n**Kit Primavera da Aurora.** Três peças feitas à mão, embaladas para presente, na sua porta no mesmo dia para pedidos até as 14h. Palavra-sem-espaço-nenhum-para-testar-quebra-supercalifragilisticexpialidocious-de-verdade.\n\nA segunda versão começa por quem recebe: imagine abrir a caixa e" }),
  ];

  const g = nova("g_lancamento");
  const lancamento: Mensagem[] = [
    g({ id: "gx_1", autor: "voce", botId: null, pessoa: eu, criadaEm: min(25), texto: "Pessoal, o lançamento é sexta. Cada um diga o que falta." }),
    g({ id: "gx_2", botId: "bot_timo", criadaEm: min(24), rodadaId: "rg_1", texto: "Falta fechar o preço do kit e revisar a página." }),
    g({ id: "gx_3", botId: "bot_clara", criadaEm: min(23), rodadaId: "rg_2", texto: "O texto do anúncio está pronto. A foto ainda não." }),
    g({ id: "gx_4", botId: "bot_bento", criadaEm: min(22), rodadaId: "rg_3", texto: "Sem o preço não consigo estimar o retorno. Com R$ 89,00 a conta fecha." }),
    g({ id: "gx_5", autor: "voce", botId: null, pessoa: rafael, criadaEm: min(8), texto: "O preço é R$ 89,00, decidimos ontem." }),
    g({ id: "gx_6", autor: "voce", botId: null, pessoa: rafael, criadaEm: min(8), texto: "Bento, pode rodar a estimativa?" }),
    g({ id: "gx_7", autor: "voce", botId: null, pessoa: beatriz, criadaEm: min(7), texto: "E a página? Eu queria ver antes de ir ao ar, de preferência no celular, porque é onde quase todo mundo abre o nosso link." }),
    g({ id: "gx_7b", autor: "voce", botId: null, pessoa: null, canal: { canalId: "cn_exemplo", tipo: "telegram", contato: "Dona Célia Aparecida do Armazém Três Irmãos" }, criadaEm: min(6.5), texto: "Boa tarde! O kit já pode ser encomendado?" }),
    g({ id: "gx_8", botId: "bot_bento", criadaEm: min(6), rodadaId: "rg_4", citacao: { mensagemId: "gx_6", texto: "Rafael: Bento, pode rodar a estimativa?" }, texto: "Com R$ 89,00 e a verba de sempre, a previsão é de 4,6x de retorno." }),
    g({ id: "gx_9", autor: "voce", botId: null, pessoa: eu, criadaEm: min(3), texto: "Ótimo. Clara, sobe a página de teste para a Beatriz olhar." }),
    g({
      id: "gx_10",
      botId: "bot_clara",
      criadaEm: min(2),
      tipo: "cartao",
      cartao: {
        tipo: "terminal",
        estado: "rodando",
        comandos: [{ comando: "npm run previa", titulo: "Montando a página de teste", saida: "", codigo: null, duracaoMs: null }],
      },
    }),
  ];

  const grupo: Grupo = {
    id: "g_lancamento",
    nome: "Lançamento de primavera: loja, redes e atendimento",
    membros: ["bot_timo", "bot_clara", "bot_bento"],
    modo: "todos",
    liderId: null,
    fixado: false,
    naoLidas: 0,
    rascunho: "",
    ultima: { texto: "Montando a página de teste", autor: "bot", em: min(2) },
    criadoEm: min(9000),
  };

  return { mensagens: { bot_clara: clara, g_lancamento: lancamento }, grupo };
}
