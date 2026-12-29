import type { Duplex } from "node:stream";
import type { EstadoDaCaixa } from "../../../compartilhado/computador.ts";

/**
 * O computador completo de um bot: um contêiner com área de trabalho, navegador e terminal.
 *
 * O contêiner não tem rede. Ele fala com o Timobot por um cano só (a entrada e a saída padrão de `docker run -i`), que
 * leva vários assuntos ao mesmo tempo. Se o Timobot cair, o cano fecha e o contêiner vai embora junto.
 */

export interface PedidoDeCaixa {
  espacoId: string;
  botId: string;
  /** pasta do bot na máquina; vira `/trabalho` lá dentro */
  pastaTrabalho: string;
  /** "America/Sao_Paulo" */
  fuso: string;
  /** papel de parede (SVG) e tema da área de trabalho */
  aparencia: { papelDeParede: string; cor: string; escuro: boolean };
}

export interface PedidoDeComando {
  comando: string;
  /** relativa a `/trabalho`; sem nada, a raiz dela */
  pasta?: string;
  limiteMs: number;
  /** só para este comando; nunca aparece na lista de processos nem na saída */
  ambiente?: Record<string, string>;
  sinal?: AbortSignal;
  /** pedaços da saída conforme chegam, já sem cores de terminal */
  aoSair?: (texto: string) => void;
}

export interface ResultadoDeComando {
  /** null quando passou do limite ou foi interrompido */
  codigo: number | null;
  /** começo e fim quando é grande demais */
  saida: string;
  cortada: boolean;
  motivo: "terminou" | "tempo" | "interrompido";
  duracaoMs: number;
}

export interface FotoDaTela {
  jpeg: Buffer;
  /** tamanho da imagem devolvida */
  largura: number;
  altura: number;
  /** quanto a imagem foi reduzida: ponto na tela = ponto na imagem × escala */
  escala: number;
}

export type AcaoDeMouse =
  | { tipo: "clicar"; x: number; y: number; botao?: "esquerdo" | "direito" | "meio"; vezes?: 1 | 2 | 3 }
  | { tipo: "mover"; x: number; y: number }
  | { tipo: "arrastar"; de: { x: number; y: number }; ate: { x: number; y: number } }
  | { tipo: "rolar"; x: number; y: number; direcao: "cima" | "baixo" | "esquerda" | "direita"; passos: number };

export type AcaoDeTeclado =
  /** texto com acento e emoji precisa sair igual */
  | { tipo: "escrever"; texto: string }
  /** "ctrl+s", "Enter", "alt+Tab" */
  | { tipo: "tecla"; combinacao: string };

/** `notas` é o bloco de notas */
export const PROGRAMAS_DA_MESA = ["arquivos", "terminal", "notas"] as const;
export type AlvoDaMesa = { caminho: string } | { programa: (typeof PROGRAMAS_DA_MESA)[number] };

export interface JanelaAberta {
  id: string;
  titulo: string;
  programa: string;
  ativa: boolean;
}

/** O que recebe o clique num ponto da tela. Menus e avisos soltos vêm sem `id`; `programa` vazio é o que não se identificou. */
export interface JanelaNoPonto {
  id: string | null;
  programa: string;
}

/** Transmissão da tela no protocolo RFB, pronta para o noVNC. */
export interface TelaDaCaixa {
  fluxo: Duplex;
  /** false: quem assiste não mexe em nada, e isso é garantido aqui, não no navegador de quem assiste */
  definirControle(pode: boolean): void;
  fechar(): void;
}

export interface TerminalDaCaixa {
  fluxo: Duplex;
  redimensionar(colunas: number, linhas: number): void;
  fechar(): void;
}

/** Quem dentro da caixa está usando a internet. */
export type OrigemDaRede = "navegador" | "terminal";

export interface OpcoesInternetCaixa {
  /** quando informada e não vazia, só estes hosts (minúsculos) passam */
  so?: string[];
}

