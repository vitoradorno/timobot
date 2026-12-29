/**
 * O "boneco": corpo de uma cor só e dois olhos que deslizam numa esfera.
 *
 * Tudo é física de mola. Cada humor é uma coreografia que só diz para onde o
 * boneco quer ir em cada instante; a mola cuida de chegar lá com vida.
 */
import {
  contorno,
  misturar,
  misturarRosto,
  PONTOS,
  raiosDaForma,
  rostoDaForma,
  type FormaId,
  type Rosto,
} from "./formas";

export type Humor =
  /** parado, olhando para cima à direita. Não gasta processador. */
  | "descanso"
  /** acordado: respira, pisca, olha para os lados */
  | "atento"
  /** três pontinhos: ligando ou preparando */
  | "preparando"
  /** trabalhando: varre com os olhos, encolhe pensando, gira */
  | "trabalhando"
  /** terminou bem: olhos sorrindo e pulinhos */
  | "feliz"
  /** esperando uma resposta ou aprovação sua */
  | "esperando"
  /** algo deu errado */
  | "triste"
  /** conversa por voz: falando */
  | "falando"
  /** conversa por voz: ouvindo */
  | "ouvindo"
  /** olhos fechados, respirando fundo: sem IA ligada, computador desligado */
  | "dormindo";

interface Pose {
  /** olhar: x para a direita, y para baixo, em radianos */
  vira: number;
  inclina: number;
  /** giro no plano da tela */
  tomba: number;
  escala: number;
  largo: number;
  alto: number;
  sobe: number;
  /** olho: meia altura do traço, meia espessura, esticada, distância e arco do sorriso */
  olhoL: number;
  olhoR: number;
  olhoX: number;
  olhoY: number;
  olhoVao: number;
  arco: number;
  /** 1 = três pontinhos, 0 = corpo */
  pontos: number;
}

const BASE: Pose = {
  vira: 0,
  inclina: 0,
  tomba: 0,
  escala: 1,
  largo: 1,
  alto: 1,
  sobe: 0,
  olhoL: 0.165,
  olhoR: 0.142,
  olhoX: 1,
  olhoY: 1,
  olhoVao: 0.345,
  arco: 0,
  pontos: 0,
};

const OLHO_GRANDE: Partial<Pose> = { olhoL: 0.23, olhoR: 0.185, olhoVao: 0.34 };
const OLHO_PONTO: Partial<Pose> = { olhoL: 0, olhoR: 0.2, olhoVao: 0.35 };
const OLHO_VARREDURA: Partial<Pose> = { olhoL: 0, olhoR: 0.225, olhoX: 1.3, olhoY: 0.98, olhoVao: 0.36 };
const OLHO_SORRISO: Partial<Pose> = { olhoL: 0.05, olhoR: 0.125, olhoVao: 0.37, arco: 1 };

/** olho fechado de quem dorme: o arco do sorriso virado para baixo */
const OLHO_FECHADO: Partial<Pose> = { olhoL: 0, olhoR: 0.062, olhoVao: 0.37, arco: -1 };
/** olho apertado de quem não quer ver: um risco deitado */
const OLHO_TAMPADO: Partial<Pose> = { olhoL: 0, olhoR: 0.16, olhoX: 1.35, olhoY: 0.24, olhoVao: 0.38, arco: 0 };

const DESCANSO: Partial<Pose> = { vira: 0.5, inclina: -0.42, tomba: -0.3, olhoL: 0.165, olhoR: 0.142 };

type Chaves = Array<[tempo: number, alvo: Partial<Pose>]>;

