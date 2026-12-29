import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  Database,
  ExternalLink,
  FileText,
  Filter,
  LayoutGrid,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type { Bot, ItemBiblioteca } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Campo } from "@/componentes/Campo";
import { Dica } from "@/componentes/Dica";
import { DialogoTexto } from "@/componentes/Dialogo";
import { PreviaDoArquivo } from "@/componentes/documento/PreviaDoArquivo";
import { IconeItem } from "@/componentes/IconeItem";
import { Menu } from "@/componentes/Menu";
import { Segmentado } from "@/componentes/Segmentado";
import { formatoDoNome, nomeDoDocumento, ROTULO_DO_FORMATO } from "@/estado/documento";
import { useLoja } from "@/estado/loja";
import { formatarGrupoDia, formatarTamanho } from "@/estado/util";
import { temaEfetivoAtual, urlMiniaturaItem, urlPaginaComOpcoes } from "./VisorPagina.ponte";
import "./VisorPagina.biblioteca.css";

/** Identificador reservado que abre a tela própria da Biblioteca dentro do VisorPagina. */
export const ID_TELA_BIBLIOTECA = "__biblioteca__";

type FiltroTipo = "todos" | "pagina" | "arquivo" | "imagem";
type OrdemBiblioteca = "recentes" | "nome" | "tamanho";

function extensaoCurta(nome: string): string {
  const idx = nome.lastIndexOf(".");
  if (idx <= 0 || idx === nome.length - 1) return "ARQ";
  return nome.slice(idx + 1, idx + 6).toUpperCase();
}

function rotuloDe(item: ItemBiblioteca): string {
  const documento = nomeDoDocumento(item);
  const formato = documento ? formatoDoNome(documento) : null;
  return formato ? ROTULO_DO_FORMATO[formato] : "Arquivo";
}

