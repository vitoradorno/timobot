import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Papel } from "@comum/contas";
import { Chave } from "@/componentes/Chave";
import { Selecao } from "@/componentes/Selecao";
import { conectarWebSocket, pedirNoEspaco, comCorpo } from "@/estado/api";
import { central } from "@/estado/central";
import { useConta } from "@/estado/conta";
import { emLista } from "@/estado/util";
import { CampoDeEntrada } from "@/telas/entrada/pecas";
import { primeiroNome } from "@/telas/entrada/validar";
import { AvatarPessoa } from "@/telas/equipe/AvatarPessoa";
import { LinkParaCopiar } from "@/telas/equipe/LinkParaCopiar";
import { corDeEspacoNovo } from "@/telas/equipe/cores";
import { NOME_DO_PAPEL, podeCuidar } from "@/telas/equipe/papeis";
import type { PropsDaEtapa } from "./Comeco";
import { useComeco } from "./estado";
import { Acoes, Pergunta } from "./Pergunta";

const DIAS = 7;

/** Quem está em casa não precisa ler doze nomes. */
const quemChegou = (nomes: string[]) => (nomes.length > 3 ? `${nomes.slice(0, 2).join(", ")} e mais ${nomes.length - 2}` : emLista(nomes));

export function EtapaTime(props: PropsDaEtapa) {
  const { espaco } = props;
  const espacos = useConta((s) => s.inicio?.espacos);
  const criado = useComeco((s) => s.time);
  // Recarregou a página depois de criar: o espaço continua lá.
  const time = criado ?? (espaco?.tipo === "time" ? espaco : (espacos?.find((e) => e.tipo === "time" && podeCuidar(e.papel)) ?? null));
  return time ? <Convidar {...props} espacoId={time.id} nome={time.nome} /> : <CriarEspaco {...props} />;
}

function CriarEspaco({ avancar, avulsa }: PropsDaEtapa) {
  const criarEspaco = useConta((s) => s.criarEspaco);
  const { bots, chaveColada, criados } = useComeco();
  const [nome, setNome] = useState("");
  const [comChave, setComChave] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const vao = bots.filter((b) => b.modeloOrigem && criados[b.modeloOrigem] === b.id);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    if (!nome.trim()) {
      setErro("Dê um nome ao espaço.");
      return campo.current?.focus();
    }
    setEnviando(true);
    try {
      const id = await criarEspaco(nome.trim(), corDeEspacoNovo(nome));
      const espaco = useConta.getState().inicio?.espacos.find((x) => x.id === id) ?? null;
      // A chave vai primeiro: os bots já nascem apontados para uma IA que funciona.
      if (chaveColada && comChave) {
        await pedirNoEspaco(id, "/chaves", comCorpo("POST", chaveColada)).catch(() => undefined);
        await pedirNoEspaco(id, "/preferencias", comCorpo("PATCH", { motorPadrao: "api" })).catch(() => undefined);
      }
      for (const b of vao) {
        await pedirNoEspaco(id, `/modelos/${encodeURIComponent(b.modeloOrigem!)}/importar`, comCorpo("POST", {})).catch(() => undefined);
      }
      const convite = await central.convidar(id, { papel: "membro", dias: DIAS }).catch(() => null);
      useComeco.setState({ time: espaco, convite });
    } catch (falhou) {
      setEnviando(false);
      setErro((falhou as Error).message);
      campo.current?.focus();
    }
  };

  return (
    <>
      <Pergunta titulo="Chame o seu time.">
        O time ganha um espaço próprio, com conversas que todos veem. O que está no seu espaço pessoal continua só seu.
      </Pergunta>
      <form className="tb-com__form" onSubmit={(e) => void enviar(e)} noValidate>
        <CampoDeEntrada
          ref={campo}
          rotulo="Nome do espaço"
          name="organizacao"
          autoComplete="organization"
          maxLength={80}
          placeholder="O nome da empresa ou da equipe"
          value={nome}
          erro={erro}
          ajuda={vao.length > 0 ? `${emLista(vao.map((b) => b.nome))} ${vao.length === 1 ? "entra" : "entram"} junto.` : undefined}
          onChange={(e) => {
            setNome(e.target.value);
            setErro(null);
          }}
        />
        {chaveColada && (
          <div className="tb-com__opcao">
            <span className="tb-com__ia-textos">
              <strong>Usar a mesma chave de API</strong>
              <span>O uso do time é cobrado nela.</span>
            </span>
            <Chave ligada={comChave} aoMudar={setComChave} rotulo="Usar a mesma chave de API no espaço do time" />
          </div>
        )}
        <Acoes
          principal="Criar o espaço"
          formulario="time"
          enviando={enviando}
          rotuloEnviando="Criando o espaço"
          pular={avulsa ? undefined : { texto: "Agora não, abrir o Timobot", aoPular: () => void avancar() }}
        />
      </form>
    </>
  );
}

