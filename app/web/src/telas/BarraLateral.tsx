import { useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import {
  ChevronRight,
  LayoutGrid,
  PanelLeft,
  Pin,
  Search,
  X,
} from "lucide-react";
import type { Bot, Grupo } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { AvatarGrupo } from "@/componentes/AvatarGrupo";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Dica } from "@/componentes/Dica";
import { IconeApps } from "@/componentes/IconeApps";
import { BotaoNovo } from "./lateral/BotaoNovo";
import { LinhaParaVoce } from "./lateral/LinhaParaVoce";
import { LinhaSkills } from "./lateral/LinhaSkills";
import { useMenusDaLateral } from "./lateral/useMenusDaLateral";
import { MenuDeContexto } from "@/componentes/MenuDeContexto";
import { botIdDaConversa } from "@/estado/botDaConversa";
import { useLoja } from "@/estado/loja";
import { BlocoDaPessoa } from "@/telas/equipe/BlocoDaPessoa";
import { FaltaPouco } from "@/telas/comeco/FaltaPouco";
import { estadoParaHumor, ordenarBotsVisiveis, textoDePrevia } from "@/estado/util";
import "./BarraLateral.css";

interface PreviaFlutuante {
  icone: ReactNode;
  nome: string;
  texto: string;
  top: number;
}

/** Onde o bot vai cair se for solto agora. */
type Alvo =
  | { tipo: "bot"; id: string; depois: boolean }
  | { tipo: "secao"; id: string | null }
  | { tipo: "ocultos" };

const CHAVE_FECHADAS = "timobot.secoesFechadas";
const OCULTOS = "ocultos";

function lerFechadas(): string[] {
  try {
    const lista = JSON.parse(localStorage.getItem(CHAVE_FECHADAS) ?? `["${OCULTOS}"]`) as unknown;
    return Array.isArray(lista) ? lista.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [OCULTOS];
  }
}

/** Cartãozinho branco que acompanha o mouse enquanto o bot é arrastado. */
function vestirArraste(e: DragEvent<HTMLElement>, nome: string) {
  const desenho = e.currentTarget.querySelector("svg");
  if (!desenho) return;
  const cartao = document.createElement("div");
  cartao.className = "tb-arraste";
  const avatar = desenho.cloneNode(true) as SVGElement;
  avatar.setAttribute("width", "56");
  avatar.setAttribute("height", "56");
  const rotulo = document.createElement("span");
  rotulo.textContent = nome;
  cartao.append(avatar, rotulo);
  document.body.append(cartao);
  e.dataTransfer.setDragImage(cartao, 32, 68);
  e.dataTransfer.effectAllowed = "move";
  window.setTimeout(() => cartao.remove(), 0);
}

