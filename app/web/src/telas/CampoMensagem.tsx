import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  AtSign,
  AudioLines,
  Clock,
  LayoutGrid,
  Mic,
  Paperclip,
  Plus,
  Sparkles,
  Square,
  Users,
  X,
} from "lucide-react";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Dica } from "@/componentes/Dica";
import { Menu, type ItemMenu } from "@/componentes/Menu";
import { useBotDaConversa } from "@/estado/botDaConversa";
import { useLoja } from "@/estado/loja";
import { estiloDeDestaque, formaSegura } from "@/estado/util";
import { destravarFala, escutar, idiomaDaVoz, navegadorEscuta, type Escuta } from "@/estado/voz";
import { BandejaDeAnexos } from "./CampoMensagem.anexos";
import { anexarArquivos, enviarComAnexos, useEnvios } from "./CampoMensagem.envios";
import { AvisoDaTroca, IaDaConversa } from "./CampoMensagem.ia";
import { aplicarEscolha, exemploDoCampo, gatilhoNoCursor, pedacosComSkill } from "./CampoMensagem.logica";
import { idDaSugestao, ListaDeSugestoes } from "./CampoMensagem.sugestoes";
import { useSkillsDaConversa, useSugestoes } from "./CampoMensagem.opcoes";
import { SoltarArquivo } from "./CampoMensagem.soltar";
import { useCampoAcimaDoTeclado } from "./CampoMensagem.teclado";
import { VezNoGrupo } from "./CampoMensagem.vez";
import "./CampoMensagem.css";

interface Props {
  conversaId: string;
  nomeAlvo: string;
  corBot: string;
  ocupado: boolean;
  compacto?: boolean;
}

const PEDIDO_DE_ROTINA =
  "Ajude-me a configurar uma rotina. Pergunte o que ela deve fazer e quando deve ser executada, e sugira algumas ideias para eu começar.";

const toque = () => window.matchMedia("(pointer: coarse)").matches;

