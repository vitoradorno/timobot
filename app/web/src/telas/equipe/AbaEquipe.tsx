import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronDown, Link2, Mail, UserMinus, X } from "lucide-react";
import type { Convite, Espaco, Membro, Papel } from "@comum/contas";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Cartao } from "@/componentes/Cartao";
import { DialogoConfirmar } from "@/componentes/Dialogo";
import { LinhaDeAjuste } from "@/componentes/LinhaDeAjuste";
import { Menu, type ItemMenu } from "@/componentes/Menu";
import { Selecao } from "@/componentes/Selecao";
import { aoEvento } from "@/estado/api";
import { central } from "@/estado/central";
import { useConta, useEspacoAberto } from "@/estado/conta";
import { CampoDeEntrada } from "@/telas/entrada/pecas";
import { erroDoEmail, primeiroNome } from "@/telas/entrada/validar";
import { AvatarPessoa } from "./AvatarPessoa";
import { CriarEspaco } from "./CriarEspaco";
import { LinkParaCopiar } from "./LinkParaCopiar";
import { NOME_DO_PAPEL, O_QUE_PODE, papeisQuePodeDar, podeCuidar, podeMexerEm, venceEm, vistoHa } from "./papeis";
import { Erro, Lista, Secao, useBusca } from "./pecas";

const DIAS = 7;

export function AbaEquipe() {
  const espaco = useEspacoAberto();
  if (!espaco) return null;
  return espaco.tipo === "pessoal" ? <SoUmaPessoa /> : <Equipe key={espaco.id} espaco={espaco} />;
}

function SoUmaPessoa() {
  const [criando, setCriando] = useState(false);
  return (
    <Cartao className="tb-eq-vazia">
      <strong>Este espaço é só seu</strong>
      <p>Para trabalhar com mais gente, crie um espaço do time. O que está aqui continua só seu.</p>
      <Botao variante="primario" tamanho="lg" onClick={() => setCriando(true)}>
        Criar espaço do time
      </Botao>
      {criando && <CriarEspaco aoFechar={() => setCriando(false)} />}
    </Cartao>
  );
}