/** Uma volta completa de trabalho, como coreografia de 14 s. */
const TRABALHO: Chaves = [
  [0, { ...OLHO_VARREDURA, vira: -0.42 }],
  [0.6, { ...OLHO_VARREDURA, vira: -0.4, inclina: 0.42, tomba: -0.16 }],
  [1.4, { ...OLHO_VARREDURA, vira: -0.34, inclina: -0.06 }],
  [1.9, { ...OLHO_VARREDURA, vira: -0.36, inclina: -0.36, tomba: 0.1 }],
  [2.6, { ...OLHO_VARREDURA, vira: 0.34, inclina: -0.52, tomba: -0.24 }],
  [3.1, { ...OLHO_VARREDURA, vira: -0.44, inclina: 0.04 }],
  [3.6, { ...OLHO_VARREDURA, vira: -0.06, inclina: 0.06 }],
  [4.2, { ...OLHO_VARREDURA, vira: 0.42, inclina: 0.06 }],
  [4.9, { ...OLHO_VARREDURA, vira: -0.4, inclina: 0.03 }],
  [5.4, { ...OLHO_PONTO }],
  [6.1, { ...OLHO_PONTO, escala: 0.72, vira: -0.4, inclina: -0.12, tomba: 0.32, olhoR: 0.19 }],
  [7.2, { ...OLHO_PONTO, escala: 0.8 }],
  [7.6, { ...OLHO_PONTO, escala: 0.87, vira: 0.36, inclina: -0.12, tomba: -0.22 }],
  [8.2, { ...OLHO_GRANDE, escala: 1.03, vira: 0.42, inclina: -0.14, tomba: -0.38 }],
  [9.3, { vira: Math.PI * 2 }],
  [10.2, { vira: Math.PI * 2 }],
  [11.2, { ...OLHO_GRANDE, vira: Math.PI * 2 - 0.3, inclina: -0.1, tomba: 0.2 }],
  [12.2, { ...OLHO_GRANDE, vira: Math.PI * 2 + 0.2, inclina: -0.2, tomba: -0.18 }],
  [13.2, { ...OLHO_VARREDURA, vira: Math.PI * 2 }],
];
const TRABALHO_VOLTA = 14;

const ACORDAR: Chaves = [
  [0, { ...OLHO_GRANDE, pontos: 1 }],
  [0.62, { ...OLHO_GRANDE, vira: -0.5 }],
  [0.9, { ...OLHO_GRANDE }],
  [1.9, { ...OLHO_GRANDE, vira: -0.3, inclina: -0.14, tomba: 0.24 }],
  [2.9, { ...OLHO_GRANDE, vira: 0.3, inclina: -0.14, tomba: -0.2 }],
  [3.8, { ...OLHO_GRANDE, inclina: -0.36, sobe: -0.06 }],
  [4.2, { ...OLHO_GRANDE, inclina: 0.24, sobe: 0.12, alto: 0.95, largo: 1.03 }],
  [4.55, { ...OLHO_GRANDE, inclina: -Math.PI * 2, sobe: -0.05 }],
  [5.4, { inclina: -Math.PI * 2 }],
];
const ACORDAR_FIM = 6;

const FELIZ: Chaves = [
  [0, { ...OLHO_SORRISO }],
  [0.18, { ...OLHO_SORRISO, largo: 1.12, alto: 0.88, sobe: 0.09 }],
  [0.36, { ...OLHO_SORRISO, largo: 0.95, alto: 1.07, sobe: -0.07 }],
  [0.6, { ...OLHO_SORRISO }],
  [2.4, { ...OLHO_SORRISO, largo: 1.12, alto: 0.88, sobe: 0.1 }],
  [2.58, { ...OLHO_SORRISO, inclina: -0.26, sobe: -0.16, alto: 1.06, largo: 0.96, tomba: 0.12 }],
  [2.86, { ...OLHO_SORRISO, inclina: -0.2, tomba: 0.26, vira: -0.12, largo: 1.08, alto: 0.93, sobe: 0.05 }],
  [3.1, { ...OLHO_SORRISO, inclina: -0.3, tomba: -0.22, vira: 0.2, sobe: -0.14, alto: 1.05 }],
  [3.45, { ...OLHO_SORRISO, inclina: -0.14, tomba: -0.26, vira: 0.16, sobe: 0.02 }],
  [3.9, { ...OLHO_SORRISO }],
];

