import { useState } from "react";
import { DialogoConfirmar } from "@/componentes/Dialogo";
import { Botao } from "@/componentes/Botao";
import { CartaoFonte } from "@/componentes/ia/CartaoFonte";
import { FilaDeReserva } from "@/componentes/ia/FilaDeReserva";
import { LigarOutra } from "@/componentes/ia/LigarOutra";
import {
  escolhaDaFonte,
  filaDoEspaco,
  fonteDaEscolha,
  fontesParaMostrar,
  montarFontes,
  preferenciasDaFila,
  segueOEspaco,
  situacaoDoEspaco,
  sugerida,
  type Fonte,
} from "@/componentes/ia/regras";
import { mudarChave, mudarIaDoEspaco, mudarPadrao, recarregarChaves, tirarChave, useFontes, useIa, useResponsavel } from "@/estado/ia";
import { useConta } from "@/estado/conta";
import { useLoja } from "@/estado/loja";
import { RostoDoTimo } from "@/telas/entrada/pecas";
import { alcanca, usePapel } from "./papel";
import "./AbaIa.css";

export function AbaIa() {
  const fontes = useFontes();
  const erro = useIa((s) => s.erro);
  const motores = useLoja((s) => s.motores);
  const bots = useLoja((s) => s.bots);
  const preferencias = useLoja((s) => s.preferencias);
  const notificar = useLoja((s) => s.notificar);
  const podeMudar = alcanca(usePapel(), "admin");
  const responsavel = useResponsavel(!podeMudar);
  const pessoal = useConta((s) => s.inicio?.espacos.find((e) => e.id === s.espacoAbertoId)?.tipo === "pessoal");
  const [tirando, setTirando] = useState<Fonte | null>(null);

  if (!fontes) return erro ? <SemResposta erro={erro} /> : <Esqueleto />;

  const amostra = fontesParaMostrar(fontes).filter((f) => pessoal || f.tipo === "chave");
  const fila = filaDoEspaco(preferencias, fontes);
  const primeira = fila[0]?.fonte ?? null;
  const comOutra = bots.filter((b) => !segueOEspaco(b, preferencias) && fonteDaEscolha(b, fontes)?.id !== primeira?.id).length;
  const situacao = situacaoDoEspaco(fila, fontes, preferencias.trocaAutomatica, comOutra);
  const usam = (f: Fonte) =>
    bots.filter((b) => (segueOEspaco(b, preferencias) ? primeira : fonteDaEscolha(b, fontes))?.id === f.id).length;

  /** Sem a fonte `id`; com `nova`, ela entra no fim ou atualiza o lugar que já tinha. */
  const filaCom = (id: string, nova: Fonte | null) => {
    const p = useLoja.getState().preferencias;
    const atual = filaDoEspaco(p, fontes);
    const onde = atual.findIndex((i) => i.fonte?.id === id);
    const escolhas = atual.filter((i) => i.fonte?.id !== id).map((i) => i.escolha);
    if (nova) escolhas.splice(onde < 0 ? escolhas.length : onde, 0, escolhaDaFonte(nova));
    return preferenciasDaFila(escolhas, p, nova ? [...fontes.filter((f) => f.id !== id), nova] : fontes);
  };
  const mudarModelo = async (id: string, modeloPadrao: string) => {
    const estava = fila.some((i) => i.fonte?.id === id);
    const chave = await mudarChave(id, { modeloPadrao });
    const p = estava ? filaCom(id, montarFontes(motores, [chave]).find((f) => f.id === id) ?? null) : null;
    if (p) await mudarIaDoEspaco(p);
    return chave;
  };
  const tirar = async (f: Fonte) => {
    const outras = fontes.filter((x) => x.id !== f.id);
    const proxima = sugerida(outras);
    const naFila = fila.some((i) => i.fonte?.id === f.id);
    const semEla = filaCom(f.id, null) ?? (proxima ? preferenciasDaFila([escolhaDaFonte(proxima)], preferencias, outras) : null);
    try {
      await tirarChave(f.id, naFila ? semEla : null);
    } catch (e) {
      notificar("A chave continua aqui", e instanceof Error ? e.message : "Tente de novo.");
    }
  };

  return (
    <div className="tb-config__secoes">
      <div className="tb-ia__situacao">
        <RostoDoTimo tamanho={48} humor={situacao.humor} />
        <div role="status">
          <strong>{situacao.titulo}</strong>
          {situacao.texto && <span>{situacao.texto}</span>}
        </div>
      </div>

      {!podeMudar && <p className="tb-ia__quem">Quem cuida disso é {responsavel ?? "quem administra o espaço"}.</p>}

      <div className="tb-config__grupo">
        {amostra.length > 0 && <div className="tb-config__rotulo">De onde vem</div>}
        {amostra.map((f) => (
          <CartaoFonte
            key={f.id}
            fonte={f}
            bots={usam(f)}
            principal={primeira?.id === f.id}
            podeMudar={podeMudar}
            aoUsarNosBots={async () => {
              await mudarPadrao(escolhaDaFonte(f), fontes);
            }}
            aoMudarModelo={async (m) => void (await mudarModelo(f.id, m))}
            aoTirar={() => setTirando(f)}
          />
        ))}
        {podeMudar && (
          <LigarOutra
            direto={amostra.length === 0}
            primeira={primeira?.estado === "pronta" || primeira?.estado === "acabou" ? primeira : null}
            aoLigar={async (chave) => {
              const comEla = montarFontes(motores, [chave]);
              const nova = comEla.find((f) => f.id === chave.id);
              const semIa = !primeira || (primeira.estado !== "pronta" && primeira.estado !== "acabou");
              if (nova?.estado === "pronta" && semIa) await mudarPadrao(escolhaDaFonte(nova), comEla);
            }}
            aoMudarModelo={(chave, m) => mudarModelo(chave.id, m)}
            aoPorNaReserva={async (chave, sim) => {
              const p = filaCom(chave.id, sim ? (montarFontes(motores, [chave]).find((f) => f.id === chave.id) ?? null) : null);
              if (p) await mudarIaDoEspaco(sim ? { ...p, trocaAutomatica: true } : p);
            }}
          />
        )}
        <p className="tb-config__nota">
          {pessoal
            ? "A conta logada nesta máquina é de uma pessoa e só vale aqui, no espaço pessoal dela. Um time usa chave de API."
            : "Aqui a IA vem de chave de API, que vale para o time todo. A conta de uma pessoa só vale no espaço pessoal dela."}
        </p>
      </div>

      {amostra.length > 0 && <FilaDeReserva fontes={fontes} motores={motores} preferencias={preferencias} podeMudar={podeMudar} />}

      {tirando && (
        <DialogoConfirmar
          titulo={`Tirar ${tirando.comArtigo}?`}
          texto={textoDeTirar(usam(tirando), fontes, tirando, fila)}
          acao="Tirar"
          perigo
          aoConfirmar={() => void tirar(tirando)}
          aoFechar={() => setTirando(null)}
        />
      )}
    </div>
  );
}

