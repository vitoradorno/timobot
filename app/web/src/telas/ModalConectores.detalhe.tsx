import { rotulosEntrada } from "@comum/aplicativos";
import { useMemo, useState } from "react";
import { ArrowUpRight, LogOut, RefreshCw, Trash2 } from "lucide-react";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { Cartao } from "@/componentes/Cartao";
import { Chave } from "@/componentes/Chave";
import { LinhaDeAjuste } from "@/componentes/LinhaDeAjuste";
import { MarcaApp } from "@/componentes/MarcaApp";
import type { ConectorTela, FerramentaApp } from "@/estado/fatias/aplicativos";
import { useLoja } from "@/estado/loja";
import { podeUsarAplicativos } from "@/estado/util";
import { EntradaDoApp, type EstadoEntradaForm } from "./ModalConectores.entrada";
import "./ModalConectores.detalhe.css";

const PAGINA_DE_CONECTORES = "https://claude.ai/settings/connectors";
const LIMITE_VISIVEL_GRUPO = 8;

interface Props {
  conector: ConectorTela;
  podeGerenciar: boolean;
  aoTrocarConector: (id: string) => void;
  aoAbrirPonte: (marca: string) => void;
}

export function DetalheDoApp({ conector, podeGerenciar, aoTrocarConector, aoAbrirPonte }: Props) {
  const bots = useLoja((s) => s.bots);
  const motores = useLoja((s) => s.motores);
  const esperandoEntradaId = useLoja((s) => s.esperandoEntradaId);
  const atualizarBot = useLoja((s) => s.atualizarBot);
  const adicionarConectorMcp = useLoja((s) => s.adicionarConectorMcp);
  const iniciarEntradaConector = useLoja((s) => s.iniciarEntradaConector);
  const atualizarConectorMcp = useLoja((s) => s.atualizarConectorMcp);
  const desconectarConector = useLoja((s) => s.desconectarConector);
  const removerConector = useLoja((s) => s.removerConector);
  const abrirEntrada = useLoja((s) => s.abrirEntrada);
  const avisoEntrada = useLoja(s => s.avisoEntrada);
  const cancelarEntrada = useLoja(s => s.cancelarEntrada);

  const [mensagemPedido, setMensagemPedido] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [erroLocal, setErroLocal] = useState<string | null>(null);
  const [ultimaUrlOAuth, setUltimaUrlOAuth] = useState<string | null>(null);
  const [verTodasVer, setVerTodasVer] = useState(false);
  const [verTodasMexer, setVerTodasMexer] = useState(false);
  const [form, setForm] = useState<EstadoEntradaForm>({
    modoAvancado:
      conector.modoEntrada === "oauth_cliente"
        ? "cliente"
        : conector.modoEntrada === "chave"
          ? "chave"
          : "oauth",
    mostrarOpcoes: conector.modoEntrada === "oauth_cliente" || conector.modoEntrada === "chave",
    redirecionamento: null,
    clienteId: "",
    clienteSegredo: "",
    cabecalhoNome: "Authorization",
    cabecalhoValor: "",
  });

  const atualizarForm = (parcial: Partial<EstadoEntradaForm>) => setForm((f) => ({ ...f, ...parcial }));

  const conectado = conector.estado === "conectado";
  const esperando = esperandoEntradaId === conector.id;
  const ehClaude = conector.origem === "claude";

  const ferramentas = conector.ferramentas ?? [];
  const ferramentasVer = useMemo(() => ferramentas.filter((f) => f.tipo === "ver"), [ferramentas]);
  const ferramentasMexer = useMemo(() => ferramentas.filter((f) => f.tipo === "mexer"), [ferramentas]);
  const totalFerramentas = conector.totalFerramentas ?? ferramentas.length;

  const abrirJanelaOAuth = (id: string, url: string) => {
    setUltimaUrlOAuth(url);
    abrirEntrada(id, url);
  };

  const conectarAgora = async () => {
    setErroLocal(null);
    setEnviando(true);
    try {
      let alvoId = conector.id;
      if (conector.origem === "catalogo") {
        if (!conector.endereco) {
          setErroLocal("Este aplicativo não tem endereço de servidor próprio.");
          return;
        }
        const criado = await adicionarConectorMcp(conector.nome, conector.endereco, {
          descricao: conector.descricao,
          categoria: conector.categoria,
          marca: conector.marca ?? undefined,
          clienteId: form.modoAvancado === "cliente" ? form.clienteId.trim() : undefined,
          clienteSegredo: form.modoAvancado === "cliente" ? form.clienteSegredo.trim() : undefined,
          cabecalhoNome: form.modoAvancado === "chave" ? form.cabecalhoNome.trim() : undefined,
          cabecalhoValor: form.modoAvancado === "chave" ? form.cabecalhoValor.trim() : undefined,
        });
        if (!criado) return;
        alvoId = criado.id;
        aoTrocarConector(criado.id);
        if (criado.estado === "conectado" || criado.estado === "erro" || form.modoAvancado === "chave") return;
      }

      const res = await iniciarEntradaConector(alvoId, {
        clienteId: form.modoAvancado === "cliente" ? form.clienteId.trim() : undefined,
        clienteSegredo: form.modoAvancado === "cliente" ? form.clienteSegredo.trim() : undefined,
        cabecalhoNome: form.modoAvancado === "chave" ? form.cabecalhoNome.trim() : undefined,
        cabecalhoValor: form.modoAvancado === "chave" ? form.cabecalhoValor.trim() : undefined,
      });

      if ("precisaCliente" in res) {
        atualizarForm({ modoAvancado: "cliente", mostrarOpcoes: true, redirecionamento: res.redirecionamento });
        setErroLocal(res.erro);
        return;
      }

      if (!res.conectado) {
        abrirJanelaOAuth(alvoId, res.endereco);
      }
    } catch (e) {
      setErroLocal(e instanceof Error ? e.message : "Não consegui iniciar a entrada. Tente de novo.");
    } finally {
      setEnviando(false);
    }
  };

  const atualizarAgora = async () => {
    setErroLocal(null);
    setSincronizando(true);
    try {
      await atualizarConectorMcp(conector.id);
    } catch (e) {
      setErroLocal(e instanceof Error ? e.message : "Não consegui atualizar as ações deste aplicativo.");
    } finally {
      setSincronizando(false);
    }
  };

  const botsVisiveis = bots.filter((b) => !b.oculto);
  const mensagemErro = erroLocal ?? (conector.estado === "erro" ? conector.aviso : null);

  return (
    <div className="tb-apps__detalhe">
      <div className="tb-apps__detalhe-cabeca">
        <MarcaApp conector={conector} tamanho={56} />
        <div className="tb-apps__detalhe-titulos">
          <div className="tb-apps__detalhe-linha-titulo">
            <h2>{conector.nome}</h2>
            {esperando ? (
              <span className="tb-cartao-app__selo tb-cartao-app__selo--ambar">Esperando você entrar</span>
            ) : conectado ? (
              <span className="tb-cartao-app__selo tb-cartao-app__selo--verde">Conectado</span>
            ) : conector.estado === "precisa_entrar" ? (
              <span className="tb-cartao-app__selo tb-cartao-app__selo--ambar">Precisa entrar</span>
            ) : conector.estado === "erro" ? (
              <span className="tb-cartao-app__selo tb-cartao-app__selo--erro">Com erro</span>
            ) : null}
          </div>
          <p className="tb-apps__detalhe-texto">{conector.descricao}</p>
        </div>
      </div>

      {conector.exemplos && (
        <>
          <div className="tb-apps__rotulo">O que dá para pedir</div>
          {conector.exemplos.map(pedido => (
            <button type="button" key={pedido} className="tb-apps__pedido" onClick={() => {
              const loja = useLoja.getState();
              const conversa = [...loja.bots, ...loja.grupos].find(c => c.id === loja.conversaAtivaId);
              if (!conversa || conversa.rascunho?.trim() || esperando) {
                if (!navigator.clipboard) {
                  setMensagemPedido("Selecione o pedido e copie o texto.");
                  return;
                }
                void navigator.clipboard.writeText(pedido).then(() => setMensagemPedido("Pedido copiado."))
                  .catch(() => setMensagemPedido("Não consegui copiar. Selecione o texto e copie."));
                return;
              }
              useLoja.setState({ modalConectores: false, paginaBotAbertaId: null, modalConfiguracoes: null, itemVisorAbertoId: null });
              loja.preencherCampo(pedido);
            }}>
              {pedido} <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          ))}
          {mensagemPedido && <span className="tb-apps__explica" role="status">{mensagemPedido}</span>}
          <div className="tb-apps__guia">
            {!conectado && !ehClaude && conector.modoEntrada && <strong>{rotulosEntrada[conector.modoEntrada]}</strong>}
            <a className="tb-apps__externo" href={conector.documentacao} target="_blank" rel="noopener noreferrer">
              Guia oficial <ArrowUpRight size={14} />
            </a>
          </div>
          {conector.avisoRetorno && <p className="tb-apps__aviso-ambar">{conector.avisoRetorno}</p>}
          {!conectado && !esperando && !ehClaude && conector.passos && (
            <ol className="tb-apps__passos">{conector.passos.map(passo => <li key={passo}>{passo}</li>)}</ol>
          )}
        </>
      )}

      {esperando && (
        <div className="tb-apps__espera" role="status">
          <AvatarBot forma="bolinha" cor="preto" tamanho={36} humor="esperando" reage={false} />
          <div className="tb-apps__espera-texto">
            <strong>Esperando você entrar no {conector.nome}</strong>
            <span>Conclua o login na janela que abriu. Este cartão muda sozinho quando voltar.</span>
          </div>
          <div className="tb-apps__espera-acoes">
            {ultimaUrlOAuth && (
              <Botao variante="secundario" tamanho="sm" onClick={() => abrirJanelaOAuth(conector.id, ultimaUrlOAuth)}>
                Abrir de novo
              </Botao>
            )}
            <Botao variante="fantasma" tamanho="sm" onClick={() => cancelarEntrada()}>
              Cancelar
            </Botao>
          </div>
        </div>
      )}

      {avisoEntrada?.id === conector.id && !conectado && (
        <p role="status" className="tb-apps__aviso-ambar">{avisoEntrada.mensagem}</p>
      )}
      {mensagemErro && (
        <div className="tb-apps__erro-bloco" role="alert">
          <p>{mensagemErro}</p>
          {podeGerenciar && conector.origem === "mcp" && conector.estado === "erro" && !conector.avisoRetorno && (
            <div className="tb-apps__erro-acoes">
              <Botao variante="primario" tamanho="sm" disabled={sincronizando} onClick={() => void atualizarAgora()}>
                {sincronizando ? "Tentando…" : "Tentar de novo"}
              </Botao>
              <Botao variante="fantasma" tamanho="sm" disabled={enviando} onClick={() => void conectarAgora()}>
                Reconectar
              </Botao>
            </div>
          )}
        </div>
      )}

      {conectado ? (
        <>
          <div className="tb-apps__conta-bloco">
            <div className="tb-apps__conta-info">
              <span className="tb-apps__rotulo-inline">Conta conectada</span>
              <strong>
                {conector.conta || (ehClaude ? "Conta Claude desta máquina" : "Conectado neste espaço")}
              </strong>
            </div>
            {podeGerenciar && !ehClaude && (
              <div className="tb-apps__conta-acoes">
                <Botao
                  variante="secundario"
                  tamanho="sm"
                  icone={<RefreshCw size={13} />}
                  disabled={sincronizando}
                  onClick={() => void atualizarAgora()}
                >
                  {sincronizando ? "Atualizando…" : "Atualizar"}
                </Botao>
                <Botao variante="secundario" tamanho="sm" disabled={enviando} onClick={() => void conectarAgora()}>
                  Reconectar
                </Botao>
              </div>
            )}
          </div>

          <div className="tb-apps__rotulo">Quais bots usam</div>
          <Cartao dividido>
            {botsVisiveis.map((bot) => {
              const pode = !ehClaude || podeUsarAplicativos(bot.motor);
              const ligado = pode && bot.conectores.includes(conector.id);
              return (
                <LinhaDeAjuste
                  key={bot.id}
                  icone={<AvatarBot forma={bot.forma} cor={bot.cor} tamanho={28} humor="descanso" reage={false} />}
                  titulo={bot.nome}
                  descricao={
                    pode
                      ? undefined
                      : `Usa ${motores.find((m) => m.id === bot.motor)?.nome ?? bot.motor}, que só conversa com aplicativos do espaço`
                  }
                  controle={
                    podeGerenciar ? (
                      <Chave
                        ligada={ligado}
                        desabilitada={!pode}
                        rotulo={`${bot.nome} pode usar ${conector.nome}`}
                        aoMudar={(v) =>
                          void atualizarBot(bot.id, {
                            conectores: v
                              ? [...bot.conectores, conector.id]
                              : bot.conectores.filter((id) => id !== conector.id),
                          })
                        }
                      />
                    ) : (
                      <span className="tb-apps__papel-uso">{ligado ? "Usa" : "Não usa"}</span>
                    )
                  }
                />
              );
            })}
          </Cartao>

          {ferramentas.length > 0 ? (
            <div className="tb-apps__acoes-bloco">
              <div className="tb-apps__rotulo">O que ele sabe fazer</div>
              {totalFerramentas > 60 && (
                <p className="tb-apps__explica">
                  Este aplicativo tem {totalFerramentas} ações. O bot procura só a que precisa na hora da tarefa.
                </p>
              )}
              <div className="tb-apps__grupos-acoes">
                <GrupoFerramentas
                  titulo="Ver"
                  subtitulo="Acontece sem perguntar."
                  itens={ferramentasVer}
                  expandido={verTodasVer}
                  aoAlternar={() => setVerTodasVer((v) => !v)}
                />
                <GrupoFerramentas
                  titulo="Mexer"
                  subtitulo="Pede sua confirmação na conversa."
                  itens={ferramentasMexer}
                  expandido={verTodasMexer}
                  aoAlternar={() => setVerTodasMexer((v) => !v)}
                />
              </div>
            </div>
          ) : (
            <p className="tb-apps__explica tb-apps__rotulo--longe">
              Consultar acontece sem perguntar. Para criar, enviar, mudar ou apagar algo, o bot pede sua confirmação na conversa.
            </p>
          )}

          {!ehClaude && (
            <details className="tb-apps__tecnico">
              <summary>Ver detalhes técnicos</summary>
              <div className="tb-apps__tecnico-corpo">
                {conector.endereco && (
                  <div>
                    <span>Endereço</span>
                    <code>{conector.endereco}</code>
                  </div>
                )}
                {conector.padrao && (
                  <div>
                    <span>Regra de permissão</span>
                    <code>{conector.padrao}</code>
                  </div>
                )}
                {ferramentas.length > 0 && (
                  <div>
                    <span>Nomes originais ({ferramentas.length})</span>
                    <code>{ferramentas.map((f) => f.nome).join(", ")}</code>
                  </div>
                )}
              </div>
            </details>
          )}

          {podeGerenciar && (
            <div className="tb-apps__rodape-acoes">
              {ehClaude ? (
                <a className="tb-apps__externo" href={PAGINA_DE_CONECTORES} target="_blank" rel="noopener noreferrer">
                  Gerenciar na conta Claude <ArrowUpRight size={14} />
                </a>
              ) : (
                <>
                  <Botao
                    variante="secundario"
                    icone={<LogOut size={14} />}
                    onClick={() => void desconectarConector(conector.id)}
                  >
                    Desligar
                  </Botao>
                  <Botao
                    variante="perigo"
                    icone={<Trash2 size={14} />}
                    onClick={() => {
                      for (const bot of bots) {
                        if (bot.conectores.includes(conector.id)) {
                          void atualizarBot(bot.id, {
                            conectores: bot.conectores.filter((id) => id !== conector.id),
                          });
                        }
                      }
                      void removerConector(conector.id);
                    }}
                  >
                    Remover
                  </Botao>
                </>
              )}
            </div>
          )}
        </>
      ) : esperando ? null : (
        <EntradaDoApp
          // Com erro, quem tenta de novo é o aviso acima: aqui sobra só tirar o aplicativo.
          soRemover={conector.estado === "erro" && conector.origem === "mcp" && podeGerenciar}
          conector={conector}
          podeGerenciar={podeGerenciar}
          esperando={esperando}
          enviando={enviando}
          form={form}
          aoMudarForm={atualizarForm}
          aoConectar={() => void conectarAgora()}
          aoAbrirPonte={aoAbrirPonte}
        />
      )}
    </div>
  );
}

