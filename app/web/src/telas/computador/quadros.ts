/**
 * Último quadro visto do computador de cada bot. Trocar de aba, cair a conexão ou fechar o painel não deixa a tela
 * em branco: a imagem de antes fica ali, apagada, até a próxima chegar.
 */
const quadros = new Map<string, string>();

export const ultimoQuadro = (botId: string): string | null => quadros.get(botId) ?? null;

export function guardarQuadro(botId: string, canvas: HTMLCanvasElement | null) {
  if (!canvas || canvas.width < 2 || !temImagem(canvas)) return;
  canvas.toBlob(
    (blob) => {
      if (!blob) return;
      const antigo = quadros.get(botId);
      quadros.set(botId, URL.createObjectURL(blob));
      if (antigo) window.setTimeout(() => URL.revokeObjectURL(antigo), 5000);
    },
    "image/jpeg",
    0.8,
  );
}

/** Antes do primeiro quadro o canvas existe, mas está transparente. */
export function temImagem(canvas: HTMLCanvasElement): boolean {
  if (canvas.width < 2 || canvas.height < 2) return false;
  const pincel = canvas.getContext("2d");
  if (!pincel) return false;
  const [x, y] = [canvas.width >> 1, canvas.height >> 1];
  return pincel.getImageData(x, y, 1, 1).data[3] > 0 && pincel.getImageData(2, 2, 1, 1).data[3] > 0;
}
