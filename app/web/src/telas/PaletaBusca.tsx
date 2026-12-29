import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, CornerDownLeft, RotateCw, Search, X } from "lucide-react";
import { Avatar } from "@/avatar/Avatar";
import type { Humor } from "@/avatar/boneco";
import { coresDoPersonagem, usarEscuro } from "@/avatar/tema";
import { AvatarBot } from "@/componentes/AvatarBot";
import { AvatarGrupo } from "@/componentes/AvatarGrupo";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Modal } from "@/componentes/Modal";
import { useLoja } from "@/estado/loja";
import { formaSegura } from "@/estado/util";
import type { AchadoNaBusca } from "@comum/paravoce";
import { usePapel } from "./ajustes/papel";
import { filtrar, semAcento } from "./CampoMensagem.logica";
import { virtual } from "./conversa/Abas.logica";
import { abrirNaMensagem } from "./PaletaBusca.abrir";
import { MINIMO_DE_LETRAS, useAchados } from "./PaletaBusca.conversas";
import { abrirBusca, useEscopoDaBusca } from "./PaletaBusca.estado";
import { itensDaPaleta } from "./PaletaBusca.itens";
import { pedacosDoTrecho, quandoFoi } from "./PaletaBusca.trecho";
import "./PaletaBusca.css";

export function PaletaBusca() {
  const aberto = useLoja((s) => s.modalBusca);
  const escopo = useEscopoDaBusca((s) => s.conversaId);

  useAtalhoDaConversa();

  // Fechou: o próximo Ctrl+K volta a procurar em tudo.
  useEffect(() => {
    if (!aberto && escopo) useEscopoDaBusca.setState({ conversaId: null });
  }, [aberto]);

  return (
    <Modal
      aberto={aberto}
      aoMudarAberto={(v) => !v && useLoja.setState({ modalBusca: false })}
      titulo={escopo ? "Procurar nesta conversa" : "Busca"}
      ocultarCabecalho
      largura={600}
      altura={600}
      semPadding
      alinharTopo
      className="tb-paleta-modal"
    >
      {aberto && <Paleta escopo={escopo} />}
    </Modal>
  );
}

/** Ctrl+F procura só na conversa que está na tela; fora dela, fica com o navegador. */
function useAtalhoDaConversa() {
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "f" || e.defaultPrevented) return;
      const s = useLoja.getState();
      if (!s.conversaAtivaId || s.paginaBotAbertaId || s.itemVisorAbertoId) return;
      const onde = e.target as HTMLElement | null;
      // Terminal e janelas abertas têm a própria busca.
      if (onde?.closest(".xterm") || (!s.modalBusca && document.querySelector('[role="dialog"][data-state="open"]'))) return;
      // Numa conversa que ainda não nasceu não há onde procurar.
      if (virtual(s.conversaAtivaId)) return;
      e.preventDefault();
      abrirBusca(s.conversaAtivaId);
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, []);
}

type Linha =
  | { tipo: "item"; id: string; secao: string; executar: () => void; item: ReturnType<typeof itensDaPaleta>[number] }
  | { tipo: "achado"; id: string; secao: string; executar: () => void; achado: AchadoNaBusca }
  | { tipo: "mais" | "repetir"; id: string; secao: string; executar: () => void };

