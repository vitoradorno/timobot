import type { Hono } from "hono";
import type { Preferencias } from "../../compartilhado/tipos.ts";
import { registrarChaves } from "./chaves.ts";
import { type AmbienteDoEspaco, pessoaDe, temPapel } from "./ambiente.ts";
import { type DependenciasRotas, lerCorpoJson } from "./comum.ts";

/** Preferências que mudam o trabalho de todos os bots do espaço, e não só a tela de quem mexeu. */
const DO_ESPACO_TODO: Array<keyof Preferencias> = [
  "motorPadrao",
  "modeloPadrao",
  "esforcoPadrao",
  "reservas",
  "trocaAutomatica",
  "autoRevisao",
  "travaDeDados",
  "segundaIa",
  "iniciativaMinutos",
];

export function registrarMotores(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  registrarChaves(api, deps);
  const aposEntrar = async () => {
    await deps.motores.detectarTodos();
    deps.rodadas.pausas.voltou("antigravity/conta");
  };
  api.use("/motores/antigravity/*", async (c, next) => {
    const pessoa = pessoaDe(c);
    if (!deps.config.contaDaMaquina || (pessoa && !pessoa.conta.administraInstalacao)) {
      return c.json({ erro: "Use o espaço pessoal de quem administra a instalação." }, 403);
    }
    await next();
  });
  api.post("/motores/antigravity/entrar", async (c) => {
    try {
      const resultado = await deps.motores.antigravity.entrar();
      if ("feito" in resultado) await aposEntrar();
      return c.json(resultado);
    } catch {
      return c.json({ erro: "Não consegui abrir a entrada do Google. Confira a instalação do Antigravity." }, 400);
    }
  });
  api.post("/motores/antigravity/concluir", async (c) => {
    const dados = await lerCorpoJson(c.req.raw) as { codigo?: unknown } | null;
    if (typeof dados?.codigo !== "string" || !dados.codigo.trim()) return c.json({ erro: "Cole o código do Google." }, 400);
    try {
      await deps.motores.antigravity.concluirEntrada(dados.codigo.trim());
      await aposEntrar();
      return c.json({ feito: true });
    } catch {
      return c.json({ erro: "Não consegui confirmar a entrada. Confira o código ou entre de novo." }, 400);
    }
  });
  api.post("/motores/antigravity/cancelar", (c) => {
    deps.motores.antigravity.cancelarEntrada();
    return c.json({ ok: true });
  });

  api.get("/motores", (c) => c.json(deps.motores.estadosAtuais()));
  api.post("/motores/atualizar", async (c) => {
    const atualizados = await deps.motores.detectarTodos();
    return c.json(atualizados);
  });

  api.patch("/preferencias", async (c) => {
    const body = (await lerCorpoJson(c.req.raw)) as Partial<Preferencias> | null;
    if (!body) return c.json({ erro: "Corpo JSON inválido." }, 400);
    if (DO_ESPACO_TODO.some((campo) => campo in body) && !temPapel(c, "admin")) {
      return c.json({ erro: "Só quem administra o espaço pode fazer isso." }, 403);
    }
    // A escolha de uma IA na primeira entrada só manda o motor. O modelo antigo pertence à anterior.
    if (body.motorPadrao && body.motorPadrao !== deps.repoBots.obterPreferencias().motorPadrao) {
      body.modeloPadrao ??= null;
      body.esforcoPadrao ??= null;
    }
    const prefs = deps.repoBots.atualizarPreferencias(body);
    if (body.iniciativaMinutos !== undefined) {
      deps.iniciativa.reconfigurar();
    }
    deps.barramento.emitir({ tipo: "preferencias", preferencias: prefs });
    return c.json(prefs);
  });
}
