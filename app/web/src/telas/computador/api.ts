import type { EstadoDaCaixa, Gravacao, PastaDoComputador } from "@comum/computador";
import type { PreviaDeDocumento } from "@comum/documento";
import type { Mensagem, ResumoComputador } from "@comum/tipos";
import { comCorpo, ErroApi, pedirCentral, SEM_CONEXAO } from "@/estado/api";
import { pedirAoEspaco, useComputador } from "@/estado/computador";
import { useLoja } from "@/estado/loja";
import { base } from "@/estado/rota";

export type EstadoDaTela = "conectando" | "pronta" | "voltando" | "caiu";

export interface OpcoesDoTerminal {
  colunas: number;
  linhas: number;
  aoReceber: (dados: Uint8Array | string) => void;
  aoAbrir: () => void;
  /** `terminou`: quem fechou foi a pessoa, com `exit`; senão a conexão caiu */
  aoFechar: (terminou: boolean) => void;
}

export interface SessaoDoTerminal {
  enviar: (texto: string) => void;
  mudarTamanho: (colunas: number, linhas: number) => void;
  fechar: () => void;
}

/** O computador visto pela tela. No `?exemplo`, quem responde é `exemplo/api.ts`. */
export interface ApiComputador {
  /** WebSocket da tela, em RFB */
  enderecoDaTela: (botId: string) => string;
  /** imagem parada no lugar da tela ao vivo; só o exemplo tem */
  imagemDaTela: (botId: string) => string | null;
  /** no exemplo, prende a tela num estado para dar para olhar */
  estadoDaTela: () => EstadoDaTela | null;
  abrirTerminal: (botId: string, opcoes: OpcoesDoTerminal) => SessaoDoTerminal;
  listar: (botId: string, caminho: string) => Promise<PastaDoComputador>;
  /** `aoAndar` recebe de 0 a 1 */
  enviar: (botId: string, pasta: string, arquivo: File, aoAndar: (andamento: number) => void, sinal: AbortSignal) => Promise<void>;
  mover: (botId: string, caminho: string, novo: string) => Promise<void>;
  apagar: (botId: string, caminho: string) => Promise<void>;
  criarPasta: (botId: string, caminho: string) => Promise<void>;
  enderecoParaBaixar: (botId: string, caminho: string) => string;
  /** prévia de documento já pronta, sem servidor; só o exemplo tem */
  previaPronta?: (caminho: string) => PreviaDeDocumento;
  /** conteúdo para a prévia; lança ErroApi 404 quando o arquivo sumiu */
  ler: (botId: string, caminho: string, sinal: AbortSignal) => Promise<Blob>;
  copiarDaTela: (botId: string) => Promise<string>;
  /** deixa o texto na área de transferência do computador do bot */
  colarNaTela: (botId: string, texto: string) => Promise<void>;
  comecarGravacao: (botId: string) => Promise<Gravacao>;
  verGravacao: (id: string) => Promise<Gravacao>;
  pararGravacao: (id: string, dados: { nome: string; explicacao: string }) => Promise<Gravacao>;
  descartarGravacao: (id: string) => Promise<void>;
  fotoDaGravacao: (id: string, numero: number) => string;
  responderAjuda: (mensagemId: string, dados: { feito: boolean; recado: string }) => Promise<Mensagem>;
  preparar: () => Promise<void>;
  /** primeira página de um item da biblioteca */
  miniaturaDoItem: (itemId: string) => string;
}

const id = encodeURIComponent;
const comCaminho = (botId: string, resto: string, caminho: string) => `/bots/${id(botId)}/arquivos${resto}?caminho=${id(caminho)}`;

