import type { CartaoAjuda, EstadoDaCaixa } from "@comum/computador";
import type { ItemBiblioteca, Passo, ResumoComputador, Rodada } from "@comum/tipos";
import { type AbaDoComputador, useComputador } from "@/estado/computador";
import { chaveOrigem, useDocumentos } from "@/estado/documento";
import { useLoja } from "@/estado/loja";
import { mudarResumo, usarApiDeExemplo } from "../api";
import { apiDeExemplo, cena, criarGravacao, guardarGravacao, PASSOS } from "./api";
import { montarCenaLicencasAdmin, montarCenaLicencasMembro, montarCenaPdf } from "./cenasComplemento";
import loja from "./imagens/loja.webp";
import planilha from "./imagens/planilha.webp";
import sistema from "./imagens/ensino-5.webp";
import verificacao from "./imagens/verificacao.webp";

const TEO = "bot_teo";
const NINA = "bot_nina";
const RAFAEL = "c_exemplo2";

interface Cena {
  /** de quem é o computador; sem isto, abre só a conversa */
  bot?: string;
  aba?: AbaDoComputador;
  resumo?: Partial<ResumoComputador>;
  caixa?: Partial<EstadoDaCaixa>;
  preparar?: () => void;
  /** a seta do bot passeia pela tela */
  ponteiro?: boolean;
}

const mudarTeo = (dados: { estado: "trabalhando" | "parado" | "esperando"; atividade: string | null }) =>
  useLoja.setState((s) => ({ bots: s.bots.map((b) => (b.id === TEO ? { ...b, ...dados } : b)) }));

const gravar = (dados: Parameters<typeof criarGravacao>[1]) => () => {
  mudarTeo({ estado: "parado", atividade: null });
  const g = criarGravacao(TEO, { criadaEm: new Date(Date.now() - 64_000).toISOString(), ...dados });
  guardarGravacao(g);
  useComputador.getState().receberGravacao(TEO, g);
  cena.imagens[TEO] = sistema;
};

function pedirAjuda() {
  cena.imagens[TEO] = verificacao;
  mudarTeo({ estado: "esperando", atividade: "Esperando você" });
  const cartao: CartaoAjuda = {
    tipo: "ajuda",
    pedido: "O banco mandou um código para o seu celular. Digite os 6 números na tela e me devolva.",
    estado: "esperando",
    recado: null,
  };
  useLoja.setState((s) => {
    const daConversa = s.mensagensPorConversa[TEO] ?? [];
    const modelo = daConversa.at(-1);
    if (!modelo) return {};
    const semTerminalVivo = daConversa.filter((m) => m.cartao?.tipo !== "terminal" || m.cartao.estado !== "rodando");
    return { mensagensPorConversa: { ...s.mensagensPorConversa, [TEO]: [...semTerminalVivo, { ...modelo, id: "mt_ajuda", tipo: "cartao", texto: "", itemId: null, navegador: null, cartao }] } };
  });
}

const NO_CONTROLE: Partial<ResumoComputador> = { controle: "voce", noControle: null };
const PRONTA: EstadoDaCaixa = { situacao: "pronta", texto: "Pronto para usar.", andamento: null, passo: null, versaoDaImagem: "1", vagas: { usadas: 2, total: 3 } };
const DORMINDO: Partial<ResumoComputador> = { estado: "repouso", titulo: "", endereco: "" };

