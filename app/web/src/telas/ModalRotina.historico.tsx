import { ArrowUpRight, Play, RotateCcw } from "lucide-react";
import type { ExecucaoDaRotina } from "@comum/rotina";
import type { Bot } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";

export function formatarDataRotina(iso: string): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return iso;
  const agora = new Date();
  const mesmoDia = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

  const hora = data.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (mesmoDia(data, agora)) return `Hoje às ${hora}`;

  const ontem = new Date(agora);
  ontem.setDate(agora.getDate() - 1);
  if (mesmoDia(data, ontem)) return `Ontem às ${hora}`;

  const semana = data.toLocaleDateString("pt-BR", { weekday: "short" }).replace(/\.$/, "");
  const diaMes = data.toLocaleDateString("pt-BR", { day: "numeric", month: "short" }).replace(/\.$/, "");
  const cap = semana.charAt(0).toUpperCase() + semana.slice(1);
  return `${cap}, ${diaMes} às ${hora}`;
}

export const ROTULO_RESULTADO: Record<ExecucaoDaRotina["resultado"], string> = {
  concluida: "Concluída",
  quieta: "Ficou quieta",
  sem_novidade: "Sem novidade",
  adiada: "Adiada",
  interrompida: "Interrompida",
  erro: "Erro",
};

interface Props {
  bot: Bot | null;
  execucoes: ExecucaoDaRotina[];
  carregando: boolean;
  erro: string | null;
  executandoAgora: boolean;
  aoRecarregar: () => void;
  aoExecutarAgora: () => void;
  aoAbrirMensagem: (mensagemId: string) => void;
}

export function ModalRotinaHistorico({
  bot,
  execucoes,
  carregando,
  erro,
  executandoAgora,
  aoRecarregar,
  aoExecutarAgora,
  aoAbrirMensagem,
}: Props) {
  if (carregando && execucoes.length === 0) {
    return (
      <div className="tb-rot-hist-lista" aria-busy="true" aria-label="Carregando histórico">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="tb-rot-skel-linha">
            <div className="tb-rot-skel tb-rot-skel--pill" />
            <div className="tb-rot-skel tb-rot-skel--texto" />
            <div className="tb-rot-skel tb-rot-skel--data" />
          </div>
        ))}
      </div>
    );
  }

  if (erro) {
    return (
      <div className="tb-rot-vazio">
        <div className="tb-rot-vazio__titulo">Não foi possível abrir o histórico</div>
        <p className="tb-rot-vazio__texto">{erro}</p>
        <Botao variante="contorno" tamanho="sm" icone={<RotateCcw size={13} />} onClick={aoRecarregar}>
          Tentar de novo
        </Botao>
      </div>
    );
  }

  if (execucoes.length === 0) {
    return (
      <div className="tb-rot-vazio">
        {bot && <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={44} humor="descanso" />}
        <div className="tb-rot-vazio__titulo">Esta rotina ainda não rodou</div>
        <p className="tb-rot-vazio__texto">
          As últimas 100 execuções aparecem aqui, inclusive quando a conferência não encontra novidade.
        </p>
        <Botao
          variante="contorno"
          tamanho="sm"
          disabled={executandoAgora}
          icone={<Play size={13} />}
          onClick={aoExecutarAgora}
        >
          {executandoAgora ? "Executando..." : "Executar agora"}
        </Botao>
      </div>
    );
  }

  return (
    <div className="tb-rot-hist-lista" role="list" aria-label="Histórico de execuções">
      {execucoes.map((ex, idx) => (
        <div key={`${ex.em}-${idx}`} role="listitem" className="tb-rot-hist-item">
          <div className="tb-rot-hist-item__topo">
            <span className={`tb-rot-selo tb-rot-selo--${ex.resultado}`}>
              <span className="tb-rot-selo__ponto" aria-hidden="true" />
              {ROTULO_RESULTADO[ex.resultado] ?? ex.resultado}
            </span>
            <span className="tb-rot-hist-item__data">{formatarDataRotina(ex.em)}</span>
            {ex.mensagemId && (
              <button
                type="button"
                className="tb-rot-hist-item__link"
                onClick={() => aoAbrirMensagem(ex.mensagemId!)}
              >
                <span>Ver mensagem</span>
                <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>
          {ex.texto && <div className="tb-rot-hist-item__texto">{ex.texto}</div>}
        </div>
      ))}
    </div>
  );
}
