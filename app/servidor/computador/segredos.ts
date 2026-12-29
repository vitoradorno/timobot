/**
 * Cobertura de segredos em saídas de texto (leitura de página, saída de terminal, cartões).
 * Cobre o valor literal, em base64 (com e sem preenchimento), base64url, hexadecimal, invertido, codificado para
 * endereço (%20 e +) e prefixo de valores longos quando a saída corta no meio. Pega o descuido, não quem disfarça
 * de propósito: por isso usar um segredo pede licença com o comando à vista e conta como dado lido.
 */

const MASCARA = "••••••";

export function formasDoSegredo(segredo: string): string[] {
  if (segredo.length < 3) return [];
  const formas = new Set<string>();
  const incluir = (valor: string) => {
    if (valor.length >= 3) formas.add(valor);
  };

  incluir(segredo);
  const url = encodeURIComponent(segredo);
  incluir(url);
  incluir(url.replace(/%20/g, "+"));

  const b64 = Buffer.from(segredo, "utf8").toString("base64");
  incluir(b64);
  incluir(b64.replace(/=+$/, ""));
  const b64Nl = Buffer.from(`${segredo}\n`, "utf8").toString("base64");
  incluir(b64Nl);
  incluir(b64Nl.replace(/=+$/, ""));
  const b64url = Buffer.from(segredo, "utf8").toString("base64url");
  incluir(b64url);
  if (segredo.length >= 6) {
    const blocosCompletos = Math.floor(segredo.length / 3) * 4;
    if (blocosCompletos >= 8) incluir(b64.slice(0, blocosCompletos));
    const hex = Buffer.from(segredo, "utf8").toString("hex");
    incluir(hex);
    incluir(hex.toUpperCase());
    incluir([...segredo].reverse().join(""));
  }

  if (segredo.length > 60) {
    incluir(segredo.slice(0, 60));
  }
  return [...formas].sort((a, b) => b.length - a.length);
}

export function mascararSegredos(texto: string, segredos: Iterable<string>): string {
  if (!texto) return texto;
  const lista: string[] = [];
  for (const s of segredos) {
    for (const f of formasDoSegredo(s)) lista.push(f);
  }
  if (lista.length === 0) return texto;
  // Mais longas primeiro para evitar máscara parcial.
  lista.sort((a, b) => b.length - a.length);
  let limpo = texto;
  for (const forma of lista) {
    if (limpo.includes(forma)) limpo = limpo.replaceAll(forma, MASCARA);
  }
  return limpo;
}

/**
 * Mascara um fluxo de texto em pedaços, segurando uma cauda do tamanho da maior forma
 * para não vazar segredo cortado entre dois blocos consecutivos.
 */
export class MascaradorDeFluxo {
  private readonly formas: string[];
  private readonly margem: number;
  private pendente = "";

  constructor(segredos: Iterable<string>) {
    const todas = new Set<string>();
    for (const s of segredos) {
      for (const f of formasDoSegredo(s)) todas.add(f);
    }
    this.formas = [...todas].sort((a, b) => b.length - a.length);
    this.margem = this.formas[0]?.length ?? 0;
  }

  escrever(pedaco: string): string {
    if (this.formas.length === 0) return pedaco;
    this.pendente += pedaco;
    if (this.pendente.length <= this.margem) return "";
    let corte = this.pendente.length - this.margem;
    for (const forma of this.formas) {
      const idx = this.pendente.lastIndexOf(forma, corte - 1);
      if (idx >= 0 && idx < corte && idx + forma.length > corte) corte = idx;
    }
    const pronto = this.aplicar(this.pendente.slice(0, corte));
    this.pendente = this.pendente.slice(corte);
    return pronto;
  }

  finalizar(): string {
    const resto = this.aplicar(this.pendente);
    this.pendente = "";
    return resto;
  }

  private aplicar(trecho: string): string {
    let limpo = trecho;
    for (const forma of this.formas) {
      if (limpo.includes(forma)) limpo = limpo.replaceAll(forma, MASCARA);
    }
    return limpo;
  }
}