const CENAS: Record<string, Cena> = {
  computador: { bot: TEO, ponteiro: true },
  loja: { bot: NINA, ponteiro: true },
  terminal: { bot: TEO, aba: "terminal" },
  arquivos: { bot: TEO, aba: "arquivos" },
  controle: { bot: TEO, resumo: NO_CONTROLE, preparar: () => mudarTeo({ estado: "parado", atividade: null }) },
  colega: { bot: TEO, resumo: { controle: "voce", noControle: RAFAEL } },
  ajuda: { bot: TEO, preparar: pedirAjuda },
  "ajuda-controle": { bot: TEO, resumo: NO_CONTROLE, preparar: pedirAjuda },
  "ajuda-cartao": { preparar: pedirAjuda },
  ensinar: { bot: TEO, preparar: () => ((cena.imagens[TEO] = sistema), mudarTeo({ estado: "parado", atividade: null })) },
  gravando: { bot: TEO, resumo: { ...NO_CONTROLE, gravando: true }, preparar: gravar({ passos: PASSOS }) },
  escrevendo: { bot: TEO, preparar: gravar({ nome: "Baixar as vendas do mês", estado: "escrevendo", passos: PASSOS }) },
  aprendeu: { bot: TEO, preparar: gravar({ nome: "Baixar as vendas do mês", estado: "pronta", passos: PASSOS }) },
  dormindo: { bot: TEO, resumo: DORMINDO, preparar: () => mudarTeo({ estado: "parado", atividade: null }) },
  ligando: { bot: TEO, resumo: { estado: "iniciando" } },
  "nao-ligou": { bot: TEO, resumo: { estado: "erro", erro: "O Docker desta máquina não respondeu. Veja se ele está aberto e tente de novo." } },
  vaga: { bot: TEO, resumo: { estado: "erro", erro: "Três computadores já estão ligados." }, caixa: { vagas: { usadas: 3, total: 3 } } },
  "falta-preparar": { bot: TEO, resumo: DORMINDO, caixa: { situacao: "falta_preparar", vagas: { usadas: 0, total: 3 } }, preparar: () => mudarTeo({ estado: "parado", atividade: null }) },
  preparando: { bot: TEO, resumo: DORMINDO, caixa: { situacao: "preparando", andamento: 0.42, passo: "Ferramentas", vagas: { usadas: 0, total: 3 } } },
  "preparo-parou": { bot: TEO, resumo: DORMINDO, caixa: { situacao: "erro", texto: "A internet caiu durante a instalação. O que já baixou foi guardado." } },
  "sem-docker": { bot: NINA, resumo: { tipo: "navegador" }, caixa: { situacao: "sem_docker", vagas: { usadas: 0, total: 0 } }, ponteiro: true },
  desligado: { bot: TEO, resumo: { tipo: "desligado", estado: "repouso" } },
  conectando: { bot: TEO, preparar: () => void (cena.estadoDaTela = "conectando") },
  caiu: { bot: TEO, preparar: () => void (cena.estadoDaTela = "caiu") },
  cartoes: {},
  entregas: { preparar: entregar },
  "passos-nenhum": { bot: TEO, preparar: () => darPassos([]) },
  "passos-um": { bot: TEO, preparar: () => darPassos([["computador_abrir", "Abrindo no computador", "rodando"]]) },
  "passos-muitos": { bot: TEO, preparar: () => darPassos(MUITOS) },
  "passos-terminou": {
    bot: TEO,
    preparar: () => {
      darPassos(DO_TEO.map(([f, r]) => [f, r]), "concluida");
      mudarTeo({ estado: "parado", atividade: null });
    },
  },
  licencas: { preparar: montarCenaLicencasAdmin },
  "licencas-membro": { preparar: montarCenaLicencasMembro },
  pdf: { preparar: montarCenaPdf },
};

const item = (id: string, nome: string, tamanho: number): ItemBiblioteca => ({
  id,
  botId: TEO,
  tipo: "arquivo",
  nome,
  descricao: "",
  mime: "",
  tamanho,
  fixado: false,
  guardaDados: false,
  url: `data:text/plain,${encodeURIComponent(nome)}`,
  criadoEm: new Date().toISOString(),
  atualizadoEm: new Date().toISOString(),
});

/** Por onde a seta passa: a planilha do Téo, ou a loja da Nina. */
const CAMINHOS: Record<string, Array<{ x: number; y: number; acao: "mover" | "clicar" | "digitar" | "rolar" }>> = {
  [TEO]: [
    { x: 0.747, y: 0.296, acao: "clicar" },
    { x: 0.747, y: 0.296, acao: "digitar" },
    { x: 0.62, y: 0.52, acao: "mover" },
    { x: 0.186, y: 0.878, acao: "clicar" },
    { x: 0.43, y: 0.41, acao: "rolar" },
  ],
  [NINA]: [
    { x: 0.265, y: 0.47, acao: "clicar" },
    { x: 0.39, y: 0.47, acao: "mover" },
    { x: 0.86, y: 0.185, acao: "clicar" },
    { x: 0.62, y: 0.68, acao: "rolar" },
  ],
};

let ligada = false;

type PassoDeExemplo = [ferramenta: string, rotulo: string, estado?: Passo["estado"]];

