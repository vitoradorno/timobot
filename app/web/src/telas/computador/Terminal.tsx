import { useEffect, useRef, useState } from "react";
import type { Terminal as Xterm } from "@xterm/xterm";
import type { Bot } from "@comum/tipos";
import { usarEscuro } from "@/avatar/tema";
import { Botao } from "@/componentes/Botao";
import { resumoPadraoComputador, useComputador } from "@/estado/computador";
import { copiar } from "@/estado/copiar";
import { apiComputador, type SessaoDoTerminal } from "./api";
import { coresDoTerminal } from "./coresDoTerminal";
import type { Fase } from "./fases";
import { doBot } from "./nomes";
import { Situacao } from "./Situacao";
import { controleNoTerminal, teclaNoTerminal } from "./teclas";
import { TeclasExtras } from "./Teclado";
import "./Terminal.css";

interface Props {
  bot: Bot;
  fase: Fase;
  visivel: boolean;
  celular: boolean;
}

/** O terminal da pessoa no computador do bot. Trocar de aba não perde o que está rodando nele. */
export function Terminal({ bot, fase, visivel, celular }: Props) {
  const resumo = useComputador((s) => s.resumos[bot.id]) ?? resumoPadraoComputador(bot.id);
  const [aberto, setAberto] = useState(false);
  useEffect(() => {
    if (visivel) setAberto(true);
  }, [visivel]);

  if (!aberto) return null;
  return (
    <div className="tb-pc-terminal" hidden={!visivel}>
      {fase === "ligado" ? (
        <Sessao bot={bot} visivel={visivel} celular={celular} />
      ) : visivel ? (
        <Situacao bot={bot} resumo={resumo} fase={fase} aoFechar={useComputador.getState().fecharVisor} />
      ) : null}
    </div>
  );
}

type Estado = "abrindo" | "aberta" | "terminou" | "caiu";
const ESPERAS_MS = [800, 2000, 5000];

