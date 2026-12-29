import { useEffect, useRef, useState, type FormEvent } from "react";
import { ErroApi } from "@/estado/api";
import { central } from "@/estado/central";
import { useConta } from "@/estado/conta";
import { irPara } from "@/estado/rota";
import { CabecaDaEntrada, festejar, focarSozinho, usePalco } from "./Entrada";
import { EsqueletoDaEntrada, SemResposta } from "./Avisos";
import { AJUDA_DA_SENHA, erroDaSenhaNova } from "./validar";
import { BotaoGrande, CampoDeSenha, RostoDoTimo } from "./pecas";

type Pedido = { nome: string; email: string };

/** Link que quem administra mandou para a pessoa criar outra senha. */
export function NovaSenha({ codigo }: { codigo: string }) {
  const redefinirSenha = useConta((s) => s.redefinirSenha);
  const palco = usePalco();
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [falha, setFalha] = useState<ErroApi | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let vale = true;
    setFalha(null);
    central.pedidoDeSenha(codigo).then(
      (p) => vale && setPedido(p),
      (e: ErroApi) => vale && setFalha(e),
    );
    return () => {
      vale = false;
    };
  }, [codigo, tentativa]);

  if (falha?.status === 0) return <SemResposta aoTentar={() => setTentativa((n) => n + 1)} />;
  if (falha) {
    return (
      <>
        <CabecaDaEntrada rosto={<RostoDoTimo humor="triste" />} titulo="Este link não vale mais">
          Ele já foi usado ou passou do prazo. Peça outro para quem cuida deste Timobot.
        </CabecaDaEntrada>
        <BotaoGrande type="button" aoClicar={() => irPara({ tela: "raiz" })}>
          Ir para a entrada
        </BotaoGrande>
      </>
    );
  }
  if (!pedido) return <EsqueletoDaEntrada />;

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    const achado = erroDaSenhaNova(senha);
    setErro(achado);
    if (achado) return campo.current?.focus();
    setEnviando(true);
    try {
      await redefinirSenha(codigo, senha, () => festejar(palco));
    } catch (falhou) {
      setEnviando(false);
      palco.current?.negar();
      setErro((falhou as Error).message);
      campo.current?.focus();
    }
  };

  return (
    <>
      <CabecaDaEntrada rosto={<RostoDoTimo />} titulo="Crie uma senha nova">
        Para a conta {pedido.email}
      </CabecaDaEntrada>
      <form className="tb-ent__form" onSubmit={(e) => void enviar(e)} noValidate>
        {/* o gerenciador de senha precisa saber de quem é a senha nova */}
        <input className="sr-only" type="email" name="email" autoComplete="username" value={pedido.email} readOnly tabIndex={-1} aria-hidden="true" />
        <CampoDeSenha
          ref={campo}
          rotulo="Senha nova"
          name="senha"
          autoComplete="new-password"
          autoFocus={focarSozinho()}
          ajuda={AJUDA_DA_SENHA}
          value={senha}
          erro={erro}
          onChange={(e) => {
            setSenha(e.target.value);
            setErro(null);
          }}
        />
        <div style={{ height: "var(--esp-3)" }} />
        <BotaoGrande enviando={enviando} rotuloEnviando="Salvando">
          Salvar e entrar
        </BotaoGrande>
      </form>
    </>
  );
}
