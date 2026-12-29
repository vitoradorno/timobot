import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Lock,
  MinusCircle,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import type { AlcancePermissao, Aprovacao, OpiniaoDaSegundaIa } from "@comum/tipos";
import { Botao } from "@/componentes/Botao";
import { FotoDaPagina } from "@/componentes/FotoDaPagina";
import { Menu } from "@/componentes/Menu";
import { api } from "@/estado/api";
import { useEspacoAberto } from "@/estado/conta";
import { useLoja } from "@/estado/loja";
import { camposDaAcao } from "./camposDaAcao";
import "./CartaoAprovacao.css";

interface Props {
  mensagemId: string;
  aprovacao: Aprovacao;
  aoDecidir: (permitir: boolean, alcance?: AlcancePermissao) => void;
  aoAbrirNavegador: () => void;
}

/** Mensagem de antes de existirem os alcances: valia só o "sempre". */
const SO_SEMPRE: NonNullable<Aprovacao["alcances"]> = [{ id: "sempre", rotulo: "Sempre permitir" }];

/** Ninguém clicou: a pessoa preferiu escrever, o prazo acabou, a tarefa parou ou o app fechou. */
export function semClique({ porEscrito }: Pick<Aprovacao, "porEscrito">): { situacao: string; explicacao: string } {
  return porEscrito
    ? { situacao: "Você escreveu", explicacao: "Isto não foi feito: o bot parou para ler a sua mensagem." }
    : {
        situacao: "Sem resposta",
        explicacao: "Este pedido venceu e não vale mais. Se ainda quiser, peça ao bot para tentar de novo.",
      };
}

function situacao(aprovacao: Aprovacao): string {
  const { decisao, alcance } = aprovacao;
  if (decisao === "negada") return "Negada";
  if (decisao === "expirada") return semClique(aprovacao).situacao;
  if (alcance === "tarefa") return "Permitida nesta tarefa";
  return alcance === "sempre" ? "Sempre permitida" : "Permitida";
}

export function SeloDaDecisao({ decisao }: Pick<Aprovacao, "decisao">) {
  if (decisao === "permitida") return <CheckCircle2 size={16} color="var(--verde)" />;
  if (decisao === "negada") return <XCircle size={16} color="var(--vermelho)" />;
  if (decisao === "expirada") return <MinusCircle size={16} color="var(--texto-secundario)" />;
  return <ShieldAlert size={16} color="var(--ambar)" />;
}

function fraseDaOpiniao(opiniao: OpiniaoDaSegundaIa): string {
  const motivo = opiniao.motivo.trim();
  if (opiniao.veredito === "segura") {
    return /^segunda ia:/i.test(motivo) ? motivo : `Segunda IA: parece seguro. ${motivo}`;
  }
  return /^aten[cç][aã]o:/i.test(motivo) ? motivo : `Atenção: ${motivo}`;
}

function FaixaSegundaIa({ aprovacao, pendente }: { aprovacao: Aprovacao; pendente: boolean }) {
  const { segundaIa, segundaIaEstado } = aprovacao;
  if (segundaIa) {
    const Icone =
      segundaIa.veredito === "segura"
        ? ShieldCheck
        : segundaIa.veredito === "perigosa"
          ? ShieldAlert
          : AlertTriangle;
    return (
      <div className={`tb-aprovacao__opiniao tb-aprovacao__opiniao--${segundaIa.veredito}`} role="status">
        <Icone size={15} className="tb-aprovacao__opiniao-icone" />
        <div className="tb-aprovacao__opiniao-corpo">
          <span className="tb-aprovacao__opiniao-texto">{fraseDaOpiniao(segundaIa)}</span>
          {segundaIa.ia && <span className="tb-aprovacao__opiniao-ia">{segundaIa.ia}</span>}
        </div>
      </div>
    );
  }
  // Duas linhas desde já, o tamanho da opinião mais comum: quando ela chega, os botões não saem do lugar.
  if (pendente && segundaIaEstado) {
    const esperando = segundaIaEstado === "esperando";
    return (
      <div className={`tb-aprovacao__opiniao tb-aprovacao__opiniao--${segundaIaEstado}`} role="status">
        <Sparkles size={15} className="tb-aprovacao__opiniao-icone" />
        <div className="tb-aprovacao__opiniao-corpo">
          <span className="tb-aprovacao__opiniao-texto">
            {esperando ? "Segunda IA conferindo..." : "A segunda IA não respondeu a tempo."}
          </span>
          <span className="tb-aprovacao__opiniao-ia">
            {esperando ? "Você pode responder sem esperar." : "Confira antes de permitir."}
          </span>
        </div>
      </div>
    );
  }
  return null;
}

