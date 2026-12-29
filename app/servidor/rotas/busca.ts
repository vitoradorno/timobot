import type { Hono } from "hono";
import type { AchadoNaBusca } from "../../compartilhado/paravoce.ts";
import { IndiceDeBusca, type LinhaAchada } from "../dados/busca.ts";
import { type AmbienteDoEspaco, pessoaDe } from "./ambiente.ts";
import type { DependenciasRotas } from "./comum.ts";

const POR_PAGINA = 30;

function quemEscreveu(deps: DependenciasRotas, linha: LinhaAchada, contaId: string | null): string {
  if (linha.autor === "bot") return (linha.botId && deps.repoBots.buscar(linha.botId)?.nome) || "Bot";
  if (linha.autor === "sistema") return "Timobot";
  if (linha.canal) return deps.repoMensagens.buscar(linha.mensagemId)?.canal?.contato || "Contato";
  if (!linha.pessoaId || linha.pessoaId === contaId) return "Você";
  return deps.repoMensagens.buscar(linha.mensagemId)?.pessoa?.nome ?? "Alguém do time";
}

/** O índice é o que o espaço ligou no repositório de mensagens. */
export function indiceDe(deps: DependenciasRotas): IndiceDeBusca | null {
  return deps.repoMensagens.gancho instanceof IndiceDeBusca ? deps.repoMensagens.gancho : null;
}

export function registrarBusca(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  api.get("/busca/mensagens", (c) => {
    const contaId = pessoaDe(c)?.conta.id ?? null;
    const indice = indiceDe(deps);
    if (!indice) return c.json([]);
    const achados: AchadoNaBusca[] = indice
      .procurar((c.req.query("q") ?? "").slice(0, 200), {
        conversaId: c.req.query("conversa") || undefined,
        antes: c.req.query("antes") || undefined,
        limite: POR_PAGINA,
      })
      .map((l) => ({
        mensagemId: l.mensagemId,
        conversaId: l.conversaId,
        botId: l.botId,
        conversaTitulo: l.conversaTitulo,
        arquivadaEm: l.arquivadaEm,
        autor: l.autor,
        autorNome: quemEscreveu(deps, l, contaId),
        trecho: l.trecho,
        criadaEm: l.criadaEm,
      }));
    return c.json(achados);
  });

  api.get("/busca", (c) => {
    const q = (c.req.query("q") ?? "").trim();
    if (!q) {
      return c.json({ mensagens: [], bots: [], memorias: [], habilidades: [], itens: [], rotinas: [] });
    }
    const qLower = q.toLowerCase();
    const bots = deps.repoBots
      .listar().filter((b) => !b.oculto)
      .filter(
        (b) =>
          b.nome.toLowerCase().includes(qLower) ||
          b.resumo.toLowerCase().includes(qLower) ||
          b.instrucoes.toLowerCase().includes(qLower),
      );

    return c.json({
      mensagens: deps.repoMensagens.buscarPorTexto(q),
      bots,
      memorias: deps.repoConhecimento.buscarMemorias(q),
      habilidades: deps.repoConhecimento.buscarHabilidades(q),
      itens: deps.biblioteca.listar({ busca: q }),
      rotinas: deps.repoConhecimento.buscarRotinas(q),
    });
  });
}
