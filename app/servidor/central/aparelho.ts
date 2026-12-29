import type { SessaoAberta } from "../../compartilhado/contas.ts";

/** A ordem importa: quase todo navegador diz que também é Chrome e Safari. */
const NAVEGADORES: Array<[RegExp, string]> = [
  [/\bEdg(e|A|iOS)?\//, "Edge"],
  [/\bOPR\/|\bOpera\b/, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\bVivaldi\//, "Vivaldi"],
  [/\b(Firefox|FxiOS)\//, "Firefox"],
  [/\b(HeadlessChrome|Chrome|CriOS|Chromium)\//, "Chrome"],
  [/\bSafari\//, "Safari"],
];

const SISTEMAS: Array<[RegExp, string, SessaoAberta["tipo"]]> = [
  [/\biPhone\b/, "iPhone", "celular"],
  [/\biPad\b/, "iPad", "celular"],
  [/\bAndroid\b/, "Android", "celular"],
  [/\bWindows\b/, "Windows", "computador"],
  [/\bCrOS\b/, "Chromebook", "computador"],
  [/\bMac OS X\b|\bMacintosh\b/, "Mac", "computador"],
  [/\bLinux\b/, "Linux", "computador"],
];

export function descreverAparelho(cabecalho: string | null | undefined): Pick<SessaoAberta, "aparelho" | "tipo"> {
  const texto = (cabecalho ?? "").slice(0, 400);
  const navegador = NAVEGADORES.find(([r]) => r.test(texto))?.[1];
  const [, sistema, tipo] = SISTEMAS.find(([r]) => r.test(texto)) ?? [];
  if (navegador && sistema) return { aparelho: `${navegador} no ${sistema}`, tipo: tipo ?? "outro" };
  return { aparelho: navegador ?? sistema ?? "Aparelho desconhecido", tipo: tipo ?? "outro" };
}

/** Só o começo do endereço: dá para reconhecer sem guardar de onde exatamente a pessoa entrou. */
export function resumirEndereco(endereco: string): string {
  const limpo = endereco.replace(/^::ffff:/i, "");
  if (limpo === "::1" || limpo.startsWith("127.")) return "esta máquina";
  const v4 = limpo.split(".");
  if (v4.length === 4) return `${v4[0]}.${v4[1]}.x.x`;
  const v6 = limpo.split(":").filter(Boolean);
  return v6.length >= 2 ? `${v6[0]}:${v6[1]}:x` : "desconhecido";
}