const TRISTE: Chaves = [
  [0, { olhoL: 0.08, olhoR: 0.14, inclina: 0.34, sobe: 0.05, alto: 0.96, largo: 1.02 }],
  [1.4, { olhoL: 0.08, olhoR: 0.14, inclina: 0.38, vira: -0.24, tomba: 0.08, sobe: 0.05, alto: 0.96, largo: 1.02 }],
  [3.2, { olhoL: 0.08, olhoR: 0.14, inclina: 0.38, vira: 0.24, tomba: -0.08, sobe: 0.05, alto: 0.96, largo: 1.02 }],
];

const ESPERANDO: Chaves = [
  [0, { ...OLHO_GRANDE }],
  [0.9, { ...OLHO_GRANDE, tomba: 0.2, vira: -0.1 }],
  [2.3, { ...OLHO_GRANDE, tomba: -0.2, vira: 0.1 }],
  [3.6, { ...OLHO_GRANDE, sobe: -0.06, inclina: -0.12 }],
  [3.8, { ...OLHO_GRANDE, largo: 1.05, alto: 0.95, sobe: 0.04 }],
  [4, { ...OLHO_GRANDE }],
];

/** "Não": uma vez só, e volta ao que estava fazendo. */
const NEGAR: Chaves = [
  [0, { vira: -0.62 }],
  [0.13, { vira: 0.6 }],
  [0.27, { vira: -0.52 }],
  [0.41, { vira: 0.38 }],
  [0.54, { vira: 0 }],
];
const NEGAR_FIM = 0.7;

function naLinha(chaves: Chaves, t: number): Partial<Pose> {
  let atual = chaves[0][1];
  for (const [quando, alvo] of chaves) {
    if (t < quando) break;
    atual = alvo;
  }
  return atual;
}

/** 0 com o ar fora, 1 com o ar dentro, numa volta de 4 s. */
function respiracao(t: number): number {
  const fase = t < 1.6 ? t / 1.6 : 1 - (t - 1.6) / 2.4;
  return (1 - Math.cos(Math.PI * fase)) / 2;
}

const NOMES = Object.keys(BASE) as Array<keyof Pose>;

/** rigidez e amortecimento por parâmetro: olho é rápido, corpo tem gingado */
const MOLA: Record<keyof Pose, [number, number]> = {
  vira: [190, 24],
  inclina: [190, 24],
  tomba: [170, 21],
  escala: [210, 21],
  largo: [420, 20],
  alto: [420, 20],
  sobe: [300, 20],
  olhoL: [380, 34],
  olhoR: [380, 34],
  olhoX: [380, 34],
  olhoY: [380, 34],
  olhoVao: [300, 30],
  arco: [420, 38],
  pontos: [150, 23],
};

/** fora do trabalho o olhar passeia com calma */
const MOLA_CALMA: [number, number] = [70, 15];

const VOLTA = Math.PI * 2;
const TAU_ATENTO = 4;

export interface Desenho {
  corpo: string | null;
  transformacao: string;
  corpoTransformacao: string;
  olhos: string;
  pontos: Array<{ x: number; y: number; r: number; o: number }> | null;
  corpoOpacidade: number;
}

export class Boneco {
  humor: Humor;
  private pos: Pose = { ...BASE };
  private vel: Pose = Object.fromEntries(NOMES.map((n) => [n, 0])) as unknown as Pose;
  private relogio = 0;
  private fase: number;
  private proximaPiscada: number;
  private piscando = -1;
  private dupla = false;
  private acordando = -1;
  private nascendo = -1;
  private olharPara: { x: number; y: number } | null = null;
  private volume = 0;
  private tampado = false;
  private negando = -1;

  private raiosDe: Float32Array;
  private raiosPara: Float32Array;
  private raios = new Float32Array(PONTOS);
  private rostoDe: Rosto;
  private rostoPara: Rosto;
  private rosto: Rosto;
  private mistura = 1;
  private corpoSujo = true;

