import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Plus, RefreshCw, Search, X } from "lucide-react";
import { rotulosEntrada, type Grupo, type ServidorExterno } from "@comum/aplicativos";
import { Registro } from "./ModalConectores.registro";
import type { Bot } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Campo } from "@/componentes/Campo";
import { MarcaApp } from "@/componentes/MarcaApp";
import { Menu } from "@/componentes/Menu";
import { Modal } from "@/componentes/Modal";
import { useEspacoAberto } from "@/estado/conta";
import type { ConectorTela } from "@/estado/fatias/aplicativos";
import { useLoja } from "@/estado/loja";
import { DetalheDoApp } from "./ModalConectores.detalhe";
import { GerenciarAplicativos } from "./ModalConectores.gerenciar";
import "./ModalConectores.css";
import "./ModalConectores.detalhe.css";

type Categoria = Grupo;
type Subtela =
  | { nome: "catalogo" }
  | { nome: "gerenciar"; abrirFormulario?: boolean; externo?: ServidorExterno }
  | { nome: "app"; id: string; de: "catalogo" | "gerenciar" };

const CATEGORIAS: Array<{ id: Categoria; nome: string }> = [
  { id: "marketing", nome: "Marketing e anúncios" },
  { id: "vendas", nome: "Vendas e CRM" },
  { id: "loja", nome: "Pagamentos e loja" },
  { id: "produtividade", nome: "Produtividade" },
  { id: "comunicacao", nome: "Comunicação" },
  { id: "design", nome: "Design e mídia" },
  { id: "busca", nome: "Busca e web" },
  { id: "dados", nome: "Dados e análises" },
  { id: "desenvolvimento", nome: "Desenvolvimento" },
  { id: "outros", nome: "Outros" },
];

const PILULAS_VISIVEIS = 4;
const POR_SECAO = 4;

