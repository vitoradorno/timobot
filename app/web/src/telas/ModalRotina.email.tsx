import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Mail, Plus, RefreshCw, Search } from "lucide-react";
import type { GatilhoEmail, ResumoEmail } from "@comum/email";
import type { Gatilho } from "@comum/rotina";
import { Botao } from "@/componentes/Botao";
import { Campo } from "@/componentes/Campo";
import { Chave } from "@/componentes/Chave";
import { Selecao } from "@/componentes/Selecao";
import { useContasEmail } from "./ajustes/ContasDeEmail.estado";
import { FormContaEmail } from "./ajustes/ContasDeEmail.form";
import { alcanca, usePapel } from "./ajustes/papel";
import { formatarDataRotina } from "./ModalRotina.historico";

interface Props {
  gatilho: GatilhoEmail;
  aoMudarGatilho: (g: Gatilho) => void;
}

function rotuloPasta(pasta: string): string {
  return pasta.toUpperCase() === "INBOX" ? "Caixa de entrada (INBOX)" : pasta;
}

export function ModalRotinaEmail({ gatilho, aoMudarGatilho }: Props) {
  const papel = usePapel();
  const podeAdministrar = alcanca(papel, "admin");
  const { contas, carregado, carregando, erro, carregar, listarPastas, verPrevia } = useContasEmail();

  const [ligarOutra, setLigarOutra] = useState(false);
  const [deTexto, setDeTexto] = useState((gatilho.de ?? []).join(", "));
  const [pastas, setPastas] = useState<string[]>(["INBOX"]);
  const [carregandoPastas, setCarregandoPastas] = useState(false);
  const [buscaPasta, setBuscaPasta] = useState("");

  const [carregandoPrevia, setCarregandoPrevia] = useState(false);
  const [erroPrevia, setErroPrevia] = useState<string | null>(null);
  const [previa, setPrevia] = useState<{ emails: ResumoEmail[]; totalAnalisado: number } | null>(null);

  useEffect(() => {
    if (!carregado && !carregando) void carregar();
  }, [carregado, carregando, carregar]);

  useEffect(() => {
    setDeTexto((gatilho.de ?? []).join(", "));
  }, [gatilho.contaId]);

  useEffect(() => {
    if (!gatilho.contaId && contas.length > 0) {
      const preferida = contas.find((c) => c.estado === "conectada") ?? contas[0];
      aoMudarGatilho({ ...gatilho, contaId: preferida.id, pasta: gatilho.pasta || "INBOX" });
    }
  }, [contas, gatilho, aoMudarGatilho]);

  const contaAtual = useMemo(
    () => contas.find((c) => c.id === gatilho.contaId) ?? null,
    [contas, gatilho.contaId],
  );

  useEffect(() => {
    if (!contaAtual || contaAtual.estado === "senha") {
      setPastas(["INBOX"]);
      return;
    }
    let ativo = true;
    setCarregandoPastas(true);
    void listarPastas(contaAtual.id)
      .then((lista) => {
        if (ativo && lista.length > 0) setPastas(lista);
      })
      .catch(() => {
        if (ativo) setPastas(["INBOX"]);
      })
      .finally(() => {
        if (ativo) setCarregandoPastas(false);
      });
    return () => {
      ativo = false;
    };
  }, [contaAtual?.id, contaAtual?.estado, listarPastas]);

  const pastasFiltradas = useMemo(() => {
    const listaBase = pastas.includes(gatilho.pasta || "INBOX") ? pastas : [gatilho.pasta || "INBOX", ...pastas];
    const termo = buscaPasta.trim().toLowerCase();
    if (!termo) return listaBase;
    const filtradas = listaBase.filter(
      (p) => p.toLowerCase().includes(termo) || rotuloPasta(p).toLowerCase().includes(termo),
    );
    return filtradas.length > 0 ? filtradas : listaBase;
  }, [pastas, gatilho.pasta, buscaPasta]);

  const conferirPrevia = async () => {
    if (!contaAtual) return;
    setCarregandoPrevia(true);
    setErroPrevia(null);
    try {
      const res = await verPrevia(contaAtual.id, {
        pasta: gatilho.pasta || "INBOX",
        de: gatilho.de,
        assunto: gatilho.assunto,
        corpo: gatilho.corpo,
        comAnexo: gatilho.comAnexo,
      });
      setPrevia(res);
    } catch (e) {
      setErroPrevia(e instanceof Error ? e.message : "Não consegui conferir os e-mails recentes.");
    } finally {
      setCarregandoPrevia(false);
    }
  };

  const aoMudarDe = (valor: string) => {
    setDeTexto(valor);
    const itens = valor
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    aoMudarGatilho({ ...gatilho, de: itens });
    setPrevia(null);
  };

  if (!carregado && carregando) {
    return <span className="tb-rot-sub" role="status">Carregando contas de e-mail...</span>;
  }

  if (erro && contas.length === 0) {
    return (
      <div className="tb-rot-aviso-suave">
        Não consegui carregar as contas de e-mail.{" "}
        <Botao variante="contorno" tamanho="sm" onClick={() => void carregar()}>
          Tentar de novo
        </Botao>
      </div>
    );
  }

  if (contas.length === 0 || ligarOutra) {
    return (
      <div className="tb-rot-subform">
        {!podeAdministrar ? (
          <div className="tb-rot-aviso-suave">
            Nenhuma conta de e-mail ligada neste espaço. Peça para quem administra ligar uma conta em Configurações,
            Canais.
          </div>
        ) : (
          <>
            <div className="tb-rot-aviso-suave">
              {contas.length === 0
                ? "Nenhuma conta de e-mail ligada ainda. Ligue uma agora mesmo para usar nesta rotina."
                : "Ligue outra conta de e-mail para escolher nesta rotina."}
            </div>
            <FormContaEmail
              compacto
              aoCancelar={contas.length > 0 ? () => setLigarOutra(false) : undefined}
              aoConcluir={(nova) => {
                setLigarOutra(false);
                aoMudarGatilho({ ...gatilho, contaId: nova.id, pasta: "INBOX" });
              }}
            />
          </>
        )}
      </div>
    );
  }

  return (
    <div className="tb-rot-subform">
      <div className="tb-rot-campo-bloco">
        <div className="tb-rot-exemplo-topo">
          <span className="tb-rot-rotulo">Conta de e-mail</span>
          {podeAdministrar && (
            <button type="button" className="tb-rot-link-acao" onClick={() => setLigarOutra(true)}>
              <Plus size={12} aria-hidden="true" /> Ligar outra conta
            </button>
          )}
        </div>
        <Selecao
          valor={gatilho.contaId}
          opcoes={contas.map((c) => ({
            valor: c.id,
            rotulo: c.endereco,
            descricao: c.estado === "conectada" ? c.servidor : c.estado === "senha" ? "Senha recusada" : "Com erro",
          }))}
          placeholder="Escolha uma conta"
          rotulo="Conta de e-mail da rotina"
          aoMudar={(contaId) => {
            setPrevia(null);
            setErroPrevia(null);
            setBuscaPasta("");
            aoMudarGatilho({ ...gatilho, contaId, pasta: "INBOX" });
          }}
        />
        {contaAtual && contaAtual.estado !== "conectada" && (
          <div className="tb-rot-email-alerta" role="alert">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>
              {contaAtual.aviso ?? "Esta conta está com erro de conexão. Confira em Configurações, Canais."}
            </span>
          </div>
        )}
      </div>

      <div className="tb-rot-campo-bloco">
        <span className="tb-rot-rotulo">
          Pasta {carregandoPastas ? "(carregando...)" : pastas.length > 1 ? `(${pastas.length} pastas)` : ""}
        </span>
        {pastas.length > 8 && (
          <Campo
            value={buscaPasta}
            iconeEsquerda={<Search size={14} />}
            placeholder="Filtrar pasta..."
            aria-label="Filtrar pasta"
            onChange={(e) => setBuscaPasta(e.target.value)}
          />
        )}
        <Selecao
          valor={gatilho.pasta || "INBOX"}
          opcoes={pastasFiltradas.map((p) => ({ valor: p, rotulo: rotuloPasta(p) }))}
          placeholder="Caixa de entrada (INBOX)"
          rotulo="Pasta da caixa de e-mail"
          aoMudar={(pasta) => {
            setPrevia(null);
            aoMudarGatilho({ ...gatilho, pasta });
          }}
        />
      </div>

      <div className="tb-rot-email-filtros">
        <div className="tb-rot-campo-bloco">
          <label className="tb-rot-rotulo" htmlFor="tb-rot-email-de">
            De quem (opcional)
          </label>
          <Campo
            id="tb-rot-email-de"
            value={deTexto}
            placeholder="Ex.: ana@cliente.com.br, @fornecedor.com.br"
            onChange={(e) => aoMudarDe(e.target.value)}
          />
          <span className="tb-rot-sub">Separe vários endereços ou domínios por vírgula. Vazio aceita qualquer remetente.</span>
        </div>

        <div className="tb-rot-email-filtros__grade">
          <div className="tb-rot-campo-bloco">
            <label className="tb-rot-rotulo" htmlFor="tb-rot-email-assunto">
              Assunto contém (opcional)
            </label>
            <Campo
              id="tb-rot-email-assunto"
              value={gatilho.assunto ?? ""}
              placeholder="Ex.: proposta"
              onChange={(e) => {
                setPrevia(null);
                aoMudarGatilho({ ...gatilho, assunto: e.target.value });
              }}
            />
          </div>

          <div className="tb-rot-campo-bloco">
            <label className="tb-rot-rotulo" htmlFor="tb-rot-email-corpo">
              Texto contém (opcional)
            </label>
            <Campo
              id="tb-rot-email-corpo"
              value={gatilho.corpo ?? ""}
              placeholder="Ex.: orçamento"
              onChange={(e) => {
                setPrevia(null);
                aoMudarGatilho({ ...gatilho, corpo: e.target.value });
              }}
            />
          </div>
        </div>

        <div className="tb-rot-email-anexo">
          <div>
            <span className="tb-rot-rotulo">Só quando tiver anexo</span>
            <span className="tb-rot-sub">Ignora e-mails sem arquivos anexados.</span>
          </div>
          <Chave
            pequena
            ligada={Boolean(gatilho.comAnexo)}
            rotulo="Só disparar quando o e-mail tiver anexo"
            aoMudar={(comAnexo) => {
              setPrevia(null);
              aoMudarGatilho({ ...gatilho, comAnexo });
            }}
          />
        </div>
      </div>

      <div className="tb-rot-email-previa">
        <div className="tb-rot-email-previa__topo">
          <div className="tb-rot-email-previa__titulo">
            <Mail size={14} aria-hidden="true" />
            <span>E-mails recentes que passariam nesse filtro</span>
          </div>
          <Botao
            variante="contorno"
            tamanho="sm"
            disabled={carregandoPrevia || !contaAtual}
            icone={<RefreshCw size={13} />}
            onClick={() => void conferirPrevia()}
          >
            {carregandoPrevia ? "Conferindo..." : "Conferir recentes"}
          </Botao>
        </div>

        {erroPrevia && (
          <div className="tb-rot-email-alerta" role="alert">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{erroPrevia}</span>
          </div>
        )}

        {previa && previa.emails.length === 0 && (
          <p className="tb-rot-sub">
            Nenhum dos {previa.totalAnalisado} e-mails mais recentes passou nesse filtro. A rotina ainda vai disparar
            quando chegar um novo que bata.
          </p>
        )}

        {previa && previa.emails.length > 0 && (
          <ul className="tb-rot-email-previa__lista">
            {previa.emails.map((em, idx) => (
              <li key={`${em.data}-${idx}`} className="tb-rot-email-previa__item">
                <div className="tb-rot-email-previa__linha">
                  <strong>{em.assunto}</strong>
                  <span>{formatarDataRotina(em.data)}</span>
                </div>
                <span className="tb-rot-email-previa__de">{em.de}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <span className="tb-rot-sub">
        Começa a partir de agora, sem disparar para e-mails antigos. O bot só lê: ele não responde e-mail nem marca como
        lido.
      </span>
    </div>
  );
}