function textoDeTirar(usam: number, fontes: Fonte[], f: Fonte, fila: ReturnType<typeof filaDoEspaco>): string {
  const depois = "Para usar de novo, cole a chave outra vez.";
  if (usam === 0) return `Nenhum bot está usando. ${depois}`;
  const outras = fontes.filter((x) => x.id !== f.id);
  const proxima = fila.find((i) => i.fonte && i.fonte.id !== f.id)?.fonte ?? sugerida(outras);
  const quem = usam === 1 ? "1 bot usa esta chave" : `${usam} bots usam esta chave`;
  if (!proxima) return `${quem}, e não há outra IA pronta: ${usam === 1 ? "ele para" : "eles param"} de responder. ${depois}`;
  return `${quem} e ${usam === 1 ? "passa" : "passam"} para ${proxima.comArtigo}. ${depois}`;
}

function SemResposta({ erro }: { erro: string }) {
  return (
    <div className="tb-ia__situacao" role="alert">
      <RostoDoTimo tamanho={48} humor="triste" />
      <div>
        <strong>Não consegui ver as IAs deste espaço.</strong>
        <span>{erro}</span>
      </div>
      <Botao variante="contorno" onClick={() => void recarregarChaves()}>
        Tentar de novo
      </Botao>
    </div>
  );
}

function Esqueleto() {
  return (
    <div className="tb-config__secoes tb-ia__esqueleto" role="status">
      <span className="sr-only">Carregando as IAs do espaço</span>
      <div className="tb-ia__situacao">
        <i style={{ width: 48, height: 48, borderRadius: "50%" }} />
        <div>
          <i style={{ width: "min(320px, 90%)", height: 16 }} />
          <i style={{ width: "min(180px, 60%)", height: 12, marginTop: 8 }} />
        </div>
      </div>
      <div className="tb-config__grupo">
        <i style={{ width: 88, height: 12, margin: "4px 14px" }} />
        <i style={{ height: 122, borderRadius: 14 }} />
        <i style={{ height: 94, borderRadius: 14 }} />
      </div>
    </div>
  );
}