function Equipe({ espaco }: { espaco: Espaco }) {
  const eu = useConta((s) => s.inicio?.conta?.id);
  const cuida = podeCuidar(espaco.papel);
  const pessoas = useBusca(() => central.pessoas(espaco.id));
  const convites = useBusca(() => (cuida ? central.convites(espaco.id) : Promise.resolve([])), espaco.papel);
  const [novo, setNovo] = useState<Convite | null>(null);
  const [convidando, setConvidando] = useState(false);
  const [tirando, setTirando] = useState<Membro | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const buscarPessoas = pessoas.buscar;
  const buscarConvites = convites.buscar;
  useEffect(
    () =>
      aoEvento((ev) => {
        if (ev.tipo !== "pessoas") return;
        buscarPessoas();
        buscarConvites();
      }),
    [buscarPessoas, buscarConvites],
  );

  const tentar = async (agir: () => Promise<unknown>) => {
    setErro(null);
    try {
      await agir();
    } catch (e) {
      setErro((e as Error).message);
    }
  };

  const convidar = (dados: { papel: Papel; email?: string }) =>
    tentar(async () => {
      setConvidando(true);
      try {
        const convite = await central.convidar(espaco.id, { ...dados, dias: DIAS });
        setNovo(convite);
        convites.buscar();
      } finally {
        setConvidando(false);
      }
    });

  const mudarPapel = (pessoa: Membro, papel: Papel) =>
    tentar(async () => {
      await central.mudarPapel(espaco.id, pessoa.id, papel);
      pessoas.trocar((todas) => todas.map((p) => (p.id === pessoa.id ? { ...p, papel } : p)));
    });

  const tirar = (pessoa: Membro) =>
    tentar(async () => {
      await central.tirarPessoa(espaco.id, pessoa.id);
      pessoas.trocar((todas) => todas.filter((p) => p.id !== pessoa.id));
      convites.buscar();
    });

  const cancelar = (convite: Convite) =>
    tentar(async () => {
      await central.cancelarConvite(espaco.id, convite.id);
      if (novo?.id === convite.id) setNovo(null);
      convites.trocar((todos) => todos.filter((c) => c.id !== convite.id));
    });

  const quantas = pessoas.dados?.length ?? espaco.pessoas;
  const abertos = convites.dados?.filter((c) => c.estado === "aberto") ?? [];
  return (
    <div className="tb-config__secoes">
      <Secao
        titulo={quantas === 1 ? "1 pessoa" : `${quantas} pessoas`}
        acao={
          cuida && (
            <Botao variante="primario" aria-busy={convidando} disabled={convidando} onClick={() => void convidar({ papel: "membro" })}>
              Convidar
            </Botao>
          )
        }
      >
        {novo?.endereco && (
          <ConviteNovo
            key={novo.id}
            convite={novo}
            papeis={papeisQuePodeDar(espaco.papel)}
            ocupado={convidando}
            aoTrocar={(dados) => void convidar(dados)}
            aoFechar={() => setNovo(null)}
          />
        )}
        <Erro>{erro}</Erro>
        <Lista busca={pessoas}>
          {(todas) =>
            todas.map((p) => (
              <LinhaDePessoa
                key={p.id}
                pessoa={p}
                souEu={p.id === eu}
                meuPapel={espaco.papel}
                unicoDono={p.papel === "dono" && todas.filter((x) => x.papel === "dono").length === 1}
                aoMudarPapel={(papel) => void mudarPapel(p, papel)}
                aoTirar={() => setTirando(p)}
              />
            ))
          }
        </Lista>
      </Secao>

      {cuida && abertos.length > 0 && (
        <Secao titulo="Convites abertos">
          <Cartao dividido>
            {abertos.map((c) => (
              <LinhaDeAjuste
                key={c.id}
                icone={c.email ? <Mail size={18} strokeWidth={1.6} /> : <Link2 size={18} strokeWidth={1.6} />}
                titulo={c.email ?? `Link para ${NOME_DO_PAPEL[c.papel].toLowerCase()}`}
                descricao={[
                  c.email && NOME_DO_PAPEL[c.papel],
                  `De ${c.criadoPor.id === eu ? "você" : primeiroNome(c.criadoPor.nome)}`,
                  venceEm(c.expiraEm),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                controle={
                  <Botao
                    aria-label={`Cancelar o convite ${c.email ? `de ${c.email}` : `para ${NOME_DO_PAPEL[c.papel].toLowerCase()}`}`}
                    onClick={() => void cancelar(c)}
                  >
                    Cancelar
                  </Botao>
                }
              />
            ))}
          </Cartao>
        </Secao>
      )}

      {tirando && (
        <DialogoConfirmar
          titulo={`Tirar ${tirando.nome}?`}
          texto={`${primeiroNome(tirando.nome)} deixa de ver as conversas e os bots deste espaço. O que já escreveu continua aqui.`}
          acao="Tirar"
          perigo
          aoConfirmar={() => void tirar(tirando)}
          aoFechar={() => setTirando(null)}
        />
      )}
    </div>
  );
}

interface PropsPessoa {
  pessoa: Membro;
  souEu: boolean;
  meuPapel: Papel;
  unicoDono: boolean;
  aoMudarPapel: (papel: Papel) => void;
  aoTirar: () => void;
}

function LinhaDePessoa({ pessoa, souEu, meuPapel, unicoDono, aoMudarPapel, aoTirar }: PropsPessoa) {
  const papeis = papeisQuePodeDar(meuPapel);
  const mexe = podeMexerEm(meuPapel, pessoa.papel) && !unicoDono;
  const itens: ItemMenu[] = [
    ...papeis.map((p) => ({ rotulo: NOME_DO_PAPEL[p], marcado: p === pessoa.papel, aoClicar: () => p !== pessoa.papel && aoMudarPapel(p) })),
    ...(souEu ? [] : [{ tipo: "divisor" as const }, { rotulo: "Tirar do espaço", icone: <UserMinus size={14} />, perigo: true, aoClicar: aoTirar }]),
  ];
  return (
    <div className="tb-eq-linha">
      <AvatarPessoa pessoa={pessoa} />
      <span className="tb-eq-linha__textos">
        <span className="tb-eq-linha__nome">
          <span title={pessoa.nome}>{pessoa.nome}</span>
          {souEu && <small>você</small>}
        </span>
        <span className="tb-eq-linha__sub">
          <span title={pessoa.email}>{pessoa.email}</span>
          <span className="tb-eq-linha__visto">{souEu ? "agora" : vistoHa(pessoa.vistaEm)}</span>
        </span>
      </span>
      {mexe ? (
        <Menu
          alinhar="end"
          largura={190}
          itens={itens}
          gatilho={
            <button type="button" className="tb-eq-papel" aria-label={`Papel de ${pessoa.nome}: ${NOME_DO_PAPEL[pessoa.papel]}`}>
              {NOME_DO_PAPEL[pessoa.papel]}
              <ChevronDown size={14} />
            </button>
          }
        />
      ) : (
        <span className="tb-eq-papel tb-eq-papel--fixo">{NOME_DO_PAPEL[pessoa.papel]}</span>
      )}
    </div>
  );
}

interface PropsConvite {
  convite: Convite;
  papeis: Papel[];
  ocupado: boolean;
  aoTrocar: (dados: { papel: Papel; email?: string }) => void;
  aoFechar: () => void;
}

/** O link acabou de nascer e já está copiado. Mudar o papel ou o e-mail pede outro link: eles vão dentro dele. */
function ConviteNovo({ convite, papeis, ocupado, aoTrocar, aoFechar }: PropsConvite) {
  const [comEmail, setComEmail] = useState(false);
  const [email, setEmail] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const campo = useRef<HTMLInputElement>(null);

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    const achado = erroDoEmail(email);
    setErro(achado);
    if (achado) return campo.current?.focus();
    aoTrocar({ papel: convite.papel, email: email.trim() });
  };

  return (
    <Cartao className="tb-eq-convite">
      <div className="tb-eq-convite__topo">
        <span className="tb-eq-convite__frase">
          <strong>{convite.email ? `Link para ${convite.email}` : "Mande este link para uma pessoa"}</strong>
          <span>Vale uma vez, por {DIAS} dias. O Timobot não manda e-mail.</span>
        </span>
        <BotaoIcone rotulo="Fechar o convite" tamanho={30} onClick={aoFechar}>
          <X size={16} />
        </BotaoIcone>
      </div>
      <LinkParaCopiar endereco={convite.endereco!} rotulo="Link do convite" copiarAoAbrir />
      <div className="tb-eq-convite__pe">
        <span className="tb-eq-convite__papel">
          <span>Entra como</span>
          <Selecao
            rotulo="Papel de quem entrar"
            valor={convite.papel}
            desabilitado={ocupado}
            opcoes={papeis.map((p) => ({ valor: p, rotulo: NOME_DO_PAPEL[p], descricao: O_QUE_PODE[p] }))}
            aoMudar={(p) => aoTrocar({ papel: p as Papel, ...(convite.email ? { email: convite.email } : {}) })}
          />
        </span>
        {!convite.email && !comEmail && (
          <button type="button" className="tb-ent-link" onClick={() => setComEmail(true)}>
            Limitar a um e-mail
          </button>
        )}
      </div>
      {comEmail && !convite.email && (
        <form className="tb-eq-convite__email" noValidate onSubmit={enviar}>
          <CampoDeEntrada
            ref={campo}
            rotulo="Só esta pessoa pode usar"
            type="email"
            name="email-do-convite"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            placeholder="nome@empresa.com.br"
            value={email}
            erro={erro}
            onChange={(e) => {
              setEmail(e.target.value);
              setErro(null);
            }}
          />
          <Botao type="submit" tamanho="lg" disabled={ocupado}>
            Criar link
          </Botao>
        </form>
      )}
    </Cartao>
  );
}
