import type { Bot, Esforco } from "@comum/tipos";
import { mudarEsforcoPadrao, mudarPadrao, useFontes } from "@/estado/ia";
import { useLoja } from "@/estado/loja";
import { alcanca, usePapel } from "@/telas/ajustes/papel";
import { EscolherIa } from "./EscolherIa";
import { escolhaDoEspaco, novaIaDoBot, segueOEspaco, type EscolhaDeIa } from "./regras";

function useLigarOutra() {
  const podeLigar = alcanca(usePapel(), "admin");
  return podeLigar ? () => useLoja.setState({ paginaBotAbertaId: null, modalConfiguracoes: "ia" }) : undefined;
}

/** A IA de um bot. No automático ele segue a do espaço, e muda junto com ela. */
export function SeletorDeIa({ bot }: { bot: Bot }) {
  const fontes = useFontes();
  const motores = useLoja((s) => s.motores);
  const p = useLoja((s) => s.preferencias);
  const atualizarBot = useLoja((s) => s.atualizarBot);
  const aoLigarOutra = useLigarOutra();
  const seguindo = segueOEspaco(bot, p);
  const espaco = escolhaDoEspaco(p);

  const escolher = (e: EscolhaDeIa | null) => void atualizarBot(bot.id, novaIaDoBot(bot, e, p, fontes ?? []));

  return (
    <EscolherIa
      rotulo={`IA de ${bot.nome}`}
      fontes={fontes}
      motores={motores}
      valor={{ ...(seguindo ? espaco : bot), esforco: bot.esforco ?? (bot.motor === p.motorPadrao ? p.esforcoPadrao : null) }}
      espaco={{ escolha: espaco, seguindo }}
      aoEscolher={escolher}
      aoMudarEsforco={(esforco: Esforco) => void atualizarBot(bot.id, { esforco })}
      aoLigarOutra={aoLigarOutra}
    />
  );
}

/** A IA que vale para quem está no automático e para os bots novos. Só quem administra muda. */
export function SeletorDaIaDoEspaco({ desabilitado }: { desabilitado?: boolean }) {
  const fontes = useFontes();
  const motores = useLoja((s) => s.motores);
  const p = useLoja((s) => s.preferencias);
  const notificar = useLoja((s) => s.notificar);
  const aoLigarOutra = useLigarOutra();
  const avisar = (e: unknown) => notificar("A IA do espaço não mudou", e instanceof Error ? e.message : "Tente de novo.");

  return (
    <EscolherIa
      rotulo="IA dos bots"
      fontes={fontes}
      motores={motores}
      valor={{ ...escolhaDoEspaco(p), esforco: p.esforcoPadrao }}
      aoEscolher={(e) => e && void mudarPadrao(e, fontes ?? []).catch(avisar)}
      aoMudarEsforco={(e) => void mudarEsforcoPadrao(e).catch(avisar)}
      aoLigarOutra={aoLigarOutra}
      desabilitado={desabilitado}
    />
  );
}
