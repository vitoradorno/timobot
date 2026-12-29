// Os ícones saem do nosso símbolo (app/public/favicon.svg), desenhado aqui sem programa de imagem.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

/** Está dentro de um retângulo de pontas redondas? Coordenadas no quadro de 64 do símbolo. */
const dentro = (x, y, rx, ry, largura, altura, raio) => {
  const dx = Math.max(rx + raio - x, 0, x - (rx + largura - raio));
  const dy = Math.max(ry + raio - y, 0, y - (ry + altura - raio));
  return dx * dx + dy * dy <= raio * raio;
};
const olho = (x, y) => dentro(x, y, 21, 22, 7, 16, 3.5) || dentro(x, y, 36, 22, 7, 16, 3.5);
const corpo = (x, y) => (x - 32) ** 2 + (y - 32) ** 2 <= 28 ** 2;

function png(lado, cor) {
  const linhas = Buffer.alloc((lado * 4 + 1) * lado);
  for (let j = 0; j < lado; j++) {
    for (let i = 0; i < lado; i++) {
      const soma = [0, 0, 0, 0];
      // 16 amostras por ponto para a borda não serrilhar.
      for (let k = 0; k < 16; k++) {
        const c = cor(((i + ((k % 4) + 0.5) / 4) * 64) / lado, ((j + (Math.floor(k / 4) + 0.5) / 4) * 64) / lado);
        if (c) { soma[0] += c[0]; soma[1] += c[1]; soma[2] += c[2]; soma[3] += 1; }
      }
      const n = soma[3];
      linhas.set(n ? [soma[0] / n, soma[1] / n, soma[2] / n, (n / 16) * 255].map(Math.round) : [0, 0, 0, 0], j * (lado * 4 + 1) + 1 + i * 4);
    }
  }
  const pedaco = (tipo, dados) => {
    const miolo = Buffer.concat([Buffer.from(tipo), dados]);
    const saida = Buffer.alloc(miolo.length + 8);
    saida.writeUInt32BE(dados.length, 0);
    miolo.copy(saida, 4);
    saida.writeUInt32BE(zlib.crc32(miolo), miolo.length + 4);
    return saida;
  };
  const cabeca = Buffer.alloc(13);
  cabeca.writeUInt32BE(lado, 0);
  cabeca.writeUInt32BE(lado, 4);
  cabeca.set([8, 6], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pedaco("IHDR", cabeca), pedaco("IDAT", zlib.deflateSync(linhas)), pedaco("IEND", Buffer.alloc(0))]);
}

const PRETO = [10, 10, 10];
const BRANCO = [255, 255, 255];
const simbolo = (x, y) => (!corpo(x, y) ? null : olho(x, y) ? BRANCO : PRETO);

export function gerarIcones(pasta) {
  fs.mkdirSync(pasta, { recursive: true });
  const gravar = (nome, lado, cor) => fs.writeFileSync(path.join(pasta, nome), png(lado, cor));
  gravar("icon.png", 1024, simbolo);
  // Aro claro para o ícone não sumir numa barra escura.
  const comAro = (x, y) => (simbolo(x, y) && (x - 32) ** 2 + (y - 32) ** 2 <= 25 ** 2 ? simbolo(x, y) : corpo(x, y) ? BRANCO : null);
  gravar("bandeja.png", 32, comAro);
  // No Mac o sistema pinta o desenho: só o contorno preto, com os olhos vazados.
  const vazado = (x, y) => (corpo(x, y) && !olho(x, y) ? [0, 0, 0] : null);
  gravar("bandejaTemplate.png", 18, vazado);
  gravar("bandejaTemplate@2x.png", 36, vazado);
  gravar("ponto.png", 16, (x, y) => (corpo(x, y) ? [220, 38, 38] : null));
}
