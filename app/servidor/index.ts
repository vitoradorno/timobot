import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getRequestListener, type HttpBindings } from "@hono/node-server";
import { Central } from "./central/central.ts";
import { conferirDados } from "./central/atualizacao.ts";
import type { OpcoesDoDominio } from "./central/dominio.ts";
import { abrirInterface } from "./central/interface.ts";
import { criarRoteador } from "./central/roteador.ts";
import { criarGerenciadorDeCaixas } from "./computador/caixa/indice.ts";
import type { GerenciadorDeCaixas } from "./computador/caixa/tipos.ts";
import { registrarCaixasDaInstalacao } from "./computador/caixas-instalacao.ts";
import { carregarConfig, type ConfigServidor } from "./config.ts";
import type { EspacoLigado } from "./espaco.ts";
import { completarPath } from "./motores/programa.ts";

export interface InstanciaServidor {
  config: ConfigServidor;
  porta: number;
  /** endereço da central; o de um espaço é este mais a `config.base` dele */
  url: string;
  central: Central;
  /** o espaço ligado, para quem precisa das peças de dentro (testes, comandos) */
  espaco: (id: string) => Promise<EspacoLigado>;
  fechar: () => Promise<void>;
}

export interface OpcoesServidor extends Partial<ConfigServidor> {
  detectarMotoresNaPartida?: boolean;
  servirFrontend?: boolean;
  /** só para testes: endereços internos (host:porta) que o computador do bot pode abrir */
  computadorLiberados?: string[];
  caixas?: GerenciadorDeCaixas;
  codigoDaInstalacao?: string;
  /** só para testes: DNS e servidor da frente de mentira */
  dominio?: Partial<OpcoesDoDominio>;
  verificarCaixaNaPartida?: boolean;
}

