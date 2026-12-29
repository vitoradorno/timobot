import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Monitor, Smartphone } from "lucide-react";
import type { Conta } from "@comum/contas";
import { Botao } from "@/componentes/Botao";
import { Cartao } from "@/componentes/Cartao";
import { LinhaDeAjuste } from "@/componentes/LinhaDeAjuste";
import { comCorpo, pedirNoEspaco } from "@/estado/api";
import { central, type MudancasDaConta } from "@/estado/central";
import { useConta } from "@/estado/conta";
import { CampoDeEntrada, CampoDeSenha } from "@/telas/entrada/pecas";
import { AJUDA_DA_SENHA, erroDaSenhaNova, erroDoEmail } from "@/telas/entrada/validar";
import { AvatarPessoa } from "./AvatarPessoa";
import { prepararFoto } from "./foto";
import { vistoHa } from "./papeis";
import { CampoDeNome, Erro, EscolhaDeCor, Lista, Secao, useBusca } from "./pecas";

const guardar = (conta: Partial<Conta>) =>
  useConta.setState((s) => (s.inicio?.conta ? { inicio: { ...s.inicio, conta: { ...s.inicio.conta, ...conta } } } : {}));

const mudar = async (dados: MudancasDaConta) => guardar(await central.mudarConta(dados));

/** No espaço pessoal, o nome da conta é também como os bots chamam a pessoa. */
const mudarNome = async (nome: string) => {
  await mudar({ nome });
  const pessoal = useConta.getState().inicio?.espacos.find((e) => e.tipo === "pessoal");
  if (pessoal) await pedirNoEspaco(pessoal.id, "/preferencias", comCorpo("PATCH", { nome })).catch(() => undefined);
};

export function AbaConta() {
  const conta = useConta((s) => s.inicio?.conta ?? null);
  if (!conta) return null;
  return (
    <div className="tb-config__secoes">
      <Perfil conta={conta} />
      <Secao titulo="Entrada">
        <Cartao dividido>
          <TrocarEmail conta={conta} />
          <TrocarSenha email={conta.email} />
        </Cartao>
      </Secao>
      <Aparelhos />
    </div>
  );
}

