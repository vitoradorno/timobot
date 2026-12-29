import { useState } from "react";
import { Check, ChevronRight, Copy, Eye, EyeOff, KeyRound, Trash2 } from "lucide-react";
import { Botao } from "@/componentes/Botao";
import { Campo } from "@/componentes/Campo";
import { MarcaApp } from "@/componentes/MarcaApp";
import type { ConectorTela } from "@/estado/fatias/aplicativos";
import { useLoja } from "@/estado/loja";

const PAGINA_DE_CONECTORES = "https://claude.ai/settings/connectors";
const NOMES_PONTES: Record<string, { nome: string; resumo: string }> = {
  composio: { nome: "Composio", resumo: "Liga Gmail, Agenda, Drive e mais de mil apps num só lugar" },
  zapier: { nome: "Zapier", resumo: "Liga suas automações e aplicativos da conta Google" },
  make: { nome: "Make", resumo: "Liga cenários e aplicativos da conta Google" },
};

export interface EstadoEntradaForm {
  modoAvancado: "oauth" | "cliente" | "chave";
  mostrarOpcoes: boolean;
  redirecionamento: string | null;
  clienteId: string;
  clienteSegredo: string;
  cabecalhoNome: string;
  cabecalhoValor: string;
}

interface Props {
  conector: ConectorTela;
  podeGerenciar: boolean;
  esperando: boolean;
  enviando: boolean;
  soRemover?: boolean;
  form: EstadoEntradaForm;
  aoMudarForm: (parcial: Partial<EstadoEntradaForm>) => void;
  aoConectar: () => void;
  aoAbrirPonte: (marca: string) => void;
}