export function ModalConectores() {
  const aberto = useLoja((s) => s.modalConectores);
  const conectores = useLoja((s) => s.conectores);
  const bots = useLoja((s) => s.bots);
  const carregando = useLoja((s) => s.carregandoConectores);
  const erroLista = useLoja((s) => s.erroConectores);
  const esperandoEntradaId = useLoja((s) => s.esperandoEntradaId);
  const carregarConectores = useLoja((s) => s.carregarConectores);
  const definirEsperandoEntrada = useLoja((s) => s.definirEsperandoEntrada);
  const espaco = useEspacoAberto();
  const podeGerenciar = !espaco || espaco.papel === "admin" || espaco.papel === "dono";

  const [soUm, setSoUm] = useState(false);
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState<Categoria | "todos">("todos");
  const [subtela, setSubtela] = useState<Subtela>({ nome: "catalogo" });
  const [rolado, setRolado] = useState(false);
  const corpoRef = useRef<HTMLDivElement>(null);

  const fechar = () => {
    useLoja.getState().cancelarEntrada();
    useLoja.setState({ modalConectores: false });
  };

  const irPara = useCallback((destino: Subtela) => {
    setSubtela(destino);
    setRolado(false);
    corpoRef.current?.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    if (!aberto) return;
    setBusca("");
    setSoUm(false);
    setCategoria("todos");
    irPara({ nome: "catalogo" });
    void carregarConectores(true);

    const aoVoltar = () => {
      if (!document.hidden) void carregarConectores(true);
    };
    const aoMensagem = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      const d = ev.data as { tipo?: string; ok?: boolean; conectorId?: string } | null;
      if (d?.tipo !== "timobot:conector" || ev.source !== useLoja.getState().janelaEntrada) return;
      definirEsperandoEntrada(null);
      void carregarConectores(false);
    };
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("message", aoMensagem);
    return () => {
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("message", aoMensagem);
    };
  }, [aberto, carregarConectores, definirEsperandoEntrada, irPara]);

  // Enquanto a janela de login OAuth está aberta, confere a cada 2 s para atualizar sozinho se postMessage não chegar.
  useEffect(() => {
    if (!aberto || !esperandoEntradaId) return;
    const inicio = Date.now();
    const timer = window.setInterval(() => {
      const loja = useLoja.getState();
      if (loja.janelaEntrada?.closed) {
        loja.cancelarEntrada("A janela foi fechada antes de concluir. Entre de novo para continuar.");
      } else if (Date.now() - inicio > 600_000) {
        loja.cancelarEntrada("O tempo para entrar acabou. Entre de novo para continuar.");
      }
      void carregarConectores(false);
    }, 2_000);
    return () => window.clearInterval(timer);
  }, [aberto, esperandoEntradaId, carregarConectores]);

  const conectados = useMemo(() => conectores.filter((c) => c.estado === "conectado"), [conectores]);
  const configurados = useMemo(() => conectores.filter((c) => c.origem !== "catalogo"), [conectores]);
  const recomendados = useMemo(
    () => [
      ...conectores.filter((c) => c.origem !== "catalogo" && c.estado !== "conectado"),
      ...conectores.filter(
        (c) =>
          c.origem === "catalogo" &&
          ["meta-ads", "google-ads", "whatsapp-business", "hubspot", "canva", "notion"].includes(c.marca ?? ""),
      ),
    ].slice(0, 6),
    [conectores],
  );

  const filtrados = useMemo(() => {
    const q = semAcento(busca.trim());
    return conectores.filter(c => {
      const grupo = c.grupo ?? c.categoria;
      if (categoria !== "todos" && grupo !== categoria) return false;
      if (soUm && c.modoEntrada !== "oauth" && c.modoEntrada !== "aberto") return false;
      const texto = [c.nome, c.descricao, c.conta, c.marca, CATEGORIAS.find(g => g.id === grupo)?.nome,
        ...c.apelidos ?? [], ...c.exemplos ?? []].join(" ");
      return !q || semAcento(texto).includes(q);
    });
  }, [conectores, categoria, busca, soUm]);

  const escolhida = CATEGORIAS.find((c) => c.id === categoria);
  const nasPilulas = CATEGORIAS.slice(0, PILULAS_VISIVEIS);
  if (escolhida && !nasPilulas.includes(escolhida)) nasPilulas[PILULAS_VISIVEIS - 1] = escolhida;
  const noMenu = CATEGORIAS.filter(c => !nasPilulas.includes(c));

  const appAberto = subtela.nome === "app" ? conectores.find((c) => c.id === subtela.id) : undefined;

  // Se o app foi removido enquanto estava aberto, volta para a lista sem deixar tela branca.
  useEffect(() => {
    if (subtela.nome === "app" && !appAberto && !carregando) {
      irPara(subtela.de === "gerenciar" ? { nome: "gerenciar" } : { nome: "catalogo" });
    }
  }, [subtela, appAberto, carregando, irPara]);

  const botsDoConector = useCallback(
    (id: string): Bot[] => bots.filter((b) => !b.oculto && b.conectores.includes(id)),
    [bots],
  );

  const abrirPonte = useCallback(
    (marca: string) => {
      const alvo = conectores.find((c) => c.marca === marca);
      if (alvo) irPara({ nome: "app", id: alvo.id, de: "catalogo" });
    },
    [conectores, irPara],
  );

  const cartao = (c: ConectorTela, de: "catalogo" | "gerenciar" = "catalogo") => (
    <CartaoApp
      key={c.id}
      conector={c}
      bots={botsDoConector(c.id)}
      esperando={esperandoEntradaId === c.id}
      podeGerenciar={podeGerenciar}
      aoAbrir={() => irPara({ nome: "app", id: c.id, de })}
    />
  );

  const buscaEModelos = (
    <div className="tb-apps__busca">
      <Campo
        pilula
        autoFocus={!rolado}
        data-foco
        maxLength={100}
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        placeholder="Buscar aplicativos"
        aria-label="Buscar aplicativos"
        iconeEsquerda={<Search size={15} />}
      />
      <button
        type="button"
        className="tb-apps__modelos"
        onClick={() => useLoja.setState({ modalConectores: false, modalModelos: true })}
      >
        <AvatarBot forma="bolinha" cor="preto" tamanho={18} humor="descanso" reage={false} />
        <span>Modelos de Bots</span>
        <ArrowUpRight size={14} />
      </button>
    </div>
  );

  return (
    <Modal
      aberto={aberto}
      aoMudarAberto={(v) => !v && fechar()}
      titulo="Conectar aplicativos"
      ocultarCabecalho
      largura={900}
      altura={700}
      semPadding
    >
      <div className="tb-apps">
        <div className={["tb-apps__topo", rolado ? "tb-apps__topo--rolado" : ""].filter(Boolean).join(" ")}>
          {subtela.nome === "catalogo" ? (
            rolado && buscaEModelos
          ) : (
            <button
              type="button"
              className="tb-apps__voltar"
              onClick={() =>
                irPara(
                  subtela.nome === "app" && subtela.de === "gerenciar"
                    ? { nome: "gerenciar" }
                    : { nome: "catalogo" },
                )
              }
            >
              <ChevronLeft size={16} />
              <span>
                {subtela.nome === "app" && subtela.de === "gerenciar"
                  ? "Gerenciar aplicativos"
                  : "Conectar aplicativos"}
              </span>
            </button>
          )}
          <BotaoIcone rotulo="Fechar" tamanho={30} className="tb-apps__fechar" onClick={fechar}>
            <X size={17} strokeWidth={1.7} />
          </BotaoIcone>
        </div>

        <div
          ref={corpoRef}
          className="tb-apps__corpo rolavel"
          onScroll={(e) => setRolado(subtela.nome === "catalogo" && e.currentTarget.scrollTop > 92)}
        >
          {subtela.nome === "gerenciar" ? (
            <GerenciarAplicativos
              conectados={conectados}
              configurados={configurados}
              podeGerenciar={podeGerenciar}
              externo={subtela.externo}
              abrirFormularioInicial={subtela.abrirFormulario}
              cartao={(c) => cartao(c, "gerenciar")}
              aoExplorarCatalogo={() => irPara({ nome: "catalogo" })}
              aoAbrirConector={(id) => irPara({ nome: "app", id, de: "gerenciar" })}
            />
          ) : subtela.nome === "app" && appAberto ? (
            <DetalheDoApp
              key={appAberto.marca ?? appAberto.id}
              conector={appAberto}
              podeGerenciar={podeGerenciar}
              aoTrocarConector={(id) => irPara({ nome: "app", id, de: subtela.de })}
              aoAbrirPonte={abrirPonte}
            />
          ) : (
            <>
              <div className="tb-apps__cabeca">
                <h2>Conectar aplicativos</h2>
                <button
                  type="button"
                  className="tb-apps__contagem"
                  onClick={() => irPara({ nome: "gerenciar" })}
                >
                  {conectados.length > 0 && (
                    <span className="tb-apps__empilhados">
                      {conectados.slice(0, 4).map((c) => (
                        <MarcaApp key={c.id} conector={c} tamanho={18} />
                      ))}
                    </span>
                  )}
                  <span>
                    {conectados.length > 0
                      ? conectados.length === 1
                        ? "1 conectado"
                        : `${conectados.length} conectados`
                      : podeGerenciar
                        ? "Gerenciar"
                        : "Conectados"}
                  </span>
                  <ChevronRight size={15} />
                </button>
              </div>

              {!podeGerenciar && (
                <p className="tb-apps__aviso-papel">
                  Você pode ver os aplicativos deste espaço. Só quem administra pode conectar ou alterar.
                </p>
              )}

              {buscaEModelos}

              <div className="tb-apps__filtros" role="group" aria-label="Categorias">
                <Pilula ativa={categoria === "todos"} aoClicar={() => setCategoria("todos")}>
                  Todos
                </Pilula>
                {nasPilulas.map((c) => (
                  <Pilula key={c.id} ativa={categoria === c.id} aoClicar={() => setCategoria(c.id)}>
                    {c.nome}
                  </Pilula>
                ))}
                <Pilula ativa={soUm} aoClicar={() => setSoUm(!soUm)}>Só um clique</Pilula>
                <Menu
                  lado="bottom"
                  alinhar="start"
                  gatilho={
                    <button type="button" className="tb-apps__pilula">
                      <span>Mais</span>
                      <ChevronDown size={14} />
                    </button>
                  }
                  itens={noMenu.map((c) => ({
                    rotulo: c.nome,
                    marcado: categoria === c.id,
                    aoClicar: () => setCategoria(c.id),
                  }))}
                />
              </div>

              {carregando ? (
                <div className="tb-apps__secao" aria-busy="true" aria-label="Carregando aplicativos">
                  <div className="tb-apps__grade">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <div key={i} className="tb-cartao-app tb-cartao-app--esqueleto">
                        <span className="tb-apps__esq-icone" />
                        <span className="tb-apps__esq-linhas">
                          <span className="tb-apps__esq-linha tb-apps__esq-linha--curta" />
                          <span className="tb-apps__esq-linha" />
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : erroLista ? (
                <div className="tb-apps__estado-vazio" role="alert">
                  <AvatarBot forma="bolinha" cor="preto" tamanho={44} humor="triste" reage={false} />
                  <p className="tb-apps__estado-titulo">Não consegui carregar os aplicativos</p>
                  <p className="tb-apps__estado-sub">{erroLista}</p>
                  <Botao
                    variante="primario"
                    icone={<RefreshCw size={14} />}
                    onClick={() => void carregarConectores(true)}
                  >
                    Tentar de novo
                  </Botao>
                </div>
              ) : categoria === "todos" && !busca.trim() && !soUm ? (
                <>
                  {recomendados.length > 0 && (
                    <Secao titulo="Destaques">{recomendados.map((c) => cartao(c))}</Secao>
                  )}
                  {conectados.length > 0 && (
                    <Secao titulo="Conectados">{conectados.map(c => cartao(c))}</Secao>
                  )}
                  {CATEGORIAS.map(({ id, nome }) => {
                    const daCategoria = conectores.filter(c =>
                      (c.grupo ?? c.categoria) === id && !recomendados.includes(c) && c.estado !== "conectado");
                    if (daCategoria.length === 0) return null;
                    return (
                      <Secao
                        key={id}
                        titulo={nome}
                        aoVerTudo={daCategoria.length > POR_SECAO ? () => setCategoria(id) : undefined}
                      >
                        {daCategoria.slice(0, POR_SECAO).map((c) => cartao(c))}
                      </Secao>
                    );
                  })}
                </>
              ) : filtrados.length > 0 ? (
                <Secao titulo={escolhida?.nome ?? "Resultados"}>{filtrados.map((c) => cartao(c))}</Secao>
              ) : (
                <div className="tb-apps__estado-vazio">
                  <AvatarBot forma="bolinha" cor="preto" tamanho={44} humor="descanso" reage={false} />
                  <p className="tb-apps__estado-titulo">Nenhum aplicativo com esses filtros</p>
                  {(soUm || categoria !== "todos") && (
                    <Botao onClick={() => { setSoUm(false); setCategoria("todos"); }}>Limpar filtros</Botao>
                  )}
                  <p className="tb-apps__estado-sub">
                    {podeGerenciar
                      ? "Se ele tiver um servidor MCP, você pode adicionar pelo endereço."
                      : "Peça a quem administra o espaço se precisar ligar outro servidor."}
                  </p>
                  {podeGerenciar && (
                    <Botao
                      variante="primario"
                      icone={<Plus size={14} />}
                      onClick={() => irPara({ nome: "gerenciar", abrirFormulario: true })}
                    >
                      Adicionar pelo endereço
                    </Botao>
                  )}
                </div>
              )}
              {podeGerenciar && busca.trim() && !erroLista && !carregando && (
                <Registro key={busca} termo={busca.trim()} aoEscolher={externo =>
                  irPara({ nome: "gerenciar", abrirFormulario: true, externo })} />
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

function semAcento(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function Pilula({ ativa, aoClicar, children }: { ativa: boolean; aoClicar: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={ativa}
      className={["tb-apps__pilula", ativa ? "tb-apps__pilula--ativa" : ""].filter(Boolean).join(" ")}
      onClick={aoClicar}
    >
      {children}
    </button>
  );
}

function Secao({ titulo, aoVerTudo, children }: { titulo: string; aoVerTudo?: () => void; children: React.ReactNode }) {
  return (
    <section className="tb-apps__secao">
      <div className="tb-apps__secao-topo">
        <h3>{titulo}</h3>
        {aoVerTudo && (
          <button type="button" className="tb-apps__ver-tudo" onClick={aoVerTudo}>
            Ver tudo
          </button>
        )}
      </div>
      <div className="tb-apps__grade">{children}</div>
    </section>
  );
}

function CartaoApp({
  conector,
  bots,
  esperando,
  podeGerenciar,
  aoAbrir,
}: {
  conector: ConectorTela;
  bots: Bot[];
  esperando: boolean;
  podeGerenciar: boolean;
  aoAbrir: () => void;
}) {
  const subtitulo =
    conector.estado === "conectado" && conector.conta
      ? conector.conta
      : conector.estado === "erro" && conector.aviso
        ? conector.aviso
        : conector.descricao;

  return (
    <button type="button" className="tb-cartao-app" onClick={aoAbrir}>
      <MarcaApp conector={conector} />
      <span className="tb-cartao-app__textos">
        <span className="tb-cartao-app__nome">{conector.nome}</span>
        <span className="tb-cartao-app__descricao">{subtitulo}</span>
        {conector.estado === "disponivel" && conector.modoEntrada && (
          <small className="tb-cartao-app__descricao">{rotulosEntrada[conector.modoEntrada]}</small>
        )}
      </span>

      {conector.estado === "conectado" && bots.length > 0 && (
        <span className="tb-cartao-app__bots" aria-hidden="true">
          {bots.slice(0, 3).map((b) => (
            <AvatarBot key={b.id} forma={b.forma} cor={b.cor} tamanho={18} humor="descanso" reage={false} />
          ))}
        </span>
      )}

      {esperando ? (
        <span className="tb-cartao-app__selo tb-cartao-app__selo--ambar">Esperando você</span>
      ) : conector.estado === "conectado" ? (
        <span className="tb-cartao-app__conectado">
          <span className="tb-cartao-app__ponto tb-cartao-app__ponto--verde" aria-hidden="true" />
          Conectado
        </span>
      ) : conector.estado === "precisa_entrar" ? (
        <span className="tb-cartao-app__selo tb-cartao-app__selo--ambar">Precisa entrar</span>
      ) : conector.estado === "erro" ? (
        <span className="tb-cartao-app__selo tb-cartao-app__selo--erro">Com erro</span>
      ) : podeGerenciar ? (
        <span className="tb-cartao-app__conectar">
          {conector.modoEntrada === "ponte" ? "Como ligar" : "Conectar"}
        </span>
      ) : (
        <span className="tb-cartao-app__conectado">Disponível</span>
      )}
    </button>
  );
}