const DO_TEO: PassoDeExemplo[] = [
  ["computador_abrir", "Abrindo sistema.papelaria-aurora.com.br"],
  ["computador_clicar", "Clicando na página"],
  ["computador_clicar", "Clicando na página"],
  ["computador_terminal", "Juntando as vendas de novembro"],
  ["arquivo_escrever", "Escrevendo vendas-novembro.csv"],
  ["computador_terminal", "Somando as vendas por região"],
  ["computador_digitar", "Digitando na página", "rodando"],
];

const DA_NINA: PassoDeExemplo[] = [
  ["computador_abrir", "Abrindo papelaria-aurora.com.br"],
  ["computador_ler", "Lendo a página"],
  ["computador_clicar", "Clicando na página", "rodando"],
];

const MUITOS: PassoDeExemplo[] = [
  ...Array.from({ length: 36 }, (_, i): PassoDeExemplo => ["computador_terminal", `Conferindo a nota fiscal ${i + 1}`]),
  ["computador_terminal", "Somando as vendas por região", "erro"],
  ["arquivo_ler", "Lendo relatorio-consolidado-de-vendas-do-quarto-trimestre-versao-final-revisada-pela-diretoria.xlsx"],
  ["computador_ler", "Lendo a página"],
  ["computador_digitar", "Digitando na página", "rodando"],
];

