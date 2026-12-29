import type { CelulaPlanilha, PreviaDeDocumento, TrechoTexto } from "@comum/documento";

// No `?exemplo` não há servidor para ler o arquivo: a prévia de cada formato vem pronta.

const t = (texto: string): TrechoTexto[] => [{ texto }];
const celula = (texto: string, extra: Partial<CelulaPlanilha> = {}): CelulaPlanilha => ({ texto, tipo: "texto", ...extra });
const valor = (texto: string): CelulaPlanilha => ({ texto, tipo: "numero", alinhar: "direita" });

const VENDAS = [
  ["Sudeste", "1.204", "R$ 62.582,00"],
  ["Sul", "811", "R$ 41.930,50"],
  ["Nordeste", "642", "R$ 33.118,90"],
  ["Centro-Oeste", "289", "R$ 15.402,00"],
  ["Norte", "117", "R$ 6.250,40"],
];

const PLANILHA: PreviaDeDocumento = {
  tipo: "planilha",
  abas: [
    {
      nome: "Vendas",
      larguras: [180, 100, 140],
      linhas: [
        ["Região", "Pedidos", "Receita"].map((c) => celula(c, { negrito: true })),
        ...VENDAS.map(([regiao, pedidos, receita]) => [celula(regiao!), valor(pedidos!), valor(receita!)]),
      ],
      juncoes: [],
      linhasCongeladas: 1,
      colunasCongeladas: 0,
      cortada: false,
      totalLinhas: VENDAS.length + 1,
      totalColunas: 3,
    },
  ],
};

const DOCUMENTO: PreviaDeDocumento = {
  tipo: "texto",
  titulo: "Vendas de novembro",
  blocos: [
    { tipo: "titulo", nivel: 1, id: "vendas", trechos: t("Vendas de novembro") },
    { tipo: "paragrafo", trechos: t("O mês fechou acima do anterior, puxado pelo Sudeste. O Norte ainda espera a segunda transportadora.") },
    { tipo: "titulo", nivel: 2, id: "proximos", trechos: t("Próximos passos") },
    { tipo: "lista", ordenada: false, itens: ["Conferir os pedidos sem nota", "Rever o frete para o Norte", "Mandar o resumo para a diretoria"].map((x) => ({ nivel: 0, trechos: t(x) })) },
  ],
};

const SLIDES: PreviaDeDocumento = {
  tipo: "slides",
  proporcao: 16 / 9,
  slides: [
    ["Reunião de resultados", "Novembro de 2026"],
    ["O que mudou no mês", "Sudeste segue na frente, Norte precisa de frete"],
  ].map(([titulo, apoio], i) => ({
    numero: i + 1,
    caixas: [
      { tipo: "texto", x: 0.08, y: 0.3, largura: 0.84, altura: 0.2, paragrafos: [{ trechos: [{ texto: titulo!, tamanhoPt: 36, negrito: true }] }] },
      { tipo: "texto", x: 0.08, y: 0.54, largura: 0.84, altura: 0.14, paragrafos: [{ trechos: [{ texto: apoio!, tamanhoPt: 18, cor: "#636363" }] }] },
    ],
  })),
};

export function previaDeExemplo(caminho: string): PreviaDeDocumento {
  if (/\.xlsx$/i.test(caminho)) return PLANILHA;
  if (/\.pptx$/i.test(caminho)) return SLIDES;
  if (/\.(docx|pdf)$/i.test(caminho)) return DOCUMENTO;
  return { tipo: "sem_previa", motivo: "Este formato ainda não tem prévia. Baixe para abrir." };
}
