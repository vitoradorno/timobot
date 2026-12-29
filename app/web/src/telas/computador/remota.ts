import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type RFB from "@novnc/novnc";
import { apiComputador, type EstadoDaTela } from "./api";
import { guardarQuadro, temImagem } from "./quadros";
import { keysymDe } from "./teclas";
import type { Digitado } from "./Teclado";

const ESPERAS_MS = [700, 1500, 3000, 5000, 8000];
/** Sem quadro nenhum depois disso, algo está errado do outro lado. */
const PACIENCIA_MS = 15_000;
/** Quando o servidor diz por que a tela não abriu, insistir muito só atrasa a notícia. */
const TENTATIVAS_COM_MOTIVO = 1;

interface Opcoes {
  ligada: boolean;
  emControle: boolean;
  /** 1 para 1, arrastando para ver o resto; no celular a tela inteira fica pequena demais para acertar um botão */
  ampliada: boolean;
}

const abertas = new Map<string, RFB>();

/** Aperta Ctrl+V do outro lado. No terminal da área de trabalho, colar é com Shift junto. */
export function colarDigitando(botId: string, comShift: boolean) {
  const tela = abertas.get(botId);
  if (!tela) return;
  const teclas: Array<[number, string]> = [
    [keysymDe("Control"), "ControlLeft"],
    ...(comShift ? [[keysymDe("Shift"), "ShiftLeft"] as [number, string]] : []),
    [keysymDe(comShift ? "V" : "v"), "KeyV"],
  ];
  for (const [codigo, tecla] of teclas) tela.sendKey(codigo, tecla, true);
  for (const [codigo, tecla] of teclas.reverse()) tela.sendKey(codigo, tecla, false);
}

/** Tela do computador completo: noVNC dentro de `alvo`, que volta sozinha quando a conexão cai. */
export function useTelaRemota(botId: string, alvo: RefObject<HTMLDivElement | null>, { ligada, emControle, ampliada }: Opcoes) {
  const [estado, setEstado] = useState<EstadoDaTela>("conectando");
  const [motivo, setMotivo] = useState("");
  const [rodada, setRodada] = useState(0);
  const rfb = useRef<RFB | null>(null);
  const ajuste = useRef({ emControle, ampliada });
  ajuste.current = { emControle, ampliada };

  useEffect(() => {
    const lugar = alvo.current;
    if (!ligada || !lugar) return;
    let acabou = false;
    let tentativas = 0;
    let espera = 0;
    let quadro = 0;
    let explicado = "";
    setEstado("conectando");
    setMotivo("");

    const cair = () => {
      if (acabou) return;
      rfb.current = null;
      if (tentativas >= (explicado ? TENTATIVAS_COM_MOTIVO : ESPERAS_MS.length)) {
        setMotivo(explicado);
        setEstado("caiu");
        return;
      }
      setEstado((e) => (e === "pronta" || e === "voltando" ? "voltando" : "conectando"));
      espera = window.setTimeout(() => void abrir(), ESPERAS_MS[tentativas]);
      tentativas += 1;
    };

    const abrir = async () => {
      let Rfb: typeof RFB;
      try {
        Rfb = (await import("@novnc/novnc")).default;
      } catch {
        cair();
        return;
      }
      if (acabou) return;
      explicado = "";
      const linha = new WebSocket(apiComputador().enderecoDaTela(botId));
      // O noVNC não conta por que a conexão fechou. Este aviso chega antes do dele.
      linha.addEventListener("close", (e) => (explicado = e.reason));
      const nova = new Rfb(lugar, linha, { shared: true });
      rfb.current = nova;
      abertas.set(botId, nova);
      nova.background = "transparent";
      nova.qualityLevel = 7;
      nova.compressionLevel = 2;
      ajustar(nova, ajuste.current);
      const canvas = lugar.querySelector("canvas");
      const desde = Date.now();
      const conferir = () => {
        if (acabou || rfb.current !== nova || !canvas) return;
        if (temImagem(canvas)) {
          tentativas = 0;
          setEstado("pronta");
        } else if (Date.now() - desde > PACIENCIA_MS) nova.disconnect();
        else quadro = window.setTimeout(conferir, 60);
      };
      nova.addEventListener("connect", conferir);
      nova.addEventListener("disconnect", () => {
        guardarQuadro(botId, canvas);
        cair();
      });
      // Copiou lá dentro, dá para colar aqui fora.
      nova.addEventListener("clipboard", (e) => {
        const texto = (e as CustomEvent<{ text?: string }>).detail?.text;
        if (texto && ajuste.current.emControle && document.hasFocus()) void navigator.clipboard?.writeText(texto).catch(() => {});
      });
    };
    void abrir();

    return () => {
      acabou = true;
      window.clearTimeout(espera);
      window.clearTimeout(quadro);
      const atual = rfb.current;
      rfb.current = null;
      abertas.delete(botId);
      if (!atual) return;
      guardarQuadro(botId, lugar.querySelector("canvas"));
      atual.disconnect();
    };
  }, [alvo, botId, ligada, rodada]);

  useEffect(() => {
    if (rfb.current) ajustar(rfb.current, { emControle, ampliada });
  }, [ampliada, emControle]);

  const tentarDeNovo = useCallback(() => setRodada((n) => n + 1), []);

  const digitar = useCallback((ev: Digitado) => {
    const tela = rfb.current;
    if (!tela) return;
    if (ev.tipo === "tecla") tela.sendKey(keysymDe(ev.tecla), ev.codigo, ev.baixo);
    else {
      for (const letra of ev.texto) {
        tela.sendKey(keysymDe(letra), null, true);
        tela.sendKey(keysymDe(letra), null, false);
      }
    }
  }, []);

  return { estado, motivo, digitar, tentarDeNovo };
}

function ajustar(tela: RFB, { emControle, ampliada }: { emControle: boolean; ampliada: boolean }) {
  tela.viewOnly = !emControle;
  // Quem recebe o teclado é o campo de `Teclado.tsx`, que entende acento e teclado de celular.
  tela.focusOnClick = false;
  tela.scaleViewport = !ampliada;
  tela.clipViewport = ampliada;
  tela.dragViewport = ampliada;
}
