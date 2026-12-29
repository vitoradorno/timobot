import { Fragment, useEffect, useState, type ReactNode } from "react";
import { KeyRound, MoreHorizontal, UserCheck, UserX } from "lucide-react";
import type { ContaDaInstalacao, LinhaAuditoria, SaudeDaInstalacao } from "@comum/contas";
import type { EstadoDaCaixa } from "@comum/computador";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Cartao } from "@/componentes/Cartao";
import { DialogoConfirmar } from "@/componentes/Dialogo";
import { LinhaDeAjuste } from "@/componentes/LinhaDeAjuste";
import { Menu, type ItemMenu } from "@/componentes/Menu";
import { aoEvento } from "@/estado/api";
import { central } from "@/estado/central";
import { useConta } from "@/estado/conta";
import { primeiroNome } from "@/telas/entrada/validar";
import { AvatarPessoa } from "./AvatarPessoa";
import { CartaoCopias } from "./CartaoCopias";
import { CartaoEndereco } from "./CartaoEndereco";
import { CartaoConferencia } from "./endereco/CartaoConferencia";
import { CartaoVersao } from "./endereco/CartaoVersao";
import { LinkParaCopiar } from "./LinkParaCopiar";
import { tamanhoEmDisco, tempoLigado, venceEm, vistoHa } from "./papeis";
import { CampoDeNome, Erro, Lista, Secao, useBusca } from "./pecas";

export function AbaInstalacao() {
  const administra = useConta((s) => s.inicio?.conta?.administraInstalacao ?? false);
  const nome = useConta((s) => s.inicio?.instalacao ?? "");
  if (!administra) return <p className="tb-config__nota">Só quem administra a instalação vê isto.</p>;

  const renomear = async (novo: string) => {
    await central.mudarInstalacao(novo);
    useConta.setState((s) => ({ inicio: s.inicio && { ...s.inicio, instalacao: novo } }));
  };
  return (
    <div className="tb-config__secoes">
      <Secao titulo="Nome">
        <Cartao espacado>
          <CampoDeNome valor={nome} rotulo="Nome da instalação" vazio="Dê um nome a esta instalação." aoSalvar={renomear} />
        </Cartao>
        <p className="tb-config__nota">Aparece na tela de entrada.</p>
      </Secao>
      <CartaoVersao />
      <CartaoEndereco />
      <CartaoConferencia />
      <Saude />
      <CartaoCopias />
      <Computador />
      <Contas />
      <Historico />
    </div>
  );
}

function Saude() {
  const busca = useBusca(central.instalacao);
  return (
    <Secao titulo="Esta máquina">
      <Lista busca={busca} linhas={3}>
        {(s) => (
          <>
            <Medida titulo="Disco" {...s.disco} nota={`O Timobot usa ${tamanhoEmDisco(s.dados)}`} />
            <Medida titulo="Memória" {...s.memoria} />
            <LinhaDeAjuste titulo={`Timobot ${s.versao}`} descricao={resumo(s)} />
          </>
        )}
      </Lista>
    </Secao>
  );
}

const resumo = (s: SaudeDaInstalacao) =>
  [
    `Ligado ${tempoLigado(s.ligadoDesde)}`,
    s.contas === 1 ? "1 conta" : `${s.contas} contas`,
    s.espacos === 1 ? "1 espaço" : `${s.espacos} espaços`,
  ]
    .filter(Boolean)
    .join(" · ");

function Medida({ titulo, livre, total, nota }: { titulo: string; livre: number; total: number; nota?: string }) {
  const usado = total > 0 ? 1 - livre / total : 0;
  const apertado = usado > 0.9;
  return (
    <LinhaDeAjuste
      titulo={titulo}
      descricao={[`${tamanhoEmDisco(livre)} livres de ${tamanhoEmDisco(total)}`, nota].filter(Boolean).join(" · ")}
      aviso={apertado ? "Quase cheio." : undefined}
      controle={
        <span className={`tb-eq-medida ${apertado ? "tb-eq-medida--apertada" : ""}`} aria-hidden="true">
          <i style={{ width: `${Math.round(usado * 100)}%` }} />
        </span>
      }
    />
  );
}