function Sessao({ bot, visivel, celular }: Omit<Props, "fase">) {
  const lugar = useRef<HTMLDivElement>(null);
  const tela = useRef<Xterm | null>(null);
  const ajustar = useRef(() => {});
  const sessao = useRef<SessaoDoTerminal | null>(null);
  const [estado, setEstado] = useState<Estado>("abrindo");
  const [rodada, setRodada] = useState(0);
  const [preso, setPreso] = useState(false);
  const controlPreso = useRef(false);
  controlPreso.current = preso;
  const escuro = usarEscuro();
  const cores = useRef(escuro);
  cores.current = escuro;

  useEffect(() => {
    const el = lugar.current;
    if (!el) return;
    let acabou = false;
    let espera = 0;
    let quedas = 0;
    let vigia: ResizeObserver | null = null;
    setEstado("abrindo");

    const conectar = (xterm: Xterm) => {
      const nova = apiComputador().abrirTerminal(bot.id, {
        colunas: xterm.cols,
        linhas: xterm.rows,
        aoAbrir: () => setEstado("aberta"),
        aoReceber: (dados) => {
          // Só conta como de volta quando algo chega: abrir e cair na hora não pode virar um ciclo sem fim.
          quedas = 0;
          xterm.write(dados);
        },
        aoFechar: (terminou) => {
          sessao.current = null;
          if (acabou) return;
          if (terminou || quedas >= ESPERAS_MS.length) return setEstado(terminou ? "terminou" : "caiu");
          setEstado("abrindo");
          espera = window.setTimeout(() => !acabou && conectar(xterm), ESPERAS_MS[quedas]);
          quedas += 1;
        },
      });
      sessao.current = nova;
    };

    const montar = async () => {
      const [{ Terminal: Classe }, { FitAddon }, { WebLinksAddon }] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
        import("@xterm/addon-web-links"),
        import("@xterm/xterm/css/xterm.css"),
        // Medir antes de a letra chegar deixaria as colunas tortas.
        document.fonts.load('13px "Geist Mono Variable"').catch(() => []),
      ]);
      if (acabou) return;
      const xterm = new Classe({
        fontFamily: '"Geist Mono Variable", ui-monospace, Menlo, Consolas, monospace',
        fontSize: 13,
        lineHeight: 1.35,
        fontWeight: "400",
        fontWeightBold: "600",
        cursorBlink: true,
        cursorStyle: "bar",
        cursorWidth: 2,
        scrollback: 5000,
        theme: coresDoTerminal(cores.current),
        macOptionIsMeta: true,
      });
      const encaixe = new FitAddon();
      xterm.loadAddon(encaixe);
      xterm.loadAddon(new WebLinksAddon((e, endereco) => {
        e.preventDefault();
        window.open(endereco, "_blank", "noopener,noreferrer");
      }));
      xterm.open(el);
      ajustar.current = () => {
        // Escondido, o lugar mede zero e o terminal encolheria para uma coluna.
        if (el.clientWidth > 40 && el.clientHeight > 40) encaixe.fit();
      };
      ajustar.current();
      xterm.onResize(({ cols, rows }) => sessao.current?.mudarTamanho(cols, rows));
      xterm.onData((texto) => {
        const [enviar, soltou] = controlPreso.current && texto.length === 1 ? [controleNoTerminal(texto), true] : [texto, false];
        if (soltou) setPreso(false);
        sessao.current?.enviar(enviar);
      });
      xterm.attachCustomKeyEventHandler((e) => {
        const letra = e.key.toLowerCase();
        const comando = e.metaKey || (e.ctrlKey && e.shiftKey);
        // Ctrl+C com texto marcado copia; sem nada marcado, para o que está rodando.
        if (e.type === "keydown" && letra === "c" && xterm.hasSelection() && (comando || e.ctrlKey)) {
          void copiar(xterm.getSelection());
          xterm.clearSelection();
          e.preventDefault();
          return false;
        }
        // Ctrl+V fica com o navegador, que cola pelo campo do próprio xterm.
        if (letra === "v" && (e.ctrlKey || e.metaKey)) return false;
        return true;
      });
      tela.current = xterm;
      vigia = new ResizeObserver(() => ajustar.current());
      vigia.observe(el);
      conectar(xterm);
      if (!celular) xterm.focus();
    };
    void montar();

    return () => {
      acabou = true;
      window.clearTimeout(espera);
      vigia?.disconnect();
      sessao.current?.fechar();
      sessao.current = null;
      tela.current?.dispose();
      tela.current = null;
    };
  }, [bot.id, celular, rodada]);

  useEffect(() => {
    if (tela.current) tela.current.options.theme = coresDoTerminal(escuro);
  }, [escuro]);

  useEffect(() => {
    if (!visivel) return;
    ajustar.current();
    if (!celular) tela.current?.focus();
  }, [celular, visivel]);

  const tocarExtra = (tecla: string) => {
    if (tecla === "Control") setPreso((v) => !v);
    else sessao.current?.enviar(teclaNoTerminal(tecla));
  };

  return (
    <>
      <div ref={lugar} className="tb-pc-terminal__lugar" role="group" aria-label={`Terminal do computador ${doBot(bot.nome)}`} />
      {estado === "abrindo" && (
        <span className="tb-pc-tela__aviso" role="status">
          Abrindo o terminal
        </span>
      )}
      {(estado === "terminou" || estado === "caiu") && (
        <div className="tb-pc-terminal__fim" role="status">
          <span>{estado === "terminou" ? "Este terminal foi encerrado." : "A conexão com o terminal caiu."}</span>
          <Botao tamanho="sm" variante="primario" onClick={() => setRodada((n) => n + 1)}>
            Abrir outro
          </Botao>
        </div>
      )}
      {celular && <TeclasExtras controlPreso={preso} aoTocar={tocarExtra} />}
    </>
  );
}
