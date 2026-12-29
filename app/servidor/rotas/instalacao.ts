// Versão nova e conferência da instalação. São rotas da central: só quem administra a instalação.
import path from "node:path";
import type { Context, Hono } from "hono";
import type { AmbienteDaCentral } from "../central/app.ts";
import { Atualizador, modoDe, pastaDaInstalacao, Recusa } from "../central/atualizacao-da-tela.ts";
import type { Central, Dentro } from "../central/central.ts";
import { ErroDaCentral } from "../central/comum.ts";
import { conferirInstalacao } from "../central/conferir.ts";

type Contexto = Context<AmbienteDaCentral>;

const PASTA_DO_PROGRAMA = path.resolve(import.meta.dirname, "../..");

/** Quantos bots estão no meio de uma tarefa, em todos os espaços abertos. */
export function botsTrabalhando(central: Central): number {
  return central.espacos.listar().reduce((soma, { id }) => {
    const bots = central.ligados.agora(id)?.repoBots.listar() ?? [];
    return soma + bots.filter((b) => b.estado !== "parado" && b.estado !== "erro").length;
  }, 0);
}

export function registrarRotasDaVersao(
  app: Hono<AmbienteDaCentral>,
  central: Central,
  daInstalacao: (c: Contexto) => Dentro,
  lerCorpo: (c: Contexto) => Promise<Record<string, unknown>>,
): void {
  const { config } = central;
  const atualizador = new Atualizador({
    pastaDados: config.pastaDados,
    get porta() {
      return Number(process.env.TIMOBOT_PORTA) || config.porta;
    },
    versao: config.versao,
    arquivoDaChave: config.caminhoChaveCofre,
    pastaPrograma: PASTA_DO_PROGRAMA,
  });
  const recusar = (erro: unknown) => (erro instanceof Recusa ? new ErroDaCentral(409, erro.message) : erro);

  app.get("/instalacao/versao", async (c) => {
    daInstalacao(c);
    return c.json(await atualizador.estado());
  });
  app.post("/instalacao/versao/procurar", async (c) => {
    daInstalacao(c);
    await atualizador.conferir();
    return c.json(await atualizador.estado());
  });
  app.patch("/instalacao/versao", async (c) => {
    daInstalacao(c);
    const { procurar, chave } = await lerCorpo(c);
    try {
      await atualizador.ajustar({
        procurar: typeof procurar === "boolean" ? procurar : undefined,
        chave: typeof chave === "string" || chave === null ? chave : undefined,
      });
    } catch (erro) {
      throw recusar(erro);
    }
    return c.json(await atualizador.estado());
  });
  app.post("/instalacao/versao/atualizar", async (c) => {
    const quem = daInstalacao(c);
    const { mesmoOcupado } = await lerCorpo(c);
    const ocupados = botsTrabalhando(central);
    if (ocupados && mesmoOcupado !== true) {
      return c.json({ ...(await atualizador.estado()), ocupados });
    }
    try {
      await atualizador.atualizar();
    } catch (erro) {
      throw recusar(erro);
    }
    central.auditoria.registrar("mandou atualizar o Timobot", { contaId: quem.conta.id });
    return c.json(await atualizador.estado(), 202);
  });

  app.get("/instalacao/conferir", async (c) => {
    daInstalacao(c);
    return c.json(
      await conferirInstalacao({
        versao: config.versao,
        pastaDados: config.pastaDados,
        porta: Number(process.env.TIMOBOT_PORTA) || config.porta,
        codigo: central.codigoDaInstalacao,
        endereco: config.endereco,
        modo: modoDe(PASTA_DO_PROGRAMA, process.env),
        pastaApp: pastaDaInstalacao(PASTA_DO_PROGRAMA),
        novaVersao: (await atualizador.estado()).nova?.versao ?? null,
      }),
    );
  });
}