export function EntradaDoApp({
  conector,
  podeGerenciar,
  esperando,
  enviando,
  soRemover,
  form,
  aoMudarForm,
  aoConectar,
  aoAbrirPonte,
}: Props) {
  const atualizando = useLoja((s) => s.atualizandoConectores);
  const carregarConectores = useLoja((s) => s.carregarConectores);
  const removerConector = useLoja((s) => s.removerConector);
  const [copiouRetorno, setCopiouRetorno] = useState(false);
  const [mostrarSegredo, setMostrarSegredo] = useState(false);

  const ehPonte = (conector.origem === "catalogo" || !!conector.avisoRetorno) && conector.modoEntrada === "ponte";
  const entradaConhecida = !!conector.passos && !conector.avisoRetorno;
  const ehClaude = conector.origem === "claude";
  const retorno = form.redirecionamento ?? conector.enderecoRetorno ?? null;

  const copiarRetorno = () => {
    if (!retorno) return;
    void navigator.clipboard.writeText(retorno);
    setCopiouRetorno(true);
    window.setTimeout(() => setCopiouRetorno(false), 1800);
  };

  if (ehPonte) {
    return (
      <div className="tb-apps__ponte">
        <p className="tb-apps__explica">
          As ações do {conector.nome} dependem da ponte e do seu plano. Confira a disponibilidade antes de conectar.
        </p>
        {conector.origem === "mcp" && podeGerenciar && (
          <Botao variante="perigo" onClick={() => void removerConector(conector.id)}>Remover</Botao>
        )}
        <div className="tb-apps__lista-pontes">
          {(conector.pontes ?? ["composio", "zapier", "make"]).map((marca) => {
            const info = NOMES_PONTES[marca];
            if (!info) return null;
            return (
              <button
                key={marca}
                type="button"
                className="tb-apps__cartao-ponte"
                onClick={() => aoAbrirPonte(marca)}
              >
                <MarcaApp conector={{ nome: info.nome, marca }} tamanho={34} />
                <span className="tb-apps__cartao-ponte-texto">
                  <strong>Conectar via {info.nome}</strong>
                  <span>{info.resumo}</span>
                </span>
                <ChevronRight size={16} />
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (ehClaude) {
    return (
      <>
        <ol className="tb-apps__passos">
          <li>Abra a página de conectores da sua conta Claude.</li>
          <li>Entre de novo no {conector.nome}: a autorização venceu ou ficou pela metade.</li>
          <li>Volte para cá. A lista atualiza sozinha.</li>
        </ol>
        {podeGerenciar && (
          <div className="tb-apps__detalhe-acoes">
            <Botao
              variante="primario"
              tamanho="lg"
              onClick={() => window.open(PAGINA_DE_CONECTORES, "_blank", "noopener,noreferrer")}
            >
              Abrir conta Claude
            </Botao>
            <Botao tamanho="lg" disabled={atualizando} onClick={() => void carregarConectores(true)}>
              {atualizando ? "Verificando…" : "Já liguei"}
            </Botao>
          </div>
        )}
      </>
    );
  }

  if (soRemover) {
    return (
      <div className="tb-apps__detalhe-acoes">
        <Botao
          variante="perigo"
          tamanho="lg"
          icone={<Trash2 size={14} />}
          onClick={() => void removerConector(conector.id)}
        >
          Remover
        </Botao>
      </div>
    );
  }

  return (
    <div className="tb-apps__conectar-bloco">
      {conector.estado === "precisa_entrar" && conector.aviso && (
        <p className="tb-apps__aviso-ambar">{conector.aviso}</p>
      )}

      {!podeGerenciar ? (
        <p className="tb-apps__explica">
          Só quem administra este espaço pode conectar o {conector.nome}.
        </p>
      ) : (
        <>
          {!conector.passos && <p className="tb-apps__explica">
            {conector.modoEntrada === "aberto" ? "Este servidor permite consultas sem entrar em uma conta." : form.modoAvancado === "cliente"
              ? `O ${conector.nome} pede um app OAuth próprio. Crie o app no painel dele, cole o endereço de retorno abaixo e preencha o ID e o segredo.`
              : form.modoAvancado === "chave"
                ? `Cole a chave de acesso do ${conector.nome}. Ela fica cifrada no cofre deste espaço.`
                : `Ao clicar abaixo, abre a janela oficial do ${conector.nome} para você autorizar. Depois, escolha quais bots podem usar.`}
          </p>}

          {form.mostrarOpcoes && (
            <div className="tb-apps__opcoes-entrada">
              {!entradaConhecida && <div className="tb-apps__abas-entrada" role="tablist" aria-label="Forma de entrada">
                {conector.modoEntrada !== "oauth_cliente" && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={form.modoAvancado === "oauth"}
                    className={["tb-apps__aba", form.modoAvancado === "oauth" ? "tb-apps__aba--ativa" : ""].filter(Boolean).join(" ")}
                    onClick={() => aoMudarForm({ modoAvancado: "oauth" })}
                  >
                    Um clique
                  </button>
                )}
                <button
                  type="button"
                  role="tab"
                  aria-selected={form.modoAvancado === "cliente"}
                  className={["tb-apps__aba", form.modoAvancado === "cliente" ? "tb-apps__aba--ativa" : ""].filter(Boolean).join(" ")}
                  onClick={() => aoMudarForm({ modoAvancado: "cliente" })}
                >
                  ID do cliente
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={form.modoAvancado === "chave"}
                  className={["tb-apps__aba", form.modoAvancado === "chave" ? "tb-apps__aba--ativa" : ""].filter(Boolean).join(" ")}
                  onClick={() => aoMudarForm({ modoAvancado: "chave" })}
                >
                  Chave de acesso
                </button>
              </div>}

              {form.modoAvancado === "cliente" && (
                <div className="tb-apps__campos-entrada">
                  {retorno && (
                    <div className="tb-apps__retorno">
                      <span>Endereço de retorno</span>
                      <div className="tb-apps__retorno-linha">
                        <code>{retorno}</code>
                        <Botao
                          variante="secundario"
                          tamanho="sm"
                          icone={copiouRetorno ? <Check size={13} /> : <Copy size={13} />}
                          onClick={copiarRetorno}
                        >
                          {copiouRetorno ? "Copiado" : "Copiar"}
                        </Botao>
                      </div>
                    </div>
                  )}
                  <label className="tb-apps__campo-grupo">
                    <span>ID do cliente</span>
                    <Campo
                      value={form.clienteId}
                      onChange={(e) => aoMudarForm({ clienteId: e.target.value })}
                      placeholder="Ex.: client_abc123"
                    />
                  </label>
                  <label className="tb-apps__campo-grupo">
                    <span>Segredo do cliente (opcional)</span>
                    <div className="tb-apps__senha-wrap">
                      <Campo
                        type={mostrarSegredo ? "text" : "password"}
                        value={form.clienteSegredo}
                        onChange={(e) => aoMudarForm({ clienteSegredo: e.target.value })}
                        placeholder="Cole o segredo se o aplicativo pedir"
                      />
                      <button
                        type="button"
                        className="tb-apps__olho"
                        aria-label={mostrarSegredo ? "Esconder segredo" : "Mostrar segredo"}
                        onClick={() => setMostrarSegredo((v) => !v)}
                      >
                        {mostrarSegredo ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </label>
                </div>
              )}

              {form.modoAvancado === "chave" && (
                <div className="tb-apps__campos-entrada">
                  {!entradaConhecida && <label className="tb-apps__campo-grupo">
                    <span>Cabeçalho</span>
                    <Campo
                      value={form.cabecalhoNome}
                      onChange={(e) => aoMudarForm({ cabecalhoNome: e.target.value })}
                      placeholder="Authorization"
                    />
                  </label>}
                  <label className="tb-apps__campo-grupo">
                    <span>Chave de acesso</span>
                    <div className="tb-apps__senha-wrap">
                      <Campo
                        type={mostrarSegredo ? "text" : "password"}
                        value={form.cabecalhoValor}
                        onChange={(e) => aoMudarForm({ cabecalhoValor: e.target.value })}
                        placeholder="Cole a chave do aplicativo"
                      />
                      <button
                        type="button"
                        className="tb-apps__olho"
                        aria-label={mostrarSegredo ? "Esconder chave" : "Mostrar chave"}
                        onClick={() => setMostrarSegredo((v) => !v)}
                      >
                        {mostrarSegredo ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </label>
                </div>
              )}
            </div>
          )}

          <div className="tb-apps__detalhe-acoes">
            <Botao
              variante="primario"
              tamanho="lg"
              disabled={
                enviando ||
                esperando ||
                (form.modoAvancado === "cliente" && !form.clienteId.trim()) ||
                (form.modoAvancado === "chave" && !form.cabecalhoValor.trim())
              }
              onClick={aoConectar}
            >
              {enviando
                ? "Conectando…"
                : conector.estado === "precisa_entrar"
                  ? "Entrar de novo"
                  : `Conectar ${conector.nome}`}
            </Botao>

            {!form.mostrarOpcoes && conector.modoEntrada !== "aberto" && (
              <Botao
                variante="fantasma"
                tamanho="lg"
                icone={<KeyRound size={14} />}
                onClick={() => aoMudarForm({ modoAvancado: "chave", mostrarOpcoes: true })}
              >
                Usar chave ou ID próprio
              </Botao>
            )}

            {conector.origem === "mcp" && (
              <Botao
                variante="perigo"
                tamanho="lg"
                icone={<Trash2 size={14} />}
                onClick={() => void removerConector(conector.id)}
              >
                Remover
              </Botao>
            )}
          </div>
        </>
      )}
    </div>
  );
}
