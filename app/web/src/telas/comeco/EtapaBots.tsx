import { useRef, useState } from "react";
import { AREAS_DE_TRABALHO } from "@comum/contas";
import type { ModeloBot } from "@comum/tipos";
import { AvatarBot } from "@/componentes/AvatarBot";
import { Chave } from "@/componentes/Chave";
import { api } from "@/estado/api";
import { useConta } from "@/estado/conta";
import type { PropsDaEtapa } from "./Comeco";
import { useComeco } from "./estado";
import { Acoes, Pergunta } from "./Pergunta";
import { MAXIMO_DE_BOTS, primeiroDaArea, sugerirBots } from "./sugestoes";

const SEM_AREAS: string[] = [];

export function EtapaBots({ espaco, avancar, avulsa, ultima }: PropsDaEtapa) {
  const areas = useConta((s) => s.inicio?.comeco?.areas ?? SEM_AREAS);
  const guardarComeco = useConta((s) => s.guardarComeco);
  const { modelos, bots, ligados, criados } = useComeco();
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  /** quem subiu por causa da área, e não por escolha da pessoa: desmarcou a área, ele desce */
  const chamados = useRef(new Map<string, string>());

  const deOutraVez = new Set(bots.flatMap((b) => (b.modeloOrigem && !Object.values(criados).includes(b.id) ? [b.modeloOrigem] : [])));
  const lista = modelos ? sugerirBots(modelos, areas, ligados) : null;
  const cheio = ligados.length >= MAXIMO_DE_BOTS;

  const ligar = (m: ModeloBot, sim: boolean) => {
    const atuais = useComeco.getState().ligados;
    useComeco.setState({
      ligados: sim ? [...atuais, m.id] : atuais.filter((id) => id !== m.id),
      fala: sim ? `${m.nome} chegou!` : null,
    });
  };

  const marcar = (area: string) => {
    const tem = areas.includes(area);
    void guardarComeco({ areas: tem ? areas.filter((a) => a !== area) : [...areas, area] }).catch(() => undefined);
    if (!modelos) return;
    if (tem) {
      const id = chamados.current.get(area);
      chamados.current.delete(area);
      const m = modelos.find((x) => x.id === id);
      if (m && ligados.includes(m.id)) ligar(m, false);
      return;
    }
    const id = primeiroDaArea(modelos, area, [...ligados, ...deOutraVez]);
    const m = modelos.find((x) => x.id === id);
    if (m && !cheio) {
      chamados.current.set(area, m.id);
      ligar(m, true);
    }
  };

  const seguir = async () => {
    setErro(null);
    setEnviando(true);
    try {
      await acertarBots();
      await avancar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  };

  const doTime = espaco?.tipo === "time";
  return (
    <>
      <Pergunta titulo="O que você faz?">
        {doTime ? `Os bots que você ligar entram em ${espaco.nome}, para o time todo.` : "Marque o que combina e escolha quem trabalha com você."}
      </Pergunta>

      <div className="tb-com__areas" role="group" aria-label="Áreas de trabalho">
        {AREAS_DE_TRABALHO.map((a) => (
          <button key={a.id} type="button" className="tb-com__area" aria-pressed={areas.includes(a.id)} onClick={() => marcar(a.id)}>
            {a.rotulo}
          </button>
        ))}
      </div>

      <div className="tb-com__lista tb-com__bots" aria-busy={lista === null}>
        {lista === null &&
          [0, 1, 2, 3].map((i) => (
            <div key={i} className="tb-com__bot">
              <i className="tb-com__osso" style={{ width: 34, height: 34, borderRadius: "50%" }} />
              <span className="tb-com__ia-textos">
                <i className="tb-com__osso" style={{ width: 70, height: 13 }} />
                <i className="tb-com__osso" style={{ width: 240 - i * 22, height: 12, marginTop: 6 }} />
              </span>
            </div>
          ))}
        {lista?.length === 0 && <p className="tb-com__nada">Os modelos não abriram. Siga em frente e escolha os bots depois.</p>}
        {lista?.map((m) => {
          const jaEsta = deOutraVez.has(m.id);
          const ligado = ligados.includes(m.id);
          return (
            <div key={m.id} className="tb-com__bot">
              <AvatarBot forma={m.forma} cor={m.cor} tamanho={34} humor={ligado ? "atento" : "descanso"} />
              <span className="tb-com__ia-textos">
                <strong>{m.nome}</strong>
                <span>{m.resumo}</span>
              </span>
              {jaEsta ? (
                <span className="tb-com__ja">{doTime ? "Já está no time" : "Já está aqui"}</span>
              ) : (
                <Chave ligada={ligado} aoMudar={(v) => ligar(m, v)} rotulo={`Chamar ${m.nome}`} desabilitada={!ligado && cheio} />
              )}
            </div>
          );
        })}
      </div>
      <p className="tb-com__nota">
        {cheio ? `${MAXIMO_DE_BOTS} já é um bom começo. Dá para chamar mais gente depois.` : "Dá para mudar tudo depois: nome, jeito e o que cada um sabe."}
      </p>
      {erro && (
        <p className="tb-com__erro" role="alert">
          {erro}
        </p>
      )}

      <Acoes
        principal={avulsa ? "Pronto" : ultima ? "Abrir o Timobot" : "Continuar"}
        enviando={enviando}
        rotuloEnviando="Chamando os bots"
        aoSeguir={() => void seguir()}
      />
    </>
  );
}

/** Cria quem foi ligado e desfaz quem foi criado agora há pouco e desligado na volta. */
async function acertarBots() {
  const { ligados, criados, bots } = useComeco.getState();
  for (const [modelo, botId] of Object.entries(criados)) {
    if (ligados.includes(modelo)) continue;
    await api.excluirBot(botId);
    useComeco.setState((s) => {
      const { [modelo]: _, ...resto } = s.criados;
      return { criados: resto, bots: s.bots.filter((b) => b.id !== botId) };
    });
  }
  for (const modelo of ligados) {
    if (criados[modelo] || bots.some((b) => b.modeloOrigem === modelo)) continue;
    const bot = await api.importarModelo(modelo);
    useComeco.setState((s) => ({ criados: { ...s.criados, [modelo]: bot.id }, bots: [...s.bots, bot] }));
  }
}
