import { useEffect, useMemo } from "react";
import { ArrowRight } from "lucide-react";
import type { ResumoUsoIa } from "@comum/ia";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Botao } from "@/componentes/Botao";
import { Cartao } from "@/componentes/Cartao";
import { GraficoDeUso } from "@/componentes/ia/GraficoDeUso";
import { diasDoPeriodo, dinheiro, hojeNoFuso, linhasDeUso, numero, tarefas, type FormaDeVer, type LinhaDeUso } from "@/componentes/ia/uso";
import { Segmentado } from "@/componentes/Segmentado";
import { useConta } from "@/estado/conta";
import { carregarUso, useIa } from "@/estado/ia";
import { useLoja } from "@/estado/loja";
import { RostoDoTimo } from "@/telas/entrada/pecas";
import "./AbaUso.css";

const PERIODOS = [
  { valor: "7", rotulo: "7 dias" },
  { valor: "30", rotulo: "30 dias" },
  { valor: "90", rotulo: "90 dias" },
] as const;

const FORMAS: Array<{ valor: FormaDeVer; rotulo: string }> = [
  { valor: "bot", rotulo: "Por bot" },
  { valor: "pessoa", rotulo: "Por pessoa" },
  { valor: "motor", rotulo: "Por IA" },
  { valor: "rotina", rotulo: "Por rotina" },
];

export function AbaUso() {
  const { dias, por, uso, usoDe, usoErro } = useIa();
  const fuso = useLoja((s) => s.preferencias.fuso);
  // Num espaço de uma pessoa só, "por pessoa" seria uma linha.
  const doTime = useConta((s) => s.inicio?.espacos.find((e) => e.id === s.espacoAbertoId)?.tipo === "time");
  const porAqui = por === "pessoa" && !doTime ? "bot" : por;

  useEffect(() => {
    if (porAqui !== por) useIa.setState({ por: porAqui });
    else void carregarUso(dias, por);
  }, [dias, por, porAqui]);

  const velho = usoDe !== `${dias}/${por}`;
  const periodo = (
    <div className="tb-config__rotulo-linha">
      <span className="tb-config__rotulo">Neste espaço</span>
      <Segmentado
        variante="caixa"
        valor={String(dias) as (typeof PERIODOS)[number]["valor"]}
        aoMudar={(v) => useIa.setState({ dias: Number(v) as 7 | 30 | 90 })}
        opcoes={[...PERIODOS]}
      />
    </div>
  );

  return (
    <div className="tb-config__secoes">
      <div className="tb-config__grupo">
        {periodo}
        {usoErro && velho ? (
          <Cartao className="tb-uso__aviso" role="alert">
            <RostoDoTimo tamanho={48} humor="triste" />
            <strong>Não consegui ver o uso.</strong>
            <span>{usoErro}</span>
            <Botao variante="contorno" onClick={() => void carregarUso(dias, por)}>
              Tentar de novo
            </Botao>
          </Cartao>
        ) : !uso ? (
          <Esqueleto />
        ) : uso.total.rodadas === 0 ? (
          <Cartao className="tb-uso__aviso">
            <RostoDoTimo tamanho={48} humor="descanso" />
            <strong>Nenhuma tarefa nos últimos {dias} dias.</strong>
            <span>Quando um bot trabalhar, o que ele usou aparece aqui.</span>
          </Cartao>
        ) : (
          <div className={velho ? "tb-uso tb-uso--velho" : "tb-uso"} aria-busy={velho}>
            <Resumo uso={uso} dias={Number(usoDe?.split("/")[0]) || dias} fuso={fuso} />
          </div>
        )}
      </div>

      {uso && uso.total.rodadas > 0 && !(usoErro && velho) && (
        <div className="tb-config__grupo">
          <div className="tb-uso__formas rolavel">
            <Segmentado valor={por} aoMudar={(v) => useIa.setState({ por: v })} opcoes={FORMAS.filter((f) => f.valor !== "pessoa" || doTime)} />
          </div>
          <Tabela uso={uso} por={(usoDe?.split("/")[1] as FormaDeVer | undefined) ?? por} velho={velho} />
        </div>
      )}

      <button type="button" className="tb-uso__resta" onClick={() => useLoja.setState({ modalConfiguracoes: "ia" })}>
        Ver quanto resta do plano
        <ArrowRight size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

function Resumo({ uso, dias, fuso }: { uso: ResumoUsoIa; dias: number; fuso: string }) {
  const { conta, chaveApi } = uso.total;
  const porDia = useMemo(() => diasDoPeriodo(uso.porDia, dias, hojeNoFuso(fuso)), [uso, dias, fuso]);
  return (
    <Cartao className="tb-uso__cartao">
      <div className="tb-uso__numeros">
        {conta.rodadas > 0 && (
          <div>
            <span>
              <i className="tb-uso__cor tb-uso__cor--plano" />
              Do seu plano
            </span>
            <strong>{tarefas(conta.rodadas)}</strong>
            <span>{conta.custoUsd > 0 ? `Já pago. Por chave, custaria ${dinheiro(conta.custoUsd)}` : "Já pago no plano"}</span>
          </div>
        )}
        {chaveApi.rodadas > 0 && (
          <div>
            <span>
              <i className="tb-uso__cor tb-uso__cor--chave" />
              Cobrado na chave
            </span>
            <strong>{chaveApi.custoUsd > 0 ? dinheiro(chaveApi.custoUsd) : "Sem preço"}</strong>
            <span>{chaveApi.custoUsd > 0 ? `${tarefas(chaveApi.rodadas)}. Valor aproximado` : `${tarefas(chaveApi.rodadas)}. O serviço não informa o preço`}</span>
          </div>
        )}
      </div>
      <p className="tb-uso__legenda">Tarefas por dia</p>
      <GraficoDeUso dias={porDia} />
    </Cartao>
  );
}

function Tabela({ uso, por, velho }: { uso: ResumoUsoIa; por: FormaDeVer; velho: boolean }) {
  const linhas = useMemo(() => linhasDeUso(uso.linhas, por), [uso, por]);
  const cobra = uso.total.chaveApi.rodadas > 0;
  const titulo = { bot: "Bot", pessoa: "Pessoa", motor: "IA", rotina: "Rotina" }[por];
  return (
    <Cartao className={velho ? "tb-uso__tabela tb-uso--velho" : "tb-uso__tabela"}>
      <table>
        <thead>
          <tr>
            <th scope="col">{titulo}</th>
            <th scope="col">Tarefas</th>
            {cobra && <th scope="col">Na chave</th>}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <Linha key={l.chave} linha={l} por={por} cobra={cobra} />
          ))}
        </tbody>
      </table>
    </Cartao>
  );
}

