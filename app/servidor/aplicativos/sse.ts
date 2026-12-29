import type { IncomingMessage } from "node:http";
import { grande } from "./rede.ts";

/** Leitor incremental de SSE: suporta pacotes cortados no meio de linhas ou caracteres UTF-8. */
export async function lerFluxoSse(
  res: IncomingMessage,
  opcoes: {
    limiteBytes: number;
    sinal: AbortSignal;
    aoEvento: (evento: string, dados: string) => boolean;
  },
): Promise<void> {
  const decoder = new TextDecoder("utf-8");
  let bytes = 0;
  let resto = "";
  let eventoAtual = "message";
  let linhasDados: string[] = [];

  const despachar = (): boolean => {
    if (linhasDados.length === 0) {
      eventoAtual = "message";
      return false;
    }
    const dados = linhasDados.join("\n");
    const nome = eventoAtual;
    eventoAtual = "message";
    linhasDados = [];
    return opcoes.aoEvento(nome, dados);
  };

  const processarLinha = (linhaBruta: string): boolean => {
    const linha = linhaBruta.endsWith("\r") ? linhaBruta.slice(0, -1) : linhaBruta;
    if (linha === "") return despachar();
    if (linha.startsWith(":")) return false;
    const idx = linha.indexOf(":");
    const campo = idx >= 0 ? linha.slice(0, idx) : linha;
    let valor = idx >= 0 ? linha.slice(idx + 1) : "";
    if (valor.startsWith(" ")) valor = valor.slice(1);
    if (campo === "event") eventoAtual = valor || "message";
    else if (campo === "data") linhasDados.push(valor);
    return false;
  };

  try {
    for await (const parte of res) {
      if (opcoes.sinal.aborted) {
        res.destroy();
        break;
      }
      const buf = Buffer.isBuffer(parte) ? parte : Buffer.from(parte);
      bytes += buf.length;
      if (bytes > opcoes.limiteBytes) {
        res.destroy();
        throw grande();
      }
      resto += decoder.decode(buf, { stream: true });
      let quebra = resto.indexOf("\n");
      while (quebra >= 0) {
        const linha = resto.slice(0, quebra);
        resto = resto.slice(quebra + 1);
        if (processarLinha(linha)) {
          res.destroy();
          return;
        }
        quebra = resto.indexOf("\n");
      }
    }
    resto += decoder.decode();
    if (resto.length > 0) processarLinha(resto);
    despachar();
  } catch (erro) {
    if (opcoes.sinal.aborted) return;
    throw erro;
  }
}
