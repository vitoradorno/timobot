import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, ExternalLink, Eye, EyeOff, Mail } from "lucide-react";
import { type ContaDeEmail, microsoft, provedores, sugerirEmail } from "@comum/email";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Campo } from "@/componentes/Campo";
import { Dica } from "@/componentes/Dica";
import { useContasEmail } from "./ContasDeEmail.estado";

interface Props {
  /** Quando preenchida, o formulário atualiza a senha ou o servidor desta conta. */
  contaEditando?: ContaDeEmail | null;
  compacto?: boolean;
  aoCancelar?: () => void;
  aoConcluir: (conta: ContaDeEmail) => void;
}

export function FormContaEmail({ contaEditando = null, compacto = false, aoCancelar, aoConcluir }: Props) {
  const ligar = useContasEmail((s) => s.ligar);
  const atualizar = useContasEmail((s) => s.atualizar);

  const [endereco, setEndereco] = useState(contaEditando?.endereco ?? "");
  const [senha, setSenha] = useState("");
  const [servidor, setServidor] = useState(contaEditando?.servidor ?? "");
  const [porta, setPorta] = useState(String(contaEditando?.porta ?? 993));
  const [usuario, setUsuario] = useState(contaEditando?.usuario ?? "");
  const [editouServidor, setEditouServidor] = useState(Boolean(contaEditando));
  const [editouUsuario, setEditouUsuario] = useState(Boolean(contaEditando));
  const [mostrarAvancado, setMostrarAvancado] = useState(false);
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const dominio = useMemo(() => (endereco.trim().toLowerCase().split("@")[1] ?? ""), [endereco]);
  const sugestao = useMemo(() => sugerirEmail(endereco), [endereco]);
  const provedorConhecido = useMemo(
    () => provedores.find((p) => p.dominios.includes(dominio)) ?? null,
    [dominio],
  );
  const dominioDesconhecido = Boolean(dominio && dominio.includes(".") && !provedorConhecido && !sugestao.bloqueado);

  useEffect(() => {
    if (contaEditando) return;
    if (!editouServidor) setServidor(sugestao.servidor);
    if (!editouUsuario) setUsuario(sugestao.usuario);
  }, [contaEditando, sugestao, editouServidor, editouUsuario]);

  const abrirAvancado = mostrarAvancado || dominioDesconhecido;

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    if (sugestao.bloqueado) {
      setErro(microsoft);
      return;
    }
    const portaNum = Number.parseInt(porta, 10);
    if (!Number.isInteger(portaNum) || portaNum < 1 || portaNum > 65535) {
      setErro("Informe uma porta TLS válida, como 993.");
      return;
    }

    setEnviando(true);
    try {
      const conta = contaEditando
        ? await atualizar(contaEditando.id, {
            senha: senha.trim() || undefined,
            servidor: servidor.trim() || undefined,
            porta: portaNum,
            usuario: usuario.trim() || undefined,
          })
        : await ligar({
            endereco: endereco.trim(),
            senha,
            servidor: servidor.trim() || undefined,
            porta: portaNum,
            usuario: usuario.trim() || undefined,
          });
      setSenha("");
      aoConcluir(conta);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Não consegui testar esta conta de e-mail.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <form className={["tb-email-form", compacto ? "tb-email-form--compacto" : ""].join(" ")} onSubmit={(e) => void enviar(e)}>
      {!compacto && (
        <div className="tb-email-form__cabeca">
          <span className="tb-email-ic" aria-hidden="true">
            <Mail size={18} />
          </span>
          <div>
            <h3>{contaEditando ? `Atualizar ${contaEditando.endereco}` : "Ligar conta de e-mail"}</h3>
            <p>
              {contaEditando
                ? "Para trocar o servidor ou a porta, digite a senha de aplicativo de novo. Testamos antes de salvar."
                : "Conecte uma caixa por IMAP com senha de aplicativo. Testamos antes de guardar."}
            </p>
          </div>
        </div>
      )}

      {!contaEditando && (
        <div className="tb-canais__campo">
          <label htmlFor="tb-email-endereco">Endereço de e-mail</label>
          <Campo
            id="tb-email-endereco"
            type="email"
            autoComplete="off"
            spellCheck={false}
            placeholder="comercial@suaempresa.com.br"
            value={endereco}
            onChange={(e) => {
              setEndereco(e.target.value);
              setErro(null);
            }}
          />
        </div>
      )}

      {sugestao.bloqueado && (
        <div className="tb-email-aviso tb-email-aviso--ambar" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>
            <strong>Provedor sem senha em IMAP</strong>
            <p>{microsoft}</p>
          </div>
        </div>
      )}

      {provedorConhecido && !sugestao.bloqueado && (
        <div className="tb-email-ajuda">
          <div className="tb-email-ajuda__topo">
            <strong>{provedorConhecido.nome}</strong>
            <a href={provedorConhecido.link} target="_blank" rel="noopener noreferrer" className="tb-email-link">
              <span>Criar senha de aplicativo</span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
          </div>
          <p>{provedorConhecido.ajuda}</p>
        </div>
      )}

      {!sugestao.bloqueado && (
        <>
          <div className="tb-canais__campo">
            <label htmlFor="tb-email-senha">
              {contaEditando ? "Nova senha de aplicativo" : "Senha de aplicativo"}
            </label>
            <div className="tb-canais__senha-wrap">
              <Campo
                id="tb-email-senha"
                type={mostrarSenha ? "text" : "password"}
                autoComplete="new-password"
                spellCheck={false}
                placeholder="Cole a senha de aplicativo aqui"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
              />
              <Dica texto={mostrarSenha ? "Esconder senha" : "Mostrar senha"}>
                <BotaoIcone
                  rotulo={mostrarSenha ? "Esconder senha" : "Mostrar senha"}
                  tamanho={32}
                  onClick={() => setMostrarSenha((v) => !v)}
                >
                  {mostrarSenha ? <EyeOff size={15} /> : <Eye size={15} />}
                </BotaoIcone>
              </Dica>
            </div>
          </div>

          <button
            type="button"
            className="tb-email-avancado-btn"
            aria-expanded={abrirAvancado}
            onClick={() => setMostrarAvancado((v) => !v)}
          >
            {abrirAvancado ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
            <span>Servidor IMAP e porta TLS</span>
          </button>

          {abrirAvancado && (
            <div className="tb-email-avancado">
              <div className="tb-email-avancado__linha">
                <div className="tb-canais__campo">
                  <label htmlFor="tb-email-servidor">Servidor IMAP</label>
                  <Campo
                    id="tb-email-servidor"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="imap.provedor.com.br"
                    value={servidor}
                    onChange={(e) => {
                      setEditouServidor(true);
                      setServidor(e.target.value);
                    }}
                  />
                </div>
                <div className="tb-canais__campo">
                  <label htmlFor="tb-email-porta">Porta TLS</label>
                  <Campo
                    id="tb-email-porta"
                    inputMode="numeric"
                    value={porta}
                    onChange={(e) => setPorta(e.target.value.replace(/\D/g, "").slice(0, 5))}
                  />
                </div>
              </div>
              <div className="tb-canais__campo">
                <label htmlFor="tb-email-usuario">Usuário de login</label>
                <Campo
                  id="tb-email-usuario"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Geralmente o próprio e-mail"
                  value={usuario}
                  onChange={(e) => {
                    setEditouUsuario(true);
                    setUsuario(e.target.value);
                  }}
                />
              </div>
            </div>
          )}
        </>
      )}

      {erro && (
        <p className="tb-canais__erro-campo" role="alert">
          {erro}
        </p>
      )}

      <p className="tb-canais__nota-seguranca">
        O bot só lê os e-mails que passam no filtro. Ele nunca responde e-mail nem marca como lido. A senha fica cifrada
        no cofre.
      </p>

      <div className="tb-canais__acoes">
        {aoCancelar && (
          <Botao variante="fantasma" tamanho={compacto ? "sm" : undefined} onClick={aoCancelar}>
            Cancelar
          </Botao>
        )}
        <Botao
          type="submit"
          variante="primario"
          disabled={
            enviando ||
            sugestao.bloqueado ||
            (!contaEditando && (!endereco.trim() || !senha.trim())) ||
            (Boolean(contaEditando) && !senha.trim() && servidor === contaEditando?.servidor && porta === String(contaEditando?.porta) && usuario === contaEditando?.usuario)
          }
        >
          {enviando ? "Testando conexão..." : contaEditando ? "Testar e salvar" : "Testar e ligar"}
        </Botao>
      </div>
    </form>
  );
}