function Convidar({ avancar, avulsa, espacoId, nome }: PropsDaEtapa & { espacoId: string; nome: string }) {
  const { convite, pessoas } = useComeco();
  const eu = useConta((s) => s.inicio?.conta?.id);
  const [papel, setPapel] = useState<Papel>("membro");
  const [erro, setErro] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);

  // Cada pessoa que aceita aparece no palco na hora.
  useEffect(() => {
    let vale = true;
    const buscar = () => {
      central.pessoas(espacoId).then(
        (novas) => {
          if (!vale) return;
          const antes = useComeco.getState().pessoas;
          const chegou = antes.length > 0 ? novas.find((p) => p.id !== eu && !antes.some((a) => a.id === p.id)) : undefined;
          useComeco.setState({ pessoas: novas, ...(chegou ? { fala: `${primeiroNome(chegou.nome)} chegou!` } : {}) });
        },
        () => undefined,
      );
    };
    buscar();
    const fechar = conectarWebSocket((ev) => ev.tipo === "pessoas" && buscar(), undefined, espacoId);
    return () => {
      vale = false;
      fechar();
    };
  }, [espacoId, eu]);

  const gerar = async (comPapel: Papel) => {
    setErro(null);
    setGerando(true);
    try {
      useComeco.setState({ convite: await central.convidar(espacoId, { papel: comPapel, dias: DIAS }) });
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setGerando(false);
    }
  };

  /** O papel vai dentro do link: outro papel pede outro link. O anterior continua valendo, já pode ter sido enviado. */
  const mudarPapel = (novo: Papel) => {
    setPapel(novo);
    if (convite) void gerar(novo);
  };

  const outros = pessoas.filter((p) => p.id !== eu);
  return (
    <>
      <Pergunta titulo="Chame o seu time.">{nome} está pronto. Mande um link para cada pessoa.</Pergunta>

      <div className="tb-com__convite">
        <div className="tb-com__convite-topo">
          <span>Quem usar este link entra como</span>
          <Selecao
            rotulo="Papel de quem entrar"
            valor={papel}
            opcoes={(["membro", "admin"] as const).map((p) => ({ valor: p, rotulo: NOME_DO_PAPEL[p] }))}
            aoMudar={(v) => mudarPapel(v as Papel)}
            desabilitado={gerando}
          />
        </div>
        {convite?.endereco ? (
          <LinkParaCopiar endereco={convite.endereco} rotulo="Link do convite" />
        ) : (
          <button type="button" className="tb-com__gerar" disabled={gerando} onClick={() => void gerar(papel)}>
            {gerando ? "Criando o link…" : "Criar um link"}
          </button>
        )}
        <div className="tb-com__convite-pe">
          <span>Vale para uma pessoa, por {DIAS} dias.</span>
          {convite?.endereco && (
            <button type="button" className="tb-ent-link" disabled={gerando} onClick={() => void gerar(papel)}>
              Criar outro link
            </button>
          )}
        </div>
      </div>

      <div className="tb-com__chegaram" aria-live="polite">
        {outros.length > 0 && (
          <>
            <span>
              {outros.slice(0, 5).map((p) => (
                <AvatarPessoa key={p.id} pessoa={p} tamanho={26} />
              ))}
            </span>
            <span>
              {quemChegou(outros.map((p) => primeiroNome(p.nome)))} já {outros.length === 1 ? "entrou" : "entraram"}.
            </span>
          </>
        )}
      </div>
      {erro && (
        <p className="tb-com__erro" role="alert">
          {erro}
        </p>
      )}
      <Acoes principal={avulsa ? "Pronto" : "Abrir o Timobot"} aoSeguir={() => void avancar()} />
    </>
  );
}
