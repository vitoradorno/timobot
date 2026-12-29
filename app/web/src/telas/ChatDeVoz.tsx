import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, PhoneOff } from "lucide-react";
import type { Bot, Mensagem } from "@comum/tipos";
import { Avatar, type AvatarRef } from "@/avatar/Avatar";
import { coresDoPersonagem, usarEscuro } from "@/avatar/tema";
import { Botao } from "@/componentes/Botao";
import { Dica } from "@/componentes/Dica";
import { useLoja } from "@/estado/loja";
import { formaSegura, textoDePrevia } from "@/estado/util";
import {
  calar,
  escutaEnquantoFala,
  escutar,
  falaPorCima,
  falar,
  idiomaDaVoz,
  medirMicrofone,
  motivoSemEscuta,
  semEco,
  type Escuta,
} from "@/estado/voz";
import "./ChatDeVoz.css";

type Fase = "ouvindo" | "pensando" | "falando" | "mudo" | "erro";

/** Silêncio depois da última palavra que conta como "terminei de falar". */
const PAUSA_MS = 1100;

function textoFalado(m: Mensagem): string {
  if (m.tipo === "pergunta" && m.pergunta) {
    return `${m.pergunta.titulo} As opções são: ${m.pergunta.opcoes.map((o) => o.rotulo).join("; ")}.`;
  }
  if (m.tipo === "aprovacao") return "Preciso que você olhe a tela e diga se posso continuar.";
  if (m.tipo === "item") return "Deixei uma página para você na conversa.";
  return m.texto;
}

/** A última coisa que o bot fez foi pedir algo que só se responde na tela. */
function esperaNaTela(mensagens: Mensagem[] | undefined): boolean {
  const ultima = mensagens?.findLast((m) => m.tipo !== "evento");
  if (!ultima) return false;
  return ultima.aprovacao?.decisao === "pendente" || (ultima.tipo === "pergunta" && ultima.pergunta?.respostas === null);
}

