import type { ArquivoDoComputador } from "@comum/computador";
import planilha from "./imagens/planilha.webp";
import loja from "./imagens/loja.webp";

interface NoDisco extends ArquivoDoComputador {
  /** texto do arquivo, ou endereço de uma imagem do exemplo */
  conteudo?: string;
  imagem?: string;
}

const ha = (minutos: number) => new Date(Date.now() - minutos * 60_000).toISOString();
const DIA = 24 * 60;

const MIMES: Record<string, string> = {
  csv: "text/csv",
  md: "text/markdown",
  txt: "text/plain",
  json: "application/json",
  html: "text/html",
  pdf: "application/pdf",
  webp: "image/webp",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip",
  py: "text/x-python",
};

export function arquivo(caminho: string, tamanho: number, minutos: number, dados: Pick<NoDisco, "conteudo" | "imagem"> = {}): NoDisco {
  const nome = caminho.split("/").at(-1) ?? caminho;
  return { caminho, nome, tipo: "arquivo", mime: MIMES[nome.split(".").at(-1) ?? ""] ?? "", tamanho, alteradoEm: ha(minutos), ...dados };
}
export const pasta = (caminho: string, minutos: number): NoDisco => ({
  caminho,
  nome: caminho.split("/").at(-1) ?? caminho,
  tipo: "pasta",
  mime: "",
  tamanho: 0,
  alteradoEm: ha(minutos),
});

const CSV = `Produto;Região;Unidades;Preço;Total
Agenda semanal 2027 com elástico;Sudeste;412;72,00;29.664,00
Caderno pautado de capa dura, 192 folhas;Sudeste;388;48,90;18.973,20
Kit com 12 marcadores em tons pastel;Sul;351;36,50;12.811,50
Caderno pautado de capa dura, 192 folhas;Sul;297;48,90;14.523,30
Agenda semanal 2027 com elástico;Nordeste;264;72,00;19.008,00
Papel A4 reciclado, pacote com 500;Sudeste;251;31,40;7.881,40
Caneta em gel azul, caixa com 24;Centro-Oeste;203;58,00;11.774,00
Kit com 12 marcadores em tons pastel;Nordeste;198;36,50;7.227,00
"Bloco adesivo, 6 cores";Sul;176;14,90;2.622,40
Agenda semanal 2027 com elástico;Sul;171;72,00;12.312,00
"Pasta sanfonada, 12 divisórias";Sudeste;142;42,70;6.063,40
Papel A4 reciclado, pacote com 500;Norte;97;31,40;3.045,80
Caneta em gel azul, caixa com 24;Sul;91;58,00;5.278,00
`;

const RECADO = `Vendas de novembro, o que conferir antes de mandar

1. O total por região bate com o relatório do balcão.
2. O pedido 48176, da Cooperativa dos Produtores, ainda está em aberto.
3. A agenda 2027 entrou com dois preços: R$ 72,00 até o dia 18 e R$ 68,40 depois.

Falta confirmar com a Marina se o frete entra na conta.
`;

const SOMA = `import csv
from collections import defaultdict

totais = defaultdict(float)
with open("vendas-novembro.csv", encoding="utf-8") as arquivo:
    for linha in csv.DictReader(arquivo, delimiter=";"):
        total = linha["Total"].replace(".", "").replace(",", ".")
        totais[linha["Região"]] += float(total)

for regiao, total in sorted(totais.items(), key=lambda x: -x[1]):
    print(f"{regiao:<14} R$ {total:>12,.2f}")
`;

const PAGINA = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:40px;font:16px/1.6 system-ui;color:#23262e}h1{font-size:28px;letter-spacing:-.02em}</style><h1>Vendas de novembro</h1><p>O mês fechou em <b>R$ 151,2 mil</b>. O Sudeste continua na frente.</p>`;

/** PDF de uma página, escrito à mão: só para a prévia ter o que abrir. */
const PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 62>>stream
BT /F1 24 Tf 72 740 Td (Papelaria Aurora, proposta) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
`;

/** Pasta de trabalho do Téo: o de sempre, um nome enorme, uma pasta vazia e uma com arquivo demais. */
export function criarDisco(): NoDisco[] {
  const notas = Array.from({ length: 900 }, (_, i) => arquivo(`notas-fiscais/nota-fiscal-${48213 - i}.pdf`, 84_000 + ((i * 7919) % 60_000), 90 + i * 37, { conteudo: PDF }));
  return [
    pasta("Downloads", 14),
    pasta("notas-fiscais", 90),
    pasta("relatorios", 6),
    pasta("para-revisar", 2 * DIA),
    arquivo("vendas-novembro-2026.xlsx", 48_120, 2),
    arquivo("vendas-novembro.csv", 1_640, 9, { conteudo: CSV }),
    arquivo("somar_por_regiao.py", 496, 8, { conteudo: SOMA }),
    arquivo("o-que-conferir.txt", 402, 5, { conteudo: RECADO }),
    arquivo("tela-da-planilha.webp", 61_300, 3, { imagem: planilha }),
    arquivo("levantamento-de-fornecedores-de-papel-reciclado-do-interior-de-sao-paulo-versao-final-revisada-v3.docx", 218_400, DIA + 40),
    arquivo("Relatorios-antigos-2023-2024-2025.zip", 912_400_000, 21 * DIA),
    arquivo("relatorios/vendas-novembro.pdf", 184_300, 6, { conteudo: PDF }),
    arquivo("relatorios/vendas-novembro.docx", 96_240, 6),
    arquivo("relatorios/reuniao-de-resultados.pptx", 1_340_000, 40),
    arquivo("relatorios/resumo.html", 380, 7, { conteudo: PAGINA }),
    pasta("relatorios/2025", 300 * DIA),
    pasta("relatorios/2025/segundo-semestre", 300 * DIA),
    pasta("relatorios/2025/segundo-semestre/fechamentos-mensais-conferidos-pela-contabilidade", 300 * DIA),
    arquivo("Downloads/vitrine-da-papelaria.webp", 74_100, 14, { imagem: loja }),
    ...notas,
  ];
}

export type { NoDisco };
