/** Copia um texto. Fora de `localhost` e sem https o navegador não dá a área de transferência: vale o jeito antigo. */
export async function copiar(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    const campo = document.createElement("textarea");
    const foco = document.activeElement;
    campo.value = texto;
    campo.style.cssText = "position:fixed;opacity:0";
    document.body.append(campo);
    campo.select();
    const deu = document.execCommand("copy");
    campo.remove();
    if (foco instanceof HTMLElement) foco.focus();
    return deu;
  }
}
