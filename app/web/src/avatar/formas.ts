/**
 * Silhuetas dos personagens do Timobot.
 *
 * Nenhuma forma é um desenho importado: cada uma é uma função de distância (SDF)
 * escrita aqui e convertida em contorno por amostragem de ângulo. Como todas têm
 * o mesmo número de pontos, uma forma vira a outra só interpolando os raios.
 *
 * Unidade: 1 = raio do círculo de referência. Eixo y para baixo, como no SVG.
 */

export const PONTOS = 144;

export const FORMAS = [
  "bolinha",
  "nuvem",
  "caixa",
  "estrela",
  "trevo",
  "coracao",
  "flor",
  "gota",
  "feijao",
  "palheta",
  "casinha",
  "faisca",
  "favo",
] as const;

export type FormaId = (typeof FORMAS)[number];

export const NOME_DA_FORMA: Record<FormaId, string> = {
  bolinha: "Bolinha",
  nuvem: "Nuvem",
  caixa: "Caixa",
  estrela: "Estrela",
  trevo: "Trevo",
  coracao: "Coração",
  flor: "Flor",
  gota: "Gota",
  feijao: "Feijão",
  palheta: "Palheta",
  casinha: "Casinha",
  faisca: "Faísca",
  favo: "Favo",
};

export const CORES = [
  { id: "preto", nome: "Preto", hex: "#0a0a0a" },
  { id: "marrom", nome: "Marrom", hex: "#9d6a41" },
  { id: "vermelho", nome: "Vermelho", hex: "#fc284a" },
  { id: "laranja", nome: "Laranja", hex: "#f56a1f" },
  { id: "ambar", nome: "Âmbar", hex: "#ed9a00" },
  { id: "verde", nome: "Verde", hex: "#03ca71" },
  { id: "turquesa", nome: "Turquesa", hex: "#02c1a0" },
  { id: "azul", nome: "Azul", hex: "#1e84ff" },
  { id: "roxo", nome: "Roxo", hex: "#8f5af2" },
  { id: "rosa", nome: "Rosa", hex: "#f93692" },
  { id: "cinza", nome: "Cinza", hex: "#959595" },
] as const;

export type CorId = (typeof CORES)[number]["id"];

export function hexDaCor(id: string): string {
  return CORES.find((c) => c.id === id)?.hex ?? CORES[0].hex;
}

type Sdf = (x: number, y: number) => number;

const circulo =
  (cx: number, cy: number, r: number): Sdf =>
  (x, y) =>
    Math.hypot(x - cx, y - cy) - r;

/** União simples. */
const uniao =
  (...fs: Sdf[]): Sdf =>
  (x, y) => {
    let m = Infinity;
    for (const f of fs) m = Math.min(m, f(x, y));
    return m;
  };

/** União com a emenda amaciada (k = largura da emenda). */
const uniaoMacia =
  (k: number, ...fs: Sdf[]): Sdf =>
  (x, y) => {
    let d = fs[0](x, y);
    for (let i = 1; i < fs.length; i++) {
      const e = fs[i](x, y);
      const h = Math.max(k - Math.abs(d - e), 0) / k;
      d = Math.min(d, e) - (h * h * k) / 4;
    }
    return d;
  };

/** Polígono convexo ou não, com cantos arredondados por expansão. */
function poligono(vertices: Array<[number, number]>, arredonda: number): Sdf {
  return (px, py) => {
    const n = vertices.length;
    let d = Infinity;
    let dentro = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [ax, ay] = vertices[i];
      const [bx, by] = vertices[j];
      const ex = bx - ax;
      const ey = by - ay;
      const wx = px - ax;
      const wy = py - ay;
      const t = Math.min(1, Math.max(0, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
      d = Math.min(d, Math.hypot(wx - ex * t, wy - ey * t));
      if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) dentro = !dentro;
    }
    return (dentro ? -d : d) - arredonda;
  };
}

function regular(lados: number, raio: number, giro = 0): Array<[number, number]> {
  return Array.from({ length: lados }, (_, i) => {
    const a = giro + (i / lados) * Math.PI * 2;
    return [Math.sin(a) * raio, -Math.cos(a) * raio];
  });
}