/** `bot` já vem com o estado da conversa em que se fala. */
export function ChatDeVoz({ bot, conversaId = bot.id }: { bot: Bot; conversaId?: string }) {
  const mensagens = useLoja((s) => s.mensagensPorConversa[conversaId]);
  const enviarMensagem = useLoja((s) => s.enviarMensagem);
  const escuro = usarEscuro();
  const porCima = escutaEnquantoFala();

  const [motivo] = useState(motivoSemEscuta);
  const [fase, setFase] = useState<Fase>(motivo ? "erro" : "ouvindo");
  const [erro, setErro] = useState(motivo ?? "");
  /** o que está na legenda: a sua fala ao vivo, ou a frase que o bot está dizendo */
  const [legenda, setLegenda] = useState("");
  /** o último pedido, que fica à vista enquanto a resposta vem */
  const [pedido, setPedido] = useState("");

  const avatarRef = useRef<AvatarRef>(null);
  const caixaRef = useRef<HTMLDivElement>(null);
  const escutaRef = useRef<Escuta | null>(null);
  const pausaRef = useRef<number | null>(null);
  const jaFaladasRef = useRef(new Set((mensagens ?? []).filter((m) => !m.parcial).map((m) => m.id)));
  const filaRef = useRef<string[]>([]);
  const falandoRef = useRef(false);
  /** tudo que o bot disse nesta resposta, para reconhecer o próprio eco */
  const faladoRef = useRef("");
  /** depois de uma interrupção por voz: o que descontar do começo da sua frase */
  const ecoRef = useRef("");
  const estadoRef = useRef(bot.estado);
  estadoRef.current = bot.estado;
  const faseRef = useRef(fase);
  faseRef.current = fase;

  const fechar = useCallback(() => useLoja.setState({ vozAberta: false }), []);

  /* O que está atrás não pode receber o teclado enquanto a voz está aberta. */
  useEffect(() => {
    const caixa = caixaRef.current;
    const antes = document.activeElement as HTMLElement | null;
    const irmaos = [...(caixa?.parentElement?.children ?? [])].filter((e): e is HTMLElement => e !== caixa && e instanceof HTMLElement && !e.inert);
    for (const e of irmaos) e.inert = true;
    caixa?.focus();
    return () => {
      for (const e of irmaos) e.inert = false;
      antes?.focus?.();
    };
  }, []);

  const mandar = useCallback(
    (texto: string) => {
      escutaRef.current?.parar();
      escutaRef.current = null;
      faladoRef.current = "";
      ecoRef.current = "";
      setPedido(texto);
      setLegenda("");
      setFase("pensando");
      void enviarMensagem(texto, conversaId);
    },
    [enviarMensagem, conversaId],
  );

  const calarOBot = useCallback(() => {
    filaRef.current = [];
    falandoRef.current = false;
    calar();
  }, []);

  /* Um microfone só para ouvir a sua vez e, onde dá, para você falar por cima. */
  const escutando = fase === "ouvindo" || (fase === "falando" && porCima);
  useEffect(() => {
    if (!escutando) return;
    const escuta = escutar({
      idioma: idiomaDaVoz(bot.voz),
      continua: true,
      aoTexto: (certo, provisorio) => {
        let dito = `${certo} ${provisorio}`.trim();
        if (!dito) return;
        if (faseRef.current === "falando") {
          if (!falaPorCima(dito, faladoRef.current)) return;
          ecoRef.current = faladoRef.current;
          calarOBot();
          faseRef.current = "ouvindo";
          setFase("ouvindo");
        }
        if (ecoRef.current) dito = semEco(dito, ecoRef.current);
        if (!dito) return;
        setLegenda(dito);
        setPedido("");
        if (pausaRef.current) window.clearTimeout(pausaRef.current);
        pausaRef.current = window.setTimeout(() => mandar(dito), PAUSA_MS);
      },
      aoErro: (texto) => {
        calarOBot();
        setErro(texto);
        setFase("erro");
      },
    });
    escutaRef.current = escuta;
    return () => {
      escuta?.parar();
      if (pausaRef.current) window.clearTimeout(pausaRef.current);
    };
  }, [escutando, bot.voz, mandar, calarOBot]);

  /* O personagem reage ao volume da sua voz. No iPhone um segundo microfone derruba o reconhecimento. */
  useEffect(() => {
    if (fase !== "ouvindo" || !porCima) return;
    let parar: (() => void) | null = null;
    let saiu = false;
    medirMicrofone((v) => avatarRef.current?.som(v))
      .then((p) => (saiu ? p() : (parar = p)))
      .catch(() => {
        // Sem medidor o personagem só não reage ao volume; a escuta avisa se o microfone faltar.
      });
    return () => {
      saiu = true;
      parar?.();
      avatarRef.current?.som(0);
    };
  }, [fase, porCima]);

  const falarProxima = useCallback(() => {
    const texto = filaRef.current.shift();
    if (texto === undefined) {
      falandoRef.current = false;
      if (faseRef.current !== "falando") return;
      const trabalhando = estadoRef.current === "trabalhando";
      // O que o microfone juntou até aqui era a voz do bot.
      escutaRef.current?.zerar();
      setLegenda("");
      setFase(trabalhando ? "pensando" : "ouvindo");
      return;
    }
    falandoRef.current = true;
    faseRef.current = "falando";
    setFase("falando");
    setLegenda(textoDePrevia(texto));
    void falar(texto, bot.voz, {
      aoTerminar: falarProxima,
      aoFrase: (frase) => {
        faladoRef.current = `${faladoRef.current} ${frase}`;
        setLegenda(frase);
      },
    });
  }, [bot.voz]);

  /* Cada balão pronto do bot entra na fila de fala. */
  useEffect(() => {
    for (const m of mensagens ?? []) {
      if (m.parcial || jaFaladasRef.current.has(m.id)) continue;
      jaFaladasRef.current.add(m.id);
      if (m.autor !== "bot" || m.tipo === "evento") continue;
      const texto = textoFalado(m).trim();
      if (texto) filaRef.current.push(texto);
    }
    if (filaRef.current.length && !falandoRef.current && faseRef.current !== "mudo") falarProxima();
  }, [mensagens, falarProxima]);

  /* Terminou sem dizer nada: volta a ouvir. */
  useEffect(() => {
    if (fase !== "pensando" || bot.estado === "trabalhando" || bot.estado === "preparando") return;
    const t = window.setTimeout(() => {
      if (!falandoRef.current && faseRef.current === "pensando") setFase("ouvindo");
    }, 1500);
    return () => window.clearTimeout(t);
  }, [fase, bot.estado]);

  /* O navegador não conta o volume da própria fala: a boca segue um ritmo de fala. */
  useEffect(() => {
    if (fase !== "falando") return;
    let quadro = 0;
    const inicio = performance.now();
    const mexer = (agora: number) => {
      const t = (agora - inicio) / 1000;
      const ritmo = Math.abs(Math.sin(t * 9.2)) * (0.55 + 0.45 * Math.sin(t * 2.3 + 1) ** 2);
      avatarRef.current?.som(Math.max(0, ritmo - 0.12));
      quadro = requestAnimationFrame(mexer);
    };
    quadro = requestAnimationFrame(mexer);
    return () => {
      cancelAnimationFrame(quadro);
      avatarRef.current?.som(0);
    };
  }, [fase]);

  useEffect(() => calarOBot, [calarOBot]);

  const interromper = () => {
    calarOBot();
    escutaRef.current?.zerar();
    ecoRef.current = "";
    setLegenda("");
    setFase("ouvindo");
  };

  const semSom = fase === "mudo" || fase === "erro";
  const alternarMicrofone = () => {
    setErro("");
    if (semSom) setFase("ouvindo");
    else {
      calarOBot();
      setLegenda("");
      setFase("mudo");
    }
  };

  const cores = coresDoPersonagem(bot.cor, escuro);
  const situacao = {
    ouvindo: legenda ? "Ouvindo você" : "Pode falar",
    pensando: bot.atividade || "Pensando",
    falando: `${bot.nome} está falando`,
    mudo: "Microfone desligado",
    erro: "Não dá para ouvir",
  }[fase];
  const nota =
    fase === "falando"
      ? porCima
        ? "Fale por cima ou toque no personagem para interromper."
        : "Toque no personagem para interromper."
      : fase === "erro"
        ? ""
        : "Faça uma pausa para enviar. A fala vira texto pelo serviço do seu navegador.";

  return (
    <div
      ref={caixaRef}
      className={`tb-chat-voz tb-chat-voz--${fase}`}
      role="dialog"
      aria-label={`Conversa por voz com ${bot.nome}`}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          fechar();
        } else if (e.key === " " && fase === "falando" && e.target === e.currentTarget) {
          e.preventDefault();
          interromper();
        }
      }}
    >
      <p className="tb-chat-voz__com">Voz com {bot.nome}</p>

      <div className="tb-chat-voz__centro">
        <button
          type="button"
          className="tb-chat-voz__boneco"
          aria-label={fase === "falando" ? "Interromper e falar" : bot.nome}
          disabled={fase !== "falando"}
          onClick={interromper}
        >
          <Avatar
            ref={avatarRef}
            forma={formaSegura(bot.forma)}
            cor={cores.corpo}
            corOlho={cores.olho}
            tamanho={176}
            humor={{ ouvindo: "ouvindo", falando: "falando", pensando: "trabalhando", erro: "triste", mudo: "dormindo" }[fase] as
              | "ouvindo"
              | "falando"
              | "trabalhando"
              | "triste"
              | "dormindo"}
          />
        </button>

        <div className={["tb-chat-voz__situacao", fase === "pensando" ? "texto-brilho" : ""].join(" ")} role="status">
          {situacao}
        </div>

        <div className="tb-chat-voz__texto" aria-live="polite">
          {fase === "erro" ? (
            <>
              <p className="tb-chat-voz__erro">{erro}</p>
              <div className="tb-chat-voz__saidas">
                {!motivo && (
                  <Botao variante="primario" onClick={alternarMicrofone}>
                    Tentar de novo
                  </Botao>
                )}
                <Botao variante={motivo ? "primario" : "fantasma"} onClick={fechar}>
                  Voltar a escrever
                </Botao>
              </div>
            </>
          ) : fase === "pensando" ? (
            pedido && <p className="tb-chat-voz__pedido">“{pedido}”</p>
          ) : (
            legenda && (
              <p className={fase === "ouvindo" ? "tb-chat-voz__legenda tb-chat-voz__legenda--voce" : "tb-chat-voz__legenda"}>
                <span>{legenda}</span>
              </p>
            )
          )}
          {fase !== "erro" && esperaNaTela(mensagens) && (
            <Botao variante="secundario" onClick={fechar} className="tb-chat-voz__ver">
              Ver o pedido na conversa
            </Botao>
          )}
        </div>
      </div>

      <div className="tb-chat-voz__pe">
        <div className="tb-chat-voz__botoes">
          {!motivo && (
            <Dica texto={semSom ? "Ligar o microfone" : "Desligar o microfone"}>
              <button
                type="button"
                className="tb-chat-voz__botao"
                aria-label={semSom ? "Ligar o microfone" : "Desligar o microfone"}
                aria-pressed={fase === "mudo"}
                onClick={alternarMicrofone}
              >
                {semSom ? <MicOff size={20} /> : <Mic size={20} />}
              </button>
            </Dica>
          )}
          <Dica texto="Encerrar" teclas={["Esc"]}>
            <button
              type="button"
              className="tb-chat-voz__botao tb-chat-voz__botao--fim"
              aria-label="Encerrar conversa por voz"
              onClick={fechar}
            >
              <PhoneOff size={20} />
            </button>
          </Dica>
        </div>
        <p className="tb-chat-voz__nota">{nota}</p>
      </div>
    </div>
  );
}