function Paleta({ escopo }: { escopo: string | null }) {
  const bots = useLoja((s) => s.bots);
  const grupos = useLoja((s) => s.grupos);
  const conversaAtivaId = useLoja((s) => s.conversaAtivaId);
  const conversas = useLoja((s) => s.conversas);
  const itensBiblioteca = useLoja((s) => s.itensBiblioteca);
  const tema = useLoja((s) => s.preferencias.tema);
  const papel = usePapel();

  const [busca, setBusca] = useState("");
  const [ativo, setAtivo] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listaRef = useRef<HTMLDivElement>(null);
  const idLista = useId();
  const q = busca.trim();

  const { achados, estado, temMais, buscandoMais, mais, repetir } = useAchados(busca, escopo, true);

  const extraDoEscopo = conversas.find((c) => c.id === escopo) ?? null;
  const botDoEscopo = bots.find((b) => b.id === (extraDoEscopo?.botId ?? escopo)) ?? null;
  const grupoDoEscopo = grupos.find((g) => g.id === escopo) ?? null;
  const nomeDoEscopo = extraDoEscopo?.titulo ?? botDoEscopo?.nome ?? grupoDoEscopo?.nome ?? null;

  const itens = useMemo(
    () => itensDaPaleta({ papel, fechar: () => useLoja.setState({ modalBusca: false }) }),
    [bots, grupos, conversas, conversaAtivaId, itensBiblioteca, tema, papel],
  );
  const locais = useMemo(() => {
    if (escopo) return [];
    if (!q) return itens.filter((i) => !SO_PELO_NOME.includes(i.secao));
    const t = semAcento(q);
    // Bot e grupo pelo nome e pelo que fazem; o resto também pelo caminho.
    const achou = filtrar(
      itens.filter((i) => semAcento(`${i.titulo} ${i.subtitulo ?? ""} ${i.caminho ?? ""} ${i.outrosNomes ?? ""}`).includes(t)),
      q,
      (i) => `${i.titulo} ${i.outrosNomes ?? ""}`,
    );
    const daBiblioteca = achou.filter((i) => i.secao === "Biblioteca");
    return achou
      .filter((i) => i.secao !== "Biblioteca" || daBiblioteca.indexOf(i) < MAXIMO_DA_BIBLIOTECA)
      .sort((a, b) => ordemDaSecao(a.secao) - ordemDaSecao(b.secao));
  }, [itens, q, escopo]);

  const secaoDasConversas = escopo ? "Nesta conversa" : "Nas conversas";
  const linhas: Linha[] = [
    ...locais.map<Linha>((item) => ({ tipo: "item", id: item.id, secao: item.secao, executar: item.executar, item })),
    ...achados.map<Linha>((a) => ({
      tipo: "achado",
      id: a.mensagemId,
      secao: secaoDasConversas,
      executar: () => abrirNaMensagem(a.conversaId, a.mensagemId),
      achado: a,
    })),
    ...(temMais ? [{ tipo: "mais" as const, id: "mais", secao: secaoDasConversas, executar: mais }] : []),
    ...(estado === "erro" ? [{ tipo: "repetir" as const, id: "repetir", secao: secaoDasConversas, executar: repetir }] : []),
  ];
  const marcado = Math.min(ativo, Math.max(0, linhas.length - 1));

  useEffect(() => {
    inputRef.current?.focus();
  }, [escopo]);
  useEffect(() => {
    void useLoja.getState().carregarBiblioteca();
  }, []);
  useEffect(() => {
    setAtivo(0);
    listaRef.current?.scrollTo({ top: 0 });
  }, [q, escopo]);
  useEffect(() => {
    listaRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [marcado]);

  const aoTeclar = (e: React.KeyboardEvent) => {
    const saltos: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: 6, PageUp: -6 };
    if (e.key in saltos) {
      e.preventDefault();
      setAtivo(Math.max(0, Math.min(linhas.length - 1, marcado + saltos[e.key])));
    } else if (e.key === "Enter") {
      e.preventDefault();
      linhas[marcado]?.executar();
    } else if (e.key === "Backspace" && !busca && escopo) {
      useEscopoDaBusca.setState({ conversaId: null });
    }
  };

  const procurando = estado === "procurando";
  const nada = q.length >= MINIMO_DE_LETRAS && estado === "pronto" && achados.length === 0;
  const esqueleto = procurando && achados.length === 0;
  const vazioTotal = linhas.length === 0 && !esqueleto;
  const resumo =
    q.length < MINIMO_DE_LETRAS || procurando
      ? ""
      : `${achados.length}${temMais ? " ou mais" : ""} ${achados.length === 1 ? "mensagem encontrada" : "mensagens encontradas"}`;

  let secao = "";
  return (
    <div className="tb-paleta" onKeyDown={aoTeclar}>
      <div className="tb-paleta__busca">
        <Search size={17} className="tb-paleta__lupa" aria-hidden="true" />
        {escopo && (
          <button
            type="button"
            className="tb-paleta__escopo"
            aria-label={`Procurando só em ${nomeDoEscopo}. Procurar em tudo`}
            onClick={() => {
              useEscopoDaBusca.setState({ conversaId: null });
              inputRef.current?.focus();
            }}
          >
            <span className="tb-paleta__escopo-nome">{nomeDoEscopo}</span>
            <X size={13} aria-hidden="true" />
          </button>
        )}
        <input
          ref={inputRef}
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          role="combobox"
          aria-expanded="true"
          aria-controls={idLista}
          aria-activedescendant={linhas.length ? `${idLista}-${marcado}` : undefined}
          aria-label={escopo ? `Procurar na conversa com ${nomeDoEscopo}` : "Procurar bots, mensagens, páginas e configurações"}
          placeholder={escopo ? "Procurar aqui" : "Procurar bots, mensagens e mais"}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          className="tb-paleta__input"
        />
        {busca && (
          <BotaoIcone
            rotulo="Limpar"
            tamanho={28}
            className="tb-paleta__limpar"
            onClick={() => {
              setBusca("");
              inputRef.current?.focus();
            }}
          >
            <X size={15} />
          </BotaoIcone>
        )}
        <button type="button" className="tb-paleta__cancelar" onClick={() => useLoja.setState({ modalBusca: false })}>
          Fechar
        </button>
      </div>

      <div ref={listaRef} id={idLista} role="listbox" aria-label="Resultados" aria-busy={procurando} className="tb-paleta__lista rolavel">
        {escopo && q.length < MINIMO_DE_LETRAS && (
          <Recado bot={botDoEscopo} humor="atento" titulo="Procure uma palavra dita aqui" texto="Não precisa acertar os acentos." />
        )}
        {vazioTotal && !escopo && (nada || q.length < MINIMO_DE_LETRAS) && q && (
          <Recado bot={bots.find((b) => b.principal) ?? null} humor="triste" titulo={`Nada com “${q}”`} texto="Tente outra palavra, ou só um pedaço dela." />
        )}
        {nada && escopo && (
          <Recado bot={botDoEscopo} humor="triste" titulo={`Nada com “${q}” nesta conversa`} texto="Aperte Backspace com o campo vazio para procurar em todas." />
        )}

        {linhas.map((linha, i) => {
          const abreSecao = linha.secao !== secao;
          secao = linha.secao;
          const comum = {
            id: `${idLista}-${i}`,
            type: "button" as const,
            role: "option",
            tabIndex: -1,
            "aria-selected": i === marcado,
            onMouseMove: () => i !== marcado && setAtivo(i),
            onClick: linha.executar,
          };
          return (
            <div key={linha.id} role="presentation">
              {abreSecao && (
                <div className="tb-paleta__secao" role="presentation">
                  {linha.secao}
                </div>
              )}
              {linha.tipo === "item" ? (
                <button {...comum} className="tb-paleta__item">
                  <span className="tb-paleta__icone">{linha.item.icone}</span>
                  <span className="tb-paleta__textos">
                    <span className="tb-paleta__titulo">
                      {linha.item.caminho && <span className="tb-paleta__caminho">{linha.item.caminho} › </span>}
                      {linha.item.titulo}
                    </span>
                    {linha.item.subtitulo && <span className="tb-paleta__sub">{linha.item.subtitulo}</span>}
                  </span>
                  {linha.item.marcado && <Check size={15} className="tb-paleta__check" aria-label="ativo" />}
                </button>
              ) : linha.tipo === "achado" ? (
                <button {...comum} className="tb-paleta__item tb-paleta__item--achado">
                  <Achado achado={linha.achado} />
                </button>
              ) : (
                <button {...comum} className="tb-paleta__item tb-paleta__item--acao" disabled={linha.tipo === "mais" && buscandoMais}>
                  <span className="tb-paleta__icone">{linha.tipo === "mais" ? <ChevronDown size={16} /> : <RotateCw size={15} />}</span>
                  <span className="tb-paleta__titulo">
                    {linha.tipo === "repetir" ? "A busca falhou. Tentar de novo" : buscandoMais ? "Buscando…" : "Mostrar mais antigas"}
                  </span>
                </button>
              )}
            </div>
          );
        })}

        {esqueleto && (
          <div role="presentation" aria-hidden="true">
            <div className="tb-paleta__secao">{secaoDasConversas}</div>
            {[0, 1, 2].map((i) => (
              <div key={i} className="tb-paleta__item tb-paleta__item--achado tb-paleta__esqueleto">
                <span className="tb-paleta__icone">
                  <i />
                </span>
                <span className="tb-paleta__textos">
                  <i style={{ width: "34%" }} />
                  <i style={{ width: "88%" }} />
                </span>
              </div>
            ))}
          </div>
        )}
        {nada && !escopo && linhas.length > 0 && (
          <div role="presentation">
            <div className="tb-paleta__secao">Nas conversas</div>
            <p className="tb-paleta__nada">Nenhuma mensagem com “{q}”.</p>
          </div>
        )}
      </div>

      <div className="tb-paleta__pe" aria-hidden="true">
        <span>
          <kbd className="tecla">↑</kbd>
          <kbd className="tecla">↓</kbd> escolher
        </span>
        <span>
          <kbd className="tecla">
            <CornerDownLeft size={11} />
          </kbd>
          abrir
        </span>
        <span>
          <kbd className="tecla">Esc</kbd> fechar
        </span>
        {!escopo && conversaAtivaId && (
          <span className="tb-paleta__pe-fim">
            <kbd className="tecla">Ctrl</kbd>
            <kbd className="tecla">F</kbd> só nesta conversa
          </span>
        )}
      </div>
      <div className="sr-only" role="status">
        {resumo}
      </div>
    </div>
  );
}

