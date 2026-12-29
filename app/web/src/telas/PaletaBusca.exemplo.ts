import type { AchadoNaBusca } from "@comum/paravoce";
import { useLoja } from "@/estado/loja";
import { textoDePrevia } from "@/estado/util";
import { semAcento } from "./CampoMensagem.logica";

/** No modo de exemplo não há servidor: procura no que está na tela, com a mesma cara do servidor. */
export function procurarNoExemplo(q: string, conversaId: string | null, antes: string | undefined, limite: number): AchadoNaBusca[] {
  const { mensagensPorConversa, bots, conversas } = useLoja.getState();
  const termos = semAcento(q).split(/\s+/).filter(Boolean);
  const todos = Object.entries(mensagensPorConversa)
    .filter(([id]) => !conversaId || id === conversaId)
    .flatMap(([, lista]) => lista)
    .filter((m) => m.tipo !== "evento" && m.tipo !== "aprovacao")
    .sort((a, b) => b.criadaEm.localeCompare(a.criadaEm))
    .flatMap<AchadoNaBusca>((m) => {
      const texto = textoDePrevia([m.texto, ...m.anexos.map((a) => a.nome)].join(" "));
      // Sem acento a contagem de letras muda pouco em português, e aqui é só para ver a tela.
      const plano = semAcento(texto);
      if (!termos.every((t) => plano.includes(t))) return [];
      const em = plano.indexOf(termos[termos.length - 1]);
      const fim = em + termos[termos.length - 1].length;
      const extra = conversas.find((c) => c.id === m.conversaId);
      return [
        {
          conversaTitulo: extra?.titulo ?? null,
          arquivadaEm: extra?.arquivadaEm ?? null,
          mensagemId: m.id,
          conversaId: m.conversaId,
          botId: extra?.botId ?? m.botId,
          autor: m.autor,
          autorNome: m.autor === "bot" ? (bots.find((b) => b.id === m.botId)?.nome ?? "Bot") : (m.pessoa?.nome ?? "Você"),
          trecho: `${texto.slice(0, em)}\u0001${texto.slice(em, fim)}\u0002${texto.slice(fim, fim + 80)}`,
          criadaEm: m.criadaEm,
        },
      ];
    });
  const desde = antes ? todos.findIndex((a) => a.mensagemId === antes) + 1 : 0;
  return todos.slice(desde, desde + limite);
}
