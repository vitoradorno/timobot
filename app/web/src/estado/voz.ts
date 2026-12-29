import type { Voz } from "@comum/tipos";
import { textoDePrevia } from "./util";

/* Fala e escuta usando só o que o navegador já tem. Nada daqui passa pelo servidor do Timobot. */

interface ResultadoFala {
  isFinal: boolean;
  0: { transcript: string };
}

interface EventoFala {
  resultIndex: number;
  results: ArrayLike<ResultadoFala>;
}

interface Reconhecedor {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: EventoFala) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function construtor(): (new () => Reconhecedor) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => Reconhecedor;
    webkitSpeechRecognition?: new () => Reconhecedor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const navegadorEscuta = () => typeof window !== "undefined" && construtor() !== null;
export const navegadorFala = () => typeof window !== "undefined" && "speechSynthesis" in window;

export function idiomaDaVoz(voz: Voz | undefined): string {
  return !voz || voz.idioma === "auto" ? "pt-BR" : voz.idioma;
}

/** Por que não dá para ouvir aqui, em frase de gente; null quando dá. */
export function motivoSemEscuta(): string | null {
  if (typeof window !== "undefined" && window.isSecureContext === false) {
    return "O microfone só funciona em endereço com https, ou abrindo o Timobot no próprio computador.";
  }
  if (navegadorEscuta()) return null;
  return /firefox/i.test(navigator.userAgent)
    ? "O Firefox ainda não entende fala. Abra o Timobot no Chrome, no Edge ou no Safari."
    : "Este navegador não entende fala. No Chrome, no Edge ou no Safari funciona.";
}

