import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Espaco, Inicio } from "@comum/contas";
import { api } from "@/estado/api";
import { central } from "@/estado/central";
import { fusoDaqui, useConta } from "@/estado/conta";
import { espacoInicial } from "@/estado/destino";
import { irPara } from "@/estado/rota";
import { festejar } from "@/telas/entrada/Entrada";
import { Palco, type PalcoRef } from "@/telas/entrada/Palco";
import { RostoDoTimo } from "@/telas/entrada/pecas";
import { carregarComeco, elencoDoComeco, pessoasNoPalco, recomecar, useComeco } from "./estado";
import { iasProntas } from "./ias";
import { EtapaBots } from "./EtapaBots";
import { EtapaComputador } from "./EtapaComputador";
import { EtapaConta } from "./EtapaConta";
import { EtapaIa } from "./EtapaIa";
import { EtapaTime } from "./EtapaTime";
import { etapaNaTela, etapasDe, primeiraTarefa, vizinhas, type EtapaNaTela } from "./sugestoes";
import "./Comeco.css";

export interface PropsDaEtapa {
  espaco: Espaco | null;
  palco: RefObject<PalcoRef | null>;
  /** segue para a próxima etapa; na última, abre o app */
  avancar: () => Promise<void>;
  /** aberta sozinha pelo cartão "Falta pouco": o botão volta para o app em vez de seguir */
  avulsa: boolean;
  ultima: boolean;
  administra: boolean;
}

/** Os programas logados na máquina são a assinatura de quem instalou: não servem para o time. */
export const valeContaDaMaquina = (espaco: Espaco | null, administra: boolean) => administra && espaco?.tipo === "pessoal";

