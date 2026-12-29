import type { WebSocket } from "ws";
import type { RepoBots } from "../dados/bots.ts";
import type { CanalAoVivo } from "../espaco.ts";
import type { PessoaNoEspaco } from "../rotas/ambiente.ts";
import type { ComputadoresDosBots } from "./navegador.ts";

const LIMITE_BUFFER_WS = 256 * 1024;
const PAPEIS_TERMINAL = new Set(["membro", "admin", "dono"]);

function paraBuffer(dados: unknown): Buffer {
  if (Buffer.isBuffer(dados)) return dados;
  if (dados instanceof ArrayBuffer) return Buffer.from(dados);
  if (ArrayBuffer.isView(dados)) return Buffer.from(dados.buffer, dados.byteOffset, dados.byteLength);
  if (Array.isArray(dados)) return Buffer.concat(dados.map((d) => paraBuffer(d)));
  return Buffer.from(String(dados), "utf8");
}

/** O fechamento leva até 123 bytes de texto. Vai só frase escrita para gente: erro do sistema não ajuda quem lê. */
export function motivoParaATela(erro: unknown): string {
  let frase = erro instanceof Error ? erro.message : "";
  if (!/^\p{Lu}[^\n]*\.$/u.test(frase)) return "";
  while (Buffer.byteLength(frase) > 123 && frase.includes(". ")) frase = frase.slice(0, frase.lastIndexOf(". ") + 1);
  return Buffer.byteLength(frase) > 123 ? "" : frase;
}

function conectarComContrapressao(
  ws: WebSocket,
  fluxo: import("node:stream").Duplex,
  opcoes: {
    aoTexto?: (texto: string) => void;
    aoEncerrarFluxo: (limpo: boolean) => void;
    aoFecharWs: (codigo: number) => void;
  },
): void {
  let encerrado = false;
  let pausadoWs = false;
  let pausadoFluxo = false;

  const terminar = (limpo: boolean, vindoDoWs: boolean, codigoWs = 1000) => {
    if (encerrado) return;
    encerrado = true;
    if (vindoDoWs) opcoes.aoFecharWs(codigoWs);
    else opcoes.aoEncerrarFluxo(limpo);
  };

  fluxo.on("data", (parte: Buffer) => {
    if (encerrado || ws.readyState !== ws.OPEN) return;
    if (ws.bufferedAmount > LIMITE_BUFFER_WS && !pausadoFluxo) {
      pausadoFluxo = true;
      fluxo.pause();
    }
    ws.send(parte, { binary: true }, () => {
      if (pausadoFluxo && !encerrado && ws.bufferedAmount <= LIMITE_BUFFER_WS / 2) {
        pausadoFluxo = false;
        fluxo.resume();
      }
    });
  });

  fluxo.once("end", () => terminar(true, false));
  fluxo.once("close", () => terminar(false, false));
  fluxo.on("error", () => terminar(false, false));

  fluxo.on("drain", () => {
    if (pausadoWs && !encerrado) {
      pausadoWs = false;
      ws.resume();
    }
  });

  ws.on("message", (dados, isBinary) => {
    if (encerrado) return;
    if (!isBinary && opcoes.aoTexto) {
      opcoes.aoTexto(paraBuffer(dados).toString("utf8"));
      return;
    }
    const buf = paraBuffer(dados);
    if (!fluxo.write(buf) && !pausadoWs) {
      pausadoWs = true;
      ws.pause();
    }
  });

  ws.once("close", (codigo) => terminar(true, true, codigo));
  ws.on("error", () => terminar(false, true, 1011));
}

