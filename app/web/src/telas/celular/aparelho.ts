/*
 * A conversa com o aplicativo Android. Só existe dentro dele: o app entrega `window.TimobotAndroid`
 * apenas às páginas do servidor que a pessoa escolheu. No navegador, nada daqui faz efeito.
 */
export type Recado = Record<string, unknown> & { tipo: string };
interface Ponte { postMessage(texto: string): void; onmessage: ((e: { data: string }) => void) | null }

const ponte = typeof window === "undefined" ? undefined : (window as unknown as { TimobotAndroid?: Ponte }).TimobotAndroid;
const ouvintes = new Set<(r: Recado) => void>();

export const mandar = (recado: Recado) => ponte?.postMessage(JSON.stringify(recado));

export function ouvirAparelho(fn: (r: Recado) => void) {
  ouvintes.add(fn);
  return () => { ouvintes.delete(fn); };
}

if (ponte) {
  ponte.onmessage = (e) => {
    try {
      const recado = JSON.parse(e.data) as Recado;
      for (const fn of [...ouvintes]) fn(recado);
    } catch { /* recado que não é nosso */ }
  };
  baixarPeloApp();
  falarPeloAparelho();
}

/** A WebView não sabe baixar o que a página montou na memória: o conteúdo vai para o app gravar. */
function baixarPeloApp() {
  const memoria = new Map<string, Blob>();
  const criar = URL.createObjectURL.bind(URL);
  const soltar = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (objeto) => {
    const url = criar(objeto);
    if (objeto instanceof Blob) memoria.set(url, objeto);
    return url;
  };
  URL.revokeObjectURL = (url) => { memoria.delete(url); soltar(url); };

  const baixar = (a: HTMLAnchorElement) => {
    if (!a.hasAttribute("download")) return false;
    const { download: nome, href: url } = a;
    const conteudo = memoria.get(url);
    if (conteudo) {
      const leitor = new FileReader();
      leitor.onload = () => mandar({ tipo: "baixar", nome, mime: conteudo.type, dados: String(leitor.result).split(",")[1] ?? "" });
      leitor.readAsDataURL(conteudo);
      return true;
    }
    if (!/^https?:/.test(url)) return false;
    mandar({ tipo: "baixar", nome, url });
    return true;
  };

  document.addEventListener("click", (e) => {
    const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[download]") : null;
    if (link && baixar(link)) e.preventDefault();
  }, true);
  // Link criado e clicado sem entrar na página não passa pelo ouvinte acima.
  const clicar = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (this.isConnected || !baixar(this)) clicar.call(this);
  };
}

/** A WebView não tem reconhecimento nem voz: o que a conversa por voz usa passa a vir do Android. */
function falarPeloAparelho() {
  let numero = 0;

  interface Ouvido { isFinal: boolean; 0: { transcript: string } }
  class Reconhecimento {
    lang = "pt-BR";
    continuous = false;
    interimResults = false;
    onresult: ((e: { resultIndex: number; results: Ouvido[] }) => void) | null = null;
    onerror: ((e: { error: string }) => void) | null = null;
    onend: (() => void) | null = null;
    private id = "";
    private certos: Ouvido[] = [];
    private largar: (() => void) | null = null;

    start() {
      this.largar?.();
      this.id = `escuta-${++numero}`;
      this.certos = [];
      this.largar = ouvirAparelho((r) => this.receber(r));
      this.escutar();
    }

    stop() {
      mandar({ tipo: "parar" });
      this.acabar();
    }

    abort() { this.stop(); }

    private escutar() { mandar({ tipo: "ouvir", id: this.id, idioma: this.lang }); }

    private receber(r: Recado) {
      if (r.id !== this.id) return;
      if (r.tipo === "ouvido") {
        const ouvido: Ouvido = { isFinal: r.certo === true, 0: { transcript: String(r.texto) } };
        const resultIndex = this.certos.length;
        const results = [...this.certos, ouvido];
        if (ouvido.isFinal) this.certos = results;
        this.onresult?.({ resultIndex, results });
      }
      if (r.tipo !== "escutaFim") return;
      const erro = String(r.erro ?? "");
      // O Android para a cada frase; na escuta contínua ela recomeça sem a página perceber.
      if (!erro && this.continuous) {
        const id = this.id;
        setTimeout(() => { if (this.largar && this.id === id) this.escutar(); }, 200);
        return;
      }
      if (erro) this.onerror?.({ error: erro });
      this.acabar();
    }

    private acabar() {
      if (!this.largar) return;
      this.largar();
      this.largar = null;
      queueMicrotask(() => this.onend?.());
    }
  }

  class Fala {
    lang = "pt-BR";
    rate = 1;
    pitch = 1;
    volume = 1;
    voice: unknown = null;
    onstart: (() => void) | null = null;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(public text = "") {}
  }

  const falas = new Map<string, Fala>();
  ouvirAparelho((r) => {
    const fala = falas.get(String(r.id));
    if (!fala) return;
    if (r.tipo === "falando") fala.onstart?.();
    if (r.tipo === "falou") {
      falas.delete(String(r.id));
      fala.onend?.();
    }
  });
  const sintese = {
    getVoices: () => [{ name: "Android", lang: "pt-BR" }],
    addEventListener() {},
    removeEventListener() {},
    speak(fala: Fala) {
      if (!fala.text.trim()) return void fala.onend?.();
      const id = `fala-${++numero}`;
      falas.set(id, fala);
      mandar({ tipo: "falar", id, texto: fala.text, idioma: fala.lang, velocidade: fala.rate, tom: fala.pitch });
    },
    cancel() {
      falas.clear();
      mandar({ tipo: "calar" });
    },
  };

  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: sintese });
  Object.assign(window, { SpeechSynthesisUtterance: Fala, SpeechRecognition: Reconhecimento, webkitSpeechRecognition: Reconhecimento });
  // Duas capturas ao mesmo tempo calam o reconhecimento: o medidor de volume fica desligado.
  if (navigator.mediaDevices) {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Quem ouve é o aparelho.", "NotSupportedError"));
  }
}
