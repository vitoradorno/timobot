import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Plus, X } from "lucide-react";
import { fraseEmail } from "@comum/email";
import {
  type Conferencia,
  cronParaFrase,
  fraseParaCron,
  type Gatilho,
  type ResultadoExecucaoManual,
  type ResultadoTesteConferencia,
} from "@comum/rotina";
import type { Canal } from "@comum/canais";
import type { Rotina } from "@comum/tipos";
import type { Humor } from "@/avatar/boneco";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { AreaTexto } from "@/componentes/Campo";
import { Chave } from "@/componentes/Chave";
import { Modal } from "@/componentes/Modal";
import { Segmentado } from "@/componentes/Segmentado";
import { useLoja } from "@/estado/loja";
import { ModalRotinaConferencia } from "./ModalRotina.conferencia";
import { ModalRotinaFrase } from "./ModalRotina.frase";
import { ModalRotinaGatilho } from "./ModalRotina.gatilho";
import { ModalRotinaHistorico } from "./ModalRotina.historico";
import { useCanaisDaRotina } from "./ModalRotina.canal";
import { ListaRotinasBot } from "./ModalRotina.lista";
import { ModalRotinaRodape } from "./ModalRotina.rodape";
import "./ModalRotina.css";
import "./ModalRotina.partes.css";
import "./ModalRotina.lista.css";

export { ListaRotinasBot };

type ModoModal =
  | { tipo: "fechado" }
  | { tipo: "lista"; botId: string }
  | { tipo: "nova"; botId: string }
  | { tipo: "rotina"; rotina: Rotina };

function resumoGatilhoParaFrase(gatilho: Gatilho, quandoHorario: string, outras: Rotina[], canais: Canal[]): string {
  if (gatilho.tipo === "horario") {
    const q = quandoHorario.trim() || "dias úteis às 8:00";
    return q.charAt(0).toLowerCase() + q.slice(1);
  }
  if (gatilho.tipo === "chamada") return "chegar uma chamada externa";
  if (gatilho.tipo === "email") {
    const frase = fraseEmail(gatilho).replace(/^Quando\s+/i, "");
    return frase.charAt(0).toLowerCase() + frase.slice(1);
  }
  if (gatilho.tipo === "canal") {
    const onde = canais.find((c) => c.id === gatilho.canalId)?.nome;
    const mensagem = gatilho.contem ? `chegar mensagem com "${gatilho.contem}"` : "chegar mensagem";
    return onde ? `${mensagem} em ${onde}` : `${mensagem} no canal`;
  }
  if (gatilho.tipo === "rotina") {
    const origem = outras.find((r) => r.id === gatilho.rotinaId);
    return origem ? `terminar "${origem.nome}"` : "terminar outra rotina";
  }
  return gatilho.pasta ? `mudar arquivo em ${gatilho.pasta}` : "mudar arquivo na pasta";
}

/** O que ainda falta escolher para a rotina ter como começar. */
function faltaNoGatilho(gatilho: Gatilho, temCanal: boolean): string | null {
  if (gatilho.tipo === "email" && !gatilho.contaId) return "Escolha ou ligue uma conta de e-mail antes de salvar.";
  if (gatilho.tipo === "canal" && !gatilho.canalId) {
    return temCanal ? "Escolha o canal que começa esta rotina." : "Ligue um canal antes de salvar.";
  }
  if (gatilho.tipo === "rotina" && !gatilho.rotinaId) return "Escolha a rotina que vem antes desta.";
  return null;
}