  /** desenhado grande: traço com mais pontos */
  fino = false;

  constructor(forma: FormaId, humor: Humor, semente = Math.random()) {
    this.humor = humor;
    this.raiosDe = raiosDaForma(forma);
    this.raiosPara = this.raiosDe;
    this.raios.set(this.raiosDe);
    this.rostoDe = rostoDaForma(forma);
    this.rostoPara = this.rostoDe;
    this.rosto = this.rostoDe;
    this.fase = semente * TAU_ATENTO;
    this.proximaPiscada = 0.6 + semente * 2;
    if (humor === "descanso") Object.assign(this.pos, DESCANSO);
    if (humor === "preparando") this.pos.pontos = 1;
  }

  mudarForma(forma: FormaId) {
    const destino = raiosDaForma(forma);
    if (destino === this.raiosPara) return;
    this.raiosDe = Float32Array.from(this.raios);
    this.rostoDe = this.rosto;
    this.raiosPara = destino;
    this.rostoPara = rostoDaForma(forma);
    this.mistura = 0;
  }

  mudarHumor(humor: Humor) {
    if (humor === this.humor) return;
    const antes = this.humor;
    this.humor = humor;
    this.relogio = 0;
    this.normalizarVoltas();
    if (antes === "preparando" && humor !== "descanso") this.acordando = 0;
    else this.acordando = -1;
    if (antes === "descanso") this.proximaPiscada = 0.5;
  }

  /** Aparece crescendo de um pontinho. */
  nascer() {
    this.nascendo = 0;
    this.pos.escala = 0.06;
    this.pos.olhoY = 0;
    this.pos.olhoX = 0;
  }

  /** Olha para um ponto (−1 a 1 em cada eixo) ou volta ao normal com null. */
  olhar(alvo: { x: number; y: number } | null) {
    this.olharPara = alvo;
  }

  /** Fecha os olhos por educação: a pessoa está digitando uma senha. */
  tampar(sim: boolean) {
    this.tampado = sim;
  }

  /** Balança a cabeça uma vez. */
  negar() {
    this.negando = 0;
  }

  /** Volume da voz, de 0 a 1, para o modo falando ou ouvindo. */
  som(volume: number) {
    this.volume = volume;
  }

  get parado(): boolean {
    if (this.humor !== "descanso" || this.olharPara || this.mistura < 1 || this.nascendo >= 0) return false;
    if (this.tampado || this.negando >= 0) return false;
    for (const n of NOMES) {
      const alvo = (DESCANSO[n] ?? BASE[n]) as number;
      if (Math.abs(this.pos[n] - alvo) > 0.002 || Math.abs(this.vel[n]) > 0.004) return false;
    }
    return true;
  }

  private normalizarVoltas() {
    for (const eixo of ["vira", "inclina"] as const) {
      const voltas = Math.round(this.pos[eixo] / VOLTA);
      this.pos[eixo] -= voltas * VOLTA;
    }
  }