/** Casca convexa entre dois círculos no eixo vertical (gota, ovo). */
function cascaVertical(y1: number, r1: number, y2: number, r2: number): Sdf {
  const h = y2 - y1;
  const b = (r1 - r2) / h;
  const a = Math.sqrt(Math.max(0, 1 - b * b));
  return (x, y) => {
    const px = Math.abs(x);
    const py = y - y1;
    const k = -b * px + a * py;
    if (k < 0) return Math.hypot(px, py) - r1;
    if (k > a * h) return Math.hypot(px, py - h) - r2;
    return px * a + py * b - r1;
  };
}

const petalas = (n: number, dist: number, raio: number, miolo: number, giro = 0): Sdf =>
  uniao(
    circulo(0, 0, miolo),
    ...regular(n, dist, giro).map(([x, y]) => circulo(x, y, raio)),
  );

const polar =
  (raio: (a: number) => number): Sdf =>
  (x, y) =>
    Math.hypot(x, y) - raio(Math.atan2(x, -y));

const SDFS: Record<FormaId, Sdf> = {
  bolinha: circulo(0, 0, 1),
  nuvem: uniaoMacia(
    0.1,
    circulo(-0.42, 0.2, 0.62),
    circulo(-0.3, -0.34, 0.58),
    circulo(0.36, -0.3, 0.6),
    circulo(0.6, 0.18, 0.5),
    circulo(0.1, 0.42, 0.56),
  ),
  caixa: poligono(
    [
      [-0.66, -0.66],
      [0.66, -0.66],
      [0.66, 0.66],
      [-0.66, 0.66],
    ],
    0.2,
  ),
  estrela: polar((a) => 0.94 + 0.25 * Math.cos(4 * a) + 0.03 * Math.cos(8 * a)),
  trevo: petalas(5, 0.5, 0.53, 0.55),
  coracao: uniaoMacia(
    0.04,
    circulo(-0.42, -0.26, 0.62),
    circulo(0.42, -0.26, 0.62),
    poligono(
      [
        [-0.72, -0.04],
        [0, -0.42],
        [0.72, -0.04],
        [0, 0.72],
      ],
      0.26,
    ),
  ),
  flor: petalas(6, 0.68, 0.38, 0.72),
  gota: cascaVertical(-0.86, 0.26, 0.16, 0.92),
  feijao: (x, y) => {
    const dx = Math.max(0, Math.abs(x) - 0.38);
    return Math.hypot(dx, y) - 0.78;
  },
  palheta: poligono(regular(3, 0.84), 0.42),
  casinha: poligono(regular(5, 0.9), 0.2),
  faisca: polar((a) => 0.95 + 0.19 * Math.cos(6 * a) + 0.02 * Math.cos(12 * a)),
  favo: poligono(regular(6, 0.88, Math.PI / 6), 0.2),
};

export interface Rosto {
  /** centro do rosto dentro da silhueta */
  x: number;
  y: number;
  /** semi-eixos da "esfera" onde os olhos deslizam */
  rx: number;
  ry: number;
  /** quanto a silhueta estreita quando vira de lado (1 = não muda) */
  fundo: number;
  /** tamanho dos olhos em relação ao da bolinha */
  olho: number;
}

const ROSTOS: Record<FormaId, Rosto> = {
  bolinha: { x: 0, y: 0, rx: 1, ry: 1, fundo: 1, olho: 1 },
  nuvem: { x: 0.05, y: 0.02, rx: 0.86, ry: 0.78, fundo: 0.86, olho: 0.94 },
  caixa: { x: 0, y: 0, rx: 0.8, ry: 0.8, fundo: 0.92, olho: 0.9 },
  estrela: { x: 0, y: 0, rx: 0.72, ry: 0.72, fundo: 0.84, olho: 0.86 },
  trevo: { x: 0, y: 0, rx: 0.8, ry: 0.8, fundo: 0.9, olho: 0.9 },
  coracao: { x: 0, y: -0.12, rx: 0.86, ry: 0.72, fundo: 0.82, olho: 0.92 },
  flor: { x: 0, y: 0, rx: 0.8, ry: 0.8, fundo: 0.9, olho: 0.9 },
  gota: { x: 0, y: 0.12, rx: 0.86, ry: 0.86, fundo: 0.98, olho: 0.92 },
  feijao: { x: 0, y: 0, rx: 1.04, ry: 0.76, fundo: 0.7, olho: 0.94 },
  palheta: { x: 0, y: 0.1, rx: 0.78, ry: 0.72, fundo: 0.9, olho: 0.88 },
  casinha: { x: 0, y: 0.04, rx: 0.8, ry: 0.78, fundo: 0.92, olho: 0.9 },
  faisca: { x: 0, y: 0, rx: 0.74, ry: 0.74, fundo: 0.86, olho: 0.86 },
  favo: { x: 0, y: 0, rx: 0.84, ry: 0.84, fundo: 0.94, olho: 0.92 },
};

