import { type KeyboardEvent, type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { mudancaNoTexto, temKeysym } from "./teclas";
import "./Teclado.css";

export type Digitado = { tipo: "texto"; texto: string } | { tipo: "tecla"; tecla: string; codigo: string | null; baixo: boolean };

export interface TecladoRef {
  focar: () => void;
  /** abre ou esconde o teclado do celular; precisa ser chamado dentro do toque */
  alternar: () => void;
}

interface Props {
  ativo: boolean;
  rotulo: string;
  aoDigitar: (ev: Digitado) => void;
  aoColar: (texto: string, comShift: boolean) => void;
  aoAbrir?: (aberto: boolean) => void;
  ref?: Ref<TecladoRef>;
}

/** Fica sempre com texto dentro: no celular, campo vazio não avisa quando a pessoa apaga. */
const RECHEIO = "_".repeat(60);
const ehMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * Campo invisível que recebe o teclado de quem está no controle. As letras passam por ele, e não direto pela tela
 * remota, para acento de duas teclas, corretor e teclado de celular saírem certos do outro lado.
 */
export function Teclado({ ativo, rotulo, aoDigitar, aoColar, aoAbrir, ref }: Props) {
  const campo = useRef<HTMLTextAreaElement>(null);
  const anterior = useRef(RECHEIO);
  const compondo = useRef(false);
  /** o que ainda está apertado do outro lado: perder o foco no meio não pode deixar um Ctrl preso */
  const apertadas = useRef(new Map<string, string>());

  const limpar = () => {
    anterior.current = RECHEIO;
    if (campo.current) {
      campo.current.value = RECHEIO;
      campo.current.setSelectionRange(RECHEIO.length, RECHEIO.length);
    }
  };
  const soltarTudo = () => {
    for (const [codigo, tecla] of apertadas.current) aoDigitar({ tipo: "tecla", tecla, codigo, baixo: false });
    apertadas.current.clear();
  };
  const focar = () => {
    campo.current?.focus({ preventScroll: true });
    limpar();
  };

  useImperativeHandle(ref, () => ({
    focar,
    alternar: () => (document.activeElement === campo.current ? campo.current?.blur() : focar()),
  }));

  useEffect(() => {
    if (!ativo) campo.current?.blur();
  }, [ativo]);

  /** No Mac o atalho é com Cmd, e do outro lado é com Ctrl. */
  const nomeDaTecla = (e: KeyboardEvent) => (ehMac && e.key === "Meta" ? "Control" : e.key);
  const ehLetra = (e: KeyboardEvent) =>
    e.key.length === 1 && ((!e.ctrlKey && !e.metaKey && !e.altKey) || e.getModifierState("AltGraph"));

  const descer = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || ["Dead", "Process", "Unidentified"].includes(e.key) || ehLetra(e)) return;
    // Colar chega pelo evento de colar, com o texto junto e sem pedir permissão.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "v") return;
    e.stopPropagation();
    if (e.key === "AltGraph") {
      // No Windows o AltGr chega como Ctrl + Alt: sem soltar, "@" viraria um atalho.
      soltarTudo();
      return;
    }
    if (!temKeysym(e.key)) return;
    e.preventDefault();
    const tecla = nomeDaTecla(e);
    apertadas.current.set(e.code, tecla);
    aoDigitar({ tipo: "tecla", tecla, codigo: e.code, baixo: true });
  };

  const subir = (e: KeyboardEvent) => {
    e.stopPropagation();
    const tecla = apertadas.current.get(e.code);
    if (!tecla) return;
    // O Mac não avisa que a letra subiu enquanto o Cmd está apertado.
    if (ehMac && e.key === "Meta") return soltarTudo();
    apertadas.current.delete(e.code);
    aoDigitar({ tipo: "tecla", tecla, codigo: e.code, baixo: false });
  };

  const mudou = () => {
    const el = campo.current;
    if (!el || compondo.current) return;
    const { apagar, escrever } = mudancaNoTexto(anterior.current, el.value, el.selectionStart);
    for (let i = 0; i < Math.min(apagar, 500); i++) {
      aoDigitar({ tipo: "tecla", tecla: "Backspace", codigo: "Backspace", baixo: true });
      aoDigitar({ tipo: "tecla", tecla: "Backspace", codigo: "Backspace", baixo: false });
    }
    if (escrever) aoDigitar({ tipo: "texto", texto: escrever });
    anterior.current = el.value;
    if (el.value.length > 400 || el.value.length < 8) limpar();
  };

  return (
    <textarea
      ref={campo}
      className="tb-pc-teclado"
      aria-label={rotulo}
      aria-hidden={!ativo}
      tabIndex={ativo ? 0 : -1}
      disabled={!ativo}
      defaultValue={RECHEIO}
      autoCapitalize="off"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      onKeyDown={descer}
      onKeyUp={subir}
      onInput={mudou}
      onCompositionStart={() => {
        compondo.current = true;
      }}
      onCompositionEnd={() => {
        compondo.current = false;
        mudou();
      }}
      onPaste={(e) => {
        e.preventDefault();
        const texto = e.clipboardData.getData("text/plain");
        if (!texto) return;
        soltarTudo();
        aoColar(texto, false);
      }}
      onFocus={() => aoAbrir?.(true)}
      onBlur={() => {
        soltarTudo();
        aoAbrir?.(false);
      }}
    />
  );
}