function CartaoLiberadoSegundaIa({
  mensagemId,
  aprovacao,
  administra,
}: {
  mensagemId: string;
  aprovacao: Aprovacao;
  administra: boolean;
}) {
  const [mostrarDados, setMostrarDados] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [marcadoLocal, setMarcadoLocal] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const modoExemplo = useLoja((s) => s.modoExemplo);
  const opiniao = aprovacao.segundaIa!;
  const jaVaiPerguntar = Boolean(opiniao.perguntarProximaVez) || marcadoLocal;

  const pedirPergunta = async () => {
    setErro(null);
    if (modoExemplo) {
      setMarcadoLocal(true);
      return;
    }
    setSalvando(true);
    try {
      const { mensagem } = await api.perguntarDeNovo(mensagemId);
      useLoja.getState().aplicarEvento({ tipo: "mensagem", mensagem });
      void useLoja.getState().carregarPermissoes();
      setMarcadoLocal(true);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui salvar a regra. Tente de novo.");
    } finally {
      setSalvando(false);
    }
  };

  const tituloCurto = aprovacao.titulo.charAt(0).toLowerCase() + aprovacao.titulo.slice(1);

  return (
    <div className="tb-aprovacao tb-aprovacao--segunda-ia">
      <div className="tb-aprovacao__liberada-topo">
        <ShieldCheck size={16} className="tb-aprovacao__liberada-icone" />
        <div className="tb-aprovacao__liberada-texto">
          <span className="tb-aprovacao__liberada-titulo">Passou pela segunda IA: {tituloCurto}</span>
          <span className="tb-aprovacao__liberada-motivo">
            {opiniao.motivo}
            {opiniao.ia && <span className="tb-aprovacao__opiniao-ia"> {opiniao.ia}</span>}
          </span>
        </div>
        {administra &&
          (jaVaiPerguntar ? (
            <span className="tb-aprovacao__estado tb-aprovacao__estado--expirada">Vai perguntar da próxima vez</span>
          ) : (
            <Botao variante="contorno" tamanho="sm" disabled={salvando} onClick={() => void pedirPergunta()}>
              {salvando ? "Salvando..." : "Perguntar da próxima vez"}
            </Botao>
          ))}
      </div>

      {erro && <p className="tb-aprovacao__erro">{erro}</p>}

      {aprovacao.entrada !== null && aprovacao.entrada !== undefined && (
        <div className="tb-aprovacao__dados">
          <button type="button" className="tb-aprovacao__toggle" onClick={() => setMostrarDados((v) => !v)}>
            {mostrarDados ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <span>Ver detalhes técnicos</span>
          </button>
          {mostrarDados && (
            <pre className="tb-aprovacao__pre">
              {aprovacao.ferramenta}
              {"\n"}
              {JSON.stringify(aprovacao.entrada, null, 2)}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

export function CartaoAprovacao({ mensagemId, aprovacao, aoDecidir, aoAbrirNavegador }: Props) {
  const [mostrarDados, setMostrarDados] = useState(false);
  // Quem é só membro permite uma vez. Tarefa inteira, "sempre" e segredo do cofre ficam com quem administra.
  const administra = useEspacoAberto()?.papel !== "membro";

  if (aprovacao.decisao === "permitida" && aprovacao.segundaIa?.liberou) {
    return <CartaoLiberadoSegundaIa mensagemId={mensagemId} aprovacao={aprovacao} administra={administra} />;
  }

  const pendente = aprovacao.decisao === "pendente";
  const perigosa = pendente && aprovacao.segundaIa?.veredito === "perigosa";
  // Só os aplicativos precisam da lista: nas outras ações o texto acima já diz tudo (o arquivo, o endereço).
  const { campos, restantes } = aprovacao.ferramenta.startsWith("mcp__")
    ? camposDaAcao(aprovacao.entrada)
    : { campos: [], restantes: 0 };
  const alcances = administra ? (aprovacao.alcances ?? SO_SEMPRE) : [];
  const soQuemAdministra = !administra && aprovacao.ferramenta.startsWith("cofre_terminal:");
  const { site, comando, texto } = (aprovacao.entrada ?? {}) as Record<string, unknown>;
  // O que vai rodar ou ser digitado aparece por inteiro: é isto que a pessoa está permitindo.
  const aConferir = comando ?? (aprovacao.ferramenta.startsWith("mesa:") ? texto : undefined);

  return (
    <div className={["tb-aprovacao", !pendente ? "tb-aprovacao--resolvida" : ""].filter(Boolean).join(" ")}>
      <div className="tb-aprovacao__topo">
        <span className="tb-aprovacao__badge">
          <SeloDaDecisao decisao={aprovacao.decisao} />
        </span>
        <div className="tb-aprovacao__titulo">{aprovacao.titulo}</div>
        {!pendente && (
          <span className={`tb-aprovacao__estado tb-aprovacao__estado--${aprovacao.decisao}`}>{situacao(aprovacao)}</span>
        )}
      </div>

      {!pendente && aprovacao.decididoPor && (
        <p className="tb-aprovacao__quem-respondeu">Respondido por {aprovacao.decididoPor}.</p>
      )}

      <p className="tb-aprovacao__detalhe">{aprovacao.detalhe}</p>
      {aprovacao.decisao === "expirada" && <p className="tb-aprovacao__detalhe">{semClique(aprovacao).explicacao}</p>}

      <FaixaSegundaIa aprovacao={aprovacao} pendente={pendente} />

      {pendente && aprovacao.motivo && (
        <p className="tb-aprovacao__motivo">
          <Lock size={14} />
          <span>{aprovacao.motivo}</span>
        </p>
      )}

      {typeof aConferir === "string" && aConferir && <pre className="tb-aprovacao__conferir">{aConferir}</pre>}

      {pendente && aprovacao.foto && (
        <FotoDaPagina
          mensagemId={mensagemId}
          alvo={aprovacao.foto.alvo}
          site={typeof site === "string" ? site : "a página"}
          aoAbrir={aoAbrirNavegador}
        />
      )}

      {campos.length > 0 && (
        <dl className="tb-aprovacao__campos">
          {campos.map((c, i) => (
            <div key={`${c.rotulo}-${i}`}>
              <dt>{c.rotulo}</dt>
              <dd>{c.valor}</dd>
            </div>
          ))}
        </dl>
      )}

      {aprovacao.entrada !== null && aprovacao.entrada !== undefined && (
        <div className="tb-aprovacao__dados">
          <button type="button" className="tb-aprovacao__toggle" onClick={() => setMostrarDados((v) => !v)}>
            {mostrarDados ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <span>{restantes > 0 ? `Ver tudo (mais ${restantes} ${restantes === 1 ? "dado" : "dados"})` : "Ver detalhes técnicos"}</span>
          </button>
          {mostrarDados && (
            <pre className="tb-aprovacao__pre">
              {aprovacao.ferramenta}
              {"\n"}
              {JSON.stringify(aprovacao.entrada, null, 2)}
            </pre>
          )}
        </div>
      )}

      {pendente && (
        <div className="tb-aprovacao__acoes">
          {soQuemAdministra ? (
            <p className="tb-aprovacao__quem">Só quem administra o espaço libera um segredo do cofre.</p>
          ) : (
            <Botao variante={perigosa ? "contorno" : "primario"} onClick={() => aoDecidir(true)}>
              Permitir
            </Botao>
          )}
          {!soQuemAdministra && alcances.length === 1 && (
            <Botao onClick={() => aoDecidir(true, alcances[0].id)}>{alcances[0].rotulo}</Botao>
          )}
          {!soQuemAdministra && alcances.length > 1 && (
            <Menu
              gatilho={
                <Botao aria-label="Permitir por mais tempo" iconeFim={<ChevronDown size={14} />}>
                  Por mais tempo
                </Botao>
              }
              itens={alcances.map((a) => ({ rotulo: a.rotulo, aoClicar: () => aoDecidir(true, a.id) }))}
            />
          )}
          {/* A ordem não muda quando a opinião chega: só a cor. Trocar de lugar sob o dedo faria alguém permitir sem querer. */}
          <Botao
            variante={perigosa ? undefined : "contorno"}
            className={perigosa ? "tb-aprovacao__negar-forte" : undefined}
            onClick={() => aoDecidir(false)}
          >
            Negar
          </Botao>
        </div>
      )}
    </div>
  );
}
