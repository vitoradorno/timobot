import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, KeyRound, Mail, Plus, RefreshCw, Trash2 } from "lucide-react";
import type { ContaDeEmail } from "@comum/email";
import { Botao } from "@/componentes/Botao";
import { Cartao } from "@/componentes/Cartao";
import { DialogoConfirmar } from "@/componentes/Dialogo";
import { assinarEventosContasEmail, useContasEmail } from "./ContasDeEmail.estado";
import { FormContaEmail } from "./ContasDeEmail.form";
import "./ContasDeEmail.css";

function seloEstado(estado: ContaDeEmail["estado"]): { rotulo: string; classe: string } {
  if (estado === "conectada") return { rotulo: "Conectada", classe: "tb-canal-pill--ok" };
  if (estado === "senha") return { rotulo: "Senha recusada", classe: "tb-canal-pill--erro" };
  return { rotulo: "Com erro", classe: "tb-canal-pill--aviso" };
}

export function ContasDeEmail() {
  const { contas, carregando, carregado, erro, carregar, testar, desligar } = useContasEmail();
  const [adicionando, setAdicionando] = useState(false);
  const [editando, setEditando] = useState<ContaDeEmail | null>(null);
  const [desligando, setDesligando] = useState<ContaDeEmail | null>(null);
  const [testandoId, setTestandoId] = useState<string | null>(null);
  const [resultadoTeste, setResultadoTeste] = useState<Record<string, { ok: boolean; texto: string }>>({});

  useEffect(() => {
    if (!carregado && !carregando) void carregar();
    return assinarEventosContasEmail();
  }, [carregado, carregando, carregar]);

  const aoTestar = async (conta: ContaDeEmail) => {
    setTestandoId(conta.id);
    setResultadoTeste((st) => {
      const next = { ...st };
      delete next[conta.id];
      return next;
    });
    const res = await testar(conta.id);
    setResultadoTeste((st) => ({
      ...st,
      [conta.id]: res.ok
        ? { ok: true, texto: "Conexão e caixa de entrada conferidas." }
        : { ok: false, texto: res.erro ?? "Não consegui testar esta conta." },
    }));
    setTestandoId(null);
  };

  return (
    <section className="tb-email-secao" aria-labelledby="tb-email-secao-titulo">
      <div className="tb-email-secao__topo">
        <div>
          <h3 id="tb-email-secao-titulo">Contas de e-mail</h3>
          <p>
            Ligue caixas de e-mail para disparar rotinas quando chegar uma mensagem nova. O bot só lê e nunca marca como
            lido.
          </p>
        </div>
        {!adicionando && !editando && (
          <Botao
            variante={contas.length === 0 ? "primario" : "contorno"}
            tamanho="sm"
            icone={<Plus size={14} />}
            onClick={() => setAdicionando(true)}
          >
            Ligar e-mail
          </Botao>
        )}
      </div>

      {erro && (
        <div className="tb-canais__aviso-inline" role="alert">
          <AlertTriangle size={15} aria-hidden="true" />
          <span>{erro}</span>
          <Botao variante="contorno" tamanho="sm" onClick={() => void carregar()}>
            Tentar de novo
          </Botao>
        </div>
      )}

      {adicionando && (
        <Cartao espacado>
          <FormContaEmail
            aoCancelar={() => setAdicionando(false)}
            aoConcluir={() => setAdicionando(false)}
          />
        </Cartao>
      )}

      {editando && (
        <Cartao espacado>
          <FormContaEmail
            contaEditando={editando}
            aoCancelar={() => setEditando(null)}
            aoConcluir={() => setEditando(null)}
          />
        </Cartao>
      )}

      {!carregado && carregando && contas.length === 0 && (
        <div className="tb-email-esqueleto" aria-label="Carregando contas de e-mail" />
      )}

      {carregado && contas.length === 0 && !adicionando && (
        <div className="tb-email-vazio">
          <span className="tb-email-ic" aria-hidden="true">
            <Mail size={18} />
          </span>
          <div>
            <strong>Nenhuma conta de e-mail ligada</strong>
            <p>
              Ligue uma conta com senha de aplicativo para criar rotinas que reagem a novos e-mails, sem gastar IA à
              toa.
            </p>
          </div>
        </div>
      )}

      {contas.length > 0 && (
        <div className="tb-email-lista" role="list">
          {contas.map((conta) => {
            const selo = seloEstado(conta.estado);
            const res = resultadoTeste[conta.id];
            return (
              <Cartao key={conta.id} className="tb-email-card" role="listitem">
                <div className="tb-email-card__cabeca">
                  <div className="tb-email-card__id">
                    <span className="tb-email-ic" aria-hidden="true">
                      <Mail size={17} />
                    </span>
                    <div className="tb-email-card__meta">
                      <div className="tb-email-card__titulo">
                        <strong>{conta.endereco}</strong>
                        <span className={`tb-canal-pill ${selo.classe}`}>{selo.rotulo}</span>
                      </div>
                      <span className="tb-email-card__sub">
                        {conta.servidor}:{conta.porta} (TLS)
                      </span>
                    </div>
                  </div>
                  <div className="tb-email-card__acoes">
                    <Botao
                      variante="contorno"
                      tamanho="sm"
                      disabled={testandoId === conta.id}
                      icone={<RefreshCw size={13} />}
                      onClick={() => void aoTestar(conta)}
                    >
                      {testandoId === conta.id ? "Testando..." : "Testar"}
                    </Botao>
                    <Botao
                      variante={conta.estado === "senha" ? "primario" : "contorno"}
                      tamanho="sm"
                      icone={<KeyRound size={13} />}
                      onClick={() => {
                        setAdicionando(false);
                        setEditando(conta);
                      }}
                    >
                      Trocar senha
                    </Botao>
                    <Botao
                      variante="fantasma"
                      tamanho="sm"
                      icone={<Trash2 size={13} />}
                      onClick={() => setDesligando(conta)}
                    >
                      Desligar
                    </Botao>
                  </div>
                </div>

                {conta.aviso && (
                  <div className="tb-email-card__alerta" role="alert">
                    <AlertTriangle size={15} aria-hidden="true" />
                    <span>{conta.aviso}</span>
                  </div>
                )}

                {res && (
                  <div
                    className={[
                      "tb-email-card__retorno",
                      res.ok ? "tb-email-card__retorno--ok" : "tb-email-card__retorno--erro",
                    ].join(" ")}
                    role="status"
                  >
                    {res.ok ? <CheckCircle2 size={14} aria-hidden="true" /> : <AlertTriangle size={14} aria-hidden="true" />}
                    <span>{res.texto}</span>
                  </div>
                )}

                <div className="tb-email-card__rotinas">
                  {conta.rotinas.length > 0 ? (
                    <>
                      <span className="tb-email-card__rotinas-rotulo">
                        {conta.rotinas.length === 1 ? "Usada em 1 rotina:" : `Usada em ${conta.rotinas.length} rotinas:`}
                      </span>
                      <span className="tb-email-card__rotinas-lista">{conta.rotinas.join(", ")}</span>
                    </>
                  ) : (
                    <span className="tb-email-card__rotinas-rotulo">Nenhuma rotina usa esta conta ainda.</span>
                  )}
                </div>
              </Cartao>
            );
          })}
        </div>
      )}

      {desligando && (
        <DialogoConfirmar
          titulo={`Desligar ${desligando.endereco}?`}
          texto={
            desligando.rotinas.length > 0
              ? `A senha cifrada será apagada e as rotinas que usam esta conta serão pausadas: ${desligando.rotinas.join(", ")}.`
              : "A senha cifrada será apagada deste espaço. Você pode ligar a conta de novo quando quiser."
          }
          acao="Desligar conta"
          perigo
          aoConfirmar={() => void desligar(desligando.id)}
          aoFechar={() => setDesligando(null)}
        />
      )}
    </section>
  );
}