export function ModalRotina() {
  const rotinaAbertaId = useLoja((s) => s.rotinaAbertaId);
  const bots = useLoja((s) => s.bots);
  const fusoPadrao = useLoja((s) => s.preferencias.fuso);
  const canais = useCanaisDaRotina();
  const rotinasPorBot = useLoja((s) => s.rotinasPorBot);
  const execucoesPorRotina = useLoja((s) => s.execucoesPorRotina);
  const carregandoExecucoes = useLoja((s) => s.carregandoExecucoes);
  const erroExecucoes = useLoja((s) => s.erroExecucoes);
  const chamadaRecebidaPorRotina = useLoja((s) => s.chamadaRecebidaPorRotina);

  const criarRotina = useLoja((s) => s.criarRotina);
  const atualizarRotina = useLoja((s) => s.atualizarRotina);
  const religarRotina = useLoja((s) => s.religarRotina);
  const alternarRotina = useLoja((s) => s.alternarRotina);
  const rodarRotina = useLoja((s) => s.rodarRotina);
  const testarConferencia = useLoja((s) => s.testarConferencia);
  const regenerarChamada = useLoja((s) => s.regenerarChamada);
  const carregarExecucoes = useLoja((s) => s.carregarExecucoes);
  const excluirRotina = useLoja((s) => s.excluirRotina);
  const selecionarConversa = useLoja((s) => s.selecionarConversa);

  const modo: ModoModal = useMemo(() => {
    if (!rotinaAbertaId) return { tipo: "fechado" };
    if (rotinaAbertaId.startsWith("lista:")) return { tipo: "lista", botId: rotinaAbertaId.slice(6) };
    if (rotinaAbertaId.startsWith("nova:")) return { tipo: "nova", botId: rotinaAbertaId.slice(5) };
    for (const lista of Object.values(rotinasPorBot)) {
      const achou = lista.find((r) => r.id === rotinaAbertaId);
      if (achou) return { tipo: "rotina", rotina: achou };
    }
    return { tipo: "fechado" };
  }, [rotinaAbertaId, rotinasPorBot]);

  const botId =
    modo.tipo === "rotina" ? modo.rotina.botId : modo.tipo === "lista" || modo.tipo === "nova" ? modo.botId : null;
  const bot = useMemo(() => (botId ? bots.find((b) => b.id === botId) ?? null : null), [bots, botId]);
  const rotinasDoBot = useMemo(() => (botId ? rotinasPorBot[botId] ?? [] : []), [botId, rotinasPorBot]);
  const todasRotinas = useMemo(() => Object.values(rotinasPorBot).flat(), [rotinasPorBot]);

  const [aba, setAba] = useState<"configurar" | "historico">("configurar");
  const [focoSecao, setFocoSecao] = useState<"quando" | "acao">("quando");
  const [nome, setNome] = useState("");
  const [instrucoes, setInstrucoes] = useState("");
  const [gatilho, setGatilho] = useState<Gatilho>({ tipo: "horario" });
  const [cron, setCron] = useState("0 8 * * 1-5");
  const [fuso, setFuso] = useState(fusoPadrao || "America/Sao_Paulo");
  const [fraseHorario, setFraseHorario] = useState("Dias úteis às 8:00");
  const [usaConferencia, setUsaConferencia] = useState(false);
  const [confTipo, setConfTipo] = useState<Conferencia["tipo"]>("pagina");
  const [confValor, setConfValor] = useState("");
  const [enderecoChamadaLocal, setEnderecoChamadaLocal] = useState<string | null>(null);

  const [salvando, setSalvando] = useState(false);
  const [erroForm, setErroForm] = useState<string | null>(null);
  const [confirmarExcluir, setConfirmarExcluir] = useState(false);
  const [executandoAgora, setExecutandoAgora] = useState(false);
  const [resultadoExecucao, setResultadoExecucao] = useState<ResultadoExecucaoManual | null>(null);
  const [testandoConf, setTestandoConf] = useState(false);
  const [resultadoConf, setResultadoConf] = useState<ResultadoTesteConferencia | null>(null);
  const [regenerandoChamada, setRegenerandoChamada] = useState(false);
  const [religando, setReligando] = useState(false);

  const refNome = useRef<HTMLInputElement | null>(null);
  const refGatilho = useRef<HTMLDivElement | null>(null);
  const chaveEdicao =
    modo.tipo === "rotina" ? `rot:${modo.rotina.id}` : modo.tipo === "nova" ? `nova:${modo.botId}` : modo.tipo;

  useEffect(() => {
    setErroForm(null);
    setConfirmarExcluir(false);
    setResultadoExecucao(null);
    setResultadoConf(null);
    setAba("configurar");

    if (modo.tipo === "rotina") {
      const r = modo.rotina;
      setNome(r.nome);
      setInstrucoes(r.instrucoes);
      setGatilho(r.gatilho);
      setCron(r.cron);
      setFuso(r.fuso || fusoPadrao || "America/Sao_Paulo");
      setFraseHorario(r.gatilho.tipo === "horario" ? r.quando || cronParaFrase(r.cron) : "Dias úteis às 8:00");
      setUsaConferencia(r.conferencia !== null);
      setConfTipo(r.conferencia?.tipo ?? "pagina");
      setConfValor(r.conferencia?.valor ?? "");
      setEnderecoChamadaLocal(r.enderecoChamada);
      void carregarExecucoes(r.id);
    } else if (modo.tipo === "nova") {
      setNome("");
      setInstrucoes("");
      setGatilho({ tipo: "horario" });
      setCron("0 8 * * 1-5");
      setFuso(fusoPadrao || "America/Sao_Paulo");
      setFraseHorario("Dias úteis às 8:00");
      setUsaConferencia(false);
      setConfTipo("pagina");
      setConfValor("");
      setEnderecoChamadaLocal(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveEdicao]);

  const rotinaAtual = modo.tipo === "rotina" ? modo.rotina : null;
  const idNaTela = rotinaAtual?.id;
  // O endereço secreto aparece uma vez só: ao sair da rotina, a página também esquece.
  useEffect(() => {
    if (idNaTela) return () => useLoja.getState().esquecerEnderecoChamada(idNaTela);
  }, [idNaTela]);
  const conferenciaAtual: Conferencia | null = usaConferencia
    ? { tipo: confTipo, valor: confValor.trim() }
    : null;

  const temAlteracao = useMemo(() => {
    if (modo.tipo === "nova") return true;
    if (!rotinaAtual) return false;
    return (
      nome !== rotinaAtual.nome ||
      instrucoes !== rotinaAtual.instrucoes ||
      JSON.stringify(gatilho) !== JSON.stringify(rotinaAtual.gatilho) ||
      (gatilho.tipo === "horario" && (cron !== rotinaAtual.cron || fuso !== rotinaAtual.fuso)) ||
      JSON.stringify(conferenciaAtual) !== JSON.stringify(rotinaAtual.conferencia)
    );
  }, [modo.tipo, rotinaAtual, nome, instrucoes, gatilho, cron, fuso, conferenciaAtual]);

  const humorPersonagem: Humor = useMemo(() => {
    if (executandoAgora || testandoConf || salvando) return "trabalhando";
    if (rotinaAtual?.pausadaPor) return "triste";
    if (resultadoExecucao?.resultado === "concluida" || resultadoConf?.situacao === "novidade") return "feliz";
    if (rotinaAtual && !rotinaAtual.ativa) return "descanso";
    if (gatilho.tipo === "chamada" && rotinaAtual && !rotinaAtual.ultimaEm && !chamadaRecebidaPorRotina[rotinaAtual.id]) return "esperando";
    return "atento";
  }, [executandoAgora, testandoConf, salvando, rotinaAtual, resultadoExecucao, resultadoConf, gatilho.tipo, chamadaRecebidaPorRotina]);

  const fechar = () => useLoja.setState({ rotinaAbertaId: null });
  const abrirLista = () => botId && useLoja.setState({ rotinaAbertaId: `lista:${botId}` });
  const abrirNova = () => botId && useLoja.setState({ rotinaAbertaId: `nova:${botId}` });
  const abrirRotina = (id: string) => useLoja.setState({ rotinaAbertaId: id });

  const salvar = async () => {
    if (!botId) return;
    setErroForm(null);

    if (!nome.trim()) {
      setErroForm("Dê um nome curto para a rotina, como 'Resumir a semana'.");
      refNome.current?.focus();
      return;
    }

    let cronFinal = cron;
    let quandoFinal = fraseHorario;
    if (gatilho.tipo === "horario") {
      const parsed = fraseParaCron(fraseHorario || cron, fuso);
      if (!parsed.ok) {
        setErroForm(parsed.erro);
        return;
      }
      cronFinal = parsed.cron;
      quandoFinal = parsed.quando;
    }

    const falta = faltaNoGatilho(gatilho, canais.length > 0);
    if (falta) {
      setErroForm(falta);
      return;
    }

    if (usaConferencia && !confValor.trim()) {
      setErroForm(
        confTipo === "pagina"
          ? "Informe o endereço da página para conferir antes."
          : "Informe o comando para conferir antes.",
      );
      return;
    }

    setSalvando(true);
    try {
      if (modo.tipo === "nova") {
        const criada = await criarRotina(botId, {
          nome: nome.trim(),
          instrucoes: instrucoes.trim(),
          gatilho,
          cron: cronFinal,
          fuso,
          quando: gatilho.tipo === "horario" ? quandoFinal : undefined,
          conferencia: conferenciaAtual,
          ativa: true,
        });
        setEnderecoChamadaLocal(criada.enderecoChamada);
        useLoja.setState({ rotinaAbertaId: criada.id });
      } else if (rotinaAtual) {
        const atualizada = await atualizarRotina(rotinaAtual.id, {
          nome: nome.trim(),
          instrucoes: instrucoes.trim(),
          gatilho,
          cron: cronFinal,
          fuso,
          quando: gatilho.tipo === "horario" ? quandoFinal : undefined,
          conferencia: conferenciaAtual,
        });
        if (atualizada.enderecoChamada) setEnderecoChamadaLocal(atualizada.enderecoChamada);
      }
    } catch (e) {
      setErroForm(e instanceof Error ? e.message : "Não foi possível salvar a rotina.");
    } finally {
      setSalvando(false);
    }
  };

  const aoExecutarAgora = async () => {
    if (!rotinaAtual) return;
    setExecutandoAgora(true);
    setResultadoExecucao(null);
    try {
      const res = await rodarRotina(rotinaAtual.id, { aguardar: true });
      if (res) setResultadoExecucao(res);
      await carregarExecucoes(rotinaAtual.id);
    } finally {
      setExecutandoAgora(false);
    }
  };

  const aoTestarConferencia = async () => {
    if (!botId || !conferenciaAtual?.valor) {
      setResultadoConf({
        ok: false, situacao: "erro", texto: "", diferenca: null, duracaoMs: 0,
        erro: confTipo === "pagina" ? "Informe um endereço para testar." : "Informe um comando para testar.",
      });
      return;
    }
    setTestandoConf(true);
    setResultadoConf(null);
    try {
      setResultadoConf(await testarConferencia(botId, conferenciaAtual, rotinaAtual?.id));
    } catch (e) {
      setResultadoConf({
        ok: false, situacao: "erro", texto: "", diferenca: null, duracaoMs: 0,
        erro: e instanceof Error ? e.message : "Não foi possível testar a conferência.",
      });
    } finally {
      setTestandoConf(false);
    }
  };

  const aoRegenerarChamada = async () => {
    if (!rotinaAtual) return;
    setRegenerandoChamada(true);
    try {
      const salva = await regenerarChamada(rotinaAtual.id);
      setEnderecoChamadaLocal(salva.enderecoChamada);
    } catch (e) {
      setErroForm(e instanceof Error ? e.message : "Não foi possível gerar um novo endereço.");
    } finally {
      setRegenerandoChamada(false);
    }
  };

  const aoReligar = async () => {
    if (!rotinaAtual) return;
    setReligando(true);
    try {
      await religarRotina(rotinaAtual);
    } catch (e) {
      setErroForm(e instanceof Error ? e.message : "Não foi possível religar a rotina.");
    } finally {
      setReligando(false);
    }
  };

  const aberto = modo.tipo !== "fechado";
  const tituloAcessivel =
    modo.tipo === "lista"
      ? `Rotinas de ${bot?.nome ?? "bot"}`
      : modo.tipo === "nova"
        ? `Nova rotina de ${bot?.nome ?? "bot"}`
        : rotinaAtual?.nome ?? "Rotina";

  const resumoQuando = resumoGatilhoParaFrase(
    gatilho,
    gatilho.tipo === "horario" ? cronParaFrase(cron) : fraseHorario,
    todasRotinas,
    canais,
  );
  const execucoes = rotinaAtual ? execucoesPorRotina[rotinaAtual.id] ?? [] : [];
  const carregandoHist = rotinaAtual ? Boolean(carregandoExecucoes[rotinaAtual.id]) : false;
  const erroHist = rotinaAtual ? erroExecucoes[rotinaAtual.id] ?? null : null;

  return (
    <Modal
      aberto={aberto}
      aoMudarAberto={(v) => !v && fechar()}
      titulo={tituloAcessivel}
      ocultarCabecalho
      largura={680}
      altura={760}
      semPadding
    >
      {aberto && (
        <div className="tb-rot-modal">
          <header className="tb-rot-topo">
            <div className="tb-rot-topo__esq">
              {modo.tipo !== "lista" && bot && (
                <button type="button" className="tb-rot-voltar" onClick={abrirLista}>
                  <ArrowLeft size={15} aria-hidden="true" />
                  <span>Rotinas de {bot.nome}</span>
                  <span className="tb-rot-contador">{rotinasDoBot.length}</span>
                </button>
              )}
              {modo.tipo === "lista" && bot && (
                <div className="tb-rot-topo__titulo-lista">
                  <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={28} humor="atento" />
                  <h2>Rotinas de {bot.nome}</h2>
                </div>
              )}
            </div>

            <div className="tb-rot-topo__dir">
              {modo.tipo === "lista" && rotinasDoBot.length > 0 && (
                <Botao variante="primario" tamanho="sm" icone={<Plus size={14} />} onClick={abrirNova}>
                  Nova rotina
                </Botao>
              )}
              {rotinaAtual && (
                <div className="tb-rot-topo__chave">
                  <span className="tb-rot-topo__estado">{rotinaAtual.ativa ? "Ativa" : "Pausada"}</span>
                  <Chave
                    pequena
                    ligada={rotinaAtual.ativa}
                    rotulo={`Ativar rotina ${rotinaAtual.nome}`}
                    aoMudar={(v) => void alternarRotina(rotinaAtual, v)}
                  />
                </div>
              )}
              <BotaoIcone rotulo="Fechar" tamanho={32} onClick={fechar}>
                <X size={16} />
              </BotaoIcone>
            </div>
          </header>

          {modo.tipo === "lista" && bot ? (
            <div className="tb-rot-corpo rolavel">
              <ListaRotinasBot
                bot={bot}
                rotinas={rotinasDoBot}
                aoAbrir={abrirRotina}
                aoCriarNova={abrirNova}
                aoAlternar={(r, v) => void alternarRotina(r, v)}
              />
            </div>
          ) : (
            <>
              <div className="tb-rot-corpo rolavel">
                <ModalRotinaFrase
                  bot={bot}
                  rotinaAtual={rotinaAtual}
                  humor={humorPersonagem}
                  resumoQuando={resumoQuando}
                  nome={nome}
                  focoSecao={focoSecao}
                  religando={religando}
                  resultadoExecucao={resultadoExecucao}
                  aoTocarQuando={() => {
                    setAba("configurar");
                    setFocoSecao("quando");
                    refGatilho.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                  }}
                  aoTocarAcao={() => {
                    setAba("configurar");
                    setFocoSecao("acao");
                    window.setTimeout(() => refNome.current?.focus(), 0);
                  }}
                  aoReligar={() => void aoReligar()}
                  aoAbrirConversa={() => {
                    fechar();
                    if (bot) void selecionarConversa(bot.id);
                  }}
                />

                {rotinaAtual && (
                  <div className="tb-rot-abas">
                    <Segmentado
                      valor={aba}
                      aoMudar={(v) => {
                        setAba(v);
                        if (v === "historico") void carregarExecucoes(rotinaAtual.id);
                      }}
                      opcoes={[
                        { valor: "configurar", rotulo: "Configurar" },
                        {
                          valor: "historico",
                          rotulo: execucoes.length > 0 ? `Histórico (${execucoes.length})` : "Histórico",
                        },
                      ]}
                    />
                  </div>
                )}

                {aba === "historico" && rotinaAtual ? (
                  <ModalRotinaHistorico
                    bot={bot}
                    execucoes={execucoes}
                    carregando={carregandoHist}
                    erro={erroHist}
                    executandoAgora={executandoAgora}
                    aoRecarregar={() => void carregarExecucoes(rotinaAtual.id)}
                    aoExecutarAgora={() => void aoExecutarAgora()}
                    aoAbrirMensagem={() => {
                      fechar();
                      if (bot) void selecionarConversa(bot.id);
                    }}
                  />
                ) : (
                  <div className="tb-rot-form">
                    <div className="tb-rot-bloco" ref={refGatilho}>
                      <h3 className="tb-rot-secao-titulo">Quando começa</h3>
                      <ModalRotinaGatilho
                        rotinaAtual={rotinaAtual}
                        outrasRotinas={todasRotinas}
                        gatilho={gatilho}
                        cron={cron}
                        fuso={fuso}
                        fraseHorario={fraseHorario}
                        enderecoChamadaVisivel={enderecoChamadaLocal}
                        chamadaRecebidaEm={rotinaAtual ? chamadaRecebidaPorRotina[rotinaAtual.id] ?? null : null}
                        regenerandoChamada={regenerandoChamada}
                        aoMudarGatilho={(g) => {
                          setFocoSecao("quando");
                          setGatilho(g);
                        }}
                        aoMudarHorario={(p) => {
                          setFocoSecao("quando");
                          setCron(p.cron);
                          setFuso(p.fuso);
                          setFraseHorario(p.frase);
                        }}
                        aoRegenerarChamada={() => void aoRegenerarChamada()}
                      />
                    </div>

                    <div className="tb-rot-bloco">
                      <h3 className="tb-rot-secao-titulo">O que {bot?.nome ?? "o bot"} vai fazer</h3>
                      <div className="tb-rot-campo-bloco">
                        <label className="tb-rot-rotulo" htmlFor="tb-rot-nome">
                          Nome curto
                        </label>
                        <div className="tb-campo-wrap">
                          <input
                            ref={refNome}
                            id="tb-rot-nome"
                            className="tb-campo"
                            value={nome}
                            placeholder="Ex.: Resumir a semana"
                            onFocus={() => setFocoSecao("acao")}
                            onChange={(e) => setNome(e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="tb-rot-campo-bloco">
                        <label className="tb-rot-rotulo" htmlFor="tb-rot-inst">
                          Instruções
                        </label>
                        <AreaTexto
                          id="tb-rot-inst"
                          rows={4}
                          value={instrucoes}
                          placeholder="Explique o que conferir, o que resumir e quando ficar quieto."
                          onFocus={() => setFocoSecao("acao")}
                          onChange={(e) => setInstrucoes(e.target.value)}
                        />
                      </div>
                    </div>

                    <ModalRotinaConferencia
                      ativa={usaConferencia}
                      tipo={confTipo}
                      valor={confValor}
                      testando={testandoConf}
                      resultado={resultadoConf}
                      aoAlternar={(v) => {
                        setUsaConferencia(v);
                        setResultadoConf(null);
                      }}
                      aoMudarTipo={(t) => {
                        setConfTipo(t);
                        setResultadoConf(null);
                      }}
                      aoMudarValor={setConfValor}
                      aoTestar={() => void aoTestarConferencia()}
                    />
                  </div>
                )}
              </div>

              {erroForm && (
                <div className="tb-rot-erro-faixa" role="alert">
                  <span className="tb-rot-erro-texto">{erroForm}</span>
                </div>
              )}

              <ModalRotinaRodape
                ehNova={modo.tipo === "nova"}
                rotinaAtual={rotinaAtual}
                temRotinasNoBot={rotinasDoBot.length > 0}
                temAlteracao={temAlteracao}
                salvando={salvando}
                executandoAgora={executandoAgora}
                confirmarExcluir={confirmarExcluir}
                aoPedirExcluir={() => setConfirmarExcluir(true)}
                aoCancelarExcluir={() => setConfirmarExcluir(false)}
                aoConfirmarExcluir={() => rotinaAtual && void excluirRotina(rotinaAtual)}
                aoCancelarNova={rotinasDoBot.length > 0 ? abrirLista : fechar}
                aoExecutarAgora={() => void aoExecutarAgora()}
                aoSalvar={() => void salvar()}
              />
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