function aoVivo(botId: string, resto: string): string {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}${base()}/ws/computador/${id(botId)}/${resto}`;
}

function enviarComAndamento(endereco: string, arquivo: File, aoAndar: (a: number) => void, sinal: AbortSignal): Promise<void> {
  // `fetch` não conta quanto já subiu.
  return new Promise((pronto, falhou) => {
    const pedido = new XMLHttpRequest();
    pedido.open("POST", endereco);
    pedido.setRequestHeader("X-Nome", id(arquivo.name));
    pedido.setRequestHeader("Content-Type", "application/octet-stream");
    pedido.upload.onprogress = (e) => e.lengthComputable && aoAndar(e.loaded / e.total);
    pedido.onload = () => {
      if (pedido.status >= 200 && pedido.status < 300) return pronto();
      let texto = `Não deu certo (erro ${pedido.status}). Tente de novo.`;
      try {
        texto = (JSON.parse(pedido.responseText) as { erro?: string }).erro ?? texto;
      } catch {
        // Quem respondeu não foi o Timobot: fica o texto de cima.
      }
      falhou(new ErroApi(pedido.status, texto));
    };
    pedido.onerror = () => falhou(new ErroApi(0, SEM_CONEXAO));
    pedido.onabort = () => falhou(new DOMException("Envio cancelado", "AbortError"));
    sinal.addEventListener("abort", () => pedido.abort(), { once: true });
    pedido.send(arquivo);
  });
}

const deVerdade: ApiComputador = {
  enderecoDaTela: (botId) => aoVivo(botId, "tela"),
  imagemDaTela: () => null,
  estadoDaTela: () => null,
  abrirTerminal: (botId, { colunas, linhas, aoReceber, aoAbrir, aoFechar }) => {
    const ws = new WebSocket(aoVivo(botId, `terminal?colunas=${colunas}&linhas=${linhas}`));
    ws.binaryType = "arraybuffer";
    const bytes = new TextEncoder();
    let largado = false;
    ws.onopen = aoAbrir;
    ws.onmessage = (e: MessageEvent<ArrayBuffer | string>) =>
      aoReceber(typeof e.data === "string" ? e.data : new Uint8Array(e.data));
    ws.onclose = (e) => !largado && aoFechar(e.code === 1000);
    const mandar = (dados: string | Uint8Array<ArrayBuffer>) => ws.readyState === WebSocket.OPEN && ws.send(dados);
    return {
      enviar: (texto) => void mandar(bytes.encode(texto)),
      mudarTamanho: (c, l) => void mandar(JSON.stringify({ tipo: "tamanho", colunas: c, linhas: l })),
      fechar: () => {
        largado = true;
        ws.close();
      },
    };
  },
  listar: (botId, caminho) => pedirAoEspaco(comCaminho(botId, "", caminho)),
  enviar: (botId, pasta, arquivo, aoAndar, sinal) =>
    enviarComAndamento(`${base()}/api${comCaminho(botId, "", pasta)}`, arquivo, aoAndar, sinal),
  mover: (botId, caminho, novo) => pedirAoEspaco(`/bots/${id(botId)}/arquivos`, comCorpo("PATCH", { caminho, novo })),
  apagar: (botId, caminho) => pedirAoEspaco(comCaminho(botId, "", caminho), { method: "DELETE" }),
  criarPasta: (botId, caminho) => pedirAoEspaco(`/bots/${id(botId)}/arquivos/pasta`, comCorpo("POST", { caminho })),
  enderecoParaBaixar: (botId, caminho) => `${base()}/api${comCaminho(botId, "/baixar", caminho)}`,
  ler: async (botId, caminho, sinal) => {
    const res = await fetch(`${base()}/api${comCaminho(botId, "/baixar", caminho)}`, { signal: sinal });
    if (!res.ok) {
      const corpo = (await res.json().catch(() => null)) as { erro?: string } | null;
      throw new ErroApi(res.status, corpo?.erro ?? "O arquivo não abriu. Tente de novo.");
    }
    return res.blob();
  },
  copiarDaTela: async (botId) => (await pedirAoEspaco<{ texto: string }>(`/bots/${id(botId)}/computador/transferencia`)).texto,
  colarNaTela: (botId, texto) => pedirAoEspaco(`/bots/${id(botId)}/computador/transferencia`, comCorpo("PUT", { texto })),
  comecarGravacao: (botId) => pedirAoEspaco(`/bots/${id(botId)}/computador/gravacao`, { method: "POST" }),
  verGravacao: (gravacao) => pedirAoEspaco(`/gravacoes/${id(gravacao)}`),
  pararGravacao: (gravacao, dados) => pedirAoEspaco(`/gravacoes/${id(gravacao)}/parar`, comCorpo("POST", dados)),
  descartarGravacao: (gravacao) => pedirAoEspaco(`/gravacoes/${id(gravacao)}`, { method: "DELETE" }),
  fotoDaGravacao: (gravacao, numero) => `${base()}/api/gravacoes/${id(gravacao)}/fotos/${numero}`,
  responderAjuda: (mensagemId, dados) => pedirAoEspaco(`/mensagens/${id(mensagemId)}/ajuda`, comCorpo("POST", dados)),
  miniaturaDoItem: (itemId) => `${base()}/api/itens/${id(itemId)}/miniatura`,
  preparar: async () => {
    useComputador.setState({ caixa: await pedirCentral<EstadoDaCaixa>("/instalacao/computador/preparar", { method: "POST" }) });
  },
};

let deExemplo: ApiComputador | null = null;
export const usarApiDeExemplo = (api: ApiComputador) => {
  deExemplo = api;
};

export const apiComputador = (): ApiComputador => (useLoja.getState().modoExemplo && deExemplo) || deVerdade;

export const mudarResumo = (botId: string, dados: Partial<ResumoComputador>) => {
  const { resumos, receber } = useComputador.getState();
  if (resumos[botId]) receber({ ...resumos[botId], ...dados });
};
