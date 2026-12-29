import type { Hono } from "hono";
import {
  type Conferencia,
  cronParaFrase,
  fraseParaCron,
  fusoValido,
  type Gatilho,
  proximasExecucoes,
  validarCron,
  quandoDoGatilho,
} from "../../compartilhado/rotina.ts";
import { emailRecomeca, validarEmail } from "../../compartilhado/email.ts";
import { validarPastaRelativa } from "../gatilhos/arquivo.ts";
import { validarConferencia } from "../gatilhos/conferencia.ts";
import { validarEncadeamentoRotina } from "../gatilhos/encadeamento.ts";
import type { RepoRotinas } from "../dados/rotinas.ts";
import { type AmbienteDoEspaco, pessoaDe } from "./ambiente.ts";
import { type DependenciasRotas, lerCorpoJson } from "./comum.ts";

interface CorpoRotina {
  nome?: string;
  instrucoes?: string;
  cron?: string;
  fuso?: string;
  quando?: string;
  ativa?: boolean;
  gatilho?: Gatilho;
  conferencia?: Conferencia | null;
  pausadaPor?: string | null;
  regenerarChamada?: boolean;
}

function validarGatilho(
  gatilho: Gatilho,
  rotinaId: string | null,
  repoRotinas: RepoRotinas,
  contasEmail: Array<{ id: string; endereco: string }>,
): { ok: true; normalizado: Gatilho; descricaoPadrao: string } | { ok: false; erro: string } {
  switch (gatilho.tipo) {
    case "horario":
      return { ok: true, normalizado: { tipo: "horario" }, descricaoPadrao: "" };
    case "chamada":
      return { ok: true, normalizado: { tipo: "chamada" }, descricaoPadrao: quandoDoGatilho({ tipo: "chamada" }) };
    case "email": {
      const check = validarEmail(gatilho, contasEmail);
      if (!check.ok) return check;
      return {
        ok: true,
        normalizado: check.normalizado,
        descricaoPadrao: quandoDoGatilho(check.normalizado),
      };
    }
    case "canal": {
      const canalId = typeof gatilho.canalId === "string" ? gatilho.canalId.trim() : "";
      if (!canalId) return { ok: false, erro: "Escolha o canal que vai disparar esta rotina." };
      const contem = typeof gatilho.contem === "string" && gatilho.contem.trim() ? gatilho.contem.trim() : null;
      const normalizado = { tipo: "canal", canalId, contem } as const;
      return { ok: true, normalizado, descricaoPadrao: quandoDoGatilho(normalizado) };
    }
    case "rotina": {
      const check = validarEncadeamentoRotina(repoRotinas, rotinaId, gatilho.rotinaId ?? "");
      if (!check.ok) return check;
      const normalizado = { tipo: "rotina", rotinaId: check.origem.id } as const;
      return { ok: true, normalizado, descricaoPadrao: quandoDoGatilho(normalizado, check.origem.nome) };
    }
    case "arquivo": {
      const check = validarPastaRelativa(gatilho.pasta ?? "");
      if (!check.ok) return check;
      const normalizado = { tipo: "arquivo", pasta: check.normalizada } as const;
      return { ok: true, normalizado, descricaoPadrao: quandoDoGatilho(normalizado) };
    }
    default:
      return { ok: false, erro: "Tipo de gatilho inválido." };
  }
}

