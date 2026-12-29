import { useEffect, useRef, useState } from "react";
import {
  Archive,
  Clock,
  MessageCircle,
  Plus,
  Settings,
  X,
} from "lucide-react";
import { AvatarBot } from "@/componentes/AvatarBot";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Cartao } from "@/componentes/Cartao";
import { CartaoComputador } from "@/componentes/CartaoComputador";
import { Chave } from "@/componentes/Chave";
import { Segmentado } from "@/componentes/Segmentado";
import { SeletorVoz } from "@/componentes/SeletorVoz";
import { useBotDaConversa } from "@/estado/botDaConversa";
import { useLoja } from "@/estado/loja";
import { BibliotecaPainel } from "./VisorPagina";
import { formatarSeparadorData } from "@/estado/util";
import type { EstadoRodada, OrigemRodada, Rodada } from "@comum/tipos";
import { GrupoNoPainel } from "./PainelDireito.grupo";
import "./PainelDireito.css";

const ORIGEM_DA_RODADA: Record<OrigemRodada, string> = {
  conversa: "Conversa com você",
  rotina: "Rotina",
  iniciativa: "Por conta própria",
  grupo: "Conversa em grupo",
  bot: "Pedido de outro Bot",
  segunda_ia: "Segunda IA",
};

const ESTADO_DA_RODADA: Record<EstadoRodada, string> = {
  fila: "Na fila",
  rodando: "Trabalhando",
  concluida: "Concluída",
  interrompida: "Interrompida",
  erro: "Não terminou",
};

/** Enquanto trabalha mostra o que está fazendo; depois, de onde veio o pedido e quantas ações teve. */
function tituloDaRodada(rod: Rodada): string {
  const atual = rod.passos.findLast((p) => p.estado === "rodando");
  if (rod.estado === "rodando" && atual) return atual.rotulo;
  const n = rod.passos.length;
  const origem = ORIGEM_DA_RODADA[rod.origem];
  return n > 0 ? `${origem}, ${n} ${n === 1 ? "ação" : "ações"}` : origem;
}

