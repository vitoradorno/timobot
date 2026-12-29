import { useMemo, useState } from "react";
import { Calendar, ChevronDown, ChevronUp, Info } from "lucide-react";
import {
  cronParaFrase,
  fraseParaCron,
  fusoValido,
  proximasExecucoes,
} from "@comum/rotina";
import { Campo } from "@/componentes/Campo";
import { Selecao } from "@/componentes/Selecao";

const ATALHOS: Array<{ rotulo: string; cron: string; quando: string }> = [
  { rotulo: "Todo dia 8:00", cron: "0 8 * * *", quando: "Todos os dias às 8:00" },
  { rotulo: "Dias úteis 8:00", cron: "0 8 * * 1-5", quando: "Dias úteis às 8:00" },
  { rotulo: "Segunda 9:00", cron: "0 9 * * 1", quando: "Toda segunda às 9:00" },
  { rotulo: "A cada 2h (9h às 18h)", cron: "0 9-18/2 * * *", quando: "A cada 2 horas das 9 às 18" },
  { rotulo: "Último dia do mês", cron: "0 18 L * *", quando: "Último dia do mês às 18:00" },
];

const DIAS_BOTOES = [
  { num: 0, curto: "D", nome: "Domingo" },
  { num: 1, curto: "S", nome: "Segunda" },
  { num: 2, curto: "T", nome: "Terça" },
  { num: 3, curto: "Q", nome: "Quarta" },
  { num: 4, curto: "Q", nome: "Quinta" },
  { num: 5, curto: "S", nome: "Sexta" },
  { num: 6, curto: "S", nome: "Sábado" },
];

const FUSOS_COMUNS = [
  { valor: "America/Sao_Paulo", rotulo: "Brasília (São Paulo)" },
  { valor: "America/Manaus", rotulo: "Manaus" },
  { valor: "America/Fortaleza", rotulo: "Fortaleza" },
  { valor: "America/Rio_Branco", rotulo: "Rio Branco" },
  { valor: "Europe/Lisbon", rotulo: "Lisboa" },
  { valor: "America/New_York", rotulo: "Nova York" },
  { valor: "UTC", rotulo: "UTC" },
];

interface Props {
  cron: string;
  fuso: string;
  frase: string;
  aoMudar: (proximo: { cron: string; quando: string; fuso: string; frase: string }) => void;
}

function formatarProximaData(data: Date, fuso: string): string {
  try {
    const semana = new Intl.DateTimeFormat("pt-BR", { timeZone: fuso, weekday: "short" })
      .format(data)
      .replace(/\.$/, "");
    const diaMes = new Intl.DateTimeFormat("pt-BR", { timeZone: fuso, day: "numeric", month: "short" })
      .format(data)
      .replace(/\.$/, "");
    const hora = new Intl.DateTimeFormat("pt-BR", { timeZone: fuso, hour: "2-digit", minute: "2-digit" }).format(data);
    const cap = semana.charAt(0).toUpperCase() + semana.slice(1);
    return `${cap}, ${diaMes} às ${hora}`;
  } catch {
    return data.toISOString();
  }
}

function extrairHoraEDias(cron: string): { hora: string; dias: number[] } {
  const [min, hr, diaMes, mes, diaSem] = cron.trim().split(/\s+/);
  const horaValida =
    /^\d{1,2}$/.test(hr ?? "") && /^\d{1,2}$/.test(min ?? "")
      ? `${String(Number(hr)).padStart(2, "0")}:${String(Number(min)).padStart(2, "0")}`
      : "08:00";

  if (diaMes !== "*" || mes !== "*") return { hora: horaValida, dias: [] };
  if (diaSem === "*") return { hora: horaValida, dias: [0, 1, 2, 3, 4, 5, 6] };
  if (diaSem === "1-5") return { hora: horaValida, dias: [1, 2, 3, 4, 5] };
  if (/^\d(,\d)*$/.test(diaSem ?? "")) {
    return { hora: horaValida, dias: diaSem.split(",").map((n) => (Number(n) === 7 ? 0 : Number(n))) };
  }
  return { hora: horaValida, dias: [] };
}