export function registrarRotinas(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  const repoRotinas = deps.repoConhecimento.rotinas;

  api.get("/bots/:id/rotinas", (c) => {
    const botId = c.req.param("id");
    if (!deps.repoBots.buscar(botId)) return c.json({ erro: "Bot não encontrado." }, 404);
    return c.json(repoRotinas.listar(botId));
  });

  api.post("/bots/:id/rotinas", async (c) => {
    const botId = c.req.param("id");
    if (!deps.repoBots.buscar(botId)) return c.json({ erro: "Bot não encontrado." }, 404);
    const body = (await lerCorpoJson(c.req.raw)) as CorpoRotina | null;
    if (!body?.nome?.trim()) {
      return c.json({ erro: "Informe um nome para a rotina." }, 400);
    }

    const gatilhoEntrada: Gatilho = body.gatilho ?? { tipo: "horario" };
    const contasEmail = deps.gerenteEmail?.listarContas() ?? deps.agendador.email()?.listarContas() ?? [];
    const valGatilho = validarGatilho(gatilhoEntrada, null, repoRotinas, contasEmail);
    if (!valGatilho.ok) return c.json({ erro: valGatilho.erro }, 400);

    const valConf = validarConferencia(body.conferencia);
    if (!valConf.ok) return c.json({ erro: valConf.erro }, 400);

    const fuso = body.fuso?.trim() || deps.repoBots.obterPreferencias().fuso || "America/Sao_Paulo";
    if (!fusoValido(fuso)) return c.json({ erro: "Fuso horário inválido." }, 400);

    let cron = body.cron?.trim() ?? "";
    let quando = body.quando?.trim() ?? "";

    if (valGatilho.normalizado.tipo === "horario") {
      if (!cron && quando) {
        const parsed = fraseParaCron(quando, fuso);
        if (!parsed.ok) return c.json({ erro: parsed.erro }, 400);
        cron = parsed.cron;
        quando = parsed.quando;
      }
      if (!cron) return c.json({ erro: "Informe o horário ou a expressão cron da rotina." }, 400);
      try {
        validarCron(cron, fuso);
      } catch (erro) {
        return c.json({ erro: erro instanceof Error ? erro.message : "Cron inválido." }, 400);
      }
      if (!quando) quando = cronParaFrase(cron);
    } else {
      cron = cron || "0 9 * * *";
      quando = quando || valGatilho.descricaoPadrao;
    }

    const criada = repoRotinas.criar({
      botId,
      nome: body.nome,
      instrucoes: body.instrucoes ?? "",
      cron,
      fuso,
      quando,
      ativa: body.ativa !== false,
      gatilho: valGatilho.normalizado,
      conferencia: body.conferencia ?? null,
      criadaPor: pessoaDe(c)?.conta.id ?? null,
    });
    const agendada = deps.agendador.agendar(criada);
    // Nunca vaza o endereço secreto de chamada no evento broadcast do WebSocket.
    deps.barramento.emitir({ tipo: "rotina", rotina: { ...agendada, enderecoChamada: null } });
    return c.json(agendada, 201);
  });

  api.patch("/rotinas/:id", async (c) => {
    const id = c.req.param("id");
    // Lido depois do corpo, sem espera até gravar: outra aba não é desfeita pelo que estava aqui antes.
    const body = (await lerCorpoJson(c.req.raw)) as CorpoRotina | null;
    const atual = repoRotinas.buscar(id);
    if (!atual) return c.json({ erro: "Rotina não encontrada." }, 404);
    if (!body) return c.json({ erro: "Corpo JSON inválido." }, 400);

    const gatilhoEntrada = body.gatilho ?? atual.gatilho;
    const contasEmail = deps.gerenteEmail?.listarContas() ?? deps.agendador.email()?.listarContas() ?? [];
    const valGatilho = validarGatilho(gatilhoEntrada, id, repoRotinas, contasEmail);
    if (!valGatilho.ok) return c.json({ erro: valGatilho.erro }, 400);

    if (body.conferencia !== undefined) {
      const valConf = validarConferencia(body.conferencia);
      if (!valConf.ok) return c.json({ erro: valConf.erro }, 400);
    }

    const fusoFinal = body.fuso !== undefined ? body.fuso.trim() : atual.fuso;
    if (!fusoValido(fusoFinal)) return c.json({ erro: "Fuso horário inválido." }, 400);

    let cronFinal = body.cron !== undefined ? body.cron.trim() : atual.cron;
    let quandoFinal = body.quando !== undefined ? body.quando.trim() : atual.quando;

    if (valGatilho.normalizado.tipo === "horario") {
      if (body.cron === undefined && body.quando !== undefined && body.quando.trim()) {
        const parsed = fraseParaCron(body.quando, fusoFinal);
        if (parsed.ok) {
          cronFinal = parsed.cron;
          quandoFinal = parsed.quando;
        } else if (quandoFinal !== atual.quando) {
          // Gravar a frase sem mudar o horário faria a tela prometer o que não vai acontecer.
          return c.json({ erro: parsed.erro }, 400);
        }
      }
      if (body.cron !== undefined || body.fuso !== undefined || body.gatilho?.tipo === "horario") {
        try {
          validarCron(cronFinal, fusoFinal);
        } catch (erro) {
          return c.json({ erro: erro instanceof Error ? erro.message : "Cron inválido." }, 400);
        }
      }
      if (body.cron !== undefined && body.quando === undefined) {
        quandoFinal = cronParaFrase(cronFinal);
      }
    } else if (body.gatilho && body.quando === undefined) {
      quandoFinal = valGatilho.descricaoPadrao;
    }

    const atualizada = repoRotinas.atualizar(id, {
      nome: body.nome,
      instrucoes: body.instrucoes,
      cron: cronFinal,
      fuso: fusoFinal,
      quando: quandoFinal,
      ativa: body.ativa,
      gatilho: valGatilho.normalizado,
      conferencia: body.conferencia,
      pausadaPor: body.pausadaPor,
      regenerarChamada: body.regenerarChamada,
      escritaPor: pessoaDe(c)?.conta.id ?? null,
    })!;
    if (emailRecomeca(atual, atualizada)) repoRotinas.salvarMarcaEmail(id, null);
    // O que esperava na fila era do gatilho antigo.
    if (atual.gatilho.tipo !== atualizada.gatilho.tipo) deps.agendador.fila.limparRotina(id);
    const agendada = deps.agendador.agendar(atualizada);
    deps.barramento.emitir({ tipo: "rotina", rotina: { ...agendada, enderecoChamada: null } });
    return c.json(agendada);
  });

  api.delete("/rotinas/:id", (c) => {
    const id = c.req.param("id");
    deps.agendador.desagendar(id);
    const removida = repoRotinas.remover(id);
    if (!removida) return c.json({ erro: "Rotina não encontrada." }, 404);
    deps.barramento.emitir({ tipo: "rotina.removida", id, botId: removida.botId });
    return c.json({ ok: true });
  });

  api.get("/rotinas/:id/execucoes", (c) => {
    const id = c.req.param("id");
    if (!repoRotinas.buscar(id)) return c.json({ erro: "Rotina não encontrada." }, 404);
    const limiteParam = Number.parseInt(c.req.query("limite") ?? "100", 10);
    const limite = Number.isFinite(limiteParam) ? limiteParam : 100;
    return c.json(repoRotinas.listarExecucoes(id, limite));
  });

  api.post("/rotinas/:id/rodar", async (c) => {
    const id = c.req.param("id");
    const rotina = repoRotinas.buscar(id);
    if (!rotina) return c.json({ erro: "Rotina não encontrada." }, 404);
    if (deps.agendador.estaRodando(id)) {
      return c.json({ erro: "Esta rotina já está rodando agora." }, 409);
    }

    const body = (await lerCorpoJson(c.req.raw)) as { aguardar?: boolean } | null;

    if (deps.agendador.temServicos()) {
      if (body?.aguardar) {
        const res = await deps.agendador.executarAgora(id);
        if (!res.ok) return c.json({ erro: res.erro }, res.status);
        return c.json(
          {
            ok: true,
            resultado: res.execucao.resultado,
            texto: res.execucao.texto,
            rodadaId: res.execucao.rodadaId,
            mensagemId: res.execucao.mensagemId,
            execucao: res.execucao,
          },
          202,
        );
      }
      void deps.agendador.executarAgora(id);
      return c.json({ ok: true, resultado: "iniciada", texto: "Rotina iniciada.", rodadaId: null, mensagemId: null }, 202);
    }

    // Fallback enquanto o integrador não ligou `ServicosDeRotinas` em `espaco.ts`.
    const rodada = deps.rodadas.enfileirar({
      conversaId: rotina.botId,
      botId: rotina.botId,
      origem: "rotina",
      rotinaId: rotina.id,
      rotina,
      mensagem: `Execute a rotina "${rotina.nome}".\n\nInstruções:\n${rotina.instrucoes}`,
    });
    return c.json(
      {
        ...rodada,
        ok: true,
        resultado: "iniciada",
        texto: "Rotina enfileirada para execução.",
        rodadaId: rodada.id,
        mensagemId: null,
      },
      202,
    );
  });

  api.post("/rotinas/:id/testar-conferencia", async (c) => {
    const id = c.req.param("id");
    const rotina = repoRotinas.buscar(id);
    if (!rotina) return c.json({ erro: "Rotina não encontrada." }, 404);
    const body = (await lerCorpoJson(c.req.raw)) as { conferencia?: Conferencia } | null;
    const conf = body?.conferencia ?? rotina.conferencia;
    if (!conf) return c.json({ erro: "Esta rotina não tem conferência configurada." }, 400);
    const res = await deps.agendador.testarConferencia(rotina.botId, conf, rotina.id);
    return c.json(res);
  });

  api.post("/rotinas/testar-conferencia", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as { botId?: string; conferencia?: Conferencia } | null;
    if (!body?.botId || !body.conferencia) {
      return c.json({ erro: "Informe o bot e os dados da conferência." }, 400);
    }
    if (!deps.repoBots.buscar(body.botId)) return c.json({ erro: "Bot não encontrado." }, 404);
    const res = await deps.agendador.testarConferencia(body.botId, body.conferencia);
    return c.json(res);
  });

  api.post("/rotinas/:id/regenerar-chamada", (c) => {
    const id = c.req.param("id");
    const atual = repoRotinas.buscar(id);
    if (!atual) return c.json({ erro: "Rotina não encontrada." }, 404);
    if (atual.gatilho.tipo !== "chamada") {
      return c.json({ erro: "Esta rotina não usa chamada externa." }, 400);
    }
    const atualizada = repoRotinas.atualizar(id, { regenerarChamada: true })!;
    deps.barramento.emitir({ tipo: "rotina", rotina: { ...atualizada, enderecoChamada: null } });
    return c.json(atualizada);
  });

  api.post("/rotinas/interpretar-horario", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as { texto?: string; fuso?: string } | null;
    const fuso = body?.fuso?.trim() || deps.repoBots.obterPreferencias().fuso || "America/Sao_Paulo";
    if (!fusoValido(fuso)) return c.json({ erro: "Fuso horário inválido." }, 400);
    const parsed = fraseParaCron(body?.texto ?? "", fuso);
    if (!parsed.ok) return c.json({ erro: parsed.erro }, 400);
    const proximas = proximasExecucoes(parsed.cron, fuso, 3).map((d) => d.toISOString());
    return c.json({ ...parsed, fuso, proximas });
  });
}