  private alvo(): { pose: Pose; calma: boolean } {
    const t = this.relogio;
    let parcial: Partial<Pose>;
    let calma = false;

    if (this.acordando >= 0) {
      parcial = naLinha(ACORDAR, this.acordando);
    } else {
      switch (this.humor) {
        case "descanso":
          parcial = DESCANSO;
          break;
        case "preparando":
          parcial = { pontos: 1 };
          break;
        case "trabalhando":
          parcial = naLinha(TRABALHO, t % TRABALHO_VOLTA);
          break;
        case "feliz":
          parcial = naLinha(FELIZ, t % 5.6);
          break;
        case "triste":
          parcial = naLinha(TRISTE, t % 5);
          calma = true;
          break;
        case "esperando":
          parcial = naLinha(ESPERANDO, t % 5);
          break;
        case "falando": {
          const v = this.volume;
          parcial = {
            ...OLHO_GRANDE,
            alto: 1 + v * 0.1,
            largo: 1 - v * 0.04,
            sobe: -v * 0.06,
            tomba: Math.sin(t * 1.7) * 0.09,
            vira: Math.sin(t * 0.9) * 0.16,
          };
          break;
        }
        case "ouvindo":
          parcial = {
            ...OLHO_GRANDE,
            olhoR: 0.185 + this.volume * 0.05,
            tomba: 0.16,
            inclina: -0.06,
            escala: 1 + this.volume * 0.05,
          };
          break;
        case "dormindo":
          // fundo e devagar: enche em 1,6 s, solta em 2,4 s
          parcial = {
            ...OLHO_FECHADO,
            inclina: 0.2,
            tomba: 0.1,
            escala: 0.985 + 0.028 * respiracao(t % 4),
            sobe: 0.03 - 0.03 * respiracao(t % 4),
          };
          calma = true;
          break;
        default: {
          // atento: respira e dá uma olhada para cada lado, em ciclos de 4 s
          const c = (t + this.fase) % TAU_ATENTO;
          const respira = 1 + 0.028 * (1 - Math.cos((c / TAU_ATENTO) * VOLTA));
          let vira = 0;
          if (c > 1.9 && c < 2.75) vira = -0.17;
          else if (c >= 2.9 && c < 3.7) vira = 0.16;
          parcial = { vira, escala: respira };
          calma = true;
        }
      }
    }

    const pose = { ...BASE, ...parcial };
    if (this.olharPara && this.humor !== "preparando" && this.humor !== "dormindo") {
      pose.vira = this.olharPara.x * 0.52;
      pose.inclina = this.olharPara.y * 0.42;
      pose.tomba = -this.olharPara.x * this.olharPara.y * -0.16;
      calma = false;
    }
    if (this.tampado && this.humor !== "dormindo") Object.assign(pose, OLHO_TAMPADO);
    if (this.negando >= 0) {
      Object.assign(pose, naLinha(NEGAR, this.negando));
      calma = false;
    }
    return { pose, calma };
  }

  passo(dt: number) {
    const d = Math.min(dt, 0.05);
    this.relogio += d;

    if (this.acordando >= 0) {
      this.acordando += d;
      if (this.acordando > ACORDAR_FIM) {
        this.acordando = -1;
        this.relogio = 0;
        this.normalizarVoltas();
      }
    }
    if (this.nascendo >= 0) {
      this.nascendo += d;
      if (this.nascendo > 0.9) this.nascendo = -1;
    }
    if (this.negando >= 0) {
      this.negando += d;
      if (this.negando > NEGAR_FIM) this.negando = -1;
    }
    if (this.humor === "trabalhando" && this.relogio >= TRABALHO_VOLTA) {
      this.relogio -= TRABALHO_VOLTA;
      this.normalizarVoltas();
    }

    if (this.mistura < 1) {
      this.mistura = Math.min(1, this.mistura + d / 0.24);
      const s = 1 - Math.pow(1 - this.mistura, 3);
      misturar(this.raiosDe, this.raiosPara, s, this.raios);
      this.rosto = misturarRosto(this.rostoDe, this.rostoPara, s);
      this.corpoSujo = true;
    }

    const { pose, calma } = this.alvo();
    // dois meio-passos deixam a mola estável mesmo a 20 quadros por segundo
    const meio = d / 2;
    for (let k = 0; k < 2; k++) {
      for (const n of NOMES) {
        let [rigidez, freio] = MOLA[n];
        if (calma && (n === "vira" || n === "inclina" || n === "tomba" || n === "escala")) [rigidez, freio] = MOLA_CALMA;
        const forca = (pose[n] - this.pos[n]) * rigidez - this.vel[n] * freio;
        this.vel[n] += forca * meio;
        this.pos[n] += this.vel[n] * meio;
      }
    }

    // piscada: a cada 2 s mais ou menos, de vez em quando dupla
    const deOlhoAberto = !this.tampado && !["descanso", "preparando", "feliz", "dormindo"].includes(this.humor);
    if (deOlhoAberto) {
      if (this.piscando >= 0) {
        this.piscando += d;
        if (this.piscando > 0.17) {
          this.piscando = -1;
          this.proximaPiscada = this.dupla ? 0.12 : 1.7 + Math.random() * 1.1;
          this.dupla = !this.dupla && Math.random() < 0.18;
        }
      } else {
        this.proximaPiscada -= d;
        if (this.proximaPiscada <= 0) this.piscando = 0;
      }
    } else {
      this.piscando = -1;
    }
  }

