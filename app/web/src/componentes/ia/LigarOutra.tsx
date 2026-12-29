import { useEffect, useRef, useState } from "react";
import { Check, Plus, TriangleAlert } from "lucide-react";
import { PROVEDORES_IA, type ChaveIa, type ProvedorIa } from "@comum/ia";
import { Botao } from "@/componentes/Botao";
import { Chave } from "@/componentes/Chave";
import { CampoDeChave } from "./CampoDeChave";
import { ListaDeModelos } from "./ListaDeModelos";
import { ligarChave } from "@/estado/ia";
import { escolhaDaFonte, montarFontes, type Fonte } from "./regras";
import { useEsc } from "./useEsc";
import "./LigarOutra.css";

interface Props {
  /** a primeira da fila, quando ela está funcionando; sem ela, a nova vira a dos bots na hora */
  primeira: Fonte | null;
  /** abre já escolhendo, sem o botão: é a única coisa a fazer na tela */
  direto: boolean;
  aoLigar: (chave: ChaveIa) => Promise<void>;
  aoMudarModelo: (chave: ChaveIa, modelo: string) => Promise<ChaveIa>;
  aoPorNaReserva: (chave: ChaveIa, sim: boolean) => Promise<void>;
}

export function LigarOutra({ primeira, direto, aoLigar, aoMudarModelo, aoPorNaReserva }: Props) {
  const [aberto, setAberto] = useState(false);
  const [provedor, setProvedor] = useState<ProvedorIa | null>(null);
  const [feita, setFeita] = useState<{ chave: ChaveIa; cobria: Fonte | null } | null>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const secao = useRef<HTMLElement>(null);
  const fechou = useRef(false);

  useEffect(() => {
    if (aberto || !fechou.current) return;
    fechou.current = false;
    botao.current?.focus();
  }, [aberto]);

  const fechar = () => {
    fechou.current = true;
    setAberto(false);
    setProvedor(null);
    setFeita(null);
  };

  // Com o serviço escolhido, quem cuida do Esc é o campo da chave, que sabe se está testando.
  useEsc(secao, aberto && !provedor, fechar);

  if (feita) {
    return (
      <Resultado
        {...feita}
        aoMudarModelo={async (m) => setFeita({ ...feita, chave: await aoMudarModelo(feita.chave, m) })}
        aoPorNaReserva={(sim) => aoPorNaReserva(feita.chave, sim)}
        aoFechar={fechar}
      />
    );
  }
  if (!aberto && !direto) {
    return (
      <button ref={botao} type="button" className="tb-ligar__abrir" onClick={() => setAberto(true)}>
        <Plus size={16} aria-hidden="true" />
        Ligar outra
      </button>
    );
  }
  return (
    <section
      ref={secao}
      className="tb-ligar"
      aria-label="Ligar uma IA"
    >
      <fieldset className="tb-ligar__servicos">
        <legend>De quem é a chave?</legend>
        {PROVEDORES_IA.map((p, i) => (
          <label key={p.id}>
            <input
              type="radio"
              name="tb-provedor"
              autoFocus={!direto && i === 0}
              checked={provedor === p.id}
              onChange={() => setProvedor(p.id)}
            />
            <span>
              <strong>{p.nome}</strong>
              <span>{p.descricao}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {provedor ? (
        <CampoDeChave
          key={provedor}
          provedor={provedor}
          comEndereco={provedor === "compativel"}
          aoFechar={() => (direto ? setProvedor(null) : fechar())}
          aoGuardar={async (valor, endereco) => {
            const chave = await ligarChave({ provedor, valor, ...(endereco ? { endereco } : {}) });
            // Guardou: o que vier a falhar depois disto não pode parecer que a chave não entrou.
            setFeita({ chave, cobria: primeira });
            await aoLigar(chave).catch(() => undefined);
          }}
        />
      ) : (
        !direto && (
          <div className="tb-ligar__acoes">
            <Botao variante="fantasma" onClick={fechar}>
              Cancelar
            </Botao>
          </div>
        )
      )}
    </section>
  );
}

interface PropsResultado {
  chave: ChaveIa;
  /** a IA que já respondia quando esta entrou */
  cobria: Fonte | null;
  aoMudarModelo: (modelo: string) => Promise<void>;
  aoPorNaReserva: (sim: boolean) => Promise<void>;
  aoFechar: () => void;
}

const quantosModelos = (n: number) => (n === 0 ? "" : n === 1 ? " 1 modelo para usar." : ` ${n} modelos para usar.`);

function Resultado({ chave, cobria, aoMudarModelo, aoPorNaReserva, aoFechar }: PropsResultado) {
  const [reserva, setReserva] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => titulo.current?.focus(), []);
  const caixa = useRef<HTMLElement>(null);
  useEsc(caixa, true, aoFechar);
  const [fonte] = montarFontes([], [chave]);
  const ok = chave.estado === "ok";
  const tentar = (f: () => Promise<void>) => {
    setErro(null);
    f().catch((e: unknown) => setErro(e instanceof Error ? e.message : "Não deu certo. Tente de novo."));
  };

  return (
    <section ref={caixa} className="tb-ligar" aria-label="Resultado do teste">
      <div className="tb-ligar__feito">
        {ok ? <Check size={18} aria-hidden="true" /> : <TriangleAlert size={18} aria-hidden="true" />}
        <div>
          <h3 ref={titulo} tabIndex={-1}>
            {ok ? `${fonte.nome} funcionou.` : chave.estado === "sem_credito" ? "A chave está certa, mas sem crédito." : "Guardei a chave, mas não deu para testar."}
          </h3>
          <p>
            {ok
              ? `${cobria ? "" : "Os bots já estão usando."}${quantosModelos(chave.modelos.length)}`.trim() || "Pronta para usar."
              : (chave.aviso ?? "Teste de novo daqui a pouco, no cartão dela.")}
          </p>
        </div>
      </div>
      {ok && fonte.modelos.length > 1 && (
        <div className="tb-ligar__modelos">
          <p>Qual modelo os bots usam? O primeiro é o recomendado, e dá para mudar depois.</p>
          <div>
            <ListaDeModelos
              rotulo="Modelo de sempre"
              semTitulos
              fontes={[fonte]}
              marcada={escolhaDaFonte(fonte)}
              aoEscolher={(e) => e?.modelo && tentar(() => aoMudarModelo(e.modelo!.slice(chave.id.length + 1)))}
            />
          </div>
        </div>
      )}
      {ok && cobria && (
        <label className="tb-ligar__reserva">
          <span>
            <strong>Usar quando {cobria.comArtigo} acabar</strong>
            <span>O que ela responder é cobrado na chave.</span>
          </span>
          <Chave
            ligada={reserva}
            rotulo={`Usar quando ${cobria.comArtigo} acabar`}
            aoMudar={(sim) => {
              setReserva(sim);
              tentar(() =>
                aoPorNaReserva(sim).catch((e: unknown) => {
                  setReserva(!sim);
                  throw e;
                }),
              );
            }}
          />
        </label>
      )}
      {erro && (
        <p className="tb-ligar__erro" role="alert">
          {erro}
        </p>
      )}
      <div className="tb-ligar__acoes">
        <Botao variante="primario" onClick={aoFechar}>
          Pronto
        </Botao>
      </div>
    </section>
  );
}