function Computador() {
  const busca = useBusca(central.computador);
  const [erro, setErro] = useState<string | null>(null);
  const [pedindo, setPedindo] = useState(false);
  const { buscar } = busca;
  const preparando = busca.dados?.situacao === "preparando";

  useEffect(() => aoEvento((ev) => ev.tipo === "caixa" && buscar()), [buscar]);
  // O aviso pode se perder numa queda de conexão: enquanto prepara, confere de tempos em tempos.
  useEffect(() => {
    if (!preparando) return;
    const relogio = window.setInterval(buscar, 4000);
    return () => window.clearInterval(relogio);
  }, [preparando, buscar]);

  const preparar = async () => {
    setErro(null);
    setPedindo(true);
    try {
      const nova = await central.prepararComputador();
      busca.trocar(() => nova);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setPedindo(false);
    }
  };

  return (
    <Secao titulo="Computador dos bots">
      <Lista busca={busca} linhas={1}>
        {(c) => (
          <div>
            <LinhaDeAjuste
              {...FRASES[c.situacao](c)}
              controle={
                c.situacao === "falta_preparar" || c.situacao === "erro" ? (
                  <Botao disabled={pedindo} onClick={() => void preparar()}>
                    {c.situacao === "erro" ? "Tentar de novo" : "Preparar"}
                  </Botao>
                ) : (
                  c.situacao === "sem_docker" && <Botao onClick={buscar}>Conferir</Botao>
                )
              }
            />
            {c.situacao === "preparando" && (
              <div
                className="tb-eq-andamento"
                role="progressbar"
                aria-label="Preparação do computador"
                aria-valuenow={c.andamento == null ? undefined : Math.round(c.andamento * 100)}
              >
                <i style={{ width: `${Math.round((c.andamento ?? 0) * 100)}%` }} />
              </div>
            )}
          </div>
        )}
      </Lista>
      <Erro>{erro}</Erro>
    </Secao>
  );
}

const FRASES: Record<EstadoDaCaixa["situacao"], (c: EstadoDaCaixa) => { titulo: string; descricao: string }> = {
  pronta: (c) => ({ titulo: "Pronto", descricao: `${c.vagas.usadas} de ${c.vagas.total} ligados agora` }),
  preparando: (c) => ({ titulo: "Preparando", descricao: c.passo ?? "Começando" }),
  falta_preparar: () => ({ titulo: "Falta preparar", descricao: "Leva alguns minutos." }),
  sem_docker: () => ({ titulo: "Falta o Docker", descricao: "Sem ele, os bots usam só um navegador." }),
  erro: (c) => ({ titulo: "A preparação parou", descricao: c.texto }),
};

function Contas() {
  const eu = useConta((s) => s.inicio?.conta?.id);
  const busca = useBusca(central.contas);
  const [erro, setErro] = useState<string | null>(null);
  const [link, setLink] = useState<{ contaId: string; endereco: string; expiraEm: string } | null>(null);
  const [suspendendo, setSuspendendo] = useState<ContaDaInstalacao | null>(null);

  const tentar = async (agir: () => Promise<unknown>) => {
    setErro(null);
    try {
      await agir();
    } catch (e) {
      setErro((e as Error).message);
    }
  };
  const criarLink = (contaId: string) => tentar(async () => setLink({ contaId, ...(await central.linkDeSenha(contaId)) }));
  const suspender = (conta: ContaDaInstalacao, suspensa: boolean) =>
    tentar(async () => {
      await central.suspender(conta.id, suspensa);
      if (link?.contaId === conta.id) setLink(null);
      busca.trocar((todas) => todas.map((c) => (c.id === conta.id ? { ...c, suspensa, sessoes: suspensa ? 0 : c.sessoes } : c)));
    });

  const menuDe = (c: ContaDaInstalacao): ItemMenu[] =>
    c.suspensa
      ? [{ rotulo: "Reativar", icone: <UserCheck size={14} />, aoClicar: () => void suspender(c, false) }]
      : [
          { rotulo: "Criar link de senha nova", icone: <KeyRound size={14} />, aoClicar: () => void criarLink(c.id) },
          { rotulo: "Suspender", icone: <UserX size={14} />, perigo: true, aoClicar: () => setSuspendendo(c) },
        ];

  return (
    <Secao titulo="Contas">
      <Erro>{erro}</Erro>
      <Lista busca={busca}>
        {(contas) =>
          contas.map((c) => (
            <div key={c.id}>
              <div className={`tb-eq-linha ${c.suspensa ? "tb-eq-linha--apagada" : ""}`}>
                <AvatarPessoa pessoa={c} />
                <span className="tb-eq-linha__textos">
                  <span className="tb-eq-linha__nome">
                    <span title={c.nome}>{c.nome}</span>
                    {c.id === eu && <small>você</small>}
                    {c.suspensa && <small>suspensa</small>}
                  </span>
                  <span className="tb-eq-linha__sub">
                    <span title={c.email}>{c.email}</span>
                    <span className="tb-eq-linha__visto">{c.id === eu ? "agora" : vistoHa(c.vistaEm)}</span>
                  </span>
                </span>
                {c.id !== eu && (
                  <Menu
                    alinhar="end"
                    itens={menuDe(c)}
                    gatilho={
                      <BotaoIcone rotulo={`Opções da conta de ${c.nome}`}>
                        <MoreHorizontal size={16} />
                      </BotaoIcone>
                    }
                  />
                )}
              </div>
              {link?.contaId === c.id && (
                <div className="tb-eq-link">
                  <LinkParaCopiar endereco={link.endereco} rotulo={`Link de senha nova de ${c.nome}`} copiarAoAbrir />
                  <span>
                    Mande para {primeiroNome(c.nome)}. Vale uma vez e {venceEm(link.expiraEm)}.
                  </span>
                </div>
              )}
            </div>
          ))
        }
      </Lista>
      {suspendendo && (
        <DialogoConfirmar
          titulo={`Suspender ${suspendendo.nome}?`}
          texto="A conta sai de todos os aparelhos agora e não entra mais. Nada é apagado, e você pode reativar depois."
          acao="Suspender"
          perigo
          aoConfirmar={() => void suspender(suspendendo, true)}
          aoFechar={() => setSuspendendo(null)}
        />
      )}
    </Secao>
  );
}