export function canaisAoVivoDoComputador(deps: {
  computadores: ComputadoresDosBots;
  repoBots: RepoBots;
  aindaNoEspaco?: (contaId: string) => boolean;
}): CanalAoVivo[] {
  const vigiarPerdaDeAcesso = (ws: WebSocket, contaId: string): void => {
    const closeOrig = ws.close.bind(ws);
    ws.close = ((code?: number, data?: string | Buffer) => {
      // Fecha primeiro: soltar a sessão fecharia este mesmo socket com 1001 e a tela não saberia da expulsão.
      closeOrig(code, data);
      if (code === 4401) deps.computadores.aoSairPessoa(contaId);
    }) as typeof ws.close;
  };

  const atenderTela = (ws: WebSocket, partes: string[], pessoa: PessoaNoEspaco) => {
    const botId = decodeURIComponent(partes[0] ?? "");
    if (!botId || !deps.repoBots.buscar(botId)) {
      ws.close(4404, "Bot não encontrado.");
      return;
    }
    vigiarPerdaDeAcesso(ws, pessoa.conta.id);

    const soltar = deps.computadores.segurar(botId);
    let fechouAntes = false;
    const marcarAntes = () => {
      fechouAntes = true;
    };
    ws.once("close", marcarAntes);

    void deps.computadores
      .abrirTelaRfb(botId, pessoa.conta.id, () => {
        if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) ws.close(1001);
      })
      .then((tela) => {
        ws.off("close", marcarAntes);
        if (fechouAntes || ws.readyState !== ws.OPEN) {
          tela.fechar();
          soltar();
          return;
        }
        conectarComContrapressao(ws, tela.fluxo, {
          aoEncerrarFluxo: () => {
            tela.fechar();
            soltar();
            if (ws.readyState === ws.OPEN) ws.close(1001);
          },
          aoFecharWs: (codigo) => {
            tela.fechar();
            soltar();
            if (codigo === 4401 || (deps.aindaNoEspaco && !deps.aindaNoEspaco(pessoa.conta.id))) {
              deps.computadores.aoSairPessoa(pessoa.conta.id);
            }
          },
        });
      })
      .catch((erro: unknown) => {
        ws.off("close", marcarAntes);
        soltar();
        if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) ws.close(1011, motivoParaATela(erro));
      });
  };

  const atenderTerminal = (ws: WebSocket, partes: string[], pessoa: PessoaNoEspaco) => {
    const botId = decodeURIComponent(partes[0] ?? "");
    if (!botId || !deps.repoBots.buscar(botId)) {
      ws.close(4404, "Bot não encontrado.");
      return;
    }
    if (!PAPEIS_TERMINAL.has(pessoa.papel)) {
      ws.close(4403, "Sem permissão para abrir o terminal.");
      return;
    }
    vigiarPerdaDeAcesso(ws, pessoa.conta.id);

    const soltar = deps.computadores.segurar(botId);
    let fechouAntes = false;
    const marcarAntes = () => {
      fechouAntes = true;
    };
    ws.once("close", marcarAntes);

    void deps.computadores
      .abrirTerminalPessoa(botId, pessoa.conta.id, {
        colunas: 80,
        linhas: 24,
        fecharWs: (codigo) => {
          if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) ws.close(codigo);
        },
      })
      .then((terminal) => {
        ws.off("close", marcarAntes);
        if (fechouAntes || ws.readyState !== ws.OPEN) {
          terminal.fechar();
          soltar();
          return;
        }
        conectarComContrapressao(ws, terminal.fluxo, {
          aoTexto: (texto) => {
            try {
              const msg = JSON.parse(texto) as { tipo?: string; colunas?: unknown; linhas?: unknown };
              if (msg.tipo === "tamanho") {
                const colunas = Number(msg.colunas);
                const linhas = Number(msg.linhas);
                if (
                  Number.isInteger(colunas) &&
                  Number.isInteger(linhas) &&
                  colunas >= 10 &&
                  colunas <= 500 &&
                  linhas >= 4 &&
                  linhas <= 200
                ) {
                  terminal.redimensionar(colunas, linhas);
                }
                return;
              }
            } catch {
              // Texto que não é JSON de controle é ignorado conforme contrato do terminal.
            }
          },
          aoEncerrarFluxo: (limpo) => {
            terminal.fechar();
            soltar();
            if (ws.readyState === ws.OPEN) ws.close(limpo ? 1000 : 1011);
          },
          aoFecharWs: (codigo) => {
            terminal.fechar();
            soltar();
            if (codigo === 4401 || (deps.aindaNoEspaco && !deps.aindaNoEspaco(pessoa.conta.id))) {
              deps.computadores.aoSairPessoa(pessoa.conta.id);
            }
          },
        });
      })
      .catch((erro: unknown) => {
        ws.off("close", marcarAntes);
        soltar();
        if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) ws.close(1011, motivoParaATela(erro));
      });
  };

  return [
    { caminho: /^\/ws\/computador\/([^/]+)\/tela$/, atender: atenderTela },
    { caminho: /^\/ws\/computador\/([^/]+)\/terminal$/, atender: atenderTerminal },
  ];
}
