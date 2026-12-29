export interface EventoSse {
  evento: string;
  dados: string;
}

/**
 * Lê um corpo HTTP `text/event-stream` preservando caracteres UTF-8 multibyte
 * mesmo quando um pedaço de rede é cortado no meio de um caractere acentuado.
 */
export async function* lerSse(
  corpo: ReadableStream<Uint8Array>,
  sinal: AbortSignal,
): AsyncGenerator<EventoSse> {
  const leitor = corpo.getReader();
  const decodificador = new TextDecoder("utf-8");

  const aoAbortar = () => {
    void leitor.cancel().catch(() => {});
  };
  if (sinal.aborted) {
    aoAbortar();
    return;
  }
  sinal.addEventListener("abort", aoAbortar, { once: true });

  let buffer = "";
  let tipoEvento = "";
  let linhasDados: string[] = [];

  const despachar = (): EventoSse | null => {
    if (linhasDados.length === 0) {
      tipoEvento = "";
      return null;
    }
    const ev: EventoSse = {
      evento: tipoEvento || "message",
      dados: linhasDados.join("\n"),
    };
    tipoEvento = "";
    linhasDados = [];
    return ev;
  };

  const processarLinha = (linhaBruta: string): EventoSse | null => {
    const linha = linhaBruta.endsWith("\r") ? linhaBruta.slice(0, -1) : linhaBruta;
    if (linha === "") {
      return despachar();
    }
    if (linha.startsWith(":")) {
      return null;
    }
    const doisPontos = linha.indexOf(":");
    const campo = doisPontos >= 0 ? linha.slice(0, doisPontos) : linha;
    let valor = doisPontos >= 0 ? linha.slice(doisPontos + 1) : "";
    if (valor.startsWith(" ")) {
      valor = valor.slice(1);
    }
    if (campo === "event") {
      tipoEvento = valor;
    } else if (campo === "data") {
      linhasDados.push(valor);
    }
    return null;
  };

  try {
    while (true) {
      if (sinal.aborted) break;
      const { value, done } = await leitor.read();
      if (done) {
        // Flush final de bytes pendentes no decodificador.
        buffer += decodificador.decode();
        break;
      }
      if (value && value.byteLength > 0) {
        buffer += decodificador.decode(value, { stream: true });
      }

      let inicio = 0;
      for (let i = 0; i < buffer.length; i++) {
        if (buffer.charCodeAt(i) === 10) {
          const ev = processarLinha(buffer.slice(inicio, i));
          inicio = i + 1;
          if (ev) yield ev;
        }
      }
      if (inicio > 0) {
        buffer = buffer.slice(inicio);
      }
    }

    if (!sinal.aborted) {
      if (buffer.length > 0) {
        const evLinha = processarLinha(buffer);
        if (evLinha) yield evLinha;
      }
      const evFinal = despachar();
      if (evFinal) yield evFinal;
    }
  } finally {
    sinal.removeEventListener("abort", aoAbortar);
    leitor.releaseLock();
  }
}