function Linha({ linha: l, por, cobra }: { linha: LinhaDeUso; por: FormaDeVer; cobra: boolean }) {
  const bot = useLoja((s) => (por === "bot" ? s.bots.find((b) => b.id === l.chave) : undefined));
  const total = l.plano + l.cobradas;
  return (
    <tr>
      <th scope="row">
        <span className="tb-uso__quem">
          {bot && <AvatarBot forma={bot.forma} cor={bot.cor} tamanho={24} reage={false} />}
          <span className="tb-uso__nome">
            <span title={l.nome}>{l.nome}</span>
            <span className="tb-uso__trilho" style={{ width: `${Math.max(1, l.parte * 100)}%` }} aria-hidden="true">
              {l.plano > 0 && <i className="tb-uso__cor--plano" style={{ flexGrow: l.plano / total }} />}
              {l.cobradas > 0 && <i className="tb-uso__cor--chave" style={{ flexGrow: l.cobradas / total }} />}
            </span>
          </span>
        </span>
      </th>
      <td>{numero(total)}</td>
      {cobra && <td>{l.cobradas === 0 ? <span aria-label="nada">–</span> : l.cobrado > 0 ? dinheiro(l.cobrado).replace("menos de ", "< ") : "Sem preço"}</td>}
    </tr>
  );
}

function Esqueleto() {
  return (
    <Cartao className="tb-uso__cartao tb-uso__esqueleto" role="status">
      <span className="sr-only">Carregando o uso</span>
      <div className="tb-uso__numeros">
        {[0, 1].map((i) => (
          <div key={i}>
            <i style={{ width: 104, height: 12, margin: "3px 0" }} />
            <i style={{ width: 136, height: 22, margin: "6px 0 5px" }} />
            <i style={{ width: 176, height: 12, margin: "3px 0" }} />
          </div>
        ))}
      </div>
      <i style={{ height: 194, marginTop: 20 }} />
    </Cartao>
  );
}