export function BarraLateral() {
  const modo = useLoja((s) => s.preferencias.lateral);
  const bots = useLoja((s) => s.bots);
  const grupos = useLoja((s) => s.grupos);
  const secoes = useLoja((s) => s.secoes);
  const conversaAtivaId = useLoja((s) => s.conversaAtivaId);
  // Numa conversa extra, o marcado na lista é o bot dono dela.
  const ativaId = useLoja((s) => botIdDaConversa(s.conversaAtivaId, s.conversas) ?? s.conversaAtivaId);
  const felizAtePorBot = useLoja((s) => s.felizAtePorBot);
  const nascendoPorBot = useLoja((s) => s.nascendoPorBot);
  const menuMovelAberto = useLoja((s) => s.menuMovelAberto);
  const avisoDispensado = useLoja((s) => s.avisoLateralDispensado);

  const selecionarConversa = useLoja((s) => s.selecionarConversa);
  const abrirBot = useLoja((s) => s.abrirBot);
  const ciclarLateral = useLoja((s) => s.ciclarLateral);
  const atualizarBot = useLoja((s) => s.atualizarBot);
  const [previa, setPrevia] = useState<PreviaFlutuante | null>(null);
  const [arrastandoId, setArrastandoId] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<Alvo | null>(null);
  const moverBot = useLoja((s) => s.moverBot);
  const [fechadas, setFechadas] = useState<string[]>(lerFechadas);
  const timerPreviaRef = useRef<number | null>(null);

  const { principal, fixados, comuns } = useMemo(() => ordenarBotsVisiveis(bots), [bots]);
  const outros = useMemo(() => [...fixados, ...comuns], [fixados, comuns]);
  const semSecao = useMemo(
    () => outros.filter((b) => !b.secaoId || !secoes.some((s) => s.id === b.secaoId)),
    [outros, secoes],
  );
  const botsOcultos = useMemo(() => bots.filter((b) => b.oculto), [bots]);

  const alternarFechada = (id: string) => {
    setFechadas((atual) => {
      const nova = atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id];
      try {
        localStorage.setItem(CHAVE_FECHADAS, JSON.stringify(nova));
      } catch {
        // Sem armazenamento: vale só até fechar a janela.
      }
      return nova;
    });
  };

  /* ---------- Prévia ao passar o mouse no trilho ---------- */

  const abrirPrevia = (el: HTMLElement, dados: Omit<PreviaFlutuante, "top">) => {
    if (timerPreviaRef.current) window.clearTimeout(timerPreviaRef.current);
    const topo = el.getBoundingClientRect().top;
    timerPreviaRef.current = window.setTimeout(() => {
      setPrevia({ ...dados, top: Math.max(12, Math.min(window.innerHeight - 92, topo - 11)) });
    }, 270);
  };

  const fecharPrevia = () => {
    if (timerPreviaRef.current) window.clearTimeout(timerPreviaRef.current);
    setPrevia(null);
  };

  /* ---------- Arrastar ---------- */

  const terminarArraste = () => {
    setArrastandoId(null);
    setAlvo(null);
  };

  const soltar = (e: DragEvent, destino: Alvo) => {
    e.preventDefault();
    e.stopPropagation();
    const id = arrastandoId;
    terminarArraste();
    if (!id) return;
    if (destino.tipo === "ocultos") {
      void atualizarBot(id, { oculto: true });
    } else if (destino.tipo === "secao") {
      void moverBot(id, { secaoId: destino.id });
    } else if (destino.id !== id) {
      const vizinho = bots.find((b) => b.id === destino.id);
      if (vizinho) {
        void moverBot(id, { secaoId: vizinho.secaoId, perto: { id: vizinho.id, depois: destino.depois } });
      }
    }
  };

  const pairar = (e: DragEvent, destino: Alvo) => {
    if (!arrastandoId) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    if (JSON.stringify(destino) !== JSON.stringify(alvo)) setAlvo(destino);
  };

  const pontoNoBot = (e: DragEvent<HTMLElement>, botId: string): Alvo => {
    const caixa = e.currentTarget.getBoundingClientRect();
    return { tipo: "bot", id: botId, depois: e.clientY > caixa.top + caixa.height / 2 };
  };

  const eventosDeArraste = (bot: Bot) => ({
    draggable: true,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      fecharPrevia();
      vestirArraste(e, bot.nome);
      setArrastandoId(bot.id);
    },
    onDragOver: (e: DragEvent<HTMLElement>) => pairar(e, pontoNoBot(e, bot.id)),
    onDrop: (e: DragEvent<HTMLElement>) => soltar(e, pontoNoBot(e, bot.id)),
    onDragEnd: terminarArraste,
  });

  const classesDeArraste = (bot: Bot, base: string) => [
    arrastandoId === bot.id ? `${base}--arrastando` : "",
    alvo?.tipo === "bot" && alvo.id === bot.id && arrastandoId !== bot.id
      ? alvo.depois
        ? `${base}--soltar-depois`
        : `${base}--soltar-antes`
      : "",
  ];

  const { menuDoBot, menuDoGrupo, menuDaSecao, dialogos } = useMenusDaLateral(outros);

  /* ---------- Peças ---------- */

  const humorDo = (bot: Bot) =>
    estadoParaHumor(bot.estado, ativaId === bot.id, felizAtePorBot[bot.id] ?? 0);

  const recorte = (ativo: boolean) => (ativo ? "var(--fundo-ativo)" : "var(--fundo-lateral)");

  const quadradoDoBot = (bot: Bot) => {
    const ativo = ativaId === bot.id;
    return (
      <MenuDeContexto key={bot.id} itens={menuDoBot(bot)}>
        <button
          type="button"
          {...(bot.principal ? {} : eventosDeArraste(bot))}
          onMouseEnter={(e) =>
            abrirPrevia(e.currentTarget, {
              icone: <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={20} humor="descanso" reage={false} />,
              nome: bot.nome,
              texto: textoDePrevia(bot.ultima?.texto) || bot.resumo || "Nenhuma mensagem ainda.",
            })
          }
          onMouseLeave={fecharPrevia}
          onContextMenu={fecharPrevia}
          onClick={() => {
            fecharPrevia();
            void abrirBot(bot.id);
          }}
          aria-label={bot.naoLidas > 0 ? `${bot.nome}, não lido` : bot.nome}
          aria-current={ativo ? "page" : undefined}
          className={["tb-trilho-bot", ativo ? "tb-trilho-bot--ativo" : "", ...classesDeArraste(bot, "tb-trilho-bot")]
            .filter(Boolean)
            .join(" ")}
        >
          <AvatarBot
            forma={bot.forma}
            cor={bot.cor}
            tamanho={34}
            humor={humorDo(bot)}
            aoNascer={!!nascendoPorBot[bot.id]}
            seloPrincipal={bot.principal}
            pontoNaoLida={bot.naoLidas > 0}
            fundoRecorte={recorte(ativo)}
          />
        </button>
      </MenuDeContexto>
    );
  };

  const linhaDoBot = (bot: Bot) => {
    const ativo = ativaId === bot.id;
    const rascunho = !ativo && bot.rascunho.trim();
    const texto = bot.estado === "esperando" ? "Esperando você" : rascunho
      ? `Rascunho: ${rascunho}`
      : bot.estado === "preparando"
        ? ""
        : bot.estado === "trabalhando" && bot.atividade
          ? bot.atividade
          : textoDePrevia(bot.ultima?.texto) || bot.resumo || "Sem mensagens ainda";

    return (
      <MenuDeContexto key={bot.id} itens={menuDoBot(bot)}>
        <button
          type="button"
          {...(bot.principal ? {} : eventosDeArraste(bot))}
          onClick={() => void abrirBot(bot.id)}
          aria-current={ativo ? "page" : undefined}
          className={["tb-linha-bot", ativo ? "tb-linha-bot--ativo" : "", ...classesDeArraste(bot, "tb-linha-bot")]
            .filter(Boolean)
            .join(" ")}
        >
          <AvatarBot
            forma={bot.forma}
            cor={bot.cor}
            tamanho={34}
            humor={humorDo(bot)}
            aoNascer={!!nascendoPorBot[bot.id]}
            seloPrincipal={bot.principal}
            fundoRecorte={recorte(ativo)}
          />
          <span className="tb-linha-bot__textos">
            <span className="tb-linha-bot__nome">
              <span>{bot.nome}</span>
              {bot.fixado && <Pin size={11} className="tb-linha-bot__pin" aria-label="Fixado" />}
            </span>
            {texto && <span className={bot.estado === "esperando" ? "tb-linha-bot__previa tb-linha-bot__previa--esperando" : "tb-linha-bot__previa"}>{texto}</span>}
          </span>
          {bot.naoLidas > 0 && <span className="tb-linha-bot__ponto" aria-label="Não lido" />}
        </button>
      </MenuDeContexto>
    );
  };

  /** O bot principal abre a lista, grande e no centro: é o rosto do espaço. */
  const blocoDoPrincipal = (bot: Bot) => {
    const ativo = ativaId === bot.id;
    const situacao = bot.estado === "esperando" ? "Esperando você" : bot.estado === "trabalhando" ? bot.atividade : "";
    return (
      <MenuDeContexto itens={menuDoBot(bot)}>
        <button
          type="button"
          onClick={() => void abrirBot(bot.id)}
          aria-current={ativo ? "page" : undefined}
          aria-label={[bot.nome, situacao, bot.naoLidas > 0 ? "não lido" : ""].filter(Boolean).join(", ")}
          title={situacao || undefined}
          className={["tb-principal-bloco", ativo ? "tb-principal-bloco--ativo" : ""].filter(Boolean).join(" ")}
        >
          <AvatarBot
            forma={bot.forma}
            cor={bot.cor}
            tamanho={56}
            humor={humorDo(bot)}
            aoNascer={!!nascendoPorBot[bot.id]}
            seloPrincipal
            pontoNaoLida={bot.naoLidas > 0}
            fundoRecorte={recorte(ativo)}
          />
          <span className="tb-principal-bloco__nome">{bot.nome}</span>
        </button>
      </MenuDeContexto>
    );
  };

  const linhaDoGrupo = (g: Grupo) => {
    const ativo = conversaAtivaId === g.id;
    const rascunho = !ativo && g.rascunho.trim();
    return (
      <MenuDeContexto key={g.id} itens={menuDoGrupo(g)}>
        <button
          type="button"
          onClick={() => void selecionarConversa(g.id)}
          aria-current={ativo ? "page" : undefined}
          className={["tb-linha-bot", ativo ? "tb-linha-bot--ativo" : ""].join(" ")}
        >
          <AvatarGrupo membros={g.membros} tamanho={34} fundoRecorte={recorte(ativo)} />
          <span className="tb-linha-bot__textos">
            <span className="tb-linha-bot__nome">
              <span>{g.nome}</span>
            </span>
            <span className="tb-linha-bot__previa">
              {rascunho ? `Rascunho: ${rascunho}` : textoDePrevia(g.ultima?.texto) || `${g.membros.length} bots`}
            </span>
          </span>
          {g.naoLidas > 0 && <span className="tb-linha-bot__ponto" aria-label="Não lido" />}
        </button>
      </MenuDeContexto>
    );
  };

  const cabecaDaSecao = (id: string, nome: string, total: number) => {
    const fechada = fechadas.includes(id);
    return (
      <button
        type="button"
        className="tb-secao__cabeca"
        aria-expanded={!fechada}
        onClick={() => alternarFechada(id)}
      >
        <span className="tb-secao__nome">{nome}</span>
        <ChevronRight size={13} className="tb-secao__seta" aria-hidden="true" />
        {fechada && total > 0 && <span className="tb-secao__total">{total}</span>}
      </button>
    );
  };

  const ocultosAbertos = !fechadas.includes(OCULTOS);

  const sozinho = !!principal && outros.length + grupos.length === 0;
  const botaoAbrir = (variante: "flutuante" | "fantasma") => (
    <Dica texto="Abrir barra lateral" teclas={["Ctrl", "\\"]} lado="right">
      <BotaoIcone
        rotulo="Abrir barra lateral"
        variante={variante}
        tamanho={variante === "flutuante" ? 34 : 36}
        onClick={ciclarLateral}
      >
        <PanelLeft size={17} strokeWidth={1.6} />
      </BotaoIcone>
    </Dica>
  );

  return (
    <>
      {menuMovelAberto && (
        <div
          className="tb-lateral-backdrop"
          onClick={() => useLoja.setState({ menuMovelAberto: false })}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Barra lateral de bots"
        className={["tb-lateral", `tb-lateral--${modo}`, menuMovelAberto ? "tb-lateral--movel-aberta" : ""]
          .filter(Boolean)
          .join(" ")}
      >
        <div className="tb-lateral__miolo">
          {modo === "trilho" && !menuMovelAberto ? (
            <div className="tb-trilho">
              <LinhaParaVoce trilho />
              <LinhaSkills trilho />
              <div className="tb-trilho__lista rolavel">
                {principal && quadradoDoBot(principal)}
                {principal && (outros.length > 0 || grupos.length > 0) && <div className="tb-trilho__divisor" />}
                {semSecao.map(quadradoDoBot)}
                {secoes.map((s) => outros.filter((b) => b.secaoId === s.id).map(quadradoDoBot))}
                {grupos.map((g) => {
                  const ativo = conversaAtivaId === g.id;
                  return (
                    <MenuDeContexto key={g.id} itens={menuDoGrupo(g)}>
                      <button
                        type="button"
                        className={["tb-trilho-bot", ativo ? "tb-trilho-bot--ativo" : ""].join(" ")}
                        onMouseEnter={(e) =>
                          abrirPrevia(e.currentTarget, {
                            icone: <AvatarGrupo membros={g.membros} tamanho={20} fundoRecorte="var(--fundo-elevado)" />,
                            nome: g.nome,
                            texto: textoDePrevia(g.ultima?.texto) || "Nenhuma mensagem ainda.",
                          })
                        }
                        onMouseLeave={fecharPrevia}
                        onContextMenu={fecharPrevia}
                        onClick={() => {
                          fecharPrevia();
                          void selecionarConversa(g.id);
                        }}
                        aria-label={g.nome}
                        aria-current={ativo ? "page" : undefined}
                      >
                        <AvatarGrupo
                          membros={g.membros}
                          tamanho={34}
                          pontoNaoLida={g.naoLidas > 0}
                          fundoRecorte={recorte(ativo)}
                        />
                      </button>
                    </MenuDeContexto>
                  );
                })}
              </div>

              {sozinho && <div className="tb-trilho__topo">{botaoAbrir("flutuante")}</div>}

              <div className="tb-trilho__rodape">
                {!sozinho && botaoAbrir("fantasma")}
                <BotaoNovo variante="fantasma" lado="right" />
                <Dica texto="Buscar" teclas={["Ctrl", "K"]} lado="right">
                  <BotaoIcone rotulo="Buscar" tamanho={36} onClick={() => useLoja.setState({ modalBusca: true })}>
                    <Search size={16} strokeWidth={1.7} />
                  </BotaoIcone>
                </Dica>
                <Dica texto="Conectar aplicativos" lado="right">
                  <BotaoIcone
                    rotulo="Conectar aplicativos"
                    tamanho={36}
                    onClick={() => useLoja.setState({ modalConectores: true })}
                  >
                    <IconeApps />
                  </BotaoIcone>
                </Dica>
                <BlocoDaPessoa compacto />
              </div>
            </div>
          ) : (
            <div className="tb-aberta">
              <div className="tb-aberta__topo">
                <Dica texto="Ocultar barra lateral" teclas={["Ctrl", "\\"]} lado="right">
                  <BotaoIcone
                    rotulo="Ocultar barra lateral"
                    tamanho={36}
                    onClick={() => {
                      if (menuMovelAberto) useLoja.setState({ menuMovelAberto: false });
                      else ciclarLateral();
                    }}
                  >
                    <PanelLeft size={17} strokeWidth={1.6} />
                  </BotaoIcone>
                </Dica>
                <div className="tb-aberta__topo-dir">
                  <Dica texto="Buscar" teclas={["Ctrl", "K"]} lado="bottom">
                    <BotaoIcone
                      rotulo="Buscar"
                      variante="flutuante"
                      tamanho={36}
                      onClick={() => useLoja.setState({ modalBusca: true })}
                    >
                      <Search size={16} strokeWidth={1.7} />
                    </BotaoIcone>
                  </Dica>
                  <BotaoNovo variante="flutuante" lado="bottom" />
                </div>
              </div>

              <LinhaParaVoce />
              <LinhaSkills />
              <div
                className="tb-aberta__lista rolavel"
                onDragOver={(e) => pairar(e, { tipo: "secao", id: null })}
                onDrop={(e) => soltar(e, { tipo: "secao", id: null })}
              >
                {principal && blocoDoPrincipal(principal)}
                <div className="tb-aberta__bots">{semSecao.map(linhaDoBot)}</div>

                {secoes.map((secao) => {
                  const daSecao = outros.filter((b) => b.secaoId === secao.id);
                  return (
                    <div
                      key={secao.id}
                      className={[
                        "tb-secao",
                        alvo?.tipo === "secao" && alvo.id === secao.id ? "tb-secao--alvo" : "",
                      ].join(" ")}
                      onDragOver={(e) => pairar(e, { tipo: "secao", id: secao.id })}
                      onDrop={(e) => soltar(e, { tipo: "secao", id: secao.id })}
                    >
                      <MenuDeContexto itens={menuDaSecao(secao)}>
                        {cabecaDaSecao(secao.id, secao.nome, daSecao.length)}
                      </MenuDeContexto>
                      {!fechadas.includes(secao.id) &&
                        (daSecao.length > 0 ? (
                          daSecao.map(linhaDoBot)
                        ) : (
                          <div className="tb-secao__vazia">Arraste bots para cá</div>
                        ))}
                    </div>
                  );
                })}

                {grupos.length > 0 && (
                  <div className="tb-secao">
                    {cabecaDaSecao("grupos", "Grupos", grupos.length)}
                    {!fechadas.includes("grupos") && grupos.map(linhaDoGrupo)}
                  </div>
                )}

                {(botsOcultos.length > 0 || arrastandoId) && (
                  <div
                    className={["tb-secao", alvo?.tipo === "ocultos" ? "tb-secao--alvo" : ""].join(" ")}
                    onDragOver={(e) => pairar(e, { tipo: "ocultos" })}
                    onDrop={(e) => soltar(e, { tipo: "ocultos" })}
                  >
                    {cabecaDaSecao(OCULTOS, "Bots ocultos", botsOcultos.length)}
                    {arrastandoId ? (
                      <div className="tb-secao__vazia">Arraste bots para cá</div>
                    ) : (
                      ocultosAbertos && botsOcultos.map(linhaDoBot)
                    )}
                  </div>
                )}
              </div>

              <FaltaPouco>
                {!avisoDispensado && (
                  <div className="tb-modelos-linha">
                    <button type="button" onClick={() => useLoja.setState({ modalModelos: true })}>
                      <LayoutGrid size={16} /> Ver modelos
                    </button>
                    <button
                      type="button"
                      className="tb-icone-btn" title="Dispensar aviso"
                      aria-label="Dispensar aviso"
                      onClick={() => {
                        try {
                          localStorage.setItem("timobot.avisoLateral", "1");
                        } catch {
                          // ignora
                        }
                        useLoja.setState({ avisoLateralDispensado: true });
                      }}
                    >
                      <X size={15} />
                    </button>
                  </div>
                )}
              </FaltaPouco>

              <div className="tb-aberta__rodape">
                <BlocoDaPessoa />
                <Dica texto="Conectar aplicativos">
                  <BotaoIcone
                    rotulo="Conectar aplicativos"
                    variante="flutuante"
                    tamanho={36}
                    onClick={() => useLoja.setState({ modalConectores: true })}
                  >
                    <IconeApps />
                  </BotaoIcone>
                </Dica>
              </div>
            </div>
          )}
        </div>
      </aside>

      {previa && modo === "trilho" && (
        <div className="tb-previa-trilho" style={{ top: previa.top }} role="tooltip">
          <div className="tb-previa-trilho__topo">
            {previa.icone}
            <span className="tb-previa-trilho__nome">{previa.nome}</span>
          </div>
          <div className="tb-previa-trilho__texto">{previa.texto}</div>
        </div>
      )}

      {dialogos}
    </>
  );
}