export async function iniciarServidor(opcoes?: OpcoesServidor): Promise<InstanciaServidor> {
  // No Linux quem abre é o serviço, com o PATH já montado.
  if (process.platform !== "linux") completarPath();
  const config = carregarConfig(opcoes);
  let porta = config.porta;
  const obterPorta = () => porta;
  const central = new Central(config, obterPorta, {
    detectarMotores: opcoes?.detectarMotoresNaPartida,
    computadorLiberados: opcoes?.computadorLiberados,
    dominio: opcoes?.dominio,
  });
  // Ensaio de atualização: abre os dados e responde, sem rotina, canal, domínio nem cópia.
  const ensaio = process.env.TIMOBOT_ENSAIO === "1";
  if (ensaio) conferirDados(config.pastaDados, central.espacos.listar().map((e) => e.pasta));
  const caixas = opcoes?.caixas ?? criarGerenciadorDeCaixas(opcoes?.codigoDaInstalacao ?? central.codigoDaInstalacao);
  const desregistrarCaixas = registrarCaixasDaInstalacao(config.pastaDados, caixas);
  const soNavegador = config.computador !== "completo";
  central.computador = {
    // Quem instalou limitou os bots ao navegador: não há nada para preparar.
    estado: () =>
      soNavegador
        ? { ...caixas.estado(), situacao: "pronta", texto: "Nesta instalação os bots usam só o navegador." }
        : caixas.estado(),
    preparar: () => {
      void caixas.preparar().catch(() => {});
      return caixas.estado();
    },
  };
  let ultimoAvisoCaixa = 0;
  let situacaoAnterior = caixas.estado().situacao;
  let timerAvisoCaixa: NodeJS.Timeout | null = null;
  const avisarCaixa = () => {
    ultimoAvisoCaixa = Date.now();
    for (const e of central.espacos.listar()) {
      central.ligados.agora(e.id)?.barramento.emitir({ tipo: "caixa" });
    }
  };
  const desligarOuvinteCaixa = caixas.aoMudar((est) => {
    const mudouSituacao = est.situacao !== situacaoAnterior;
    situacaoAnterior = est.situacao;
    if (mudouSituacao || Date.now() - ultimoAvisoCaixa >= 1_000) {
      if (timerAvisoCaixa) {
        clearTimeout(timerAvisoCaixa);
        timerAvisoCaixa = null;
      }
      avisarCaixa();
    } else if (!timerAvisoCaixa) {
      timerAvisoCaixa = setTimeout(() => {
        timerAvisoCaixa = null;
        avisarCaixa();
      }, 1_000);
      timerAvisoCaixa.unref();
    }
  });
  if (
    config.computador === "completo" &&
    !opcoes?.caixas &&
    opcoes?.verificarCaixaNaPartida !== false &&
    opcoes?.detectarMotoresNaPartida !== false
  ) {
    if (ensaio) void caixas.verificar();
    else {
      void caixas.aoLigar?.().catch(() => {});
      const renovar = () => void caixas.renovarNavegador?.().catch(() => {});
      setTimeout(renovar, 10 * 60_000).unref();
      setInterval(renovar, 12 * 3_600_000).unref();
    }
  }
  const roteador = criarRoteador(central, obterPorta);

  const atender = getRequestListener((pedido, ambiente) => {
    const { incoming, outgoing } = ambiente as HttpBindings;
    return roteador.atender(pedido, { req: incoming, res: outgoing });
  });

  const servidor = http.createServer(async (req, res) => {
    const responder = (status: number, erro: string) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", Connection: "close" });
      res.end(JSON.stringify({ erro }));
    };
    const recusa = await roteador.recusar(req);
    if (recusa) return responder(403, recusa);
    const endereco = URL.parse(req.url ?? "/", "http://local");
    if (!endereco) return responder(400, "Endereço inválido.");
    if (roteador.ehDoServidor(endereco.pathname)) return void atender(req, res);
    if (!telas) return responder(404, "Rota não encontrada.");
    telas.servir(req, res);
  });
  const telas = opcoes?.servirFrontend === false ? null : await abrirInterface(config, servidor);

  servidor.on("upgrade", (req, socket, cabeca) => {
    const caminho = URL.parse(req.url ?? "/", "http://local")?.pathname ?? "/";
    if (telas?.cuidaDoWebSocket && !roteador.ehDoServidor(caminho)) return;
    void roteador.subir(req, socket, cabeca);
  });

  await new Promise<void>((ok, falha) => {
    servidor.once("error", falha);
    servidor.listen(config.porta, config.host, () => {
      servidor.off("error", falha);
      const endereco = servidor.address();
      if (endereco && typeof endereco === "object") porta = endereco.port;
      ok();
    });
  });
  // Sem segurar a partida: quem abrir o app agora já é atendido.
  const ligando = ensaio ? Promise.resolve() : central.ligados.ligarOsQueTrabalham();
  if (!ensaio) {
    central.dominio.ligar();
    central.copias.ligar();
  }

  let fechando: Promise<void> | null = null;
  const fechar = async (): Promise<void> => {
    await ligando;
    if (timerAvisoCaixa) {
      clearTimeout(timerAvisoCaixa);
      timerAvisoCaixa = null;
    }
    desligarOuvinteCaixa();
    desregistrarCaixas();
    await central.fechar();
    await caixas.desligarTodas();
    await roteador.fechar();
    await telas?.fechar();
    await new Promise<void>((ok) => {
      // Quem ficou com um pedido aberto não segura o desligamento.
      const corte = setTimeout(() => servidor.closeAllConnections(), 2_000);
      servidor.close(() => {
        clearTimeout(corte);
        ok();
      });
      servidor.closeIdleConnections();
    });
  };

  return {
    config,
    porta,
    url: `http://127.0.0.1:${porta}`,
    central,
    espaco: (id) => central.ligados.abrir(id),
    fechar: () => (fechando ??= fechar()),
  };
}

const executadoDireto = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (executadoDireto) {
  iniciarServidor()
    .then((srv) => {
      const { central } = srv;
      console.log(`Timobot pronto em ${central.portaria.endereco} (dados em ${srv.config.pastaDados})`);
      if (central.codigoInicial) {
        console.log(
          `\nFalta criar a primeira conta. Abra este endereço:\n\n  ${central.portaria.endereco}/#codigo=${central.codigoInicial}\n\n` +
            `Se a tela pedir, o código é ${central.codigoInicial}. Quem tiver o código vira dono deste Timobot: não passe adiante.\n`,
        );
      }

      const encerrar = () => {
        void srv.fechar().finally(() => process.exit(0));
      };
      process.once("SIGINT", encerrar);
      process.once("SIGTERM", encerrar);
    })
    .catch((erro) => {
      console.error("Falha ao iniciar o Timobot:", erro);
      process.exit(1);
    });
}