/** iPhone e iPad: ouvir enquanto fala abaixa ou corta o som, então lá se interrompe com um toque. */
export const escutaEnquantoFala = () =>
  !(/iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

const palavrasDe = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Sozinhas, já pedem para o bot parar. */
const MANDA_PARAR = new Set(["para", "pare", "parou", "espera", "espere", "calma", "chega", "pera", "perai"]);

/** Tira do começo do que foi ouvido as palavras que o próprio bot acabou de falar. */
export function semEco(ouvido: string, falado: string): string {
  const doBot = new Set(palavrasDe(falado));
  const originais = ouvido.split(/\s+/).filter(Boolean);
  let inicio = 0;
  while (inicio < originais.length && palavrasDe(originais[inicio]).every((p) => doBot.has(p))) inicio++;
  return originais.slice(inicio).join(" ");
}

/**
 * Com o microfone aberto, o navegador também ouve o próprio bot. Devolve o que a pessoa disse por cima,
 * ou vazio quando foi só o eco.
 */
export function falaPorCima(ouvido: string, falado: string): string {
  const doBot = new Set(palavrasDe(falado));
  const resto = semEco(ouvido, falado);
  const palavras = palavrasDe(resto);
  const novas = palavras.filter((p) => !doBot.has(p)).length;
  const manda = palavras.some((p) => MANDA_PARAR.has(p) && !doBot.has(p));
  // Uma palavra trocada é erro do reconhecimento; duas, com a maioria nova, é alguém falando.
  return manda || (novas >= 2 && novas / palavras.length >= 0.6) ? resto : "";
}

export function explicarErroDeEscuta(codigo: string): string {
  switch (codigo) {
    case "not-allowed":
      return "O microfone está bloqueado. Libere no cadeado ao lado do endereço e tente de novo.";
    case "service-not-allowed":
      return "O navegador não deixou ouvir. No iPhone e no Mac, ligue o Ditado nos ajustes do aparelho e libere o microfone.";
    case "audio-capture":
      return "Não encontrei um microfone. Ligue um e tente de novo.";
    case "network":
    case "language-not-supported":
      return "Este navegador não conseguiu entender a fala. No Chrome ou no Edge funciona.";
    default:
      return "Não consegui ouvir. Tente de novo.";
  }
}

export interface Escuta {
  parar(): void;
  /** esquece o que ouviu até aqui sem desligar o microfone */
  zerar(): void;
}

/**
 * Ouve o microfone. `aoTexto` recebe o que já está certo e o que ainda pode mudar.
 * O navegador desliga sozinho depois de um silêncio; com `continua`, religa.
 */
export function escutar(opcoes: {
  idioma: string;
  continua: boolean;
  aoTexto: (certo: string, provisorio: string) => void;
  aoErro: (texto: string) => void;
  aoFim?: () => void;
}): Escuta | null {
  const Construtor = construtor();
  if (!Construtor) {
    opcoes.aoErro(motivoSemEscuta() ?? "Este navegador não entende fala.");
    return null;
  }
  const rec = new Construtor();
  let ativo = true;
  let certo = "";
  /** resultados anteriores a este já foram esquecidos */
  let desde = 0;
  let total = 0;
  rec.lang = opcoes.idioma;
  rec.continuous = opcoes.continua;
  rec.interimResults = true;

  rec.onresult = (ev) => {
    if (!ativo) return;
    let provisorio = "";
    total = ev.results.length;
    for (let i = Math.max(ev.resultIndex, desde); i < ev.results.length; i++) {
      const r = ev.results[i];
      if (r.isFinal) certo = `${certo} ${r[0].transcript}`.trim();
      else provisorio += r[0].transcript;
    }
    opcoes.aoTexto(certo, provisorio.trim());
  };
  rec.onerror = (ev) => {
    if (!ativo || ev.error === "no-speech" || ev.error === "aborted") return;
    ativo = false;
    opcoes.aoErro(explicarErroDeEscuta(ev.error));
  };
  rec.onend = () => {
    if (ativo && opcoes.continua) {
      certo = "";
      desde = 0;
      total = 0;
      window.setTimeout(() => {
        try {
          if (ativo) rec.start();
        } catch {
          // Já estava ligado.
        }
      }, 120);
      return;
    }
    ativo = false;
    opcoes.aoFim?.();
  };

  try {
    rec.start();
  } catch {
    opcoes.aoErro("Não consegui ligar o microfone. Tente de novo.");
    return null;
  }
  return {
    parar() {
      if (!ativo) return;
      ativo = false;
      rec.stop();
    },
    zerar() {
      desde = total;
      certo = "";
    },
  };
}

/** Cada voz do Timobot é uma voz instalada no aparelho com um tom próprio. */
const TIMBRES: Record<string, { grave: boolean; tom: number }> = {
  brisa: { grave: false, tom: 1 },
  claro: { grave: true, tom: 1 },
  duna: { grave: false, tom: 0.92 },
  eco: { grave: false, tom: 1.12 },
  farol: { grave: true, tom: 0.92 },
  lume: { grave: false, tom: 0.96 },
  "maré": { grave: false, tom: 1.05 },
  norte: { grave: true, tom: 0.86 },
  pulso: { grave: false, tom: 1.2 },
  raio: { grave: true, tom: 1.12 },
  sol: { grave: false, tom: 1.15 },
  verso: { grave: true, tom: 1.05 },
};

const NOMES_GRAVES =
  /\b(antonio|daniel|donato|fabio|felipe|humberto|julio|nicolau|valerio|duarte|guy|david|mark|jorge|pablo|alvaro|male|homem)\b/i;

let vozesProntas: Promise<SpeechSynthesisVoice[]> | null = null;

function vozesDoAparelho(): Promise<SpeechSynthesisVoice[]> {
  if (!navegadorFala()) return Promise.resolve([]);
  vozesProntas ??= new Promise((resolve) => {
    const ja = speechSynthesis.getVoices();
    if (ja.length) return resolve(ja);
    const pronto = () => resolve(speechSynthesis.getVoices());
    speechSynthesis.addEventListener("voiceschanged", pronto, { once: true });
    window.setTimeout(pronto, 1500);
  });
  return vozesProntas;
}

async function escolherVoz(voz: Voz | undefined): Promise<{ voz: SpeechSynthesisVoice | null; tom: number }> {
  const timbre = TIMBRES[(voz?.nome ?? "brisa").toLowerCase()] ?? TIMBRES.brisa;
  const idioma = idiomaDaVoz(voz).toLowerCase();
  const todas = await vozesDoAparelho();
  const doIdioma = todas.filter((v) => v.lang.replace("_", "-").toLowerCase() === idioma);
  const lista = doIdioma.length ? doIdioma : todas.filter((v) => v.lang.toLowerCase().startsWith(idioma.slice(0, 2)));
  // As vozes "Natural" do Edge soam melhor que as antigas do Windows.
  const ordenadas = [...lista].sort((a, b) => Number(/natural|online/i.test(b.name)) - Number(/natural|online/i.test(a.name)));
  const doTimbre = ordenadas.filter((v) => NOMES_GRAVES.test(v.name) === timbre.grave);
  return { voz: doTimbre[0] ?? ordenadas[0] ?? null, tom: timbre.tom };
}

/** O Chrome corta falas longas, então o texto vai em frases. */
function emFrases(texto: string): string[] {
  const frases = texto.match(/[^.!?…]+[.!?…]*\s*/g) ?? [texto];
  const partes: string[] = [];
  for (const f of frases) {
    const ultima = partes[partes.length - 1];
    if (ultima !== undefined && ultima.length + f.length < 160) partes[partes.length - 1] = ultima + f;
    else partes.push(f);
  }
  return partes.map((p) => p.trim()).filter(Boolean);
}

let vezDaFala = 0;

/** O iPhone só deixa o app falar depois de uma fala pedida dentro de um toque: chame no clique que abre a voz. */
export function destravarFala() {
  if (!navegadorFala()) return;
  const muda = new SpeechSynthesisUtterance(" ");
  muda.volume = 0;
  speechSynthesis.speak(muda);
}

export function calar() {
  vezDaFala++;
  if (navegadorFala()) speechSynthesis.cancel();
}

/** Lê o texto em voz alta. Falar de novo ou chamar `calar` interrompe a fala anterior. */
export async function falar(
  texto: string,
  voz: Voz | undefined,
  avisos: { aoComecar?: () => void; aoTerminar?: () => void; aoFrase?: (frase: string) => void } = {},
): Promise<void> {
  const limpo = textoDePrevia(texto).replace(/https?:\/\/\S+/g, "link");
  calar();
  const vez = vezDaFala;
  if (!navegadorFala() || !limpo) {
    avisos.aoTerminar?.();
    return;
  }
  const escolha = await escolherVoz(voz);
  if (vez !== vezDaFala) return;

  let terminou = false;
  const terminar = () => {
    if (terminou || vez !== vezDaFala) return;
    terminou = true;
    avisos.aoTerminar?.();
  };
  const frases = emFrases(limpo);
  frases.forEach((frase, i) => {
    const fala = new SpeechSynthesisUtterance(frase);
    fala.lang = idiomaDaVoz(voz);
    if (escolha.voz) fala.voice = escolha.voz;
    fala.pitch = escolha.tom;
    fala.rate = voz?.velocidade ?? 1;
    fala.onstart = () => {
      if (vez !== vezDaFala) return;
      if (i === 0) avisos.aoComecar?.();
      avisos.aoFrase?.(frase);
    };
    if (i === frases.length - 1) {
      fala.onend = terminar;
      fala.onerror = terminar;
    }
    speechSynthesis.speak(fala);
  });
}

/** Volume do microfone, de 0 a 1, para o personagem reagir a quem fala. */
export async function medirMicrofone(aoVolume: (volume: number) => void): Promise<() => void> {
  const fluxo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const contexto = new AudioContext();
  const analise = contexto.createAnalyser();
  analise.fftSize = 512;
  contexto.createMediaStreamSource(fluxo).connect(analise);
  const amostra = new Uint8Array(analise.fftSize);
  let quadro = 0;
  const medir = () => {
    analise.getByteTimeDomainData(amostra);
    let soma = 0;
    for (const x of amostra) soma += ((x - 128) / 128) ** 2;
    aoVolume(Math.min(1, Math.sqrt(soma / amostra.length) * 5));
    quadro = requestAnimationFrame(medir);
  };
  medir();
  return () => {
    cancelAnimationFrame(quadro);
    for (const faixa of fluxo.getTracks()) faixa.stop();
    void contexto.close();
  };
}