export function ModalRotinaHorario({ cron, fuso, frase, aoMudar }: Props) {
  const [detalhesAbertos, setDetalhesAbertos] = useState(false);
  const [erroFrase, setErroFrase] = useState<string | null>(null);
  const [erroCron, setErroCron] = useState<string | null>(null);

  const usaUltimoDia = cron.trim().split(/\s+/)[2]?.toUpperCase() === "L";

  const proximas = useMemo(() => {
    try {
      return proximasExecucoes(cron, fusoValido(fuso) ? fuso : "America/Sao_Paulo", 3);
    } catch {
      return [];
    }
  }, [cron, fuso]);

  const { hora, dias } = useMemo(() => extrairHoraEDias(cron), [cron]);

  const opcoesFuso = useMemo(() => {
    if (FUSOS_COMUNS.some((f) => f.valor === fuso)) return FUSOS_COMUNS;
    return [{ valor: fuso, rotulo: fuso }, ...FUSOS_COMUNS];
  }, [fuso]);

  const aoDigitarFrase = (texto: string) => {
    const parsed = fraseParaCron(texto, fuso);
    if (parsed.ok) {
      setErroFrase(null);
      setErroCron(null);
      aoMudar({ cron: parsed.cron, quando: parsed.quando, fuso, frase: texto });
    } else {
      setErroFrase(texto.trim() ? parsed.erro : null);
      aoMudar({ cron, quando: texto, fuso, frase: texto });
    }
  };

  const aoMudarHoraOuDias = (novaHora: string, novosDias: number[]) => {
    const [hStr, mStr] = novaHora.split(":");
    const h = Number.parseInt(hStr ?? "8", 10);
    const m = Number.parseInt(mStr ?? "0", 10);
    if (!Number.isInteger(h) || !Number.isInteger(m)) return;

    const ordenados = [...new Set(novosDias)].sort((a, b) => a - b);
    let campoSem = "*";
    if (ordenados.length === 0 || ordenados.length === 7) campoSem = "*";
    else if (ordenados.join(",") === "1,2,3,4,5") campoSem = "1-5";
    else campoSem = ordenados.join(",");

    const novoCron = `${m} ${h} * * ${campoSem}`;
    const novaFrase = cronParaFrase(novoCron);
    setErroFrase(null);
    setErroCron(null);
    aoMudar({ cron: novoCron, quando: novaFrase, fuso, frase: novaFrase });
  };

  const alternarDia = (num: number) => {
    const tem = dias.includes(num);
    const proximos = tem ? dias.filter((d) => d !== num) : [...dias, num];
    aoMudarHoraOuDias(hora, proximos);
  };

  const aoDigitarCron = (valor: string) => {
    const limpo = valor.trim();
    const parsed = fraseParaCron(limpo, fuso);
    if (parsed.ok) {
      setErroCron(null);
      setErroFrase(null);
      aoMudar({ cron: parsed.cron, quando: parsed.quando, fuso, frase: parsed.quando });
    } else {
      setErroCron(parsed.erro);
      aoMudar({ cron: valor, quando: cronParaFrase(valor), fuso, frase });
    }
  };

  return (
    <div className="tb-rot-horario">
      <div className="tb-rot-atalhos" role="group" aria-label="Horários rápidos">
        {ATALHOS.map((a) => {
          const ativo = cron.trim() === a.cron;
          return (
            <button
              key={a.cron}
              type="button"
              className={["tb-rot-atalho", ativo ? "tb-rot-atalho--ativo" : ""].join(" ")}
              aria-pressed={ativo}
              onClick={() => {
                setErroFrase(null);
                setErroCron(null);
                aoMudar({ cron: a.cron, quando: a.quando, fuso, frase: a.quando });
              }}
            >
              {a.rotulo}
            </button>
          );
        })}
      </div>

      <div className="tb-rot-campo-bloco">
        <label className="tb-rot-rotulo" htmlFor="tb-rot-frase-horario">
          Escreva o horário do seu jeito
        </label>
        <Campo
          id="tb-rot-frase-horario"
          value={frase}
          placeholder="Ex.: Toda segunda e quinta às 9:30"
          onChange={(e) => aoDigitarFrase(e.target.value)}
        />
        <div className="tb-rot-dica-linha" aria-live="polite">
          {erroFrase ? (
            <span className="tb-rot-erro-texto">{erroFrase}</span>
          ) : usaUltimoDia ? (
            <span className="tb-rot-nota">
              <Info size={13} aria-hidden="true" />
              <span>Vale para meses de 28, 29, 30 e 31 dias.</span>
            </span>
          ) : (
            <span className="tb-rot-sub">
              Ex.: &ldquo;a cada 2 horas das 9 às 18&rdquo; ou &ldquo;toda segunda e quinta às 9:30&rdquo;.
            </span>
          )}
        </div>
      </div>

      <div className="tb-rot-proximas" aria-label="Próximas três datas">
        <div className="tb-rot-proximas__topo">
          <Calendar size={13} aria-hidden="true" />
          <span>Próximas 3 vezes</span>
        </div>
        {proximas.length > 0 ? (
          <ul className="tb-rot-proximas__lista">
            {proximas.map((d) => (
              <li key={d.toISOString()} className="tb-rot-proximas__item">
                {formatarProximaData(d, fuso)}
              </li>
            ))}
          </ul>
        ) : (
          <div className="tb-rot-proximas__vazio">Escolha um horário válido para ver as próximas datas.</div>
        )}
      </div>

      <button
        type="button"
        className="tb-rot-detalhes-btn"
        aria-expanded={detalhesAbertos}
        onClick={() => setDetalhesAbertos((v) => !v)}
      >
        <span>Mais opções (dias, hora e fuso)</span>
        {detalhesAbertos ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>

      {detalhesAbertos && (
        <div className="tb-rot-detalhes">
          <div className="tb-rot-detalhes__linha">
            <div className="tb-rot-campo-bloco">
              <label className="tb-rot-rotulo" htmlFor="tb-rot-hora-detalhe">
                Horário
              </label>
              <Campo
                id="tb-rot-hora-detalhe"
                type="time"
                value={hora}
                onChange={(e) => aoMudarHoraOuDias(e.target.value, dias.length > 0 ? dias : [1, 2, 3, 4, 5])}
              />
            </div>

            <div className="tb-rot-campo-bloco">
              <span className="tb-rot-rotulo">Fuso horário</span>
              <Selecao
                valor={fuso}
                opcoes={opcoesFuso}
                rotulo="Fuso horário da rotina"
                aoMudar={(novoFuso) => aoMudar({ cron, quando: cronParaFrase(cron), fuso: novoFuso, frase })}
              />
            </div>
          </div>

          <div className="tb-rot-campo-bloco">
            <span className="tb-rot-rotulo">Dias da semana</span>
            <div className="tb-rot-dias" role="group" aria-label="Dias da semana">
              {DIAS_BOTOES.map((d) => {
                const marcado = dias.includes(d.num);
                return (
                  <button
                    key={d.num}
                    type="button"
                    aria-label={d.nome}
                    aria-pressed={marcado}
                    title={d.nome}
                    className={["tb-rot-dia", marcado ? "tb-rot-dia--ativo" : ""].join(" ")}
                    onClick={() => alternarDia(d.num)}
                  >
                    {d.curto}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="tb-rot-campo-bloco">
            <label className="tb-rot-rotulo" htmlFor="tb-rot-cron-cru">
              Expressão cron (5 campos)
            </label>
            <Campo
              id="tb-rot-cron-cru"
              className="tb-rot-mono"
              value={cron}
              onChange={(e) => aoDigitarCron(e.target.value)}
            />
            {erroCron && <div className="tb-rot-erro-texto">{erroCron}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