export function CampoMensagem({ conversaId, nomeAlvo, corBot, ocupado, compacto = false }: Props) {
  const rascunho = useLoja((s) => [s.bots, s.conversas, s.grupos].flat().find((c) => c.id === conversaId)?.rascunho ?? "");
  const bot = useBotDaConversa(conversaId);
  const grupo = useLoja((s) => s.grupos.find((g) => g.id === conversaId) ?? null);
  const haOutrosBots = useLoja((s) => s.bots.some((b) => !b.oculto && b.id !== bot?.id));
  const enviarComEnter = useLoja((s) => s.preferencias.enviarComEnter);
  const destaque = useLoja((s) => s.preferencias.destaque);
  const corretor = useLoja((s) => s.preferencias.corretor);
  const citacao = useLoja((s) => s.citacaoAtiva);
  const sinalFoco = useLoja((s) => s.sinalFocoCampo);
  const todosEnvios = useEnvios((s) => s.envios);
  const envios = useMemo(() => todosEnvios.filter((e) => e.conversaId === conversaId), [todosEnvios, conversaId]);

  const atualizarRascunho = useLoja((s) => s.atualizarRascunho);
  const pararConversa = useLoja((s) => s.pararConversa);
  const definirCitacao = useLoja((s) => s.definirCitacao);

  const raizRef = useRef<HTMLDivElement>(null);
  const textoRef = useRef<HTMLTextAreaElement>(null);
  const espelhoRef = useRef<HTMLDivElement>(null);
  const arquivoRef = useRef<HTMLInputElement>(null);
  const ditadoRef = useRef<Escuta | null>(null);
  const cursorPedido = useRef<number | null>(null);
  const idLista = useId();

  const [alto, setAlto] = useState(false);
  const [ditando, setDitando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const [focado, setFocado] = useState(false);
  /** posição do "@" ou "/" cuja lista a pessoa fechou com Esc */
  const [fechadaEm, setFechadaEm] = useState<number | null>(null);
  const [ativo, setAtivo] = useState(0);
  const [largura, setLargura] = useState(0);

  const prontos = envios.filter((e) => e.anexo).length;
  const subindo = envios.some((e) => !e.anexo && !e.erro);
  const temErroAnexo = envios.some((e) => Boolean(e.erro));
  const temTexto = rascunho.trim().length > 0;
  const temConteudo = temTexto || envios.length > 0;
  const podeEnviar = !subindo && !temErroAnexo && (temTexto || prontos > 0);
  const podeDitar = navegadorEscuta();

  const gatilho = useMemo(() => gatilhoNoCursor(rascunho, cursor), [rascunho, cursor]);
  const skills = useSkillsDaConversa(conversaId, rascunho);
  const pedacos = useMemo(() => pedacosComSkill(rascunho, new Set(skills?.map((s) => s.apelido))), [rascunho, skills]);

  const focar = (posicao?: number) => {
    if (posicao !== undefined) cursorPedido.current = posicao;
    textoRef.current?.focus();
  };

  const escrever = (texto: string, posicao = texto.length) => {
    cursorPedido.current = posicao;
    setCursor(posicao);
    atualizarRascunho(conversaId, texto);
  };

  const alternarDitado = () => {
    if (ditando) {
      ditadoRef.current?.parar();
      setDitando(false);
      return;
    }
    setAviso(null);
    const antes = rascunho.trim() ? `${rascunho.trim()} ` : "";
    const escuta = escutar({
      idioma: idiomaDaVoz(bot?.voz),
      continua: false,
      aoTexto: (certo, provisorio) => escrever(`${antes}${certo} ${provisorio}`.trimEnd()),
      aoErro: (texto) => {
        setDitando(false);
        setAviso(texto);
      },
      aoFim: () => {
        setDitando(false);
        textoRef.current?.focus();
      },
    });
    ditadoRef.current = escuta;
    setDitando(escuta !== null);
  };

  const abrirVoz = () => {
    ditadoRef.current?.parar();
    destravarFala();
    useLoja.setState({ vozAberta: true });
  };

  const trocarOSinal = (texto: string) => {
    if (!gatilho) return;
    const novo = aplicarEscolha(rascunho, gatilho.inicio, cursor, texto);
    escrever(novo.texto, novo.cursor);
  };

  const sugestoes = useSugestoes({
    gatilho,
    conversaId,
    skills,
    ocupado,
    compacto,
    aoInserir: (texto) => {
      trocarOSinal(texto);
      focar();
    },
    aoComandar: (acao) => {
      trocarOSinal("");
      if (acao === "anexar") arquivoRef.current?.click();
      else if (acao === "rotina") escrever(PEDIDO_DE_ROTINA);
      else if (acao === "voz") abrirVoz();
      else if (acao === "ditar") alternarDitado();
      else if (acao === "parar") void pararConversa(conversaId);
    },
  });

  const lista =
    gatilho &&
    focado &&
    fechadaEm !== gatilho.inicio &&
    // Sem resultado e já com espaço depois do "@", ou com a barra no meio da frase, a pessoa só está escrevendo.
    (sugestoes.length > 0 || (gatilho.tipo === "@" ? !gatilho.termo.includes(" ") : gatilho.inicio === 0))
      ? gatilho
      : null;

  useEffect(() => setAtivo(0), [gatilho?.tipo, gatilho?.termo]);
  useEffect(() => {
    if (!gatilho) setFechadaEm(null);
  }, [gatilho]);

  // Trocar de conversa: foco no campo, sem abrir o teclado do celular sozinho.
  useEffect(() => {
    const el = textoRef.current;
    if (!el) return;
    setCursor(el.value.length);
    // Rascunho que termina em "@" ou "/" não abre a lista sozinho.
    setFechadaEm(gatilhoNoCursor(el.value, el.value.length)?.inicio ?? null);
    el.setSelectionRange(el.value.length, el.value.length);
    if (!toque()) el.focus();
  }, [conversaId, sinalFoco]);

  // O ditado pertence à conversa em que começou.
  useEffect(
    () => () => {
      ditadoRef.current?.parar();
      setDitando(false);
      setAviso(null);
    },
    [conversaId],
  );

  useLayoutEffect(() => {
    const posicao = cursorPedido.current;
    if (posicao === null) return;
    cursorPedido.current = null;
    textoRef.current?.setSelectionRange(posicao, posicao);
  });

  // Largura mudou (painel, janela, um andar para dois): o texto quebra diferente.
  useEffect(() => {
    const el = textoRef.current;
    if (!el) return;
    const observador = new ResizeObserver(() => setLargura(el.clientWidth));
    observador.observe(el);
    return () => observador.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = textoRef.current;
    if (!el) return;
    if (rascunho.length === 0) {
      el.style.height = "";
      el.style.overflowY = "hidden";
      setAlto(false);
      return;
    }
    // Mede sem animação e volta para a altura anterior antes de ir para a nova.
    const antes = el.style.height;
    el.style.transition = "none";
    el.style.height = "0px";
    const cheio = el.scrollHeight;
    el.style.height = antes;
    void el.offsetHeight;
    el.style.transition = "";
    const estilo = getComputedStyle(el);
    // Uma linha com o respiro: a mesma altura dos botões.
    const umaLinha = parseFloat(estilo.lineHeight) + parseFloat(estilo.paddingTop) + parseFloat(estilo.paddingBottom);
    const teto = Math.max(umaLinha * 3, Math.round((window.visualViewport?.height ?? window.innerHeight) / 3));
    el.style.height = `${Math.min(Math.max(umaLinha, cheio), teto)}px`;
    el.style.overflowY = cheio > teto ? "auto" : "hidden";
    // Sobe para dois andares na segunda linha; só volta quando o texto fica curto, para não piscar.
    if (cheio > umaLinha + 4 || rascunho.includes("\n")) setAlto(true);
    else if (rascunho.length < 20) setAlto(false);
  }, [rascunho, alto, largura]);

  // O destaque das skills fica numa camada atrás do texto e rola junto com ele.
  const acompanharRolagem = () => {
    if (espelhoRef.current && textoRef.current) espelhoRef.current.scrollTop = textoRef.current.scrollTop;
  };
  useLayoutEffect(acompanharRolagem);

  // Colar um arquivo com o foco fora de qualquer campo também anexa.
  useEffect(() => {
    if (compacto) return;
    const colar = (e: ClipboardEvent) => {
      const onde = e.target as HTMLElement | null;
      if (e.defaultPrevented || onde?.closest("input, textarea, [contenteditable], [role=dialog]")) return;
      const arquivos = Array.from(e.clipboardData?.files ?? []);
      if (arquivos.length) anexarArquivos(conversaId, arquivos);
    };
    document.addEventListener("paste", colar);
    return () => document.removeEventListener("paste", colar);
  }, [conversaId, compacto]);

  useCampoAcimaDoTeclado(raizRef);

  const enviar = () => {
    if (subindo) return setAviso("Espere o arquivo terminar de subir.");
    if (!podeEnviar) return;
    ditadoRef.current?.parar();
    setDitando(false);
    setAviso(null);
    enviarComAnexos(conversaId, rascunho);
    setAlto(false);
    focar();
  };

  useEffect(() => {
    if (!subindo) setAviso((a) => (a === "Espere o arquivo terminar de subir." ? null : a));
  }, [subindo]);

  const aoTeclar = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Acento e escrita asiática ainda sendo compostos: o Enter é do teclado, não daqui.
    if (e.nativeEvent.isComposing) return;
    if (lista) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setFechadaEm(lista.inicio);
        return;
      }
      if (sugestoes.length) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const passo = e.key === "ArrowDown" ? 1 : -1;
          setAtivo((i) => (i + passo + sugestoes.length) % sugestoes.length);
          return;
        }
        if ((e.key === "Enter" && !e.shiftKey) || (e.key === "Tab" && !e.shiftKey)) {
          e.preventDefault();
          sugestoes[Math.min(ativo, sugestoes.length - 1)].escolher();
          return;
        }
      }
    }
    if (e.key === "Escape") {
      if (ditando) alternarDitado();
      else if (citacao && !temTexto) definirCitacao(null);
      else return;
      e.stopPropagation();
      return;
    }
    if (e.key !== "Enter") return;
    // No celular, Enter quebra a linha: quem envia é o botão.
    if (toque() && !e.ctrlKey && !e.metaKey) return;
    if (enviarComEnter ? !e.shiftKey && !e.ctrlKey && !e.metaKey : e.ctrlKey || e.metaKey) {
      e.preventDefault();
      enviar();
    }
  };

  /** Digita o "@" ou a "/" pela pessoa, para a lista abrir. */
  const digitarSinal = (sinal: "@" | "/") => {
    const posicao = textoRef.current?.selectionStart ?? rascunho.length;
    const antes = rascunho.slice(0, posicao);
    const novo = `${antes}${antes && !/\s$/.test(antes) ? " " : ""}${sinal}`;
    setFechadaEm(null);
    setFocado(true);
    escrever(novo + rascunho.slice(posicao), novo.length);
    window.setTimeout(() => focar(novo.length), 0);
  };

  const itensDoMais: ItemMenu[] = [
    { rotulo: "Anexar arquivo", icone: <Paperclip size={15} />, aoClicar: () => arquivoRef.current?.click() },
    { rotulo: "Usar uma skill", icone: <Sparkles size={15} />, direita: <kbd className="tecla">/</kbd>, aoClicar: () => digitarSinal("/") },
    ...(haOutrosBots
      ? [{ rotulo: "Chamar um bot", icone: <AtSign size={15} />, direita: <kbd className="tecla">@</kbd>, aoClicar: () => digitarSinal("@") }]
      : []),
    { rotulo: "Criar uma rotina", icone: <Clock size={15} />, aoClicar: () => escrever(PEDIDO_DE_ROTINA) },
    { rotulo: "Conectar aplicativos", icone: <LayoutGrid size={15} />, aoClicar: () => useLoja.setState({ modalConectores: true }) },
    { tipo: "divisor" },
    grupo
      ? { rotulo: "Editar este grupo", icone: <Users size={15} />, aoClicar: () => useLoja.getState().editarGrupo(grupo.id) }
      : { rotulo: "Criar um grupo", icone: <Users size={15} />, aoClicar: () => useLoja.getState().editarGrupo(null) },
  ];

  const parar = ocupado && !temConteudo && !ditando;
  // Com texto escrito o botão principal envia: parar toma o lugar do microfone, do mesmo tamanho.
  const pararAoLado = ocupado && temConteudo && !ditando;
  const voz = !parar && !temConteudo && !!bot && !compacto;
  const acao = parar
    ? { rotulo: "Parar resposta", teclas: undefined, fazer: () => void pararConversa(conversaId) }
    : voz
      ? { rotulo: "Conversar por voz", teclas: undefined, fazer: abrirVoz }
      : {
          rotulo: subindo ? "Enviar (esperando o arquivo)" : "Enviar mensagem",
          teclas: enviarComEnter ? ["Enter"] : ["Ctrl", "Enter"],
          fazer: enviar,
        };
  const desligado = !parar && !voz && !podeEnviar;

  return (
    <div
      ref={raizRef}
      className={["tb-compositor-wrap", compacto ? "tb-compositor-wrap--compacto" : ""].filter(Boolean).join(" ")}
      style={estiloDeDestaque(corBot, destaque)}
    >
      {!compacto && (
        <SoltarArquivo
          origem={raizRef}
          nome={nomeAlvo}
          quem={bot ? { forma: formaSegura(bot.forma), cor: bot.cor } : null}
          aoSoltar={(arquivos) => anexarArquivos(conversaId, arquivos)}
        />
      )}
      {grupo && <VezNoGrupo grupo={grupo} />}

      <div role="status" aria-live="polite">
        <AvisoDaTroca conversaId={conversaId} />
        {aviso && (
          <div className="tb-compositor__aviso">
            <span>{aviso}</span>
            <BotaoIcone rotulo="Fechar aviso" tamanho={24} onClick={() => setAviso(null)}>
              <X size={14} />
            </BotaoIcone>
          </div>
        )}
      </div>

      <div className="tb-compositor__base">
        {lista && (
          <ListaDeSugestoes
            id={idLista}
            rotulo={lista.tipo === "@" ? "Bots para chamar" : "Skills e atalhos"}
            itens={sugestoes}
            ativo={Math.min(ativo, Math.max(0, sugestoes.length - 1))}
            aoAtivar={setAtivo}
            vazio={lista.tipo === "@" ? "Nenhum bot com esse nome." : "Nenhuma skill nem atalho com esse nome."}
          />
        )}

        <div
          className={[
            "tb-compositor",
            alto ? "tb-compositor--alto" : "",
            ditando ? "tb-compositor--ditando" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          onClick={(e) => e.target === e.currentTarget && focar()}
        >
          {citacao && (
            <div className="tb-compositor__citacao">
              <span className="tb-compositor__citacao-texto">
                <span className="sr-only">Respondendo a: </span>
                {citacao.texto}
              </span>
              <BotaoIcone rotulo="Remover citação" tamanho={24} onClick={() => definirCitacao(null)}>
                <X size={14} />
              </BotaoIcone>
            </div>
          )}

          {envios.length > 0 && <BandejaDeAnexos envios={envios} />}

          <div className="tb-compositor__linha">
            <input
              ref={arquivoRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                anexarArquivos(conversaId, Array.from(e.target.files ?? []));
                e.target.value = "";
                focar();
              }}
            />

            <div className="tb-compositor__mais">
              <Menu
                lado="top"
                alinhar="start"
                largura={232}
                gatilho={
                  <BotaoIcone rotulo="Anexar e mais opções" variante="suave" tamanho={30} className="tb-compositor__botao">
                    <Plus size={16} />
                  </BotaoIcone>
                }
                itens={itensDoMais}
              />
            </div>

            <div className="tb-compositor__area">
              {pedacos && (
                <div ref={espelhoRef} className="tb-compositor__texto tb-compositor__espelho" style={{ width: largura || undefined }} aria-hidden="true">
                  {pedacos.map((p, i) => (p.skill ? <mark key={i}>{p.texto}</mark> : p.texto))}
                </div>
              )}
              <textarea
                ref={textoRef}
                rows={1}
                value={rascunho}
                onChange={(e) => {
                  setCursor(e.target.selectionStart);
                  setFechadaEm(null);
                  atualizarRascunho(conversaId, e.target.value);
                }}
                onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
                onScroll={acompanharRolagem}
                onKeyDown={aoTeclar}
                onFocus={() => setFocado(true)}
                onBlur={() => setFocado(false)}
                onPaste={(e) => {
                  const arquivos = Array.from(e.clipboardData.files);
                  if (!arquivos.length) return;
                  e.preventDefault();
                  anexarArquivos(conversaId, arquivos);
                }}
                placeholder={ditando ? "Pode falar" : exemploDoCampo(nomeAlvo, largura, ocupado && !!bot)}
                aria-label={`Mensagem para ${nomeAlvo}`}
                aria-autocomplete="list"
                aria-controls={lista ? idLista : undefined}
                aria-activedescendant={lista && sugestoes.length ? idDaSugestao(idLista, Math.min(ativo, sugestoes.length - 1)) : undefined}
                spellCheck={corretor}
                className="tb-compositor__texto rolavel"
              />
            </div>

            <IaDaConversa conversaId={conversaId} ocupado={ocupado} compacto={compacto} aoFechar={() => !toque() && focar()} />

            <div className="tb-compositor__mic">
              {pararAoLado ? (
                <Dica texto="Parar resposta">
                  <BotaoIcone rotulo="Parar resposta" tamanho={30} className="tb-compositor__botao" onClick={() => void pararConversa(conversaId)}>
                    <Square size={11} fill="currentColor" />
                  </BotaoIcone>
                </Dica>
              ) : (
                podeDitar && (
                  <Dica texto={ditando ? "Parar o ditado" : "Ditar"}>
                    <BotaoIcone
                      rotulo={ditando ? "Parar o ditado" : "Ditar"}
                      aria-pressed={ditando}
                      tamanho={30}
                      className={["tb-compositor__botao", ditando ? "tb-compositor__mic-ativo" : ""].join(" ")}
                      onClick={alternarDitado}
                    >
                      <Mic size={16} />
                    </BotaoIcone>
                  </Dica>
                )
              )}
            </div>

            <Dica texto={acao.rotulo} teclas={acao.teclas}>
              <button
                type="button"
                aria-label={acao.rotulo}
                aria-disabled={desligado}
                className="tb-compositor__principal"
                data-acao={parar ? "parar" : voz ? "voz" : "enviar"}
                onClick={acao.fazer}
              >
                <ArrowUp className="tb-compositor__ic-enviar" size={17} strokeWidth={2.2} />
                <Square className="tb-compositor__ic-parar" size={11} fill="currentColor" />
                <AudioLines className="tb-compositor__ic-voz" size={16} />
              </button>
            </Dica>
          </div>
        </div>
      </div>
    </div>
  );
}
