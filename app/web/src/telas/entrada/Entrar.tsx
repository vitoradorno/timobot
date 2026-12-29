import { useRef, useState, type FormEvent } from "react";
import { Popover } from "radix-ui";
import { Chave } from "@/componentes/Chave";
import { ErroApi } from "@/estado/api";
import { useConta } from "@/estado/conta";
import { CabecaDaEntrada, festejar, focarSozinho, useEspera, usePalco } from "./Entrada";
import { BotaoGrande, CampoDeEntrada, CampoDeSenha, RostoDoTimo } from "./pecas";
import { contagem, erroDoEmail, horaCurta, tituloDeEntrada } from "./validar";

type Erros = { email?: string | null; senha?: string | null };

export function Entrar() {
  const instalacao = useConta((s) => s.inicio?.instalacao ?? "Timobot");
  const aviso = useConta((s) => s.aviso);
  const entrar = useConta((s) => s.entrar);
  const palco = usePalco();

  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [lembrar, setLembrar] = useState(true);
  const [erros, setErros] = useState<Erros>({});
  const [enviando, setEnviando] = useState(false);
  const [voltaEm, setVoltaEm] = useState<string | null>(null);
  const espera = useEspera(voltaEm);
  const campoEmail = useRef<HTMLInputElement>(null);
  const campoSenha = useRef<HTMLInputElement>(null);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando || espera > 0) return;
    const achados: Erros = { email: erroDoEmail(email), senha: senha ? null : "Escreva a sua senha." };
    setErros(achados);
    if (achados.email || achados.senha) {
      (achados.email ? campoEmail : campoSenha).current?.focus();
      return;
    }
    setEnviando(true);
    try {
      await entrar({ email: email.trim(), senha, lembrar }, () => festejar(palco));
    } catch (erro) {
      setEnviando(false);
      palco.current?.negar();
      const volta = erro instanceof ErroApi ? erro.voltaEm : null;
      setVoltaEm(volta);
      const suspensa = erro instanceof ErroApi && erro.status === 403;
      setErros({
        senha: volta
          ? `Muitas tentativas. Volte às ${horaCurta(volta)}.`
          : suspensa
            ? "Conta suspensa. Fale com quem cuida deste Timobot."
            : (erro as Error).message,
      });
      campoSenha.current?.focus();
      campoSenha.current?.select();
    }
  };

  return (
    <>
      <CabecaDaEntrada rosto={<RostoDoTimo />} titulo={tituloDeEntrada(instalacao)} />
      {aviso && (
        <p className="tb-ent__aviso" role="status">
          {aviso}
        </p>
      )}
      <form className="tb-ent__form" onSubmit={(e) => void enviar(e)} noValidate>
        <CampoDeEntrada
          ref={campoEmail}
          rotulo="E-mail"
          type="email"
          name="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus={focarSozinho()}
          value={email}
          erro={erros.email}
          onChange={(e) => {
            setEmail(e.target.value);
            setErros((x) => ({ ...x, email: null }));
          }}
        />
        <CampoDeSenha
          ref={campoSenha}
          rotulo="Senha"
          name="senha"
          autoComplete="current-password"
          value={senha}
          erro={voltaEm && espera === 0 ? null : erros.senha}
          onChange={(e) => {
            setSenha(e.target.value);
            if (espera === 0) setErros((x) => ({ ...x, senha: null }));
          }}
        />
        <div className="tb-ent__lembrar">
          <span>Manter conectado</span>
          <Chave ligada={lembrar} aoMudar={setLembrar} rotulo="Manter conectado" />
        </div>
        <BotaoGrande enviando={enviando} rotuloEnviando="Entrando" desabilitado={espera > 0}>
          {espera > 0 ? `Espere ${contagem(espera)}` : "Entrar"}
        </BotaoGrande>
      </form>
      <div className="tb-ent__rodape">
        <Popover.Root>
          <Popover.Trigger className="tb-ent-link">Esqueci a senha</Popover.Trigger>
          <Popover.Portal>
            <Popover.Content className="tb-ent-ajuda" sideOffset={6} collisionPadding={16}>
              <strong>Peça um link de nova senha</strong>
              <p>
                Quem cuida deste Timobot cria o link em Configurações, Instalação, e manda para você. O app não envia
                e-mail sozinho.
              </p>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>
    </>
  );
}
