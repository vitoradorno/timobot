import { useRef, useState, type FormEvent } from "react";
import type { Inicio } from "@comum/contas";
import type { ErroApi } from "@/estado/api";
import { useConta } from "@/estado/conta";
import { codigoDoTerminal } from "@/estado/rota";
import { focarSozinho } from "@/telas/entrada/Entrada";
import { BotaoGrande, CampoDeEntrada, CampoDeSenha } from "@/telas/entrada/pecas";
import { AJUDA_DA_SENHA, erroDaSenhaNova, erroDoEmail, erroDoNome, primeiroNome } from "@/telas/entrada/validar";
import type { PropsDaEtapa } from "./Comeco";
import { useComeco } from "./estado";
import { Pergunta } from "./Pergunta";

const CAMPOS = ["codigo", "nome", "email", "senha"] as const;
type Campo = (typeof CAMPOS)[number];
/** A central manda o nome de quem usava a versão antiga nesta máquina. */
type InicioComSugestao = Inicio & { nomeSugerido?: string };

export function EtapaConta({ palco }: PropsDaEtapa) {
  const precisaCodigo = useConta((s) => s.inicio?.precisaCodigo ?? false);
  const configurar = useConta((s) => s.configurar);
  const sugerido = useConta((s) => (s.inicio as InicioComSugestao | null)?.nomeSugerido ?? "");
  const [valores, setValores] = useState<Record<Campo, string>>(() => ({
    codigo: codigoDoTerminal,
    nome: sugerido,
    email: "",
    senha: "",
  }));
  const [erros, setErros] = useState<Partial<Record<Campo, string | null>>>({});
  const [enviando, setEnviando] = useState(false);
  const refs = {
    codigo: useRef<HTMLInputElement>(null),
    nome: useRef<HTMLInputElement>(null),
    email: useRef<HTMLInputElement>(null),
    senha: useRef<HTMLInputElement>(null),
  };

  const mudar = (campo: Campo) => (e: { target: { value: string } }) => {
    const valor = e.target.value;
    setValores((v) => ({ ...v, [campo]: valor }));
    setErros((x) => ({ ...x, [campo]: null }));
    if (campo === "nome") {
      const nome = primeiroNome(valor);
      useComeco.setState({ nome: valor, fala: nome.length > 1 ? `Oi, ${nome}!` : null });
    }
  };

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    const achados: Partial<Record<Campo, string | null>> = {
      codigo: precisaCodigo && !valores.codigo.trim() ? "Copie o código que apareceu no terminal." : null,
      nome: erroDoNome(valores.nome),
      email: erroDoEmail(valores.email),
      senha: erroDaSenhaNova(valores.senha),
    };
    setErros(achados);
    const primeiro = CAMPOS.find((c) => achados[c]);
    if (primeiro) return refs[primeiro].current?.focus();

    setEnviando(true);
    try {
      await configurar({
        nome: valores.nome.trim(),
        email: valores.email.trim(),
        senha: valores.senha,
        ...(precisaCodigo ? { codigo: valores.codigo.trim() } : {}),
      });
    } catch (falhou) {
      setEnviando(false);
      palco.current?.negar();
      const { status, message } = falhou as ErroApi;
      const culpado: Campo = precisaCodigo && (status === 403 || /código/i.test(message)) ? "codigo" : "senha";
      setErros({ [culpado]: message });
      refs[culpado].current?.focus();
    }
  };

  return (
    <>
      <Pergunta titulo="Vamos começar por você.">Esta é a primeira conta, a que cuida deste Timobot. O time entra depois, por convite.</Pergunta>
      <form className="tb-com__form" onSubmit={(e) => void enviar(e)} noValidate>
        {precisaCodigo && (
          <CampoDeEntrada
            ref={refs.codigo}
            rotulo="Código da instalação"
            name="codigo"
            autoComplete="one-time-code"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus={focarSozinho() && !valores.codigo}
            ajuda="Está no terminal de quem instalou."
            value={valores.codigo}
            erro={erros.codigo}
            onChange={mudar("codigo")}
          />
        )}
        <CampoDeEntrada
          ref={refs.nome}
          rotulo="Seu nome"
          name="nome"
          autoComplete="name"
          maxLength={80}
          autoFocus={focarSozinho() && (!precisaCodigo || !!valores.codigo)}
          value={valores.nome}
          erro={erros.nome}
          onChange={mudar("nome")}
        />
        <CampoDeEntrada
          ref={refs.email}
          rotulo="E-mail"
          type="email"
          name="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={valores.email}
          erro={erros.email}
          onChange={mudar("email")}
        />
        <CampoDeSenha
          ref={refs.senha}
          rotulo="Crie uma senha"
          name="senha"
          autoComplete="new-password"
          ajuda={AJUDA_DA_SENHA}
          value={valores.senha}
          erro={erros.senha}
          onChange={mudar("senha")}
        />
        <div className="tb-com__acoes">
          <BotaoGrande enviando={enviando} rotuloEnviando="Criando a conta">
            Criar conta
          </BotaoGrande>
        </div>
      </form>
    </>
  );
}
