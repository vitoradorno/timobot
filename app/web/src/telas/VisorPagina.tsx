import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  History,
  LayoutGrid,
  Monitor,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Share2,
  Smartphone,
  Tablet,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Dica } from "@/componentes/Dica";
import { DialogoTexto } from "@/componentes/Dialogo";
import { IconeItem } from "@/componentes/IconeItem";
import { Menu, type ItemMenu } from "@/componentes/Menu";
import { ouvirItemBiblioteca } from "@/estado/fatias/biblioteca";
import { useLoja } from "@/estado/loja";
import { formatarSeparadorData, formatarTamanho, limparMarcacaoChips } from "@/estado/util";
import { CampoMensagem } from "./CampoMensagem";
import { CorpoDoArquivo } from "./VisorPagina.arquivo";
import { BarraDesfazerExclusao, ID_TELA_BIBLIOTECA, TelaBiblioteca } from "./VisorPagina.biblioteca";
import {
  aplicarTemaNoHtml,
  buscarDadosPagina,
  buscarVersoesPagina,
  type ControladorPonte,
  criarPontePagina,
  type ErroNaPagina,
  restaurarVersaoPagina,
  temaEfetivoAtual,
  urlPaginaComOpcoes,
  type VersaoPagina,
} from "./VisorPagina.ponte";
import { botNaConversa, conversaParaFalarCom } from "./conversa/Abas.logica";
import "./VisorPagina.css";

type LarguraVisor = "computador" | "tablet" | "celular";

export { BibliotecaPainel, ID_TELA_BIBLIOTECA, TelaBiblioteca } from "./VisorPagina.biblioteca";

