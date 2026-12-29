import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ConvitePublico } from "@comum/contas";
import type { ErroApi } from "@/estado/api";
import { central } from "@/estado/central";
import { useConta } from "@/estado/conta";
import { irPara } from "@/estado/rota";
import { AvatarPessoa } from "@/telas/equipe/AvatarPessoa";
import { NOME_DO_PAPEL } from "@/telas/equipe/papeis";
import { EsqueletoDaEntrada, SemResposta } from "./Avisos";
import { CabecaDaEntrada, festejar, focarSozinho, usePalco } from "./Entrada";
import { BotaoGrande, CampoDeEntrada, CampoDeSenha, RostoDoTimo } from "./pecas";
import { AJUDA_DA_SENHA, erroDaSenhaNova, erroDoEmail, erroDoNome, primeiroNome } from "./validar";

/** Link de convite: conta nova, conta que já existe, ou quem já está dentro. */
export function Convite({ codigo }: { codigo: string }) {
  const conta = useConta((s) => s.inicio?.conta ?? null);
  const [convite, setConvite] = useState<ConvitePublico | null>(null);
  const [falha, setFalha] = useState<ErroApi | null>(null);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let vale = true;
    setFalha(null);
    central.convite(codigo).then(
      (c) => vale && setConvite(c),
      (e: ErroApi) => vale && setFalha(e),
    );
    return () => {
      vale = false;
    };
  }, [codigo, tentativa]);

  if (falha?.status === 0) return <SemResposta aoTentar={() => setTentativa((n) => n + 1)} />;
  if (falha) return <ConviteFechado titulo="Este convite não existe" texto="Confira se o link veio inteiro, ou peça outro para quem mandou." />;
  if (!convite) return <EsqueletoDaEntrada />;

  if (convite.estado !== "aberto") {
    const quem = convite.de.nome;
    const textos = {
      vencido: { titulo: "Este convite venceu", texto: `Peça outro link para ${quem}. Leva um minuto.` },
      cancelado: { titulo: "Este convite foi cancelado", texto: `Se foi engano, peça outro para ${quem}.` },
      usado: { titulo: "Este convite já foi usado", texto: `Se foi você, é só entrar. Se não foi, peça outro para ${quem}.` },
    }[convite.estado];
    return <ConviteFechado {...textos} />;
  }
  return conta ? <ConviteDeQuemEstaDentro codigo={codigo} convite={convite} /> : <ConviteAberto codigo={codigo} convite={convite} />;
}

function ConviteFechado({ titulo, texto }: { titulo: string; texto: string }) {
  const dentro = useConta((s) => !!s.inicio?.conta);
  return (
    <>
      <CabecaDaEntrada rosto={<RostoDoTimo humor="triste" />} titulo={titulo}>
        {texto}
      </CabecaDaEntrada>
      <BotaoGrande type="button" aoClicar={() => irPara({ tela: "raiz" })}>
        {dentro ? "Voltar ao app" : "Ir para a entrada"}
      </BotaoGrande>
    </>
  );
}

function CabecaDoConvite({ convite }: { convite: ConvitePublico }) {
  const { pessoas, nome } = convite.espaco;
  return (
    <CabecaDaEntrada rosto={<AvatarPessoa pessoa={convite.de} tamanho={56} />} titulo={nome}>
      {convite.de.nome} convidou você.{" "}
      {pessoas === 1 ? "Já tem 1 pessoa aqui" : `Já são ${pessoas} pessoas aqui`}, e você entra como{" "}
      {NOME_DO_PAPEL[convite.papel].toLowerCase()}.
    </CabecaDaEntrada>
  );
}

type Campo = "nome" | "email" | "senha";