function Perfil({ conta }: { conta: Conta }) {
  const arquivo = useRef<HTMLInputElement>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const tentar = async (agir: () => Promise<unknown>) => {
    setErro(null);
    setEnviando(true);
    try {
      await agir();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  };
  const enviarFoto = (foto: File) =>
    tentar(async () => {
      await central.enviarFoto(await prepararFoto(foto));
      await useConta.getState().recarregar();
    });
  const tirarFoto = () =>
    tentar(async () => {
      await central.tirarFoto();
      guardar({ foto: null });
    });

  return (
    <Secao titulo="Perfil">
      <Cartao className="tb-eq-perfil">
        <AvatarPessoa pessoa={conta} tamanho={72} />
        <div className="tb-eq-perfil__campos">
          <CampoDeNome
            valor={conta.nome}
            rotulo="Seu nome"
            vazio="Escreva o seu nome."
            autoComplete="name"
            aoSalvar={mudarNome}
          />
          <div className="tb-eq-perfil__pe">
            <EscolhaDeCor valor={conta.cor} rotulo="Cor das suas iniciais" aoMudar={(cor) => void tentar(() => mudar({ cor }))} />
            <span className="tb-eq-perfil__foto">
              {conta.foto && (
                <Botao variante="fantasma" disabled={enviando} onClick={() => void tirarFoto()}>
                  Tirar
                </Botao>
              )}
              <Botao disabled={enviando} onClick={() => arquivo.current?.click()}>
                {conta.foto ? "Trocar foto" : "Pôr uma foto"}
              </Botao>
            </span>
          </div>
          <input
            ref={arquivo}
            type="file"
            hidden
            accept="image/png,image/jpeg,image/webp"
            aria-label="Escolher a foto"
            onChange={(e) => {
              const foto = e.target.files?.[0];
              // Limpa para a mesma foto poder ser escolhida de novo.
              e.target.value = "";
              if (foto) void enviarFoto(foto);
            }}
          />
          <Erro>{erro}</Erro>
        </div>
      </Cartao>
    </Secao>
  );
}

interface PropsFicha {
  titulo: string;
  descricao: ReactNode;
  acao: string;
  /** devolve true quando pode fechar */
  aoEnviar: () => Promise<boolean>;
  aoFechar: () => void;
  children: ReactNode;
}

/** Linha de ajuste que se abre num formulário, no mesmo lugar. */
function LinhaComFicha({ titulo, descricao, acao, aoEnviar, aoFechar, children }: PropsFicha) {
  const [aberta, setAberta] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [salvo, setSalvo] = useState(false);
  const botao = useRef<HTMLSpanElement>(null);

  const fechar = () => {
    setAberta(false);
    aoFechar();
    requestAnimationFrame(() => botao.current?.querySelector("button")?.focus());
  };
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    const deu = await aoEnviar();
    setEnviando(false);
    if (!deu) return;
    setSalvo(true);
    fechar();
  };

  return (
    <div>
      <LinhaDeAjuste
        titulo={titulo}
        descricao={<span aria-live="polite">{salvo && !aberta ? "Trocado." : descricao}</span>}
        controle={
          !aberta && (
            <span ref={botao}>
              <Botao
                aria-label={`Trocar ${titulo.toLowerCase()}`}
                onClick={() => {
                  setSalvo(false);
                  setAberta(true);
                }}
              >
                Trocar
              </Botao>
            </span>
          )
        }
      />
      {aberta && (
        <form
          className="tb-eq-ficha"
          noValidate
          onSubmit={(e) => void enviar(e)}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            fechar();
          }}
        >
          {children}
          <div className="tb-eq-ficha__acoes">
            <Botao variante="fantasma" onClick={fechar}>
              Cancelar
            </Botao>
            <Botao type="submit" variante="primario" aria-busy={enviando}>
              {enviando ? "Salvando…" : acao}
            </Botao>
          </div>
        </form>
      )}
    </div>
  );
}

function TrocarEmail({ conta }: { conta: Conta }) {
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erros, setErros] = useState<{ email?: string | null; senha?: string | null }>({});
  const campoEmail = useRef<HTMLInputElement>(null);
  const campoSenha = useRef<HTMLInputElement>(null);

  const enviar = async () => {
    const achados = { email: erroDoEmail(email), senha: senha ? null : "Escreva a sua senha." };
    setErros(achados);
    if (achados.email || achados.senha) {
      (achados.email ? campoEmail : campoSenha).current?.focus();
      return false;
    }
    try {
      await mudar({ email: email.trim(), senhaAtual: senha });
      return true;
    } catch (e) {
      const frase = (e as Error).message;
      const noEmail = /e-mail/i.test(frase);
      setErros(noEmail ? { email: frase } : { senha: frase });
      (noEmail ? campoEmail : campoSenha).current?.focus();
      return false;
    }
  };

  return (
    <LinhaComFicha
      titulo="E-mail"
      descricao={conta.email}
      acao="Trocar e-mail"
      aoEnviar={enviar}
      aoFechar={() => {
        setEmail("");
        setSenha("");
        setErros({});
      }}
    >
      <CampoDeEntrada
        ref={campoEmail}
        rotulo="E-mail novo"
        type="email"
        name="email"
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        autoFocus
        value={email}
        erro={erros.email}
        onChange={(e) => {
          setEmail(e.target.value);
          setErros((x) => ({ ...x, email: null }));
        }}
      />
      <CampoDeSenha
        ref={campoSenha}
        rotulo="Sua senha"
        name="senha"
        autoComplete="current-password"
        value={senha}
        erro={erros.senha}
        onChange={(e) => {
          setSenha(e.target.value);
          setErros((x) => ({ ...x, senha: null }));
        }}
      />
    </LinhaComFicha>
  );
}