  private fechado(): number {
    if (this.piscando < 0) return 1;
    const t = this.piscando / 0.17;
    const curva = t < 0.4 ? 1 - t / 0.4 : (t - 0.4) / 0.6;
    return 0.1 + 0.9 * Math.min(1, Math.max(0, curva));
  }

  desenhar(): Desenho {
    const p = this.pos;
    const r = this.rosto;
    const estreita = Math.sqrt(Math.cos(p.vira) ** 2 + (r.fundo * Math.sin(p.vira)) ** 2);
    const achata = Math.sqrt(Math.cos(p.inclina) ** 2 + (r.fundo * Math.sin(p.inclina)) ** 2);
    const tomba = (p.tomba * 180) / Math.PI;

    const corpo = this.corpoSujo ? contorno(this.raios) : null;
    this.corpoSujo = false;

    // três pontinhos: o do meio cresce e vira o corpo
    const k = Math.min(1, Math.max(0, p.pontos));
    let pontos: Desenho["pontos"] = null;
    let escala = p.escala;
    let corpoOpacidade = 1;
    if (k > 0.02) {
      const onda = (i: number) => {
        const f = (this.relogio * 1.35 - i * 0.18) % 1;
        return Math.max(0, Math.sin(f * Math.PI * 2)) ** 2;
      };
      pontos = [-1, 1].map((lado) => {
        const o = onda(lado + 1);
        return { x: lado * 0.8 * k, y: -0.1 * o, r: (0.25 + 0.1 * o) * k, o: (0.45 + 0.55 * o) * k };
      });
      const meio = onda(1);
      escala = p.escala * (1 - k) + (0.28 + 0.12 * meio) * k;
      corpoOpacidade = 1 - 0.45 * k * (1 - meio);
    }

    const olhosVisiveis = 1 - Math.min(1, k * 1.6);
    const olhos = olhosVisiveis > 0.02 ? this.contornoDosOlhos(olhosVisiveis, estreita, achata) : "";

    return {
      corpo,
      transformacao: `translate(0 ${p.sobe.toFixed(3)}) rotate(${tomba.toFixed(2)}) scale(${(escala * p.largo).toFixed(4)} ${(escala * p.alto).toFixed(4)})`,
      corpoTransformacao: `scale(${estreita.toFixed(4)} ${achata.toFixed(4)})`,
      olhos,
      pontos,
      corpoOpacidade,
    };
  }

  private contornoDosOlhos(visivel: number, estreita: number, achata: number): string {
    const p = this.pos;
    const rosto = this.rosto;
    const cv = Math.cos(p.vira);
    const sv = Math.sin(p.vira);
    const ci = Math.cos(p.inclina);
    const si = Math.sin(p.inclina);
    const pisca = this.fechado() * visivel;
    let d = "";

    for (const lado of [-1, 1]) {
      const pontos = tracoDoOlho(lado, p.olhoL * rosto.olho, Math.max(0.02, p.olhoR * rosto.olho), p.arco, this.fino);
      const na3d: Array<[number, number, number]> = [];
      for (const [u, v] of pontos) {
        const lon = lado * p.olhoVao * (0.9 + 0.1 * rosto.olho) + u * p.olhoX * visivel;
        const lat = v * p.olhoY * pisca;
        const cl = Math.cos(lat);
        const x = Math.sin(lon) * cl;
        const y = Math.sin(lat);
        const z = Math.cos(lon) * cl;
        const x1 = x * cv + z * sv;
        const z1 = -x * sv + z * cv;
        const y1 = y * ci + z1 * si;
        const z2 = -y * si + z1 * ci;
        na3d.push([x1, y1, z2]);
      }
      const visiveis = cortarAtras(na3d);
      if (visiveis.length < 3) continue;
      d += "M";
      for (let i = 0; i < visiveis.length; i++) {
        const [x, y] = visiveis[i];
        const px = (rosto.x * cv + x * rosto.rx) * estreita ** 0.5;
        const py = (rosto.y * ci + y * rosto.ry) * achata ** 0.5;
        d += `${i ? "L" : ""}${px.toFixed(3)} ${py.toFixed(3)}`;
      }
      d += "Z";
    }
    return d;
  }
}

