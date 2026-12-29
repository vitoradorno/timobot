import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { hexDaCor } from "@/avatar/formas";
import { Botao } from "@/componentes/Botao";
import { Campo } from "@/componentes/Campo";
import { Cartao } from "@/componentes/Cartao";
import { CORES_DE_GENTE } from "./cores";
import { useEscDeDentro } from "./useEscDeDentro";
import "../ajustes/comum.css";
import "./equipe.css";

export interface Busca<T> {
  dados: T | null;
  erro: string | null;
  buscar: () => void;
  trocar: (muda: (atual: T) => T) => void;
}

/** Busca ao abrir a aba. Buscar de novo mantém na tela o que já estava. */
export function useBusca<T>(pedir: () => Promise<T>, chave = ""): Busca<T> {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const atual = useRef(pedir);
  atual.current = pedir;
  const vez = useRef(0);

  const buscar = useCallback(() => {
    const minha = ++vez.current;
    setErro(null);
    atual.current().then(
      (d) => minha === vez.current && setDados(d),
      (e: Error) => minha === vez.current && setErro(e.message),
    );
  }, []);

  useEffect(() => {
    setDados(null);
    buscar();
    return () => {
      vez.current++;
    };
  }, [buscar, chave]);

  const trocar = useCallback((muda: (atual: T) => T) => setDados((d) => (d === null ? d : muda(d))), []);
  return { dados, erro, buscar, trocar };
}

/** Corpo de uma lista que vem do servidor: esqueleto do mesmo tamanho, erro com saída, ou o conteúdo. */
export function Lista<T>({ busca, linhas = 3, children }: { busca: Busca<T>; linhas?: number; children: (dados: T) => ReactNode }) {
  if (busca.dados !== null) return <Cartao dividido>{children(busca.dados)}</Cartao>;
  if (busca.erro) {
    return (
      <Cartao className="tb-eq-falha" role="alert">
        <span>{busca.erro}</span>
        <Botao onClick={busca.buscar}>Tentar de novo</Botao>
      </Cartao>
    );
  }
  return (
    <Cartao dividido aria-busy="true" aria-label="Carregando">
      {Array.from({ length: linhas }, (_, i) => (
        <div key={i} className="tb-eq-linha" aria-hidden="true">
          <i className="tb-eq-osso tb-eq-osso--bola" />
          <span className="tb-eq-linha__textos">
            <i className="tb-eq-osso" style={{ width: `${46 - i * 7}%` }} />
            <i className="tb-eq-osso" style={{ width: `${68 - i * 9}%` }} />
          </span>
        </div>
      ))}
    </Cartao>
  );
}

export function Secao({ titulo, acao, children }: { titulo: string; acao?: ReactNode; children: ReactNode }) {
  return (
    <section className="tb-config__grupo" aria-label={titulo}>
      <div className="tb-config__rotulo-linha">
        <h3 className="tb-config__rotulo tb-eq-titulo">{titulo}</h3>
        {acao}
      </div>
      {children}
    </section>
  );
}

export function Erro({ children }: { children: ReactNode }) {
  return children ? (
    <p className="tb-eq-erro" role="alert">
      {children}
    </p>
  ) : null;
}

interface PropsNome {
  valor: string;
  rotulo: string;
  vazio: string;
  aoSalvar: (nome: string) => Promise<unknown>;
  autoComplete?: string;
}

/** Nome que se salva sozinho ao sair do campo ou com Enter. Esc desiste. */
export function CampoDeNome({ valor, rotulo, vazio, aoSalvar, autoComplete = "off" }: PropsNome) {
  const [texto, setTexto] = useState(valor);
  const [nota, setNota] = useState<{ tipo: "salvo" | "erro"; texto: string } | null>(null);
  const desistiu = useRef(false);
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => setTexto(valor), [valor]);
  // Texto mexido: Esc só desfaz. Sem mudança, a janela fecha como sempre.
  useEscDeDentro(caixa, () => {
    if (texto === valor) return false;
    desistiu.current = true;
    caixa.current?.querySelector("input")?.blur();
  });

  const salvar = async () => {
    if (desistiu.current) {
      desistiu.current = false;
      return setTexto(valor);
    }
    const limpo = texto.replace(/\s+/g, " ").trim();
    if (!limpo) return setNota({ tipo: "erro", texto: vazio });
    if (limpo === valor) return setTexto(valor);
    try {
      await aoSalvar(limpo);
      setNota({ tipo: "salvo", texto: "Salvo" });
    } catch (e) {
      setNota({ tipo: "erro", texto: (e as Error).message });
    }
  };

  return (
    <div className="tb-eq-nome" ref={caixa}>
      <Campo
        aria-label={rotulo}
        aria-invalid={nota?.tipo === "erro"}
        maxLength={80}
        autoComplete={autoComplete}
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          setNota(null);
        }}
        onBlur={() => void salvar()}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
      <span className={`tb-eq-nome__nota ${nota?.tipo === "erro" ? "tb-eq-nome__nota--erro" : ""}`} aria-live="polite">
        {nota?.texto}
      </span>
    </div>
  );
}

export function EscolhaDeCor({ valor, rotulo, aoMudar }: { valor: string; rotulo: string; aoMudar: (cor: string) => void }) {
  return (
    <div className="tb-eq-cores" role="group" aria-label={rotulo}>
      {CORES_DE_GENTE.map((c) => (
        <button
          key={c.id}
          type="button"
          aria-label={c.nome}
          aria-pressed={c.id === valor}
          style={{ background: hexDaCor(c.id) }}
          onClick={() => c.id !== valor && aoMudar(c.id)}
        >
          {c.id === valor && <Check size={13} strokeWidth={3} />}
        </button>
      ))}
    </div>
  );
}