function TrocarSenha({ email }: { email: string }) {
  const [atual, setAtual] = useState("");
  const [nova, setNova] = useState("");
  const [erros, setErros] = useState<{ atual?: string | null; nova?: string | null }>({});
  const campoAtual = useRef<HTMLInputElement>(null);
  const campoNova = useRef<HTMLInputElement>(null);

  const enviar = async () => {
    const achados = { atual: atual ? null : "Escreva a senha que você usa hoje.", nova: erroDaSenhaNova(nova) };
    setErros(achados);
    if (achados.atual || achados.nova) {
      (achados.atual ? campoAtual : campoNova).current?.focus();
      return false;
    }
    try {
      await central.trocarSenha(atual, nova);
      return true;
    } catch (e) {
      const frase = (e as Error).message;
      const naAtual = /atual|tentativas/i.test(frase);
      setErros(naAtual ? { atual: frase } : { nova: frase });
      (naAtual ? campoAtual : campoNova).current?.focus();
      return false;
    }
  };

  return (
    <LinhaComFicha
      titulo="Senha"
      descricao="Trocar a senha encerra os outros aparelhos."
      acao="Trocar senha"
      aoEnviar={enviar}
      aoFechar={() => {
        setAtual("");
        setNova("");
        setErros({});
      }}
    >
      {/* Diz ao gerenciador de senhas de quem é a senha nova. */}
      <input className="sr-only" type="email" name="usuario" autoComplete="username" value={email} readOnly tabIndex={-1} aria-hidden="true" />
      <CampoDeSenha
        ref={campoAtual}
        rotulo="Senha de hoje"
        name="senha-atual"
        autoComplete="current-password"
        autoFocus
        value={atual}
        erro={erros.atual}
        onChange={(e) => {
          setAtual(e.target.value);
          setErros((x) => ({ ...x, atual: null }));
        }}
      />
      <CampoDeSenha
        ref={campoNova}
        rotulo="Senha nova"
        name="senha-nova"
        autoComplete="new-password"
        value={nova}
        erro={erros.nova}
        ajuda={AJUDA_DA_SENHA}
        onChange={(e) => {
          setNova(e.target.value);
          setErros((x) => ({ ...x, nova: null }));
        }}
      />
    </LinhaComFicha>
  );
}

function Aparelhos() {
  const busca = useBusca(central.sessoes);
  const [erro, setErro] = useState<string | null>(null);
  const outras = busca.dados?.filter((s) => !s.atual).length ?? 0;

  const encerrar = async (id: string | null) => {
    setErro(null);
    try {
      await (id ? central.encerrarSessao(id) : central.encerrarOutrasSessoes());
      busca.trocar((todas) => todas.filter((s) => s.atual || (id !== null && s.id !== id)));
    } catch (e) {
      setErro((e as Error).message);
      busca.buscar();
    }
  };

  return (
    <Secao
      titulo="Aparelhos conectados"
      acao={
        outras > 1 && (
          <Botao variante="fantasma" tamanho="sm" onClick={() => void encerrar(null)}>
            Encerrar todos os outros
          </Botao>
        )
      }
    >
      <Lista busca={busca} linhas={2}>
        {(sessoes) =>
          sessoes.map((s) => {
            const Icone = s.tipo === "celular" ? Smartphone : Monitor;
            return (
              <LinhaDeAjuste
                key={s.id}
                icone={<Icone size={18} strokeWidth={1.6} />}
                titulo={s.aparelho}
                descricao={[s.atual ? "Este aparelho" : `Usado ${vistoHa(s.vistaEm)}`, s.local].filter(Boolean).join(" · ")}
                controle={
                  !s.atual && (
                    <Botao aria-label={`Encerrar ${s.aparelho}`} onClick={() => void encerrar(s.id)}>
                      Encerrar
                    </Botao>
                  )
                }
              />
            );
          })
        }
      </Lista>
      <Erro>{erro}</Erro>
    </Secao>
  );
}
