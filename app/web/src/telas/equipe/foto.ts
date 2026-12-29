const LADO = 256;

/** Corta no meio e encolhe antes de enviar: foto de celular tem 8 MB, e o círculo tem 56 pontos. */
export async function prepararFoto(arquivo: Blob): Promise<Blob> {
  const imagem = await createImageBitmap(arquivo).catch(() => {
    throw new Error("Não deu para abrir esta foto. Tente uma em PNG ou JPG.");
  });
  const lado = Math.min(imagem.width, imagem.height);
  const tela = document.createElement("canvas");
  tela.width = tela.height = LADO;
  const pincel = tela.getContext("2d")!;
  pincel.imageSmoothingQuality = "high";
  pincel.drawImage(imagem, (imagem.width - lado) / 2, (imagem.height - lado) / 2, lado, lado, 0, 0, LADO, LADO);
  imagem.close();
  return new Promise((pronta, falhou) =>
    tela.toBlob((b) => (b ? pronta(b) : falhou(new Error("Não deu para preparar esta foto."))), "image/png"),
  );
}