export function PainelDireito() {
  const aberto = useLoja((s) => s.painelDireitoAberto);
  const largura = useLoja((s) => s.larguraPainelDireito);
  const aba = useLoja((s) => s.abaPainelDireito);
  const conversaId = useLoja((s) => s.conversaAtivaId);
  const rotinasPorBot = useLoja((s) => s.rotinasPorBot);
  const rodadasPorBot = useLoja((s) => s.rodadasPorBot);
  const sugestoesPorBot = useLoja((s) => s.sugestoesPorBot);
  const sugestoesOcultas = useLoja((s) => s.sugestoesOcultasPorBot);

  const definirPainelDireito = useLoja((s) => s.definirPainelDireito);
  const definirLarguraPainel = useLoja((s) => s.definirLarguraPainel);
  const abrirPaginaBot = useLoja((s) => s.abrirPaginaBot);
  const atualizarBot = useLoja((s) => s.atualizarBot);
  const alternarRotina = useLoja((s) => s.alternarRotina);
  const preencherCampo = useLoja((s) => s.preencherCampo);
  const ocultarSugestoes = useLoja((s) => s.ocultarSugestoes);

  const [editandoSobre, setEditandoSobre] = useState(false);
  const [textoSobre, setTextoSobre] = useState("");
  const [expandirSobre, setExpandirSobre] = useState(false);

  const arrastandoRef = useRef(false);

  const bot = useBotDaConversa(conversaId);
  const arquivadas = useLoja((s) => (bot ? s.conversas.filter((c) => c.botId === bot.id && c.arquivadaEm).length : 0));
  const botId = bot?.id;
  useEffect(() => {
    // Sem conexão a linha só não aparece; a lista das arquivadas avisa quando é aberta.
    if (aberto && botId) void useLoja.getState().carregarArquivadas(botId).catch(() => {});
  }, [aberto, botId]);
  const grupo = useLoja((s) => s.grupos.find((g) => g.id === conversaId) ?? null);
  const rotinas = bot ? rotinasPorBot[bot.id] ?? [] : [];
  const rodadas = bot ? rodadasPorBot[bot.id] ?? [] : [];
  const sugestoes = bot ? sugestoesPorBot[bot.id] ?? [{ id: "sug_rotina", titulo: "Criar uma rotina conversando", texto: "Ajude-me a configurar uma rotina. Pergunte o que ela deve fazer e quando deve ser executada, e sugira algumas ideias para eu começar." }] : [];

  const iniciarRedimensionar = (e: React.PointerEvent) => {
    e.preventDefault();
    arrastandoRef.current = true;
    const mover = (ev: PointerEvent) => {
      if (!arrastandoRef.current) return;
      definirLarguraPainel(window.innerWidth - ev.clientX);
    };
    const soltar = () => {
      arrastandoRef.current = false;
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
  };

  if (grupo) {
    return (
      <aside
        aria-label={`Detalhes do grupo ${grupo.nome}`}
        className={["tb-painel", aberto ? "tb-painel--aberto" : ""].join(" ")}
        style={{ width: aberto ? largura : 0 }}
        inert={!aberto}
      >
        <div className="tb-painel__alca" onPointerDown={iniciarRedimensionar} aria-hidden="true" />
        <div className="tb-painel__miolo" style={{ width: largura }}>
          <GrupoNoPainel grupo={grupo} />
        </div>
      </aside>
    );
  }

  if (!bot) return null;

  const sobreLongo = bot.resumo.length > 180;

  return (
    <aside
      aria-label={`Detalhes de ${bot.nome}`}
      className={["tb-painel", aberto ? "tb-painel--aberto" : ""].join(" ")}
      style={{ width: aberto ? largura : 0 }}
      inert={!aberto}
    >
      <div className="tb-painel__alca" onPointerDown={iniciarRedimensionar} aria-hidden="true" />

      <div className="tb-painel__miolo" style={{ width: largura }}>
        <div className="tb-painel__topo">
          <BotaoIcone rotulo="Página do bot" variante="flutuante" tamanho={36} onClick={() => abrirPaginaBot(bot.id)}>
            <Settings size={16} strokeWidth={1.7} />
          </BotaoIcone>
          <BotaoIcone rotulo="Fechar painel" variante="flutuante" tamanho={36} onClick={() => definirPainelDireito(false)}>
            <X size={16} strokeWidth={1.7} />
          </BotaoIcone>
        </div>

        <div className="tb-painel__cabeca">
          <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={60} humor="descanso" />
          <h2 className="tb-painel__nome">{bot.nome}</h2>
          <div className="tb-painel__abas-linha">
            <Segmentado
              valor={aba}
              aoMudar={(v) => definirPainelDireito(true, v)}
              opcoes={[
                { valor: "atividade", rotulo: "Atividade" },
                { valor: "biblioteca", rotulo: "Biblioteca" },
              ]}
            />
          </div>
        </div>

        <div className="tb-painel__corpo rolavel">
          {aba === "atividade" ? (
            <div className="tb-painel__secoes">
              {/* Sobre */}
              <div className="tb-painel__bloco">
                <div className="tb-painel__rotulo">Sobre</div>
                <Cartao className="tb-painel__sobre-card">
                  {editandoSobre ? (
                    <textarea
                      autoFocus
                      rows={3}
                      value={textoSobre}
                      placeholder="Adicionar uma descrição"
                      className="tb-painel__sobre-input"
                      onChange={(e) => setTextoSobre(e.target.value)}
                      onBlur={() => {
                        setEditandoSobre(false);
                        if (textoSobre.trim() !== bot.resumo) {
                          void atualizarBot(bot.id, { resumo: textoSobre.trim() });
                        }
                      }}
                    />
                  ) : (
                    <div
                      role="button"
                      tabIndex={0}
                      className="tb-painel__sobre-texto-wrap"
                      onClick={() => {
                        setTextoSobre(bot.resumo);
                        setEditandoSobre(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          setTextoSobre(bot.resumo);
                          setEditandoSobre(true);
                        }
                      }}
                    >
                      {bot.resumo ? (
                        <>
                          <div
                            className={[
                              "tb-painel__sobre-texto",
                              sobreLongo && !expandirSobre ? "tb-painel__sobre-texto--cortado" : "",
                            ].join(" ")}
                          >
                            {bot.resumo}
                          </div>
                          {sobreLongo && (
                            <button
                              type="button"
                              className="tb-painel__mostrar-mais"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandirSobre((v) => !v);
                              }}
                            >
                              {expandirSobre ? "Mostrar menos" : "Mostrar mais"}
                            </button>
                          )}
                        </>
                      ) : (
                        <span className="tb-painel__sobre-vazio">Adicionar uma descrição</span>
                      )}
                    </div>
                  )}
                </Cartao>
              </div>

              {/* Rotinas ou Sugestões */}
              {rotinas.length > 0 ? (
                <div className="tb-painel__bloco">
                  <div className="tb-painel__rotulo-linha">
                    <span className="tb-painel__rotulo">Rotinas</span>
                    <button type="button" className="tb-painel__link" onClick={() => useLoja.setState({ rotinaAbertaId: `nova:${bot.id}` })}>
                      Nova rotina
                    </button>
                  </div>
                  <Cartao>
                    {rotinas.map((r) => (
                      <div
                        key={r.id}
                        role="button"
                        tabIndex={0}
                        className="tb-painel__rotina"
                        onClick={() => useLoja.setState({ rotinaAbertaId: r.id })}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            useLoja.setState({ rotinaAbertaId: r.id });
                          }
                        }}
                      >
                        <Clock size={15} className="tb-painel__rotina-ic" />
                        <div className="tb-painel__rotina-info">
                          <div className="tb-painel__rotina-nome">{r.nome}</div>
                          <div className="tb-painel__rotina-estado">{r.ativa ? r.quando : "Pausada"}</div>
                        </div>
                        <div onClick={(e) => e.stopPropagation()}>
                          <Chave
                            pequena
                            ligada={r.ativa}
                            rotulo={`Alternar rotina ${r.nome}`}
                            aoMudar={(v) => void alternarRotina(r, v)}
                          />
                        </div>
                      </div>
                    ))}
                  </Cartao>
                </div>
              ) : (
                <>
                  {!sugestoesOcultas[bot.id] && (
                    <div className="tb-painel__bloco">
                      <div className="tb-painel__rotulo-linha">
                        <span className="tb-painel__rotulo">Sugestões</span>
                        <button
                          type="button"
                          className="tb-painel__link"
                          onClick={() => ocultarSugestoes(bot.id)}
                        >
                          Ocultar
                        </button>
                      </div>
                      <Cartao dividido>
                        {sugestoes.map((sug, i) => (
                          <button
                            key={sug.id}
                            type="button"
                            className="tb-painel__sugestao"
                            onClick={() => preencherCampo(sug.texto)}
                          >
                            {i === 0 ? (
                              <Clock size={16} className="tb-painel__rotina-ic" />
                            ) : (
                              <MessageCircle size={16} className="tb-painel__rotina-ic" />
                            )}
                            <span>{sug.titulo}</span>
                          </button>
                        ))}
                      </Cartao>
                    </div>
                  )}
                  <div className="tb-painel__bloco">
                    <div className="tb-painel__rotulo">Rotinas</div>
                    <Cartao>
                      <button type="button" className="tb-painel__sugestao" onClick={() => useLoja.setState({ rotinaAbertaId: `nova:${bot.id}` })}>
                        <Plus size={16} className="tb-painel__rotina-ic" />
                        <span>Nova rotina</span>
                      </button>
                    </Cartao>
                  </div>
                </>
              )}

              {arquivadas > 0 && (
                <div className="tb-painel__bloco">
                  <div className="tb-painel__rotulo">Conversas</div>
                  <Cartao>
                    <button type="button" className="tb-painel__sugestao" onClick={() => useLoja.setState({ arquivadasDe: bot.id })}>
                      <Archive size={16} className="tb-painel__rotina-ic" />
                      <span>Conversas arquivadas ({arquivadas})</span>
                    </button>
                  </Cartao>
                </div>
              )}

              <div className="tb-painel__bloco">
                <div className="tb-painel__rotulo">Computador</div>
                <CartaoComputador bot={bot} />
              </div>

              {/* Chat de voz */}
              <div className="tb-painel__bloco">
                <div className="tb-painel__rotulo">Chat de voz</div>
                <Cartao>
                  <div className="tb-painel__voz-linha">
                    <span>Voz</span>
                    <SeletorVoz bot={bot} aoMudar={(voz) => void atualizarBot(bot.id, { voz })} />
                  </div>
                </Cartao>
              </div>

              {/* Atividade recente */}
              {rodadas.length > 0 && (
                <div className="tb-painel__bloco">
                  <div className="tb-painel__rotulo">Execuções recentes</div>
                  <Cartao dividido>
                    {rodadas.slice(0, 4).map((rod) => (
                      <div key={rod.id} className="tb-painel__rodada">
                        <div className="tb-painel__rodada-titulo">
                          {tituloDaRodada(rod)}
                        </div>
                        <div className="tb-painel__rodada-meta">
                          <span>{ESTADO_DA_RODADA[rod.estado]}</span>
                          <span>·</span>
                          <span>{formatarSeparadorData(rod.terminadaEm ?? rod.iniciadaEm)}</span>
                        </div>
                      </div>
                    ))}
                  </Cartao>
                </div>
              )}
            </div>
          ) : (
            <BibliotecaPainel botId={bot.id} />
          )}
        </div>
      </div>
    </aside>
  );
}