export function VisorPagina() {
  const itemId = useLoja((s) => s.itemVisorAbertoId);
  const itens = useLoja((s) => s.itensBiblioteca);
  const htmlLocalPorItem = useLoja((s) => s.htmlLocalPorItem);
  const bots = useLoja((s) => s.bots);
  const mensagensPorConversa = useLoja((s) => s.mensagensPorConversa);
  const modoExemplo = useLoja((s) => s.modoExemplo);

  const abrirVisorItem = useLoja((s) => s.abrirVisorItem);
  const atualizarItemBiblioteca = useLoja((s) => s.atualizarItemBiblioteca);
  const excluirItemComDesfazer = useLoja((s) => s.excluirItemComDesfazer);
  const atualizarRascunho = useLoja((s) => s.atualizarRascunho);
  const enviarMensagem = useLoja((s) => s.enviarMensagem);
  const notificar = useLoja((s) => s.notificar);

  const [carregando, setCarregando] = useState(true);
  const [expandido, setExpandido] = useState(false);
  const [largura, setLargura] = useState<LarguraVisor>("computador");
  const [versoes, setVersoes] = useState<VersaoPagina[]>([]);
  const [versaoAberta, setVersaoAberta] = useState<number | null>(null);
  const [restaurando, setRestaurando] = useState(false);
  const [revisaoHtml, setRevisaoHtml] = useState(0);
  const [erroPagina, setErroPagina] = useState<ErroNaPagina | null>(null);
  const [detalhesErro, setDetalhesErro] = useState(false);
  const [destaqueCompositor, setDestaqueCompositor] = useState(false);
  const [renomeando, setRenomeando] = useState(false);
  const [temaAtual, setTemaAtual] = useState<"claro" | "escuro">(temaEfetivoAtual);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const ponteRef = useRef<ControladorPonte | null>(null);
  const versaoAbertaRef = useRef<number | null>(null);
  const totalVersoesRef = useRef<number>(0);

  versaoAbertaRef.current = versaoAberta;

  const item = useMemo(() => itens.find((i) => i.id === itemId) ?? null, [itens, itemId]);
  const bot = useMemo(() => (item ? bots.find((b) => b.id === item.botId) ?? null : null), [bots, item]);
  // Fala com a conversa deste bot que está aberta; sem nenhuma, com a principal.
  const conversas = useLoja((s) => s.conversas);
  const conversaAtivaId = useLoja((s) => s.conversaAtivaId);
  const alvoId = bot ? conversaParaFalarCom(bot.id, conversaAtivaId, conversas) : conversaAtivaId;

  // Reinicia estados locais ao trocar de item aberto.
  useEffect(() => {
    setCarregando(true);
    setVersaoAberta(null);
    setErroPagina(null);
    setDetalhesErro(false);
    setRevisaoHtml(0);
    setVersoes([]);
    totalVersoesRef.current = 0;
  }, [itemId]);

  // Carrega histórico de versões para páginas.
  useEffect(() => {
    if (!item || item.tipo !== "pagina") return;
    let ativo = true;
    void buscarVersoesPagina(item.id, modoExemplo)
      .then((lista) => {
        if (!ativo) return;
        setVersoes(lista);
        totalVersoesRef.current = lista.length;
      })
      .catch(() => {});
    return () => {
      ativo = false;
    };
  }, [item?.id, item?.tipo, modoExemplo]);

  const colocarPedidoNoCampo = useCallback(
    (texto: string) => {
      if (!alvoId) return;
      atualizarRascunho(alvoId, texto);
      useLoja.setState((s) => ({ sinalFocoCampo: s.sinalFocoCampo + 1 }));
      setDestaqueCompositor(true);
      window.setTimeout(() => setDestaqueCompositor(false), 1200);
    },
    [alvoId, atualizarRascunho],
  );

  // Ponte segura por postMessage com o iframe desta página.
  useEffect(() => {
    if (!item || item.tipo !== "pagina") return;
    const ponte = criarPontePagina({
      itemId: item.id,
      modoExemplo,
      obterIframe: () => iframeRef.current,
      somenteLeitura: () => versaoAbertaRef.current !== null,
      aoPedir: colocarPedidoNoCampo,
      aoErro: (erro) => setErroPagina(erro),
    });
    ponteRef.current = ponte;
    return () => {
      ponte.destruir();
      ponteRef.current = null;
    };
  }, [item?.id, item?.tipo, modoExemplo, colocarPedidoNoCampo]);

  // Sincroniza o tema do app com a página aberta.
  useEffect(() => {
    const obs = new MutationObserver(() => {
      const novo = temaEfetivoAtual();
      setTemaAtual(novo);
      ponteRef.current?.enviarTema(novo);
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
    return () => obs.disconnect();
  }, []);

  // Ouve atualizações ao vivo via WebSocket: sincroniza dados sem recarregar; recarrega se o HTML mudou.
  useEffect(() => {
    if (!item || item.tipo !== "pagina" || modoExemplo) return;
    return ouvirItemBiblioteca(item.id, () => {
      void buscarDadosPagina(item.id, false)
        .then((novos) => ponteRef.current?.aplicarSnapshotExterno(novos))
        .catch(() => {});
      void buscarVersoesPagina(item.id, false)
        .then((lista) => {
          const antes = totalVersoesRef.current;
          setVersoes(lista);
          totalVersoesRef.current = lista.length;
          if (lista.length > antes && versaoAbertaRef.current === null) {
            setErroPagina(null);
            setRevisaoHtml((n) => n + 1);
          }
        })
        .catch(() => {});
    });
  }, [item?.id, item?.tipo, modoExemplo]);

  // Fallback curto para encerrar o esqueleto caso srcDoc já esteja carregado.
  useEffect(() => {
    if (!carregando) return;
    const t = window.setTimeout(() => setCarregando(false), 1800);
    return () => window.clearTimeout(t);
  }, [carregando, itemId, versaoAberta, revisaoHtml]);

  if (itemId === ID_TELA_BIBLIOTECA) {
    return <TelaBiblioteca />;
  }

  if (!item) return null;

  const htmlLocal = htmlLocalPorItem[item.id];
  const mensagensBot = bot && alvoId ? (mensagensPorConversa[alvoId] ?? []).filter((m) => m.tipo === "texto") : [];
  const botAqui = bot ? botNaConversa(bot, conversas.find((c) => c.id === alvoId) ?? null) : null;
  const ultimaFala = mensagensBot[mensagensBot.length - 1];
  const versaoSelecionada = versaoAberta ? versoes.find((v) => v.numero === versaoAberta) ?? null : null;

  const enderecoDaPagina = (extra?: { quadro?: boolean; baixar?: boolean }) =>
    item.url ? urlPaginaComOpcoes(item.url, { versao: versaoAberta, tema: temaEfetivoAtual(), ...extra }) : undefined;
  const urlIframe = enderecoDaPagina({ quadro: true });

  const copiarLink = async () => {
    if (!item.url) {
      notificar("Link indisponível", "Esta página existe só na prévia de exemplo.");
      return;
    }
    const completo = new URL(item.url, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(completo);
      notificar("Link copiado", "O link temporário vale por 12 horas.");
    } catch {
      notificar("Não deu para copiar", "Copie o endereço depois de abrir numa nova aba.");
    }
  };

  const abrirEmAba = () => {
    if (!item.url) return;
    window.open(enderecoDaPagina(), "_blank", "noopener,noreferrer");
  };

  const baixar = () => {
    if (item.url) {
      const a = document.createElement("a");
      a.href = item.tipo === "pagina" ? enderecoDaPagina({ baixar: true })! : item.url;
      a.download = item.tipo === "pagina" ? `${item.nome.toLowerCase().replace(/\s+/g, "-")}.html` : item.nome;
      a.click();
      return;
    }
    if (htmlLocal) {
      const blob = new Blob([htmlLocal], { type: "text/html" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${item.nome.toLowerCase().replace(/\s+/g, "-")}.html`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  const restaurar = async (numero: number) => {
    setRestaurando(true);
    try {
      const res = await restaurarVersaoPagina(item.id, numero, modoExemplo);
      if (res) {
        setVersoes(res.versoes);
        totalVersoesRef.current = res.versoes.length;
        setVersaoAberta(null);
        setErroPagina(null);
        setRevisaoHtml((n) => n + 1);
        notificar("Versão restaurada", `Voltou para a versão ${numero}.`);
      }
    } catch (e) {
      notificar("Não foi possível restaurar", e instanceof Error ? e.message : "Tente de novo.");
    } finally {
      setRestaurando(false);
    }
  };

  const pedirParaConsertar = () => {
    if (!erroPagina) return;
    if (!alvoId) return;
    const local = erroPagina.linha ? ` (linha ${erroPagina.linha})` : "";
    const detalhes = erroPagina.pilha ? `\n\nDetalhes:\n${erroPagina.pilha}` : "";
    const texto = `A página "${item.nome}" (id: ${item.id}) deu um erro ao abrir: ${erroPagina.mensagem}${local}.${detalhes}\n\nConserte e atualize a página.`;
    setExpandido(true);
    setErroPagina(null);
    void enviarMensagem(texto, alvoId);
  };

  const itensMenuVersoes: ItemMenu[] = [
    {
      rotulo: "Versão atual",
      marcado: versaoAberta === null,
      aoClicar: (): void => {
        setVersaoAberta(null);
        setCarregando(true);
      },
    },
    ...(versoes.length > 0 ? [{ tipo: "divisor" as const }] : []),
    ...versoes.map((v): ItemMenu => ({
      rotulo: `Versão ${v.numero}`,
      direita: formatarSeparadorData(v.salvaEm),
      marcado: versaoAberta === v.numero,
      subitens: [
        {
          rotulo: "Ver esta versão",
          aoClicar: (): void => {
            setVersaoAberta(v.numero);
            setErroPagina(null);
            setCarregando(true);
          },
        },
        {
          rotulo: "Voltar para esta",
          icone: <RotateCcw size={13} />,
          aoClicar: (): void => {
            void restaurar(v.numero);
          },
        },
      ],
    })),
  ];

  const itensMenuCompartilhar: ItemMenu[] = [
    ...(item.url
      ? [{ rotulo: "Copiar link temporário (12 h)", icone: <Copy size={14} />, aoClicar: (): void => { void copiarLink(); } }]
      : []),
    { rotulo: "Baixar", icone: <Download size={14} />, aoClicar: baixar },
    { tipo: "divisor" },
    {
      rotulo: item.fixado ? "Desafixar da biblioteca" : "Fixar na biblioteca",
      icone: item.fixado ? <PinOff size={14} /> : <Pin size={14} />,
      aoClicar: (): void => { void atualizarItemBiblioteca(item.id, { fixado: !item.fixado }); },
    },
    { rotulo: "Renomear", icone: <Pencil size={14} />, aoClicar: () => setRenomeando(true) },
    { tipo: "divisor" },
    {
      rotulo: "Apagar",
      icone: <Trash2 size={14} />,
      perigo: true,
      aoClicar: () => excluirItemComDesfazer(item.id),
    },
  ];

  return (
    <section className={item.tipo === "arquivo" ? "tb-visor tb-visor--arquivo" : "tb-visor"} aria-label={item.nome}>
      <header className="tb-visor__topo">
        <div className="tb-visor__esq">
          <Dica texto="Abrir biblioteca">
            <BotaoIcone rotulo="Abrir biblioteca" onClick={() => abrirVisorItem(ID_TELA_BIBLIOTECA)}>
              <LayoutGrid size={16} />
            </BotaoIcone>
          </Dica>
          <div className="tb-visor__titulo-wrap">
            <IconeItem tipo={item.tipo} nome={item.nome} tamanho={17} />
            <span className="tb-visor__titulo" title={item.nome}>
              {item.nome}
            </span>
          </div>
          {bot && (
            <span className="tb-visor__bot">
              <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={18} humor="descanso" reage={false} />
              <span className="tb-visor__bot-nome">{bot.nome}</span>
            </span>
          )}
        </div>

        {item.tipo === "pagina" && (
          <div className="tb-visor__larguras" role="group" aria-label="Largura da página">
            {(
              [
                ["computador", "Computador", "Largura de computador", <Monitor size={15} key="m" />],
                ["tablet", "Tablet (768 px)", "Largura de tablet", <Tablet size={15} key="t" />],
                ["celular", "Celular (390 px)", "Largura de celular", <Smartphone size={15} key="s" />],
              ] as const
            ).map(([modo, dica, rotulo, icone]) => (
              <Dica key={modo} texto={dica}>
                <button
                  type="button"
                  className={["tb-visor__largura-btn", largura === modo ? "ativa" : ""].join(" ")}
                  aria-label={rotulo}
                  aria-pressed={largura === modo}
                  onClick={() => setLargura(modo)}
                >
                  {icone}
                </button>
              </Dica>
            ))}
          </div>
        )}

        <div className="tb-visor__acoes">
          {item.tipo === "pagina" && versoes.length > 0 && (
            <Menu
              lado="bottom"
              alinhar="end"
              largura={230}
              gatilho={
                <Botao variante="fantasma" tamanho="sm" icone={<History size={14} />}>
                  {versaoAberta ? `v${versaoAberta}` : `Versões (${versoes.length})`}
                </Botao>
              }
              itens={itensMenuVersoes}
            />
          )}

          {item.url && item.tipo !== "pagina" && (
            <Dica texto="Baixar">
              <BotaoIcone rotulo="Baixar" onClick={baixar}>
                <Download size={15} />
              </BotaoIcone>
            </Dica>
          )}

          {item.url && (
            <Dica texto="Abrir numa aba">
              <BotaoIcone rotulo="Abrir numa aba" onClick={abrirEmAba}>
                <ExternalLink size={15} />
              </BotaoIcone>
            </Dica>
          )}

          <Menu
            lado="bottom"
            alinhar="end"
            gatilho={
              <BotaoIcone rotulo="Compartilhar e mais opções">
                <Share2 size={15} />
              </BotaoIcone>
            }
            itens={itensMenuCompartilhar}
          />

          <Dica texto="Fechar">
            <BotaoIcone rotulo="Fechar visor" onClick={() => abrirVisorItem(null)}>
              <X size={16} />
            </BotaoIcone>
          </Dica>
        </div>
      </header>

      {versaoSelecionada && (
        <div className="tb-visor__aviso" role="status">
          <div className="tb-visor__aviso-texto">
            <History size={15} aria-hidden="true" />
            <span>
              Vendo versão {versaoSelecionada.numero} ({formatarSeparadorData(versaoSelecionada.salvaEm)} ·{" "}
              {formatarTamanho(versaoSelecionada.tamanho)})
            </span>
          </div>
          <div className="tb-visor__aviso-acoes">
            <Botao
              variante="secundario"
              tamanho="sm"
              onClick={() => {
                setVersaoAberta(null);
                setCarregando(true);
              }}
            >
              Ver atual
            </Botao>
            <Botao
              variante="primario"
              tamanho="sm"
              disabled={restaurando}
              onClick={() => void restaurar(versaoSelecionada.numero)}
            >
              {restaurando ? "Restaurando..." : "Voltar para esta"}
            </Botao>
          </div>
        </div>
      )}

      {erroPagina && (
        <div className="tb-visor__erro" role="alert">
          <div className="tb-visor__erro-linha">
            <div className="tb-visor__erro-msg">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>Esta página teve um erro ao rodar.</span>
              <button
                type="button"
                className="tb-visor__erro-detalhe-btn"
                onClick={() => setDetalhesErro((v) => !v)}
              >
                {detalhesErro ? "Ocultar detalhes técnicos" : "Ver detalhes técnicos"}
              </button>
            </div>
            <div className="tb-visor__aviso-acoes">
              {bot && (
                <Botao variante="primario" tamanho="sm" icone={<Wrench size={13} />} onClick={pedirParaConsertar}>
                  Pedir para consertar
                </Botao>
              )}
              <BotaoIcone rotulo="Fechar aviso de erro" tamanho={28} onClick={() => setErroPagina(null)}>
                <X size={14} />
              </BotaoIcone>
            </div>
          </div>
          {detalhesErro && (
            <pre className="tb-visor__erro-pre">
              {erroPagina.mensagem}
              {erroPagina.linha ? ` (linha ${erroPagina.linha}${erroPagina.coluna ? `, col ${erroPagina.coluna}` : ""})` : ""}
              {erroPagina.pilha ? `\n${erroPagina.pilha}` : ""}
            </pre>
          )}
        </div>
      )}

      <div
        className={[
          "tb-visor__corpo",
          item.tipo === "pagina" && largura !== "computador" ? "tb-visor__corpo--moldura" : "",
        ].join(" ")}
      >
        {item.tipo === "pagina" ? (
          <div className={`tb-visor__palco tb-visor__palco--${largura}`}>
            {carregando && (
              <div className="tb-visor__esqueleto-capa" aria-hidden="true">
                <div className="tb-visor__esqueleto">
                  <h1>{item.nome}</h1>
                  <div className="tb-esq-linha" style={{ width: "86%" }} />
                  <div className="tb-esq-linha" style={{ width: "62%" }} />
                  <div className="tb-esq-bloco" />
                  <div className="tb-esq-tabela">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="tb-esq-tabela-linha">
                        <span className="tb-esq-linha" style={{ width: "30%" }} />
                        <span className="tb-esq-linha" style={{ width: "26%" }} />
                        <span className="tb-esq-linha" style={{ width: "18%" }} />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
            <iframe
              key={`${item.id}-${versaoAberta ?? "atual"}-${revisaoHtml}`}
              ref={iframeRef}
              title={item.nome}
              className="tb-visor__iframe"
              sandbox="allow-scripts allow-forms"
              src={urlIframe}
              srcDoc={!item.url ? aplicarTemaNoHtml(htmlLocal, temaAtual) : undefined}
              onLoad={() => setCarregando(false)}
            />
          </div>
        ) : (
          <CorpoDoArquivo item={item} aoBaixar={baixar} />
        )}
      </div>

      {/* Campo flutuante no rodapé para continuar conversando sem sair da página */}
      {bot && (
        <div
          className={[
            "tb-visor__flutuante",
            expandido ? "tb-visor__flutuante--expandido" : "",
            destaqueCompositor ? "tb-visor__flutuante--destaque" : "",
          ].join(" ")}
        >
          <button
            type="button"
            className="tb-visor__ultima"
            onClick={() => setExpandido((v) => !v)}
          >
            <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={20} humor="descanso" reage={false} />
            <span className="tb-visor__ultima-texto">
              {ultimaFala ? limparMarcacaoChips(ultimaFala.texto) : `Conversando com ${bot.nome}`}
            </span>
            {expandido ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>

          {expandido && mensagensBot.length > 0 && (
            <div className="tb-visor__historico rolavel">
              {mensagensBot.slice(-4).map((m) => (
                <div
                  key={m.id}
                  className={["tb-visor__mini-msg", m.autor === "voce" ? "tb-visor__mini-msg--voce" : ""].join(" ")}
                >
                  {m.texto}
                </div>
              ))}
            </div>
          )}

          <div className="tb-visor__compositor">
            <CampoMensagem
              conversaId={alvoId ?? bot.id}
              nomeAlvo={bot.nome}
              corBot={bot.cor}
              ocupado={botAqui?.estado === "preparando" || botAqui?.estado === "trabalhando"}
              compacto
            />
          </div>
        </div>
      )}

      {renomeando && (
        <DialogoTexto
          titulo={item.tipo === "pagina" ? "Renomear página" : "Renomear arquivo"}
          rotulo="Novo nome"
          valorInicial={item.nome}
          acao="Salvar"
          aoSalvar={(novoNome) => void atualizarItemBiblioteca(item.id, { nome: novoNome })}
          aoFechar={() => setRenomeando(false)}
        />
      )}

      <BarraDesfazerExclusao />
    </section>
  );
}