const ORDEM = ["Bots", "Grupos", "Conversas", "Biblioteca", "Ações", "Configurações"];
/** Só aparecem quando a pessoa digita. */
const SO_PELO_NOME = ["Conversas", "Biblioteca"];
const MAXIMO_DA_BIBLIOTECA = 6;
const ordemDaSecao = (s: string) => ORDEM.indexOf(s);

/** O servidor também diz de que conversa extra veio, e se ela está arquivada. */

function Achado({ achado }: { achado: AchadoNaBusca }) {
  const extra = achado.conversaId.startsWith("c_");
  const bot = useLoja((s) => s.bots.find((b) => b.id === (extra ? achado.botId : achado.conversaId)) ?? null);
  const grupo = useLoja((s) => s.grupos.find((g) => g.id === achado.conversaId) ?? null);
  // Na conversa direta o nome do bot já está no título: só diz quem falou quando foi uma pessoa.
  const quem = grupo || achado.autor !== "bot" ? achado.autorNome : null;
  return (
    <>
      <span className="tb-paleta__icone">
        {bot ? (
          <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={28} humor="descanso" reage={false} fundoRecorte="var(--fundo-elevado)" />
        ) : (
          <AvatarGrupo membros={grupo?.membros ?? []} tamanho={28} fundoRecorte="var(--fundo-elevado)" />
        )}
      </span>
      <span className="tb-paleta__textos">
        <span className="tb-paleta__achado-topo">
          <span className="tb-paleta__titulo">
            {bot?.nome ?? grupo?.nome ?? "Conversa"}
            {achado.conversaTitulo && ` · ${achado.conversaTitulo}`}
          </span>
          {achado.arquivadaEm && <span className="tb-paleta__quem">Arquivada</span>}
          {quem && <span className="tb-paleta__quem">{quem}</span>}
          <time className="tb-paleta__quando" dateTime={achado.criadaEm}>
            {quandoFoi(achado.criadaEm)}
          </time>
        </span>
        <span className="tb-paleta__trecho">
          {pedacosDoTrecho(achado.trecho).map((p, i) => (p.achado ? <mark key={i}>{p.texto}</mark> : <span key={i}>{p.texto}</span>))}
        </span>
      </span>
    </>
  );
}

/** Quando não há o que listar, o personagem da conversa conta o porquê. */
function Recado({ bot, humor, titulo, texto }: { bot: { forma: string; cor: string } | null; humor: Humor; titulo: string; texto: string }) {
  const escuro = usarEscuro();
  const cores = coresDoPersonagem(bot?.cor ?? "preto", escuro);
  return (
    <div className="tb-paleta__recado" role="presentation">
      <span aria-hidden="true">
        <Avatar forma={formaSegura(bot?.forma ?? "bolinha")} cor={cores.corpo} corOlho={cores.olho} humor={humor} tamanho={56} />
      </span>
      <p className="tb-paleta__recado-titulo">{titulo}</p>
      <p className="tb-paleta__recado-texto">{texto}</p>
    </div>
  );
}