const grafico = (largura: number, altura: number) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${largura}" height="${altura}" viewBox="0 0 ${largura} ${altura}"><rect width="100%" height="100%" fill="#fff"/>` +
      [0.55, 0.7, 0.45, 0.85].map((v, i) => `<rect x="${largura * (0.1 + i * 0.22)}" y="${(altura - 40) * (1 - v) + 10}" width="${largura * 0.15}" height="${(altura - 40) * v - 10}" fill="#016ee4"/>`).join("") +
      ["janeiro", "fevereiro", "março", "abril"].map((m, i) => `<text x="${largura * (0.175 + i * 0.22)}" y="${altura - 12}" font-size="16" font-family="sans-serif" text-anchor="middle">${m}</text>`).join("") +
      "</svg>",
  )}`;

/** O que o bot entrega: imagem larga, imagem alta e um documento com tabela. */
function entregar() {
  const imagem = (id: string, nome: string, url: string): ItemBiblioteca => ({ ...item(id, nome, 84_000), tipo: "imagem", url });
  const texto = (t: string) => [{ texto: t }];
  const celulas = (...c: string[]) => ({ celulas: c.map((t) => ({ trechos: texto(t) })) });
  useDocumentos.setState((s) => ({
    entradas: {
      ...s.entradas,
      [chaveOrigem({ item: "item_proposta" })]: {
        estado: "pronto",
        previa: {
          tipo: "texto",
          blocos: [
            { id: "bloco_1", tipo: "titulo", nivel: 1, trechos: texto("Proposta de gestão de Instagram") },
            { id: "bloco_2", tipo: "paragrafo", trechos: texto("Papelaria Aurora") },
            { id: "bloco_3", tipo: "titulo", nivel: 2, trechos: texto("Resumo") },
            { id: "bloco_4", tipo: "paragrafo", trechos: texto("Proposta para a gestão do perfil de Instagram da Papelaria Aurora, com foco em atrair clientes, reforçar a marca e manter uma presença constante.") },
            { id: "bloco_5", tipo: "titulo", nivel: 2, trechos: texto("O que está incluído") },
            { id: "bloco_6", tipo: "tabela", linhas: [celulas("Item", "Quantidade", "Prazo"), celulas("Posts no feed", "12 por mês", "Semanal"), celulas("Calendário editorial", "1", "Dia 25"), celulas("Relatório", "1", "Dia 5")] },
          ],
        },
      },
    },
  }));
  useLoja.setState((s) => {
    const modelo = (s.mensagensPorConversa[TEO] ?? [])[0];
    if (!modelo) return {};
    const entrega = (id: string, itemId: string) => ({ ...modelo, id, autor: "bot" as const, botId: TEO, tipo: "item" as const, texto: "", itemId, anexos: [], cartao: null, navegador: null });
    return {
      itensBiblioteca: [
        imagem("item_grafico", "vendas.png", grafico(640, 480)),
        imagem("item_alto", "cartaz-da-liquidacao.png", grafico(600, 1400)),
        { ...item("item_proposta", "proposta-papelaria-aurora.docx", 11_776), mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
        ...s.itensBiblioteca,
      ],
      mensagensPorConversa: { ...s.mensagensPorConversa, [TEO]: [modelo, entrega("me_1", "item_proposta"), entrega("me_2", "item_grafico"), entrega("me_3", "item_alto")] },
    };
  });
}

function darPassos(passos: PassoDeExemplo[], estado: Rodada["estado"] = "rodando") {
  useLoja.setState((s) => ({ rodadasPorBot: { ...s.rodadasPorBot, [TEO]: [{ ...rodadaDeExemplo(TEO, passos), estado }] } }));
}

function rodadaDeExemplo(botId: string, passos: PassoDeExemplo[]): Rodada {
  const em = (atras: number) => new Date(Date.now() - atras * 40_000).toISOString();
  return {
    id: `rodada_${botId}`,
    conversaId: botId,
    botId,
    origem: "conversa",
    rotinaId: null,
    estado: "rodando",
    motor: "claude",
    modelo: null,
    fonte: "conta",
    pessoaId: null,
    passos: passos.map(([ferramenta, rotulo, estado = "ok"], i) => ({ id: `passo_${botId}_${i}`, ferramenta, rotulo, detalhe: "", estado, em: em(passos.length - i) })),
    uso: null,
    erro: null,
    iniciadaEm: em(passos.length),
    terminadaEm: null,
  };
}

/** Monta a cena pedida em `?exemplo=`. Nome desconhecido, ou nenhum, deixa só as imagens e as ações de mentira. */
export function ligarCena() {
  if (ligada) return;
  ligada = true;
  usarApiDeExemplo(apiDeExemplo);
  useLoja.setState((s) => ({ rodadasPorBot: { ...s.rodadasPorBot, [TEO]: [rodadaDeExemplo(TEO, DO_TEO)], [NINA]: [rodadaDeExemplo(NINA, DA_NINA)] } }));
  cena.imagens = { [TEO]: planilha, [NINA]: loja };
  useLoja.setState((s) => ({
    itensBiblioteca: [
      item("item_planilha", "vendas-novembro-2026.xlsx", 48_120),
      item("item_documento", "vendas-novembro.docx", 96_240),
      item("item_slides", "reuniao-de-resultados-do-ultimo-trimestre-versao-para-a-diretoria.pptx", 1_340_000),
      item("item_pacote", "notas-fiscais.zip", 18_400_000),
      ...s.itensBiblioteca,
    ],
  }));
  useComputador.setState((s) => ({
    caixa: PRONTA,
    // Sem servidor, ligar, desligar e trocar de mãos acontecem aqui mesmo.
    ligar: async (id) => {
      mudarResumo(id, { estado: "iniciando", erro: null });
      window.setTimeout(() => mudarResumo(id, { estado: "ativo" }), 1400);
      return s.resumos[id] ?? null;
    },
    desligar: async (id) => mudarResumo(id, { ...DORMINDO, controle: "bot", gravando: false }),
    assumir: async (id) => {
      mudarResumo(id, { controle: "voce", noControle: null });
      return s.resumos[id] ?? null;
    },
    soltar: async (id) => {
      mudarResumo(id, { controle: "bot", noControle: null });
      return s.resumos[id] ?? null;
    },
    enviarEntrada: () => {},
  }));

  const pedida = new URLSearchParams(location.search).get("exemplo") ?? "";
  const escolhida = CENAS[pedida];
  if (!escolhida) return;
  const bot = escolhida.bot ?? (pedida.startsWith("licencas") ? "bot_max" : TEO);
  void useLoja.getState().selecionarConversa(bot);
  escolhida.preparar?.();
  if (escolhida.caixa) useComputador.setState({ caixa: { ...PRONTA, ...escolhida.caixa } });
  if (!escolhida.bot) return;
  mudarResumo(bot, escolhida.resumo ?? {});
  // Um instante depois, para o cartão já estar na conversa e o computador nascer dele.
  window.setTimeout(() => {
    useComputador.getState().abrirVisor(bot, { aba: escolhida.aba });
    if (escolhida.ponteiro) passear(bot);
  }, 60);
}

function passear(botId: string) {
  let i = 0;
  const andar = () => {
    const { visorAbertoId, resumos, receberEvento } = useComputador.getState();
    if (visorAbertoId !== botId || resumos[botId]?.controle === "voce") return;
    const caminho = CAMINHOS[botId];
    receberEvento({ tipo: "ponteiro", botId, ...caminho[i % caminho.length] });
    i += 1;
  };
  window.setTimeout(andar, 900);
  window.setInterval(andar, 2400);
}
