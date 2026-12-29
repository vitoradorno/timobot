import { useId, useState } from "react";
import { Check, ChevronDown, Square, X } from "lucide-react";
import type { CartaoTerminal as Dados } from "@comum/computador";
import type { Bot } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { duracao } from "@/telas/computador/nomes";
import { noPassado } from "@/telas/computador/passado";
import "./CartaoTerminal.css";

type Comando = Dados["comandos"][number];
type Sinal = "rodando" | "ok" | "erro" | "parado";

function sinalDo(comando: Comando, i: number, { comandos, estado }: Dados): Sinal {
  if (comando.codigo === 0) return "ok";
  if (comando.codigo !== null) return "erro";
  if (estado === "rodando") return i === comandos.length - 1 ? "rodando" : "ok";
  return estado === "erro" ? "erro" : estado === "parado" ? "parado" : "ok";
}

/** O que o bot fez no terminal, em frases. O comando fica a um toque, para quem quer ver. */
export function CartaoTerminal({ cartao, bot }: { cartao: Dados; bot: Bot | null }) {
  const [aberto, setAberto] = useState(false);
  const lista = useId();
  const { comandos, estado } = cartao;
  const rodando = estado === "rodando";
  const ultimo = comandos.at(-1);
  if (!ultimo) return null;

  const total = comandos.reduce((soma, c) => soma + (c.duracaoMs ?? 0), 0);
  const titulo = ultimo.titulo || "Usando o terminal";
  const frase = estado === "concluido" ? noPassado(titulo) : estado === "erro" ? `Não deu certo: ${titulo[0].toLowerCase()}${titulo.slice(1)}` : titulo;
  const detalhe = rodando
    ? comandos.length > 1
      ? `Passo ${comandos.length}`
      : ""
    : [comandos.length > 1 ? `${comandos.length} passos` : "", estado === "parado" ? "parado" : total ? duracao(total) : ""].filter(Boolean).join(", ");
  const mostrar = (rodando && comandos.length > 1) || aberto;

  return (
    <div className={`tb-cartao-terminal tb-cartao-terminal--${estado}`}>
      <button
        type="button"
        className="tb-cartao-terminal__topo"
        aria-expanded={mostrar}
        aria-controls={lista}
        disabled={rodando}
        onClick={() => setAberto((v) => !v)}
      >
        <span className="tb-cartao-terminal__selo">
          {rodando && bot ? (
            <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={26} humor="trabalhando" reage={false} />
          ) : (
            <Marca sinal={estado === "concluido" ? "ok" : estado} />
          )}
        </span>
        <span className={rodando ? "tb-cartao-terminal__frase texto-brilho" : "tb-cartao-terminal__frase"} role={rodando ? "status" : undefined} title={frase}>
          {frase}
        </span>
        {detalhe && <span className="tb-cartao-terminal__tempo">{detalhe}</span>}
        {!rodando && <ChevronDown size={15} className="tb-cartao-terminal__seta" aria-hidden="true" />}
      </button>
      <div className={mostrar ? "tb-cartao-terminal__dobra tb-cartao-terminal__dobra--aberta" : "tb-cartao-terminal__dobra"} inert={!mostrar}>
        <ol id={lista} aria-label="Passos no terminal">
          {comandos.map((c, i) => (
            <Passo key={i} comando={c} sinal={sinalDo(c, i, cartao)} />
          ))}
        </ol>
      </div>
    </div>
  );
}

function Marca({ sinal }: { sinal: Sinal }) {
  if (sinal === "rodando") return <span className="tb-cartao-terminal__girando" aria-label="Fazendo agora" role="img" />;
  if (sinal === "erro") return <X size={15} color="var(--vermelho)" aria-label="Deu erro" />;
  if (sinal === "parado") return <Square size={12} fill="currentColor" aria-label="Parado" />;
  return <Check size={15} color="var(--verde)" aria-label="Feito" />;
}

function Passo({ comando, sinal }: { comando: Comando; sinal: Sinal }) {
  const [aberto, setAberto] = useState(false);
  const detalhes = useId();
  return (
    <li>
      <button type="button" className="tb-cartao-terminal__passo" aria-expanded={aberto} aria-controls={detalhes} onClick={() => setAberto((v) => !v)}>
        <span className="tb-cartao-terminal__marca">
          <Marca sinal={sinal} />
        </span>
        <span className="tb-cartao-terminal__titulo">{sinal === "ok" ? noPassado(comando.titulo) : comando.titulo}</span>
        <span className="tb-cartao-terminal__tempo">{comando.duracaoMs ? duracao(comando.duracaoMs) : ""}</span>
      </button>
      {sinal === "erro" && comando.motivo && <p className="tb-cartao-terminal__motivo">{comando.motivo}</p>}
      {aberto && (
        <div id={detalhes} className="tb-cartao-terminal__cru">
          <pre className="tb-cartao-terminal__comando">{comando.comando}</pre>
          {comando.saida ? (
            // A saída começa pelo fim, que é onde está o resultado.
            <pre ref={(el) => void el?.scrollTo(0, el.scrollHeight)} className="tb-cartao-terminal__saida rolavel" tabIndex={0}>
              {comando.saida}
            </pre>
          ) : (
            <p>{sinal === "rodando" ? "Ainda sem resposta." : "Terminou sem escrever nada."}</p>
          )}
        </div>
      )}
    </li>
  );
}
