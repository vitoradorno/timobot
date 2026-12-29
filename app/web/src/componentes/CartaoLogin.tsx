import { type FormEvent, useState } from "react";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import type { Aprovacao } from "@comum/tipos";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Campo } from "@/componentes/Campo";
import { SeloDaDecisao, semClique } from "@/componentes/CartaoAprovacao";
import { useEspacoAberto } from "@/estado/conta";
import { Chave } from "@/componentes/Chave";
import { FotoDaPagina } from "@/componentes/FotoDaPagina";
import type { RespostaDeLogin } from "@/estado/api";
import "./CartaoAprovacao.css";
import "./CartaoLogin.css";

interface Props {
  mensagemId: string;
  aprovacao: Aprovacao;
  /** devolve o que deu errado, ou `null` se a resposta chegou */
  aoResponder: (resposta: RespostaDeLogin) => Promise<string | null>;
  aoRecusar: () => void;
  aoAbrirNavegador: () => void;
}

/** Último usuário digitado em cada site: se a senha saiu errada, só ela é digitada de novo. Some ao fechar a página. */
const usuariosDigitados = new Map<string, string>();

/** O bot precisa de uma conta e quem tem a senha é a pessoa. O que ela digita existe só aqui, até enviar. */
export function CartaoLogin({ mensagemId, aprovacao, aoResponder, aoRecusar, aoAbrirNavegador }: Props) {
  const login = aprovacao.login!;
  const [usuario, setUsuario] = useState(login.usuario || (usuariosDigitados.get(login.site) ?? ""));
  const [senha, setSenha] = useState("");
  const [senhaVisivel, setSenhaVisivel] = useState(false);
  // O cofre serve para todos os bots do espaço: quem é só membro usa a senha desta vez, sem guardar.
  const podeGuardar = useEspacoAberto()?.papel !== "membro";
  const [guardar, setGuardar] = useState(podeGuardar);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(login.aviso);

  if (aprovacao.decisao !== "pendente") {
    const vencido = semClique(aprovacao);
    const [situacao, texto] =
      aprovacao.decisao === "negada"
        ? ["Agora não", "O bot segue sem entrar nesta conta."]
        : aprovacao.decisao === "expirada"
          ? [vencido.situacao, vencido.explicacao]
          : login.resposta === "pessoa"
            ? ["Você assumiu", "Você preferiu entrar pelo computador do bot."]
            : ["Enviado", "Usuário e senha foram direto para a página. O bot não viu."];
    return (
      <div className="tb-aprovacao tb-aprovacao--resolvida">
        <div className="tb-aprovacao__topo">
          <span className="tb-aprovacao__badge">
            <SeloDaDecisao decisao={aprovacao.decisao} />
          </span>
          <div className="tb-aprovacao__titulo">{aprovacao.titulo}</div>
          <span className={`tb-aprovacao__estado tb-aprovacao__estado--${aprovacao.decisao}`}>{situacao}</span>
        </div>
        <p className="tb-aprovacao__detalhe">{texto}</p>
      </div>
    );
  }

  const responder = async (resposta: RespostaDeLogin) => {
    setEnviando(true);
    setErro(null);
    const falha = await aoResponder(resposta);
    setEnviando(false);
    setErro(falha);
    return falha === null;
  };

  const entrar = async (e: FormEvent) => {
    e.preventDefault();
    if (!senha || enviando) return;
    usuariosDigitados.set(login.site, usuario.trim());
    if (await responder({ usuario: usuario.trim(), senha, guardar })) setSenha("");
  };

  const euMesmo = async () => {
    if (await responder({ euMesmo: true })) aoAbrirNavegador();
  };

  return (
    <form className="tb-aprovacao tb-login" autoComplete="off" onSubmit={(e) => void entrar(e)}>
      <div className="tb-aprovacao__topo">
        <span className="tb-aprovacao__badge">
          <KeyRound size={16} color="var(--ambar)" />
        </span>
        <div className="tb-aprovacao__titulo">{aprovacao.titulo}</div>
      </div>
      <p className="tb-aprovacao__detalhe">{aprovacao.detalhe}</p>

      {aprovacao.foto && (
        <FotoDaPagina mensagemId={mensagemId} alvo={null} site={login.site} aoAbrir={aoAbrirNavegador} />
      )}

      <div className="tb-login__campos">
        <Campo
          value={usuario}
          disabled={enviando}
          aria-label="Usuário ou e-mail"
          placeholder="Usuário ou e-mail"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => setUsuario(e.target.value)}
        />
        <div className="tb-login__senha">
          <Campo
            value={senha}
            disabled={enviando}
            type={senhaVisivel ? "text" : "password"}
            // A senha é de outro site: o navegador da pessoa não deve oferecer para guardar com o endereço do Timobot.
            autoComplete="one-time-code"
            aria-label="Senha"
            aria-invalid={erro !== null}
            placeholder="Senha"
            spellCheck={false}
            onChange={(e) => setSenha(e.target.value)}
          />
          <BotaoIcone
            rotulo={senhaVisivel ? "Esconder senha" : "Mostrar senha"}
            title={senhaVisivel ? "Esconder senha" : "Mostrar senha"}
            tamanho={28}
            onClick={() => setSenhaVisivel((v) => !v)}
          >
            {senhaVisivel ? <EyeOff size={15} /> : <Eye size={15} />}
          </BotaoIcone>
        </div>
        {erro && (
          <p className="tb-login__erro" role="alert">
            {erro}
          </p>
        )}
      </div>

      {podeGuardar && (
        <label className="tb-login__guardar">
          <Chave pequena ligada={guardar} aoMudar={setGuardar} desabilitada={enviando} rotulo="Guardar no cofre" />
          <span>
            Guardar no cofre
            <small>Se der certo, da próxima vez ele entra sem pedir a senha</small>
          </span>
        </label>
      )}

      <div className="tb-aprovacao__acoes">
        <Botao type="submit" variante="primario" disabled={!senha || enviando} className="tb-login__entrar">
          {enviando ? "Entrando…" : "Entrar"}
        </Botao>
        <Botao disabled={enviando} onClick={() => void euMesmo()}>
          Eu mesmo entro
        </Botao>
        <Botao variante="contorno" disabled={enviando} onClick={aoRecusar}>
          Agora não
        </Botao>
      </div>
    </form>
  );
}
