/** Trecho e data de um achado. Sem tela, para ter teste. */

export interface Pedaco {
  texto: string;
  achado: boolean;
}

/** Até onde o primeiro achado pode estar sem sumir nas duas linhas do celular. */
const ATE_ONDE = 40;
const ANTES_DO_ACHADO = 24;

/** O servidor marca o que bateu entre \u0001 e \u0002. Corta o começo quando o achado ficaria fora da vista. */
export function pedacosDoTrecho(trecho: string): Pedaco[] {
  let texto = trecho;
  const primeiro = texto.indexOf("\u0001");
  if (primeiro > ATE_ONDE) {
    const desde = texto.lastIndexOf(" ", primeiro - ANTES_DO_ACHADO);
    texto = `…${texto.slice(desde > 0 ? desde + 1 : primeiro - ANTES_DO_ACHADO)}`;
  }
  const pedacos: Pedaco[] = [];
  let achado = false;
  for (const parte of texto.split(/([\u0001\u0002])/)) {
    if (parte === "\u0001") achado = true;
    else if (parte === "\u0002") achado = false;
    else if (parte) pedacos.push({ texto: parte, achado });
  }
  return pedacos;
}

/** Hoje a hora, ontem "ontem", no mesmo ano o dia e o mês, antes disso a data inteira. */
export function quandoFoi(iso: string, agora = new Date()): string {
  const d = new Date(iso);
  const dia = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const atras = Math.round((dia(agora) - dia(d)) / 86_400_000);
  if (atras === 0) return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (atras === 1) return "ontem";
  if (d.getFullYear() === agora.getFullYear()) return d.toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
  return d.toLocaleDateString("pt-BR");
}