const POR_PAGINA = 50;

function Historico() {
  const busca = useBusca(() => central.auditoria());
  const [acabou, setAcabou] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const linhas = busca.dados;

  const verMais = async () => {
    const ultima = linhas?.at(-1);
    if (!ultima) return;
    setErro(null);
    try {
      const mais = await central.auditoria(ultima.id);
      setAcabou(mais.length < POR_PAGINA);
      busca.trocar((antes) => [...antes, ...mais]);
    } catch (e) {
      setErro((e as Error).message);
    }
  };

  return (
    <Secao titulo="Histórico">
      <Lista busca={busca}>
        {(todas) =>
          todas.length === 0 ? (
            <p className="tb-eq-nada">Nada por aqui ainda.</p>
          ) : (
            <ol className="tb-eq-historico">
              {todas.map((l, i) => (
                <Fragment key={l.id}>
                  {(i === 0 || diaDe(todas[i - 1].quando) !== diaDe(l.quando)) && <li className="tb-eq-historico__dia">{diaDe(l.quando)}</li>}
                  <LinhaDoHistorico linha={l} />
                </Fragment>
              ))}
            </ol>
          )
        }
      </Lista>
      <Erro>{erro}</Erro>
      {linhas && linhas.length >= POR_PAGINA && !acabou && (
        <Botao variante="fantasma" className="tb-eq-mais" onClick={() => void verMais()}>
          Ver mais
        </Botao>
      )}
    </Secao>
  );
}

function LinhaDoHistorico({ linha }: { linha: LinhaAuditoria }) {
  const hora = new Date(linha.quando).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const quem: ReactNode = linha.conta ? <strong>{linha.conta.nome}</strong> : <strong>Pelo terminal</strong>;
  return (
    <li className="tb-eq-historico__linha">
      <span>
        {quem} {linha.texto}
        {linha.espaco && <span className="tb-eq-historico__espaco"> · {linha.espaco.nome}</span>}
      </span>
      <time dateTime={linha.quando}>{hora}</time>
    </li>
  );
}

function diaDe(iso: string): string {
  const dia = new Date(iso);
  const hoje = new Date();
  const ontem = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - 1);
  if (dia.toDateString() === hoje.toDateString()) return "Hoje";
  if (dia.toDateString() === ontem.toDateString()) return "Ontem";
  return dia.toLocaleDateString("pt-BR", { day: "numeric", month: "long", ...(dia.getFullYear() === hoje.getFullYear() ? {} : { year: "numeric" }) });
}