/** Pontos do traço do olho. Personagem grande precisa de mais, senão o arco do sorriso mostra quinas. */
const ESPINHA = 9;
const TAMPA = 9;
const ESPINHA_FINA = 23;
const TAMPA_FINA = 18;

/**
 * Contorno de um olho: um traço de ponta redonda ao longo de uma espinha.
 * A espinha vai de reta em pé (olho normal) a arco (olho sorrindo).
 */
function tracoDoOlho(lado: number, meiaAltura: number, meiaEspessura: number, arco: number, fino: boolean): Array<[number, number]> {
  const espinha = fino ? ESPINHA_FINA : ESPINHA;
  const redondo = fino ? TAMPA_FINA : TAMPA;
  const ex: number[] = [];
  const ey: number[] = [];
  const raio = 0.17;
  const abre = 1.5;
  for (let i = 0; i < espinha; i++) {
    const s = (i / (espinha - 1)) * 2 - 1;
    const a = s * abre;
    ex.push(arco * raio * Math.sin(a) * lado);
    ey.push((1 - arco) * s * meiaAltura + arco * (raio * (1 - Math.cos(a)) * 1.15 - raio * 0.55));
  }
  const nx: number[] = [];
  const ny: number[] = [];
  for (let i = 0; i < espinha; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(espinha - 1, i + 1);
    let tx = ex[b] - ex[a];
    let ty = ey[b] - ey[a];
    const m = Math.hypot(tx, ty);
    if (m < 1e-4) {
      tx = 0;
      ty = 1;
    } else {
      tx /= m;
      ty /= m;
    }
    nx.push(-ty);
    ny.push(tx);
  }
  const saida: Array<[number, number]> = [];
  const e = meiaEspessura;
  for (let i = 0; i < espinha; i++) saida.push([ex[i] + nx[i] * e, ey[i] + ny[i] * e]);
  const f = espinha - 1;
  tampa(saida, ex[f], ey[f], nx[f], ny[f], e, -1, redondo);
  for (let i = f; i >= 0; i--) saida.push([ex[i] - nx[i] * e, ey[i] - ny[i] * e]);
  tampa(saida, ex[0], ey[0], -nx[0], -ny[0], e, -1, redondo);
  return saida;
}

function tampa(
  saida: Array<[number, number]>,
  cx: number,
  cy: number,
  nx: number,
  ny: number,
  e: number,
  sentido: number,
  pontos: number,
) {
  for (let k = 1; k < pontos; k++) {
    const a = (k / pontos) * Math.PI * sentido;
    const c = Math.cos(a);
    const s = Math.sin(a);
    saida.push([cx + (nx * c - ny * s) * e, cy + (nx * s + ny * c) * e]);
  }
}

/** Corta a parte do olho que passou para trás da cabeça. */
function cortarAtras(poli: Array<[number, number, number]>): Array<[number, number]> {
  const saida: Array<[number, number]> = [];
  const limite = 0.03;
  for (let i = 0; i < poli.length; i++) {
    const a = poli[i];
    const b = poli[(i + 1) % poli.length];
    const da = a[2] - limite;
    const db = b[2] - limite;
    if (da >= 0) saida.push([a[0], a[1]]);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      saida.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return saida;
}
