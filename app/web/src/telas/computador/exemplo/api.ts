import type { Gravacao } from "@comum/computador";
import type { Mensagem } from "@comum/tipos";
import { ErroApi } from "@/estado/api";
import { useComputador } from "@/estado/computador";
import { useLoja } from "@/estado/loja";
import type { ApiComputador, EstadoDaTela } from "../api";
import { juntar, pastaDe } from "../arquivos/regras";
import { arquivo, criarDisco, type NoDisco, pasta } from "./disco";
import documento from "./imagens/folha-documento.webp";
import folhaPlanilha from "./imagens/folha-planilha.webp";
import slide from "./imagens/folha-slide.webp";
import passo1 from "./imagens/ensino-1.webp";
import passo2 from "./imagens/ensino-2.webp";
import passo3 from "./imagens/ensino-3.webp";
import passo4 from "./imagens/ensino-4.webp";
import passo5 from "./imagens/ensino-5.webp";
import { previaDeExemplo } from "./previas";
import { abrirTerminalDeExemplo } from "./terminal";

const espera = (ms: number) => new Promise<void>((pronto) => window.setTimeout(pronto, ms));
const nadaAqui = () => new ErroApi(404, "Este arquivo não está mais aqui.");

/** O que a cena escolheu mostrar. */
export const cena: { imagens: Record<string, string>; estadoDaTela: EstadoDaTela | null } = { imagens: {}, estadoDaTela: null };

const MINIATURAS: Record<string, string> = { item_planilha: folhaPlanilha, item_documento: documento, item_slides: slide };
const FOTOS = [passo1, passo2, passo3, passo4, passo5];

export const PASSOS: Gravacao["passos"] = [
  "Abriu Vendas",
  "Clicou no período",
  "Escolheu de 1 a 30 de novembro",
  "Clicou em Exportar",
  "Escolheu Planilha (.xlsx)",
].map((texto, i) => ({ em: new Date(Date.now() - (60 - i * 9) * 1000).toISOString(), texto, endereco: "https://balcao.com.br/vendas", foto: i }));

let disco: NoDisco[] | null = null;
const lerDisco = () => (disco ??= criarDisco());

export const criarGravacao = (botId: string, dados: Partial<Gravacao> = {}): Gravacao => ({
  id: "gr_1",
  botId,
  nome: "",
  estado: "gravando",
  passos: [],
  duracaoMs: 0,
  habilidadeId: null,
  erro: null,
  criadaEm: new Date().toISOString(),
  ...dados,
});
let gravacao: Gravacao | null = null;
export const guardarGravacao = (g: Gravacao) => {
  gravacao = g;
};

/** O servidor de mentira do `?exemplo`: tudo na memória, e recarregar a página desfaz. */
export const apiDeExemplo: ApiComputador = {
  enderecoDaTela: () => `ws://${location.host}/exemplo-sem-servidor`,
  imagemDaTela: (botId) => cena.imagens[botId] ?? null,
  estadoDaTela: () => cena.estadoDaTela,
  abrirTerminal: (_, opcoes) => abrirTerminalDeExemplo(opcoes),

  listar: async (_, caminho) => {
    await espera(120);
    if (caminho && !lerDisco().some((a) => a.caminho === caminho && a.tipo === "pasta")) throw nadaAqui();
    const itens = lerDisco().filter((a) => pastaDe(a.caminho) === caminho);
    return { caminho, itens, cortada: caminho === "notas-fiscais" };
  },
  enviar: async (_, destino, enviado, aoAndar, sinal) => {
    for (let i = 1; i <= 20; i++) {
      await espera(90);
      if (sinal.aborted) throw new DOMException("Envio cancelado", "AbortError");
      if (i === 9 && enviado.name.startsWith("falha")) throw new ErroApi(413, "O arquivo passa do limite de 25 MB.");
      aoAndar(i / 20);
    }
    lerDisco().push(arquivo(juntar(destino, enviado.name), enviado.size, 0));
  },
  mover: async (_, caminho, novo) => {
    disco = lerDisco().map((a) => {
      if (a.caminho === caminho) return { ...a, caminho: novo, nome: novo.split("/").at(-1) ?? novo };
      return a.caminho.startsWith(`${caminho}/`) ? { ...a, caminho: novo + a.caminho.slice(caminho.length) } : a;
    });
  },
  apagar: async (_, caminho) => {
    disco = lerDisco().filter((a) => a.caminho !== caminho && !a.caminho.startsWith(`${caminho}/`));
  },
  criarPasta: async (_, caminho) => void lerDisco().push(pasta(caminho, 0)),
  enderecoParaBaixar: (_, caminho) => lerDisco().find((a) => a.caminho === caminho)?.imagem ?? `data:text/plain,${encodeURIComponent(caminho)}`,
  previaPronta: previaDeExemplo,
  ler: async (_, caminho, sinal) => {
    await espera(150);
    const achado = lerDisco().find((a) => a.caminho === caminho);
    if (!achado) throw nadaAqui();
    if (achado.imagem) return (await fetch(achado.imagem, { signal: sinal })).blob();
    return new Blob([achado.conteudo ?? ""], { type: achado.mime });
  },
  copiarDaTela: async () => "Sudeste\t62.582,00",
  colarNaTela: async () => {},

  comecarGravacao: async (botId) => {
    gravacao = criarGravacao(botId);
    // Cada passo aparece como se a pessoa estivesse clicando.
    PASSOS.forEach((passo, i) =>
      window.setTimeout(() => {
        if (gravacao?.estado !== "gravando") return;
        gravacao = { ...gravacao, passos: [...gravacao.passos, { ...passo, em: `${passo.em}-${i}` }] };
      }, 1800 * (i + 1)),
    );
    return gravacao;
  },
  verGravacao: async () => {
    if (!gravacao) throw nadaAqui();
    return gravacao;
  },
  pararGravacao: async (_, { nome }) => {
    if (!gravacao) throw nadaAqui();
    gravacao = { ...gravacao, nome, estado: "escrevendo" };
    window.setTimeout(() => {
      if (gravacao) gravacao = { ...gravacao, estado: "pronta", habilidadeId: "hab_1" };
    }, 3500);
    return gravacao;
  },
  descartarGravacao: async () => {
    gravacao = null;
  },
  fotoDaGravacao: (_, numero) => FOTOS[numero] ?? passo1,

  responderAjuda: async (mensagemId, { feito, recado }): Promise<Mensagem> => {
    await espera(250);
    const mensagem = Object.values(useLoja.getState().mensagensPorConversa).flat().find((m) => m.id === mensagemId);
    if (mensagem?.cartao?.tipo !== "ajuda") throw nadaAqui();
    return { ...mensagem, cartao: { ...mensagem.cartao, estado: feito ? "feito" : "recusado", recado: recado || null } };
  },
  preparar: async () => {
    const caixa = useComputador.getState().caixa;
    if (caixa) useComputador.setState({ caixa: { ...caixa, situacao: "preparando", andamento: 0.04, passo: "Sistema" } });
  },
  miniaturaDoItem: (itemId) => MINIATURAS[itemId] ?? "/exemplo/sem-miniatura",
};