function ConviteAberto({ codigo, convite }: { codigo: string; convite: ConvitePublico }) {
  const aceitarConvite = useConta((s) => s.aceitarConvite);
  const palco = usePalco();
  const [temConta, setTemConta] = useState(convite.jaTemConta);
  const [valores, setValores] = useState<Record<Campo, string>>({ nome: "", email: convite.email ?? "", senha: "" });
  const [erros, setErros] = useState<Partial<Record<Campo, string | null>>>({});
  const [enviando, setEnviando] = useState(false);
  const campos = {
    nome: useRef<HTMLInputElement>(null),
    email: useRef<HTMLInputElement>(null),
    senha: useRef<HTMLInputElement>(null),
  };

  const mudar = (campo: Campo) => (e: { target: { value: string } }) => {
    setValores((v) => ({ ...v, [campo]: e.target.value }));
    setErros((x) => ({ ...x, [campo]: null }));
  };

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    const achados: Partial<Record<Campo, string | null>> = {
      nome: temConta ? null : erroDoNome(valores.nome),
      email: erroDoEmail(valores.email),
      senha: temConta ? (valores.senha ? null : "Escreva a sua senha.") : erroDaSenhaNova(valores.senha),
    };
    setErros(achados);
    const primeiro = (["nome", "email", "senha"] as const).find((c) => achados[c]);
    if (primeiro) return campos[primeiro].current?.focus();

    setEnviando(true);
    try {
      const email = valores.email.trim();
      await aceitarConvite(
        codigo,
        temConta ? { email, senha: valores.senha } : { nome: valores.nome.trim(), email, senha: valores.senha },
        () => festejar(palco),
      );
    } catch (falhou) {
      setEnviando(false);
      palco.current?.negar();
      // 409: o e-mail já tem conta. O caminho é a senha dela, e não outra conta.
      const jaExiste = !temConta && (falhou as ErroApi).status === 409;
      setErros(jaExiste ? { email: "Já existe conta com este e-mail." } : { senha: (falhou as Error).message });
      campos[jaExiste ? "email" : "senha"].current?.focus();
    }
  };

  return (
    <>
      <CabecaDoConvite convite={convite} />
      <form className="tb-ent__form" onSubmit={(e) => void enviar(e)} noValidate>
        {!temConta && (
          <CampoDeEntrada
            ref={campos.nome}
            rotulo="Seu nome"
            name="nome"
            autoComplete="name"
            autoFocus={focarSozinho()}
            value={valores.nome}
            erro={erros.nome}
            onChange={mudar("nome")}
          />
        )}
        <CampoDeEntrada
          ref={campos.email}
          rotulo="E-mail"
          type="email"
          name="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          readOnly={!!convite.email}
          tabIndex={convite.email ? -1 : undefined}
          value={valores.email}
          erro={erros.email}
          onChange={mudar("email")}
        />
        <CampoDeSenha
          key={temConta ? "atual" : "nova"}
          ref={campos.senha}
          rotulo={temConta ? "Sua senha" : "Crie uma senha"}
          name="senha"
          autoComplete={temConta ? "current-password" : "new-password"}
          autoFocus={temConta && focarSozinho()}
          ajuda={temConta ? undefined : AJUDA_DA_SENHA}
          value={valores.senha}
          erro={erros.senha}
          onChange={mudar("senha")}
        />
        <div style={{ height: "var(--esp-3)" }} />
        <BotaoGrande enviando={enviando} rotuloEnviando="Entrando no espaço">
          {temConta ? "Entrar no espaço" : "Criar conta e entrar"}
        </BotaoGrande>
      </form>
      {!convite.email && (
        <div className="tb-ent__rodape">
          <button
            type="button"
            className="tb-ent-link"
            onClick={() => {
              setTemConta((v) => !v);
              setErros({});
            }}
          >
            {temConta ? "Ainda não tenho conta" : "Já tenho conta"}
          </button>
        </div>
      )}
    </>
  );
}

function ConviteDeQuemEstaDentro({ codigo, convite }: { codigo: string; convite: ConvitePublico }) {
  const conta = useConta((s) => s.inicio!.conta!);
  const aceitarConvite = useConta((s) => s.aceitarConvite);
  const sair = useConta((s) => s.sair);
  const palco = usePalco();
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  if (convite.email && convite.email.toLowerCase() !== conta.email.toLowerCase()) {
    return (
      <>
        <CabecaDaEntrada rosto={<RostoDoTimo humor="esperando" />} titulo="Este convite é de outra conta">
          Ele foi feito para <span className="tb-ent__email">{convite.email}</span> e você está como <span className="tb-ent__email">{conta.email}</span>
        </CabecaDaEntrada>
        <div className="tb-ent__acoes">
          <BotaoGrande
            type="button"
            aoClicar={() =>
              void sair()
                .then(() => irPara({ tela: "convite", codigo }, { trocar: true }))
                .catch((e: Error) => setErro(e.message))
            }
          >
            Usar a outra conta
          </BotaoGrande>
          <button type="button" className="tb-ent-link" onClick={() => irPara({ tela: "raiz" })}>
            Voltar ao app
          </button>
        </div>
        <p className="tb-ent__erro" role="alert">
          {erro}
        </p>
      </>
    );
  }

  return (
    <>
      <CabecaDoConvite convite={convite} />
      <BotaoGrande
        type="button"
        enviando={enviando}
        rotuloEnviando="Entrando no espaço"
        aoClicar={() => {
          setErro(null);
          setEnviando(true);
          aceitarConvite(codigo, {}, () => festejar(palco)).catch((e: Error) => {
            setEnviando(false);
            palco.current?.negar();
            setErro(e.message);
          });
        }}
      >
        Entrar no espaço
      </BotaoGrande>
      <p className="tb-ent__erro" role="alert">
        {erro}
      </p>
      <div className="tb-ent__rodape">
        <span style={{ color: "var(--texto-secundario)", fontSize: 13.5 }}>Você está como {primeiroNome(conta.nome)}</span>
      </div>
    </>
  );
}
