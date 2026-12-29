import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { diaCurto, diasComNome, dinheiro, numero, tarefas, topoDaEscala, type DiaDeUso } from "./uso";
import "./GraficoDeUso.css";

const ALTURA = 168;
const TOPO = 20;
const PE = 24;
const RAIO = 4;
const FOLGA = 2;

/** Barra com o topo redondo e a base reta, presa na linha de baixo. */
function barra(x: number, y: number, l: number, a: number, redonda: boolean): string {
  const r = redonda ? Math.min(RAIO, l / 2, a) : 0;
  return `M${x} ${y + a}V${y + r}q0 ${-r} ${r} ${-r}h${l - 2 * r}q${r} 0 ${r} ${r}V${y + a}Z`;
}

/** Tarefas por dia: embaixo o que saiu do plano, em cima o que foi cobrado na chave. */
export function GraficoDeUso({ dias }: { dias: DiaDeUso[] }) {
  const id = useId();
  const caixa = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(0);
  const [marcado, setMarcado] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = caixa.current!;
    const medir = () => setLargura(el.clientWidth);
    medir();
    const olho = new ResizeObserver(medir);
    olho.observe(el);
    return () => olho.disconnect();
  }, []);

  const total = (d: DiaDeUso) => d.plano + d.chave;
  const topo = topoDaEscala(Math.max(...dias.map(total)));
  const margem = 12 + String(numero(topo)).length * 7;
  const util = Math.max(0, largura - margem);
  const passo = util / dias.length;
  const lBarra = Math.max(2, Math.min(24, passo - Math.max(2, passo * 0.3)));
  const base = ALTURA - PE;
  const y = (v: number) => base - (v / topo) * (base - TOPO);
  const x = (i: number) => margem + i * passo + (passo - lBarra) / 2;
  const nomes = diasComNome(dias.length, Math.max(2, Math.min(7, Math.floor(util / 64))));
  const maior = dias.reduce((m, d, i) => (total(d) >= total(dias[m]) ? i : m), 0);
  const dia = marcado === null ? null : dias[marcado];

  const naPosicao = (clientX: number) => {
    const dentro = clientX - (caixa.current?.getBoundingClientRect().left ?? 0) - margem;
    setMarcado(Math.max(0, Math.min(dias.length - 1, Math.floor(dentro / passo))));
  };
  const aoTeclar = (e: KeyboardEvent) => {
    const de = marcado ?? dias.length - 1;
    const para = { ArrowLeft: de - 1, ArrowRight: de + 1, Home: 0, End: dias.length - 1 }[e.key];
    if (para === undefined) return;
    e.preventDefault();
    setMarcado(Math.max(0, Math.min(dias.length - 1, para)));
  };

  return (
    <div
      ref={caixa}
      className="tb-grafico"
      style={{ height: ALTURA }}
      role="group"
      aria-label="Tarefas por dia. Use as setas para ir de um dia a outro."
      tabIndex={0}
      onPointerMove={(e) => naPosicao(e.clientX)}
      onPointerDown={(e) => naPosicao(e.clientX)}
      onPointerLeave={() => setMarcado(null)}
      onFocus={(e) => e.currentTarget.matches(":focus-visible") && setMarcado(dias.length - 1)}
      onBlur={() => setMarcado(null)}
      onKeyDown={aoTeclar}
    >
      {largura > 0 && (
        <svg width={largura} height={ALTURA} aria-hidden="true">
          {[0, topo / 2, topo].map((v) => (
            <g key={v}>
              <line x1={margem} x2={largura} y1={y(v) + 0.5} y2={y(v) + 0.5} className={v === 0 ? "tb-grafico__chao" : "tb-grafico__linha"} />
              <text x={margem - 8} y={y(v) + 4} textAnchor="end">
                {numero(v)}
              </text>
            </g>
          ))}
          {marcado !== null && <rect className="tb-grafico__coluna" x={margem + marcado * passo} y={TOPO - 8} width={passo} height={base - TOPO + 8} rx={4} />}
          {dias.map((d, i) => {
            const alturaPlano = base - y(d.plano);
            const alturaChave = base - y(d.chave);
            const folga = d.plano > 0 && d.chave > 0 ? FOLGA : 0;
            return (
              <g key={d.dia}>
                {d.plano > 0 && <path className="tb-grafico__plano" d={barra(x(i), base - alturaPlano, lBarra, alturaPlano, d.chave === 0)} />}
                {d.chave > 0 && <path className="tb-grafico__chave" d={barra(x(i), base - alturaPlano - alturaChave, lBarra, Math.max(1, alturaChave - folga), true)} />}
                {nomes.has(i) && (
                  <text
                    x={Math.min(Math.max(margem + (i + 0.5) * passo, margem + 16), largura - 20)}
                    y={ALTURA - 4}
                    textAnchor="middle"
                  >
                    {diaCurto(d.dia)}
                  </text>
                )}
              </g>
            );
          })}
          {marcado === null && total(dias[maior]) > 0 && (
            <text className="tb-grafico__maior" x={Math.min(Math.max(x(maior) + lBarra / 2, margem + 8), largura - 12)} y={y(total(dias[maior])) - 6} textAnchor="middle">
              {numero(total(dias[maior]))}
            </text>
          )}
        </svg>
      )}
      {dia && marcado !== null && (
        <div
          id={`${id}-dica`}
          className="tb-grafico__dica"
          // Ao lado da coluna, do lado onde há espaço: em cima dela, a dica cobriria os totais.
          style={marcado < dias.length / 2 ? { left: margem + (marcado + 1) * passo + 8 } : { right: largura - margem - marcado * passo + 8 }}
        >
          <strong>{diaCurto(dia.dia)}</strong>
          {total(dia) === 0 && <span>Nenhuma tarefa</span>}
          {dia.plano > 0 && (
            <span>
              <i className="tb-uso__cor tb-uso__cor--plano" />
              {tarefas(dia.plano)} no plano
            </span>
          )}
          {dia.chave > 0 && (
            <span>
              <i className="tb-uso__cor tb-uso__cor--chave" />
              {tarefas(dia.chave)}, {dinheiro(dia.cobrado)}
            </span>
          )}
        </div>
      )}
      <span className="sr-only" role="status">
        {dia && `${diaCurto(dia.dia)}: ${tarefas(dia.plano)} no plano, ${tarefas(dia.chave)} na chave, ${dinheiro(dia.cobrado)}`}
      </span>
      <table className="sr-only">
        <caption>Tarefas por dia</caption>
        <thead>
          <tr>
            <th scope="col">Dia</th>
            <th scope="col">Do plano</th>
            <th scope="col">Na chave</th>
            <th scope="col">Cobrado</th>
          </tr>
        </thead>
        <tbody>
          {dias.filter((d) => total(d) > 0).map((d) => (
            <tr key={d.dia}>
              <th scope="row">{diaCurto(d.dia)}</th>
              <td>{d.plano}</td>
              <td>{d.chave}</td>
              <td>{dinheiro(d.cobrado)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
