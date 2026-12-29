import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { Canal } from "./canal.ts";
import { executar } from "./comando.ts";
import { internet } from "./internet.ts";
import { ponteCdp } from "./ponte-cdp.ts";
import { filtrarTela } from "./rfb.ts";
import type { CaixaDoBot, JanelaAberta, JanelaNoPonto, PedidoDeCaixa } from "./tipos.ts";

/** `conferir` abre tudo que está na barra e olha a tela. Só quem prova uma imagem nova usa. */
export type CaixaConferivel = CaixaDoBot & { conferir(): Promise<void> };

export async function criarCaixa(proc: ChildProcessWithoutNullStreams, pedido: PedidoDeCaixa): Promise<CaixaConferivel> {
  const rede = internet();
  const avisos = new Set<(motivo: string) => void>();
  let ponte: ReturnType<typeof ponteCdp> | undefined;
  const canal = new Canal(proc.stdout, proc.stdin, (fluxo, { tipo, origem }) => {
    if (tipo === "internet" && (origem === "terminal" || origem === "navegador")) rede[origem].aceitar(fluxo);
    else fluxo.destroy();
  });
  // Só o fim, e só para contar no registro por que uma caixa não abriu.
  let queixas = "";
  if (process.env.TIMOBOT_TESTE_DOCKER === "1") proc.stderr.pipe(process.stderr, { end: false });
  proc.stderr.setEncoding("utf8").on("data", (parte: string) => { queixas = (queixas + parte).slice(-4096); });
  proc.on("error", () => canal.fechar());
  const terminou = new Promise<void>((resolve) => proc.once("close", () => {
    canal.fechar();
    void ponte?.then((p) => p.fechar(), () => {});
    resolve();
    for (const fn of avisos) fn("O computador desligou. Ligue de novo para continuar.");
  }));

  async function pedir<T = void>(tipo: string, dados: object = {}, limiteMs = 35_000): Promise<T> {
    const fluxo = canal.abrir({ tipo: "pedido" });
    const partes: Buffer[] = [];
    const tempo = setTimeout(() => fluxo.destroy(new Error("O computador demorou para responder. Tente de novo.")), limiteMs);
    try {
      fluxo.end(JSON.stringify({ tipo, ...dados }));
      for await (const parte of fluxo) partes.push(parte);
      return JSON.parse(Buffer.concat(partes).toString());
    } finally { clearTimeout(tempo); }
  }

  function registrar(erro: unknown): never {
    console.warn("[computador]", erro instanceof Error ? erro.message : erro, queixas.trim() && `\n${queixas.trim()}`);
    throw erro;
  }

  const caixa: CaixaConferivel = {
    espacoId: pedido.espacoId,
    botId: pedido.botId,
    async enderecoCdp() {
      await caixa.garantirNavegador();
      ponte ??= ponteCdp(canal);
      return (await ponte).endereco;
    },
    garantirNavegador: () => pedir("navegador"),
    executar: (p) => executar(canal, p),
    async foto(opcoes) {
      const foto = await pedir<{ jpeg: string; largura: number; altura: number; escala: number }>("foto", opcoes);
      return { ...foto, jpeg: Buffer.from(foto.jpeg, "base64") };
    },
    mouse: (acao) => pedir("mouse", { acao }),
    teclado: (acao) => pedir("teclado", { acao }),
    janelas: () => pedir<JanelaAberta[]>("janelas"),
    janelaNoPonto: (ponto) => pedir<JanelaNoPonto>("ponto", ponto),
    focar: (id) => pedir("focar", { id }),
    lerTransferencia: () => pedir<string>("ler"),
    escreverTransferencia: (texto) => pedir("escrever", { texto }),
    redimensionar: (largura, altura) => pedir("tamanho", { largura, altura }),
    mudarAparencia: (aparencia) => pedir("aparencia", { aparencia }),
    abrirNaMesa: (alvo) => pedir("abrir", { alvo }),
    conferir: () => pedir("conferir", {}, 150_000).catch(registrar),
    async abrirTela({ controle }) {
      await pedir("tela").catch(registrar);
      return filtrarTela(canal.abrir({ tipo: "tela" }), controle);
    },
    async abrirTerminal(opcoes) {
      const fluxo = canal.abrir({ tipo: "terminal", ...opcoes });
      fluxo.once("end", () => fluxo.end());
      return {
        fluxo,
        redimensionar(colunas, linhas) {
          void pedir("terminal", { numero: fluxo.id, colunas, linhas }).catch(() => fluxo.destroy());
        },
        fechar() { fluxo.destroy(); },
      };
    },
    definirInternet: (origem, ligada, opcoes) => rede[origem].definir(ligada, opcoes),
    ultimaRecusa: (origem) => rede[origem].recusa,
    conexoes: (origem) => rede[origem].conexoes,
    aoCair(fn) {
      avisos.add(fn);
      return () => avisos.delete(fn);
    },
    desligar() {
      canal.fechar();
      return terminou;
    },
  };
  try {
    await pedir("inicio", { aparencia: pedido.aparencia });
    return caixa;
  } catch (erro) {
    await caixa.desligar();
    throw erro;
  }
}