/** Distância do centro até a borda em cada um dos PONTOS ângulos. */
function amostrar(f: Sdf): Float32Array {
  const raios = new Float32Array(PONTOS);
  for (let i = 0; i < PONTOS; i++) {
    const a = (i / PONTOS) * Math.PI * 2;
    const sx = Math.sin(a);
    const sy = -Math.cos(a);
    // de fora para dentro: pega sempre a borda externa
    let fora = 1.7;
    let dentro = 0;
    for (let r = 1.7; r > 0; r -= 0.02) {
      if (f(sx * r, sy * r) <= 0) {
        dentro = r;
        fora = r + 0.02;
        break;
      }
    }
    for (let k = 0; k < 14; k++) {
      const m = (fora + dentro) / 2;
      if (f(sx * m, sy * m) <= 0) dentro = m;
      else fora = m;
    }
    raios[i] = dentro;
  }
  return raios;
}

const cache = new Map<FormaId, Float32Array>();

export function raiosDaForma(id: FormaId): Float32Array {
  let r = cache.get(id);
  if (!r) {
    r = amostrar(SDFS[id] ?? SDFS.bolinha);
    cache.set(id, r);
  }
  return r;
}

export function rostoDaForma(id: FormaId): Rosto {
  return ROSTOS[id] ?? ROSTOS.bolinha;
}

const SEN = Float32Array.from({ length: PONTOS }, (_, i) => Math.sin((i / PONTOS) * Math.PI * 2));
const COS = Float32Array.from({ length: PONTOS }, (_, i) => -Math.cos((i / PONTOS) * Math.PI * 2));

/**
 * Contorno em texto para o atributo `d` do SVG. Usa curvas de Catmull-Rom
 * convertidas em Bézier: liso em qualquer tamanho com poucos pontos.
 * `folga` afasta o contorno para fora (anel de seleção).
 */
export function contorno(raios: Float32Array, folga = 0): string {
  const n = PONTOS;
  const px = (i: number) => SEN[(i + n) % n] * (raios[(i + n) % n] + folga);
  const py = (i: number) => COS[(i + n) % n] * (raios[(i + n) % n] + folga);
  let d = `M${px(0).toFixed(3)} ${py(0).toFixed(3)}`;
  for (let i = 0; i < n; i++) {
    const x0 = px(i - 1);
    const y0 = py(i - 1);
    const x1 = px(i);
    const y1 = py(i);
    const x2 = px(i + 1);
    const y2 = py(i + 1);
    const x3 = px(i + 2);
    const y3 = py(i + 2);
    d += `C${(x1 + (x2 - x0) / 6).toFixed(3)} ${(y1 + (y2 - y0) / 6).toFixed(3)} ${(x2 - (x3 - x1) / 6).toFixed(3)} ${(y2 - (y3 - y1) / 6).toFixed(3)} ${x2.toFixed(3)} ${y2.toFixed(3)}`;
  }
  return `${d}Z`;
}

export function misturar(a: Float32Array, b: Float32Array, t: number, saida: Float32Array): Float32Array {
  for (let i = 0; i < PONTOS; i++) saida[i] = a[i] + (b[i] - a[i]) * t;
  return saida;
}

export function misturarRosto(a: Rosto, b: Rosto, t: number): Rosto {
  const m = (p: number, q: number) => p + (q - p) * t;
  return {
    x: m(a.x, b.x),
    y: m(a.y, b.y),
    rx: m(a.rx, b.rx),
    ry: m(a.ry, b.ry),
    fundo: m(a.fundo, b.fundo),
    olho: m(a.olho, b.olho),
  };
}
