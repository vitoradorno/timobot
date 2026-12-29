import { Fragment, useRef, useState, type PointerEvent } from "react";
import { ArrowDown, ArrowRight, ArrowUp, GripVertical, Plus, X } from "lucide-react";
import type { EstadoMotor, Preferencias } from "@comum/tipos";
import { Botao } from "@/componentes/Botao";
import { BotaoIcone } from "@/componentes/BotaoIcone";
import { Chave } from "@/componentes/Chave";
import { Menu } from "@/componentes/Menu";
import { mudarIaDoEspaco } from "@/estado/ia";
import { caminhoDaTroca, escolhaDaFonte, filaDoEspaco, mover, nomeDaEscolha, preferenciasDaFila, type EscolhaDeIa, type Fonte } from "./regras";
import "./FilaDeReserva.css";

interface Props {
  fontes: Fonte[];
  motores: EstadoMotor[];
  preferencias: Preferencias;
  podeMudar: boolean;
}

export function FilaDeReserva({ fontes, motores, preferencias, podeMudar }: Props) {
  const [erro, setErro] = useState<string | null>(null);
  const [dito, setDito] = useState("");
  const [arrasto, setArrasto] = useState<{ de: number; para: number; dy: number } | null>(null);
  const inicio = useRef({ y: 0, passo: 1 });
  const fila = filaDoEspaco(preferencias, fontes);
  const escolhas = fila.map((i) => i.escolha);
  const ligada = preferencias.trocaAutomatica;
  const faltam = fontes.filter((f) => (f.estado === "pronta" || f.estado === "acabou") && !fila.some((i) => i.fonte?.id === f.id));
  const caminho = ligada ? caminhoDaTroca(fila) : null;
  const nomeDe = (i: number) => fila[i].fonte?.nome ?? "IA que saiu daqui";

  const salvar = (mudanca: Partial<Preferencias> | null) => {
    if (!mudanca) return;
    setErro(null);
    mudarIaDoEspaco(mudanca).catch((e: unknown) => setErro(e instanceof Error ? e.message : "Não deu para guardar. Tente de novo."));
  };
  const guardarFila = (nova: EscolhaDeIa[]) => salvar(preferenciasDaFila(nova, preferencias, fontes));
  const levar = (de: number, para: number) => {
    if (para < 0 || para >= fila.length || de === para) return;
    setDito(`${nomeDe(de)} agora é a ${para + 1}ª de ${fila.length}.`);
    guardarFila(mover(escolhas, de, para));
  };

  const pegar = (e: PointerEvent<HTMLElement>, i: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    inicio.current = { y: e.clientY, passo: e.currentTarget.closest("li")?.offsetHeight || 1 };
    setArrasto({ de: i, para: i, dy: 0 });
  };
  const arrastar = (e: PointerEvent) => {
    if (!arrasto) return;
    const { y, passo } = inicio.current;
    const dy = Math.max(-arrasto.de * passo, Math.min((fila.length - 1 - arrasto.de) * passo, e.clientY - y));
    setArrasto({ ...arrasto, dy, para: arrasto.de + Math.round(dy / passo) });
  };
  const soltar = () => {
    if (arrasto) levar(arrasto.de, arrasto.para);
    setArrasto(null);
  };
  /** O lugar em que a linha ficaria se a pessoa soltasse agora. */
  const lugar = (i: number) => {
    if (!arrasto) return i;
    const { de, para } = arrasto;
    if (i === de) return para;
    return i > de && i <= para ? i - 1 : i < de && i >= para ? i + 1 : i;
  };
  /** Quem está no caminho abre espaço para quem está sendo levado. */
  const desvio = (i: number) => {
    if (!arrasto) return undefined;
    const { de, para, dy } = arrasto;
    if (i === de) return `translateY(${dy}px)`;
    if (i > de && i <= para) return "translateY(-100%)";
    if (i < de && i >= para) return "translateY(100%)";
    return undefined;
  };

  return (
    <div className="tb-config__grupo">
      <div className="tb-config__rotulo-linha">
        <span className="tb-config__rotulo">Quando uma acaba, outra continua</span>
        {podeMudar && <Chave pequena ligada={ligada} rotulo="Trocar de IA sozinho quando uma acaba" aoMudar={(v) => salvar({ trocaAutomatica: v })} />}
      </div>
      <div className={`tb-fila ${ligada ? "" : "tb-fila--desligada"}`}>
        <ol className={arrasto ? "tb-fila__arrastando" : undefined}>
          {fila.map(({ escolha, fonte }, i) => (
            <li
              key={fonte?.id ?? "sumiu"}
              className={arrasto?.de === i ? "tb-fila__levada" : undefined}
              style={{ transform: desvio(i) }}
            >
              {podeMudar && fila.length > 1 && (
                <span
                  className="tb-fila__pega"
                  aria-hidden="true"
                  onPointerDown={(e) => pegar(e, i)}
                  onPointerMove={arrastar}
                  onPointerUp={soltar}
                  onPointerCancel={() => setArrasto(null)}
                >
                  <GripVertical size={16} />
                </span>
              )}
              <span className="tb-fila__numero">{lugar(i) + 1}</span>
              <span className="tb-fila__textos">
                <strong>{nomeDe(i)}</strong>
                <span>{i === 0 ? `Os bots usam esta${detalhe(escolha, fonte, fontes, motores)}` : `Reserva${detalhe(escolha, fonte, fontes, motores)}`}</span>
              </span>
              {fonte && fonte.estado !== "pronta" && <span className="tb-fila__fora">{fonte.estado === "acabou" ? "No limite" : "Não está pronta"}</span>}
              {podeMudar && fila.length > 1 && (
                <span className="tb-fila__acoes">
                  <BotaoIcone rotulo={`Subir ${nomeDe(i)}`} aria-disabled={i === 0} onClick={() => levar(i, i - 1)}>
                    <ArrowUp size={15} />
                  </BotaoIcone>
                  <BotaoIcone rotulo={`Descer ${nomeDe(i)}`} aria-disabled={i === fila.length - 1} onClick={() => levar(i, i + 1)}>
                    <ArrowDown size={15} />
                  </BotaoIcone>
                  <BotaoIcone rotulo={`Tirar ${nomeDe(i)} da fila`} aria-disabled={i === 0} onClick={() => i > 0 && guardarFila(escolhas.filter((_, x) => x !== i))}>
                    <X size={15} />
                  </BotaoIcone>
                </span>
              )}
            </li>
          ))}
        </ol>
        <div className="tb-fila__pe">
          {caminho ? (
            <p>
              {caminho.map((passo, i) => (
                <Fragment key={passo}>
                  {i > 0 && <ArrowRight size={13} aria-label=", depois" />}
                  <span>{passo}</span>
                </Fragment>
              ))}
            </p>
          ) : (
            <p>{ligada ? "Sem reserva, os bots esperam a IA voltar." : "Desligado: quando a IA acaba, os bots esperam ela voltar."}</p>
          )}
          {podeMudar && faltam.length > 0 && (
            <Menu
              alinhar="end"
              gatilho={
                <Botao variante="contorno" icone={<Plus size={14} />}>
                  Pôr reserva
                </Botao>
              }
              itens={faltam.map((f) => ({
                rotulo: f.nome,
                direita: f.experimental ? "Experimental" : f.tipo === "chave" ? "Cobrada por uso" : undefined,
                aoClicar: () => guardarFila([...escolhas, escolhaDaFonte(f)]),
              }))}
            />
          )}
        </div>
      </div>
      {erro && (
        <p className="tb-config__nota tb-fila__erro" role="alert">
          {erro}
        </p>
      )}
      <span className="sr-only" role="status">
        {dito}
      </span>
    </div>
  );
}

/** " · Claude Sonnet", quando o modelo diz mais do que o nome da fonte */
function detalhe(e: EscolhaDeIa, fonte: Fonte | null, fontes: Fonte[], motores: EstadoMotor[]): string {
  if (!fonte) return "";
  const nome = nomeDaEscolha(e, fontes, motores);
  return nome === fonte.nome ? "" : ` · ${nome}`;
}