const EXTRAS: Array<{ tecla: string; rotulo: string; nome: string }> = [
  { tecla: "Escape", rotulo: "Esc", nome: "Esc" },
  { tecla: "Tab", rotulo: "Tab", nome: "Tab" },
  { tecla: "Control", rotulo: "Ctrl", nome: "Ctrl" },
  { tecla: "ArrowLeft", rotulo: "←", nome: "Seta para a esquerda" },
  { tecla: "ArrowDown", rotulo: "↓", nome: "Seta para baixo" },
  { tecla: "ArrowUp", rotulo: "↑", nome: "Seta para cima" },
  { tecla: "ArrowRight", rotulo: "→", nome: "Seta para a direita" },
];

/** Teclas que o teclado do celular não tem. O Ctrl fica preso até a próxima tecla. */
export function TeclasExtras({ controlPreso, aoTocar }: { controlPreso: boolean; aoTocar: (tecla: string) => void }) {
  return (
    <div className="tb-pc-extras" role="toolbar" aria-label="Teclas extras">
      {EXTRAS.map(({ tecla, rotulo, nome }) => (
        <button
          key={tecla}
          type="button"
          className="tb-pc-extras__tecla"
          aria-label={nome}
          aria-pressed={tecla === "Control" ? controlPreso : undefined}
          // Tirar o foco do campo fecharia o teclado do celular.
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => aoTocar(tecla)}
        >
          {rotulo}
        </button>
      ))}
    </div>
  );
}

/** Junta o Ctrl preso das teclas extras com a próxima tecla digitada. */
export function useControlPreso(aoDigitar: (ev: Digitado) => void) {
  const [preso, setPreso] = useState(false);
  const comControl = (ev: Digitado) => {
    if (!preso || (ev.tipo === "tecla" && !ev.baixo)) return aoDigitar(ev);
    setPreso(false);
    aoDigitar({ tipo: "tecla", tecla: "Control", codigo: "ControlLeft", baixo: true });
    aoDigitar(ev);
    aoDigitar({ tipo: "tecla", tecla: "Control", codigo: "ControlLeft", baixo: false });
  };
  const tocarExtra = (tecla: string) => {
    if (tecla === "Control") return setPreso((v) => !v);
    comControl({ tipo: "tecla", tecla, codigo: tecla, baixo: true });
    aoDigitar({ tipo: "tecla", tecla, codigo: tecla, baixo: false });
  };
  return { preso, comControl, tocarExtra };
}