function GrupoFerramentas({
  titulo,
  subtitulo,
  itens,
  expandido,
  aoAlternar,
}: {
  titulo: string;
  subtitulo: string;
  itens: FerramentaApp[];
  expandido: boolean;
  aoAlternar: () => void;
}) {
  if (itens.length === 0) return null;
  const visiveis = expandido ? itens : itens.slice(0, LIMITE_VISIVEL_GRUPO);
  return (
    <div className="tb-apps__grupo-acao">
      <div className="tb-apps__grupo-acao-topo">
        <strong>
          {titulo} ({itens.length})
        </strong>
        <span>{subtitulo}</span>
      </div>
      <ul className="tb-apps__lista-acoes">
        {visiveis.map((f) => (
          <li key={f.nome}>
            <span className="tb-apps__acao-rotulo">{f.rotulo}</span>
            {f.descricao && f.descricao.toLowerCase() !== f.rotulo.toLowerCase() && (
              <span className="tb-apps__acao-desc">{f.descricao}</span>
            )}
          </li>
        ))}
      </ul>
      {itens.length > LIMITE_VISIVEL_GRUPO && (
        <button type="button" className="tb-apps__ver-tudo" onClick={aoAlternar}>
          {expandido ? "Mostrar menos" : `Mostrar todas as ${itens.length}`}
        </button>
      )}
    </div>
  );
}