function MiniaturaItem({
  item,
  htmlLocal,
  compacta = false,
}: {
  item: ItemBiblioteca;
  htmlLocal?: string;
  compacta?: boolean;
}) {
  const [tema, setTema] = useState<"claro" | "escuro">(temaEfetivoAtual);
  const [falhouMini, setFalhouMini] = useState(false);

  useEffect(() => {
    const obs = new MutationObserver(() => {
      setTema(temaEfetivoAtual());
      setFalhouMini(false);
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
    return () => obs.disconnect();
  }, []);

  if (item.tipo === "imagem" && item.url) {
    return (
      <div className={["tb-bib-thumb", "tb-bib-thumb--imagem", compacta ? "tb-bib-thumb--compacta" : ""].join(" ")}>
        <img src={item.url} alt={item.nome} loading="lazy" />
      </div>
    );
  }

  if (item.tipo === "pagina") {
    const miniUrl = item.url && !falhouMini ? urlMiniaturaItem(item, tema) : "";
    const iframeUrl = item.url ? urlPaginaComOpcoes(item.url, { tema, quadro: true }) : undefined;
    return (
      <div className={["tb-bib-thumb", compacta ? "tb-bib-thumb--compacta" : ""].join(" ")}>
        {miniUrl ? (
          <img
            src={miniUrl}
            alt={`Miniatura de ${item.nome}`}
            loading="lazy"
            onError={() => setFalhouMini(true)}
          />
        ) : (
          <iframe
            title={item.nome}
            className="tb-bib-thumb__iframe"
            sandbox="allow-scripts"
            src={iframeUrl}
            srcDoc={!item.url ? htmlLocal : undefined}
            tabIndex={-1}
          />
        )}
      </div>
    );
  }

  const documento = nomeDoDocumento(item);
  if (documento && item.url && !compacta) {
    return (
      <div className="tb-bib-thumb">
        <PreviaDoArquivo item={item} />
      </div>
    );
  }

  return (
    <div className={["tb-bib-thumb", "tb-bib-thumb--arquivo", compacta ? "tb-bib-thumb--compacta" : ""].join(" ")}>
      {documento ? (
        <IconeItem tipo={item.tipo} nome={documento} tamanho={compacta ? 18 : 26} />
      ) : (
        <FileText size={compacta ? 18 : 26} aria-hidden="true" />
      )}
      {!compacta && <span className="tb-bib-thumb__ext">{extensaoCurta(item.nome)}</span>}
    </div>
  );
}

/** Aviso flutuante com "Desfazer" logo após apagar um item da biblioteca. */
export function BarraDesfazerExclusao() {
  const pendente = useLoja((s) => s.exclusaoPendente);
  const desfazer = useLoja((s) => s.desfazerExclusaoItem);
  const confirmar = useLoja((s) => s.confirmarExclusaoPendente);

  if (!pendente) return null;

  return (
    <div className="tb-bib-desfazer" role="status" aria-live="polite">
      <span className="tb-bib-desfazer__texto">
        <strong>{pendente.item.nome}</strong> foi apagado.
      </span>
      <Botao variante="primario" tamanho="sm" icone={<RotateCcw size={13} />} onClick={desfazer}>
        Desfazer
      </Botao>
      <BotaoIcone rotulo="Dispensar aviso" tamanho={28} onClick={confirmar}>
        <X size={14} />
      </BotaoIcone>
    </div>
  );
}

function CartaoGradeBiblioteca({
  item,
  bot,
  htmlLocal,
  aoAbrir,
  aoFixar,
  aoRenomear,
  aoApagar,
}: {
  item: ItemBiblioteca;
  bot: Bot | null;
  htmlLocal?: string;
  aoAbrir: () => void;
  aoFixar: () => void;
  aoRenomear: () => void;
  aoApagar: () => void;
}) {
  return (
    <article className="tb-bib-card">
      <button type="button" className="tb-bib-card__clique" onClick={aoAbrir}>
        <MiniaturaItem item={item} htmlLocal={htmlLocal} />
        <div className="tb-bib-card__info">
          <div className="tb-bib-card__titulo-linha">
            <IconeItem tipo={item.tipo} nome={item.nome} tamanho={15} />
            <span className="tb-bib-card__nome">{item.nome}</span>
            {item.fixado && <Pin size={12} className="tb-bib-card__pin" aria-label="Fixado" />}
          </div>
          <div className="tb-bib-card__meta">
            {bot && (
              <span className="tb-bib-card__bot">
                <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={16} humor="descanso" reage={false} />
                <span>{bot.nome}</span>
              </span>
            )}
            <span>{formatarGrupoDia(item.atualizadoEm)}</span>
            {item.guardaDados && (
              <span className="tb-bib-card__selo">
                <Database size={11} aria-hidden="true" />
                Dados
              </span>
            )}
          </div>
        </div>
      </button>

      <div className="tb-bib-card__menu">
        <Menu
          lado="bottom"
          alinhar="end"
          gatilho={
            <BotaoIcone rotulo={`Ações de ${item.nome}`} tamanho={30}>
              <MoreHorizontal size={15} />
            </BotaoIcone>
          }
          itens={[
            { rotulo: "Abrir", aoClicar: aoAbrir },
            ...(item.url
              ? [
                  {
                    rotulo: "Abrir numa aba",
                    icone: <ExternalLink size={14} />,
                    aoClicar: () => window.open(item.url, "_blank", "noopener,noreferrer"),
                  },
                ]
              : []),
            {
              rotulo: item.fixado ? "Desafixar" : "Fixar no topo",
              icone: item.fixado ? <PinOff size={14} /> : <Pin size={14} />,
              aoClicar: aoFixar,
            },
            { rotulo: "Renomear", icone: <Pencil size={14} />, aoClicar: aoRenomear },
            { tipo: "divisor" },
            { rotulo: "Apagar", icone: <Trash2 size={14} />, perigo: true, aoClicar: aoApagar },
          ]}
        />
      </div>
    </article>
  );
}

/** Tela própria da Biblioteca: todos os itens do espaço com miniaturas, filtros e ações. */
export function TelaBiblioteca() {
  const itens = useLoja((s) => s.itensBiblioteca);
  const htmlLocalPorItem = useLoja((s) => s.htmlLocalPorItem);
  const bots = useLoja((s) => s.bots);
  const abrirVisorItem = useLoja((s) => s.abrirVisorItem);
  const atualizarItem = useLoja((s) => s.atualizarItemBiblioteca);
  const excluirComDesfazer = useLoja((s) => s.excluirItemComDesfazer);

  const [busca, setBusca] = useState("");
  const [tipo, setTipo] = useState<FiltroTipo>("todos");
  const [botFiltro, setBotFiltro] = useState<string>("todos");
  const [ordem, setOrdem] = useState<OrdemBiblioteca>("recentes");
  const [renomeando, setRenomeando] = useState<ItemBiblioteca | null>(null);

  const botsPorId = useMemo(() => new Map(bots.map((b) => [b.id, b])), [bots]);

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return itens
      .filter((i) => (tipo === "todos" ? true : i.tipo === tipo))
      .filter((i) => (botFiltro === "todos" ? true : i.botId === botFiltro))
      .filter((i) =>
        termo ? i.nome.toLowerCase().includes(termo) || i.descricao.toLowerCase().includes(termo) : true,
      )
      .sort((a, b) => {
        if (a.fixado !== b.fixado) return a.fixado ? -1 : 1;
        if (ordem === "nome") return a.nome.localeCompare(b.nome, "pt-BR");
        if (ordem === "tamanho") return b.tamanho - a.tamanho;
        return Date.parse(b.atualizadoEm) - Date.parse(a.atualizadoEm);
      });
  }, [itens, tipo, botFiltro, busca, ordem]);

  const fixados = useMemo(() => filtrados.filter((i) => i.fixado), [filtrados]);
  const demais = useMemo(() => filtrados.filter((i) => !i.fixado), [filtrados]);
  const botAtual = botFiltro !== "todos" ? botsPorId.get(botFiltro) ?? null : null;
  const temFiltro = Boolean(busca.trim() || tipo !== "todos" || botFiltro !== "todos");

  const limparFiltros = () => {
    setBusca("");
    setTipo("todos");
    setBotFiltro("todos");
  };

  return (
    <section className="tb-bib-tela" aria-label="Biblioteca">
      <header className="tb-bib-tela__topo">
        <div className="tb-bib-tela__titulo-bloco">
          <h1>Biblioteca</h1>
          <span className="tb-bib-tela__contagem">
            {itens.length} {itens.length === 1 ? "item" : "itens"}
          </span>
        </div>
        <Dica texto="Fechar biblioteca">
          <BotaoIcone rotulo="Fechar biblioteca" onClick={() => abrirVisorItem(null)}>
            <X size={16} />
          </BotaoIcone>
        </Dica>
      </header>

      {itens.length > 0 && (
        <div className="tb-bib-tela__barra">
          <div className="tb-bib-tela__busca">
            <Campo
              pilula
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar página ou arquivo"
              iconeEsquerda={<Search size={14} />}
            />
          </div>

          <div className="tb-bib-tela__filtros">
            <Segmentado
              valor={tipo}
              aoMudar={(v) => setTipo(v as FiltroTipo)}
              opcoes={[
                { valor: "todos", rotulo: "Todos" },
                { valor: "pagina", rotulo: "Páginas" },
                { valor: "arquivo", rotulo: "Arquivos" },
                { valor: "imagem", rotulo: "Imagens" },
              ]}
            />

            <Menu
              lado="bottom"
              alinhar="end"
              gatilho={
                <Botao variante="contorno" tamanho="sm" icone={<Filter size={13} />}>
                  {botAtual ? botAtual.nome : "Todos os bots"}
                </Botao>
              }
              itens={[
                {
                  rotulo: "Todos os bots",
                  marcado: botFiltro === "todos",
                  aoClicar: () => setBotFiltro("todos"),
                },
                ...(bots.length > 0 ? [{ tipo: "divisor" as const }] : []),
                ...bots.map((b) => ({
                  rotulo: b.nome,
                  icone: <AvatarBot forma={b.forma} cor={b.cor} tamanho={16} humor="descanso" reage={false} />,
                  marcado: botFiltro === b.id,
                  aoClicar: () => setBotFiltro(b.id),
                })),
              ]}
            />

            <Menu
              lado="bottom"
              alinhar="end"
              gatilho={
                <Botao variante="contorno" tamanho="sm" icone={<ArrowUpDown size={13} />}>
                  {ordem === "recentes" ? "Recentes" : ordem === "nome" ? "Nome" : "Tamanho"}
                </Botao>
              }
              itens={[
                { rotulo: "Mais recentes", marcado: ordem === "recentes", aoClicar: () => setOrdem("recentes") },
                { rotulo: "Nome", marcado: ordem === "nome", aoClicar: () => setOrdem("nome") },
                { rotulo: "Tamanho", marcado: ordem === "tamanho", aoClicar: () => setOrdem("tamanho") },
              ]}
            />
          </div>
        </div>
      )}

      <div className="tb-bib-tela__corpo rolavel">
        {itens.length === 0 ? (
          <div className="tb-bib-vazia">
            <AvatarBot forma="bolinha" cor="preto" tamanho={58} humor="descanso" />
            <h2>Sua biblioteca ainda está vazia</h2>
            <p>
              Peça para um bot montar um painel, lista ou relatório. Tudo que ele criar aparece aqui com prévia e histórico.
            </p>
            <Botao variante="primario" onClick={() => abrirVisorItem(null)}>
              Voltar para a conversa
            </Botao>
          </div>
        ) : filtrados.length === 0 ? (
          <div className="tb-bib-vazia">
            <h2>Nada encontrado</h2>
            <p>Nenhum item combina com os filtros escolhidos agora.</p>
            {temFiltro && (
              <Botao variante="secundario" onClick={limparFiltros}>
                Limpar filtros
              </Botao>
            )}
          </div>
        ) : (
          <div className="tb-bib-tela__secoes">
            {fixados.length > 0 && (
              <div className="tb-bib-secao">
                <h2 className="tb-bib-secao__rotulo">Fixados</h2>
                <div className="tb-bib-grade">
                  {fixados.map((item) => (
                    <CartaoGradeBiblioteca
                      key={item.id}
                      item={item}
                      bot={botsPorId.get(item.botId) ?? null}
                      htmlLocal={htmlLocalPorItem[item.id]}
                      aoAbrir={() => abrirVisorItem(item.id)}
                      aoFixar={() => void atualizarItem(item.id, { fixado: !item.fixado })}
                      aoRenomear={() => setRenomeando(item)}
                      aoApagar={() => excluirComDesfazer(item.id)}
                    />
                  ))}
                </div>
              </div>
            )}

            {demais.length > 0 && (
              <div className="tb-bib-secao">
                {fixados.length > 0 && <h2 className="tb-bib-secao__rotulo">Todos os itens</h2>}
                <div className="tb-bib-grade">
                  {demais.map((item) => (
                    <CartaoGradeBiblioteca
                      key={item.id}
                      item={item}
                      bot={botsPorId.get(item.botId) ?? null}
                      htmlLocal={htmlLocalPorItem[item.id]}
                      aoAbrir={() => abrirVisorItem(item.id)}
                      aoFixar={() => void atualizarItem(item.id, { fixado: !item.fixado })}
                      aoRenomear={() => setRenomeando(item)}
                      aoApagar={() => excluirComDesfazer(item.id)}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {renomeando && (
        <DialogoTexto
          titulo="Renomear item"
          rotulo="Novo nome"
          valorInicial={renomeando.nome}
          acao="Salvar"
          aoSalvar={(novoNome) => void atualizarItem(renomeando.id, { nome: novoNome })}
          aoFechar={() => setRenomeando(null)}
        />
      )}

      <BarraDesfazerExclusao />
    </section>
  );
}

/**
 * Versão compacta da biblioteca pronta para o PainelDireito:
 * miniaturas reais, busca, filtro por tipo e bot, fixar, renomear, apagar com desfazer e link para a tela inteira.
 */
export function BibliotecaPainel({ botId }: { botId?: string }) {
  const itens = useLoja((s) => s.itensBiblioteca);
  const htmlLocalPorItem = useLoja((s) => s.htmlLocalPorItem);
  const bots = useLoja((s) => s.bots);
  const abrirVisorItem = useLoja((s) => s.abrirVisorItem);
  const atualizarItem = useLoja((s) => s.atualizarItemBiblioteca);
  const excluirComDesfazer = useLoja((s) => s.excluirItemComDesfazer);

  const [busca, setBusca] = useState("");
  const [tipo, setTipo] = useState<FiltroTipo>("todos");
  const [botFiltro, setBotFiltro] = useState<string>(botId ?? "todos");
  const [renomeando, setRenomeando] = useState<ItemBiblioteca | null>(null);

  const escopoBot = botId ?? (botFiltro === "todos" ? undefined : botFiltro);

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return itens
      .filter((i) => (escopoBot ? i.botId === escopoBot : true))
      .filter((i) => (tipo === "todos" ? true : i.tipo === tipo))
      .filter((i) => (q ? i.nome.toLowerCase().includes(q) || i.descricao.toLowerCase().includes(q) : true))
      .sort((a, b) => {
        if (a.fixado !== b.fixado) return a.fixado ? -1 : 1;
        return Date.parse(b.atualizadoEm) - Date.parse(a.atualizadoEm);
      });
  }, [itens, escopoBot, tipo, busca]);

  const temItensNoEscopo = itens.some((i) => (botId ? i.botId === botId : true));

  return (
    <div className="tb-bib-painel">
      <div className="tb-bib-painel__acoes-topo">
        <Campo
          pilula
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar"
          iconeEsquerda={<Search size={14} />}
        />
        <Dica texto="Abrir biblioteca em tela cheia">
          <BotaoIcone rotulo="Abrir biblioteca completa" tamanho={34} onClick={() => abrirVisorItem(ID_TELA_BIBLIOTECA)}>
            <LayoutGrid size={15} />
          </BotaoIcone>
        </Dica>
      </div>

      {temItensNoEscopo && (
        <div className="tb-bib-painel__filtros">
          <Segmentado
            valor={tipo}
            aoMudar={(v) => setTipo(v as FiltroTipo)}
            opcoes={[
              { valor: "todos", rotulo: "Todos" },
              { valor: "pagina", rotulo: "Páginas" },
              { valor: "arquivo", rotulo: "Arquivos" },
            ]}
          />
          {!botId && bots.length > 1 && (
            <Menu
              lado="bottom"
              alinhar="end"
              gatilho={
                <BotaoIcone rotulo="Filtrar por bot" tamanho={28}>
                  <Filter size={14} />
                </BotaoIcone>
              }
              itens={[
                { rotulo: "Todos os bots", marcado: botFiltro === "todos", aoClicar: () => setBotFiltro("todos") },
                ...bots.map((b) => ({
                  rotulo: b.nome,
                  marcado: botFiltro === b.id,
                  aoClicar: () => setBotFiltro(b.id),
                })),
              ]}
            />
          )}
        </div>
      )}

      {!temItensNoEscopo ? (
        <div className="tb-bib-painel__vazia">
          As páginas e os arquivos que este bot cria aparecem aqui.
        </div>
      ) : filtrados.length === 0 ? (
        <div className="tb-bib-painel__vazia">Nenhum item encontrado para esse filtro.</div>
      ) : (
        <div className="tb-bib-painel__lista">
          {filtrados.map((item) => (
            <div key={item.id} className="tb-bib-painel__linha">
              <button
                type="button"
                className="tb-bib-painel__clique"
                onClick={() => abrirVisorItem(item.id)}
              >
                <MiniaturaItem item={item} htmlLocal={htmlLocalPorItem[item.id]} compacta />
                <span className="tb-bib-painel__meta">
                  <span className="tb-bib-painel__nome">
                    {item.fixado && <Pin size={11} className="tb-bib-card__pin" aria-hidden="true" />}
                    <span>{item.nome}</span>
                  </span>
                  <span className="tb-bib-painel__sub">
                    {item.tipo === "pagina"
                      ? item.guardaDados
                        ? "Página · guarda dados"
                        : "Página"
                      : `${item.tipo === "imagem" ? "Imagem" : rotuloDe(item)} · ${formatarTamanho(item.tamanho)}`}
                  </span>
                </span>
              </button>

              <Menu
                lado="bottom"
                alinhar="end"
                gatilho={
                  <BotaoIcone rotulo={`Opções de ${item.nome}`} tamanho={28}>
                    <MoreHorizontal size={14} />
                  </BotaoIcone>
                }
                itens={[
                  {
                    rotulo: item.fixado ? "Desafixar" : "Fixar",
                    icone: item.fixado ? <PinOff size={14} /> : <Pin size={14} />,
                    aoClicar: () => void atualizarItem(item.id, { fixado: !item.fixado }),
                  },
                  { rotulo: "Renomear", icone: <Pencil size={14} />, aoClicar: () => setRenomeando(item) },
                  {
                    rotulo: "Apagar",
                    icone: <Trash2 size={14} />,
                    perigo: true,
                    aoClicar: () => excluirComDesfazer(item.id),
                  },
                ]}
              />
            </div>
          ))}
        </div>
      )}

      {renomeando && (
        <DialogoTexto
          titulo="Renomear item"
          rotulo="Novo nome"
          valorInicial={renomeando.nome}
          acao="Salvar"
          aoSalvar={(novoNome) => void atualizarItem(renomeando.id, { nome: novoNome })}
          aoFechar={() => setRenomeando(null)}
        />
      )}

      <BarraDesfazerExclusao />
    </div>
  );
}