export interface CaixaDoBot {
  readonly espacoId: string;
  readonly botId: string;
  /**
   * Endereço `ws://127.0.0.1:<porta>/<código>` do Chrome de dentro da caixa, para `chromium.connectOverCDP`.
   * O código morre com a caixa.
   */
  enderecoCdp(): Promise<string>;
  /** abre o Chrome de novo quando a pessoa ou o bot fechou a janela */
  garantirNavegador(): Promise<void>;
  executar(pedido: PedidoDeComando): Promise<ResultadoDeComando>;
  /** `lado` é o maior lado da imagem devolvida */
  foto(opcoes?: { lado?: number; qualidade?: number }): Promise<FotoDaTela>;
  mouse(acao: AcaoDeMouse): Promise<void>;
  teclado(acao: AcaoDeTeclado): Promise<void>;
  janelas(): Promise<JanelaAberta[]>;
  janelaNoPonto(ponto: { x: number; y: number }): Promise<JanelaNoPonto>;
  focar(janelaId: string): Promise<void>;
  lerTransferencia(): Promise<string>;
  escreverTransferencia(texto: string): Promise<void>;
  redimensionar(largura: number, altura: number): Promise<void>;
  mudarAparencia(aparencia: PedidoDeCaixa["aparencia"]): Promise<void>;
  /** espera a janela aparecer antes de responder; planilha, documento e apresentação não têm programa aqui */
  abrirNaMesa(alvo: AlvoDaMesa): Promise<void>;
  abrirTela(opcoes: { controle: boolean }): Promise<TelaDaCaixa>;
  abrirTerminal(opcoes: { colunas: number; linhas: number }): Promise<TerminalDaCaixa>;
  /** corta ou devolve a internet de uma das origens, na hora, inclusive de conexão já aberta */
  definirInternet(origem: OrigemDaRede, ligada: boolean, opcoes?: OpcoesInternetCaixa): void;
  /** por que a última conexão recusada foi recusada, em português */
  ultimaRecusa(origem: OrigemDaRede): string | null;
  /** quantas vezes algo daqui saiu para a internet desde que a caixa ligou */
  conexoes(origem: OrigemDaRede): number;
  aoCair(fn: (motivo: string) => void): () => void;
  desligar(): Promise<void>;
}

export interface GerenciadorDeCaixas {
  estado(): EstadoDaCaixa;
  aoMudar(fn: (estado: EstadoDaCaixa) => void): () => void;
  /** procura o Docker e a imagem de novo */
  verificar(): Promise<EstadoDaCaixa>;
  /** monta a imagem; quem chama acompanha por `aoMudar`. Chamar duas vezes não monta duas vezes. */
  preparar(): Promise<void>;
  /** uma vez, quando o Timobot liga: procura a imagem, prepara sozinho depois de uma atualização e apaga a que sobrou */
  aoLigar?(): Promise<void>;
  /** refaz a imagem com o Chrome novo quando ele envelheceu e nenhum computador está ligado; se falhar, fica a de antes */
  renovarNavegador?(): Promise<void>;
  /**
   * Liga a caixa do bot, ou devolve a que já está ligada. Com todas as vagas ocupadas, desliga a que está parada há mais
   * tempo e que ninguém segura; se todas estão em uso, recusa com uma frase para a tela.
   */
  ligar(pedido: PedidoDeCaixa): Promise<CaixaDoBot>;
  obter(espacoId: string, botId: string): CaixaDoBot | null;
  /** enquanto segura, ela não dorme nem cede a vaga; devolve quem solta */
  segurar(espacoId: string, botId: string): () => void;
  /** desliga e apaga o que é só da caixa: programas instalados, cookies e logins do navegador. `/trabalho` fica. */
  esquecer(espacoId: string, botId: string): Promise<void>;
  desligarTodas(): Promise<void>;
}
