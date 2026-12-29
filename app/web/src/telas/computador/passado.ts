/** Verbos em que trocar o fim não basta. */
const IRREGULARES: Record<string, string> = {
  dando: "deu",
  dizendo: "disse",
  escolhendo: "escolheu",
  fazendo: "fez",
  indo: "foi",
  lendo: "leu",
  obtendo: "obteve",
  pondo: "pôs",
  propondo: "propôs",
  compondo: "compôs",
  querendo: "quis",
  refazendo: "refez",
  tendo: "teve",
  trazendo: "trouxe",
  vendo: "viu",
  revendo: "reviu",
  vindo: "veio",
};

/** Terminam igual a um gerúndio e não são verbo. */
const NOMES = new Set(["comando", "bando", "contrabando", "fernando", "orlando", "dividendo", "remendo", "adendo", "stando"]);

/** "Somando as vendas" vira "Somou as vendas": o bot narra no gerúndio, e depois de pronto a frase é outra. */
export function noPassado(frase: string): string {
  const [verbo] = /^\p{L}+/u.exec(frase) ?? [""];
  const minusculo = verbo.toLowerCase();
  if (NOMES.has(minusculo)) return frase;
  const feito =
    IRREGULARES[minusculo] ??
    (/[^aeiou]?ando$/.test(minusculo) && minusculo.length > 5
      ? minusculo.replace(/ando$/, "ou")
      : /endo$/.test(minusculo) && minusculo.length > 5
        ? minusculo.replace(/endo$/, "eu")
        : /indo$/.test(minusculo) && minusculo.length > 5
          ? minusculo.replace(/indo$/, "iu")
          : null);
  if (!feito) return frase;
  const comMaiuscula = verbo[0] === verbo[0].toUpperCase() ? feito[0].toUpperCase() + feito.slice(1) : feito;
  return comMaiuscula + frase.slice(verbo.length);
}
