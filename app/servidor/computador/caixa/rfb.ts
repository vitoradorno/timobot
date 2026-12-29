// Adaptado de Hermes Agent (MIT): bots/desktop/rfb_filter.py, tamanhos das mensagens RFB.
import { Duplex, Transform } from "node:stream";
import type { TelaDaCaixa } from "./tipos.ts";

// RFB 3.8 com segurança None. Negociar outra versão mudaria a fronteira das mensagens.
const inicio = Buffer.from("RFB 003.008\n\x01\x01");
function tamanho(b: Buffer): number {
  switch (b[0]) {
    case 0: return 20;
    case 2: return b.length < 4 ? 4 : 4 + b.readUInt16BE(2) * 4;
    case 3:
    case 150: return 10;
    case 4: return 8;
    // Com os botões de voltar e avançar o noVNC marca o bit 7 e manda um byte a mais.
    // Sem a marca ele nunca usa esse bit, então o tamanho não tem dúvida.
    case 5: return b.length < 2 ? 2 : b[1] & 0x80 ? 7 : 6;
    case 6: {
      if (b.length < 8) return 8;
      const bytes = Math.abs(b.readInt32BE(4));
      if (bytes > 262144) throw new Error("Copie um texto menor.");
      return 8 + bytes;
    }
    case 248: return b.length < 9 ? 9 : 9 + b[8];
    case 251: return b.length < 8 ? 8 : 8 + b[6] * 16;
    case 255:
      if (b.length > 1 && b[1] !== 0) break;
      return 12;
  }
  throw new Error("Mensagem de tela desconhecida. Reconecte a tela.");
}

export function filtrarTela(canal: Duplex, controle: boolean): TelaDaCaixa {
  let falta = inicio.length;
  let pendente: Buffer = Buffer.alloc(0);
  let autorizado = controle;
  const portao = new Transform({
    transform(dados: Buffer, _, pronto) {
      try {
        if (falta) {
          const qtd = Math.min(dados.length, falta);
          const esperado = inicio.subarray(inicio.length - falta, inicio.length - falta + qtd);
          falta -= qtd;
          if (!dados.subarray(0, qtd - Number(!falta)).equals(esperado.subarray(0, qtd - Number(!falta)))) {
            throw new Error("Versão da tela incompatível. Reconecte a tela.");
          }
          this.push(esperado);
          dados = dados.subarray(qtd);
        }
        if (!pendente.length) autorizado = controle;
        pendente = pendente.length ? Buffer.concat([pendente, dados]) : dados;
        while (pendente.length) {
          const n = tamanho(pendente);
          if (pendente.length < n) break;
          if (autorizado || ![4, 5, 6, 255].includes(pendente[0])) this.push(pendente.subarray(0, n));
          pendente = pendente.subarray(n);
          autorizado = controle;
        }
        pronto();
      } catch (erro) { pronto(erro as Error); }
    },
  });
  portao.pipe(canal);
  const fluxo = new Duplex({
    read() { canal.resume(); },
    write(dados, _, pronto) {
      if (portao.write(dados)) pronto();
      else portao.once("drain", pronto);
    },
    final(pronto) { portao.end(pronto); },
    destroy(erro, pronto) {
      portao.destroy();
      canal.destroy();
      pronto(erro);
    },
  });
  fluxo.on("error", () => {});
  canal.pause();
  canal.on("data", (dados) => { if (!fluxo.push(dados)) canal.pause(); });
  canal.once("end", () => fluxo.push(null));
  canal.once("close", () => fluxo.destroy());
  canal.on("error", (erro) => fluxo.destroy(erro));
  portao.on("error", (erro) => fluxo.destroy(erro));
  return {
    fluxo,
    definirControle(pode) {
      controle = pode;
      autorizado &&= pode;
    },
    fechar() { fluxo.destroy(); canal.destroy(); },
  };
}