export function Comeco() {
  const inicio = useConta((s) => s.inicio) as Inicio;
  const avulsa = useConta((s) => s.etapaAvulsa);
  const guardarComeco = useConta((s) => s.guardarComeco);
  const fecharEtapa = useConta((s) => s.fecharEtapa);
  const prepararFora = useConta((s) => s.prepararFora);
  const palco = useRef<PalcoRef>(null);
  const [terminando, setTerminando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const conta = inicio.conta;
  const administra = conta?.administraInstalacao ?? true;
  const espacoId = avulsa?.espacoId ?? espacoInicial(inicio);
  const espaco = inicio.espacos.find((e) => e.id === espacoId) ?? null;
  const etapa: EtapaNaTela = avulsa
    ? (avulsa.etapa as EtapaNaTela)
    : conta
      ? etapaNaTela(inicio.comeco?.etapa ?? "ia", administra)
      : "conta";
  const { antes, depois } = vizinhas(etapa, administra);
  const etapas = etapasDe(administra);

  const contaId = conta?.id;
  useEffect(() => {
    if (!contaId || !espacoId) return;
    prepararFora(espacoId);
    void carregarComeco(administra);
  }, [contaId, espacoId, administra, prepararFora]);
  useEffect(() => recomecar, []);

  // Quem lê com o leitor de tela, ou navega pelo teclado, começa a etapa nova pelo título dela.
  const coluna = useRef<HTMLElement>(null);
  const primeira = useRef(true);
  useEffect(() => {
    document.title = "Boas-vindas · Timobot";
    if (!primeira.current) coluna.current?.querySelector("h1")?.focus({ preventScroll: true });
    primeira.current = false;
    // Quem rola é a coluna no computador e a tela inteira no celular.
    coluna.current?.closest(".tb-com__lado")?.scrollTo({ top: 0 });
    coluna.current?.closest(".tb-com")?.scrollTo({ top: 0 });
    useComeco.setState({ fala: null });
  }, [etapa]);

  const avancar = async () => {
    setErro(null);
    if (avulsa) return fecharEtapa();
    if (depois !== "pronto") {
      await guardarComeco({ etapa: depois }).catch(() => undefined);
      return;
    }
    setTerminando(true);
    try {
      await abrirPrimeiraConversa(inicio, () => festejar(palco));
      await guardarComeco({ etapa: "pronto" });
    } catch (e) {
      setTerminando(false);
      setErro((e as Error).message);
    }
  };

  const props: PropsDaEtapa = { espaco, palco, avancar, avulsa: !!avulsa, ultima: depois === "pronto", administra };
  const posicao = etapas.indexOf(etapa) + 1;

  return (
    <div className="tb-com" aria-busy={terminando || undefined}>
      <div className="tb-com__lado">
        <div className="tb-com__marca">
          <RostoDoTimo tamanho={22} />
          <span>Timobot</span>
        </div>
        <main ref={coluna} className="tb-com__coluna" key={etapa} inert={terminando}>
          {!avulsa && (
            <p className="sr-only" aria-live="polite">
              Etapa {posicao} de {etapas.length}
            </p>
          )}
          {etapa === "conta" && <EtapaConta {...props} />}
          {etapa === "ia" && <EtapaIa {...props} />}
          {etapa === "bots" && <EtapaBots {...props} />}
          {etapa === "computador" && <EtapaComputador {...props} />}
          {etapa === "convites" && <EtapaTime {...props} />}
          <p className="tb-com__erro" role="alert">
            {erro}
          </p>
        </main>
        <footer className="tb-com__pe">
          {avulsa ? (
            <button type="button" className="tb-com__voltar" onClick={fecharEtapa}>
              Voltar ao app
            </button>
          ) : (
            <>
              {antes && (
                <button type="button" className="tb-com__voltar" disabled={terminando} onClick={() => void guardarComeco({ etapa: antes }).catch(() => undefined)}>
                  Voltar
                </button>
              )}
              <span>
                {posicao} de {etapas.length}
              </span>
            </>
          )}
        </footer>
      </div>
      <PalcoDoComeco etapa={etapa} espaco={espaco} administra={administra} palco={palco} euId={conta?.id ?? ""} />
    </div>
  );
}

function PalcoDoComeco({
  etapa,
  espaco,
  administra,
  palco,
  euId,
}: {
  etapa: EtapaNaTela;
  espaco: Espaco | null;
  administra: boolean;
  palco: RefObject<PalcoRef | null>;
  euId: string;
}) {
  const s = useComeco();
  const semIa = s.motores !== null && iasProntas(s.motores, s.chaves, valeContaDaMaquina(espaco, administra)).length === 0;
  // Só dorme na etapa que fala disso; nas outras, um bot dormindo contaria a história errada.
  const dormindo = etapa === "ia" && (s.motores === null || semIa);
  const fala = etapa === "computador" ? null : s.fala;
  // O balão sai do lugar da etiqueta: enquanto o Timo fala, quem ele é já está dito.
  const personagens = useMemo(
    () => elencoDoComeco(etapa, s, dormindo).map((p, i) => (i === 0 && fala ? { ...p, nome: undefined } : p)),
    [etapa, s, dormindo, fala],
  );

  const caixa = s.caixa;
  const comComputador = etapa === "computador" && caixa && caixa.situacao !== "sem_docker";
  return (
    <div className="tb-com__palco">
      <Palco
        modo="painel"
        ref={palco}
        personagens={personagens}
        fala={fala}
        computador={comComputador ? { andamento: caixa.situacao === "preparando" ? caixa.andamento : 0, pronto: caixa.situacao === "pronta" } : null}
        vagas={etapa === "convites" ? 3 : 0}
        pessoas={etapa === "convites" ? pessoasNoPalco(s.pessoas, euId) : []}
      />
    </div>
  );
}

/** Deixa a primeira tarefa escrita no campo do Timo e o endereço apontado para a conversa dele. */
async function abrirPrimeiraConversa(inicio: Inicio, antes: () => Promise<void>) {
  const estado = await api.estado();
  const timo = estado.bots.find((b) => b.principal) ?? estado.bots[0];
  const espacoId = espacoInicial(inicio);
  // Nome e relógio são do espaço: num espaço do time, quem chega não muda os dos outros.
  const meu = inicio.espacos.find((e) => e.id === espacoId)?.tipo === "pessoal";
  await api.atualizarPreferencias({
    ...(meu && inicio.conta ? { nome: inicio.conta.nome, fuso: fusoDaqui() ?? estado.preferencias.fuso } : {}),
    boasVindasFeitas: true,
  });
  // Quem chega num time que já conversa com o Timo encontra o campo vazio.
  const jaConversam = !meu && timo ? (await api.mensagens(timo.id)).mensagens.some((m) => m.autor === "voce") : false;
  if (timo && !timo.rascunho && !jaConversam) await api.salvarRascunho(timo.id, primeiraTarefa(inicio.comeco?.areas ?? []));
  await antes();
  if (timo && espacoId) irPara({ tela: "espaco", espacoId, conversaId: timo.id }, { trocar: true });
}

/** Confere de tempos em tempos o preparo do computador, enquanto a etapa está aberta. */
export function useCaixaAoVivo(ativo: boolean) {
  const situacao = useComeco((s) => s.caixa?.situacao);
  useEffect(() => {
    if (!ativo || situacao !== "preparando") return;
    const relogio = window.setInterval(() => {
      central.computador().then((caixa) => useComeco.setState({ caixa }), () => undefined);
    }, 2000);
    return () => window.clearInterval(relogio);
  }, [ativo, situacao]);
}
