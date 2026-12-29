import {
  type Conferencia,
  cronParaFrase,
  fraseParaCron,
  fusoValido,
  type Gatilho,
  quandoDoGatilho,
  validarCron,
} from "../../../compartilhado/rotina.ts";
import { emailRecomeca, type GatilhoEmail, validarEmail } from "../../../compartilhado/email.ts";
import { validarPastaRelativa } from "../../gatilhos/arquivo.ts";
import { validarConferencia } from "../../gatilhos/conferencia.ts";
import { validarEncadeamentoRotina } from "../../gatilhos/encadeamento.ts";
import type { FerramentaMcp } from "../tipos.ts";
import { usarNavegador } from "./computador.ts";
import { registrarNaConversa } from "./evento.ts";
import { conferirMudanca } from "./guardar.ts";
import { decidirUso } from "./permissao.ts";

const ESQUEMA_GATILHO = {
  type: "object",
  description:
    "O que dispara a rotina: horario (padrão), chamada (link externo secreto), email (quando chegar e-mail numa conta já ligada ao espaço), canal (mensagem no Telegram/WhatsApp), rotina (após outra rotina terminar bem) ou arquivo (mudança na pasta do bot).",
  properties: {
    tipo: { type: "string", enum: ["horario", "chamada", "email", "canal", "rotina", "arquivo"] },
    contaId: { type: "string", description: "ID de uma conta de e-mail já ligada (veja listar_contas_email) quando tipo = email." },
    pasta: { type: "string", description: "Pasta da caixa quando tipo = email (padrão INBOX) ou subpasta do bot quando tipo = arquivo." },
    de: { type: "array", items: { type: "string" }, description: "Remetentes ou domínios (@cliente.com.br) quando tipo = email." },
    assunto: { type: "string", description: "Texto que precisa estar no assunto quando tipo = email." },
    corpo: { type: "string", description: "Texto que precisa estar no corpo quando tipo = email." },
    comAnexo: { type: "boolean", description: "Só dispara quando o e-mail tiver anexo (tipo = email)." },
    canalId: { type: "string", description: "Obrigatório quando tipo = canal." },
    contem: { type: ["string", "null"], description: "Filtro de texto opcional quando tipo = canal." },
    rotinaId: { type: "string", description: "ID da rotina anterior quando tipo = rotina." },
  },
  required: ["tipo"],
};

const ESQUEMA_CONFERENCIA = {
  type: ["object", "null"],
  description:
    "Conferência grátis antes de acordar a IA. Prefira usar conferência sempre que der para checar sem IA se há novidade (pagina pública ou comando no computador completo do bot). Se a saída vier vazia ou igual à última vez, a IA não é chamada.",
  properties: {
    tipo: { type: "string", enum: ["pagina", "comando"] },
    valor: { type: "string", description: "URL pública (http/https) ou comando de terminal." },
  },
  required: ["tipo", "valor"],
};

function lerGatilho(bruto: unknown): Gatilho {
  if (!bruto || typeof bruto !== "object") return { tipo: "horario" };
  const obj = bruto as Record<string, unknown>;
  const tipo = String(obj.tipo ?? "horario");
  if (tipo === "chamada") return { tipo: "chamada" };
  if (tipo === "email") {
    // validarEmail precisa receber também os campos inválidos para não perder filtros em silêncio.
    const de = typeof obj.de === "string" ? obj.de.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean) : obj.de;
    return { ...obj, contaId: String(obj.contaId ?? "").trim(), de } as GatilhoEmail;
  }
  if (tipo === "canal") {
    return {
      tipo: "canal",
      canalId: String(obj.canalId ?? "").trim(),
      contem: typeof obj.contem === "string" && obj.contem.trim() ? obj.contem.trim() : null,
    };
  }
  if (tipo === "rotina") {
    return { tipo: "rotina", rotinaId: String(obj.rotinaId ?? "").trim() };
  }
  if (tipo === "arquivo") {
    return { tipo: "arquivo", pasta: String(obj.pasta ?? "").trim() };
  }
  return { tipo: "horario" };
}

function lerConferencia(bruto: unknown): Conferencia | null | undefined {
  if (bruto === undefined) return undefined;
  if (bruto === null) return null;
  if (typeof bruto !== "object") return null;
  const obj = bruto as Record<string, unknown>;
  const tipo = obj.tipo === "comando" ? "comando" : obj.tipo === "pagina" ? "pagina" : null;
  if (!tipo) return null;
  return { tipo, valor: String(obj.valor ?? "").trim() };
}

/** Tudo que a rotina vai fazer sozinha, para a pessoa ler no cartão antes de valer. */
function contarRotina(r: { quando: string; instrucoes: string; conferencia?: Conferencia | null }): string {
  const confere = r.conferencia && `Antes, ${r.conferencia.tipo === "comando" ? "roda" : "confere"}: ${r.conferencia.valor}`;
  return [`Quando: ${r.quando}`, confere, `O que faz: ${r.instrucoes}`].filter(Boolean).join("\n\n");
}

const ditadoDaRotina = (r: { nome: string; quando: string; instrucoes: string; conferencia?: Conferencia | null }) =>
  [r.nome, r.quando, r.instrucoes, r.conferencia?.valor].filter(Boolean).join("\n");

export const ROTINAS: FerramentaMcp[] = [
  {
    nome: "criar_rotina",
    descricao:
      "Cria e agenda uma rotina por horário (cron ou frase em português como 'Dias úteis às 8:00') ou por acontecimento (chamada externa, canal, fim de outra rotina ou arquivo na pasta do bot). Prefira sempre configurar 'conferencia' (página ou comando) quando for possível saber sem IA se há novidade, para economizar cota e evitar avisos vazios.",
    esquema: {
      type: "object",
      properties: {
        nome: { type: "string" },
        instrucoes: { type: "string", description: "O que fazer quando ela rodar, com as palavras da pessoa. Não acrescente nome, tom nem detalhe que ela não disse." },
        cron: { type: "string", description: "Expressão cron de 5 campos (opcional se 'quando' estiver em português ou se o gatilho não for horario)." },
        quando: { type: "string", description: "Descrição em português, ex.: 'Dias úteis às 8:00' ou 'Último dia do mês às 18:00'." },
        fuso: { type: "string", description: "Fuso IANA opcional, ex.: 'America/Sao_Paulo'." },
        gatilho: ESQUEMA_GATILHO,
        conferencia: ESQUEMA_CONFERENCIA,
        ativa: { type: "boolean" },
      },
      required: ["nome", "instrucoes"],
    },
    executar: async (args, ctx, s, sinal) => {
      const nomeRot = String(args.nome ?? "").trim();
      const instrucoes = String(args.instrucoes ?? "").trim();
      const gatilho = lerGatilho(args.gatilho);
      const conferencia = lerConferencia(args.conferencia) ?? null;
      const ativa = args.ativa !== false;
      const fuso = typeof args.fuso === "string" && args.fuso.trim()
        ? args.fuso.trim()
        : s.repoBots.obterPreferencias().fuso || "America/Sao_Paulo";

      if (!fusoValido(fuso)) return { texto: "Fuso horário inválido.", erro: true };

      const valConf = validarConferencia(conferencia);
      if (!valConf.ok) return { texto: valConf.erro, erro: true };

      let cron = typeof args.cron === "string" ? args.cron.trim() : "";
      let quando = typeof args.quando === "string" ? args.quando.trim() : "";

      if (gatilho.tipo === "horario") {
        if (!cron && quando) {
          const parsed = fraseParaCron(quando, fuso);
          if (!parsed.ok) return { texto: parsed.erro, erro: true };
          cron = parsed.cron;
          quando = parsed.quando;
        }
        if (!cron) return { texto: "Informe 'cron' ou 'quando' em português para rotinas por horário.", erro: true };
        try {
          validarCron(cron, fuso);
        } catch (erro) {
          return { texto: erro instanceof Error ? erro.message : "Cron inválido.", erro: true };
        }
        if (!quando) quando = cronParaFrase(cron);
      } else if (gatilho.tipo === "rotina") {
        const check = validarEncadeamentoRotina(s.repoConhecimento.rotinas, null, gatilho.rotinaId);
        if (!check.ok) return { texto: check.erro, erro: true };
        cron = cron || "0 9 * * *";
        quando = quando || `Depois de "${check.origem.nome}"`;
      } else if (gatilho.tipo === "arquivo") {
        const check = validarPastaRelativa(gatilho.pasta);
        if (!check.ok) return { texto: check.erro, erro: true };
        gatilho.pasta = check.normalizada;
        cron = cron || "0 9 * * *";
        quando = quando || (check.normalizada ? `Quando mudar arquivo em ${check.normalizada}` : "Quando mudar arquivo na pasta do bot");
      } else if (gatilho.tipo === "email") {
        const contas = s.agendador.email()?.listarContas() ?? [];
        const check = validarEmail(gatilho, contas);
        if (!check.ok) return { texto: check.erro, erro: true };
        Object.assign(gatilho, check.normalizado);
        cron = cron || "0 9 * * *";
        quando = quando || quandoDoGatilho(check.normalizado);
      } else if (gatilho.tipo === "canal") {
        if (!gatilho.canalId) return { texto: "Informe o canalId para o gatilho de canal.", erro: true };
        cron = cron || "0 9 * * *";
        quando = quando || (gatilho.contem ? `Mensagem no canal contendo "${gatilho.contem}"` : "Mensagem no canal");
      } else {
        cron = cron || "0 9 * * *";
        quando = quando || "Quando chegar chamada externa";
      }

      const nova = { nome: nomeRot || "Rotina", instrucoes, quando, conferencia };
      const recusa = await conferirMudanca(ctx, s, sinal, {
        ferramenta: "rotina",
        titulo: `Criar a rotina "${nova.nome}"?`,
        texto: contarRotina(nova),
        ditado: ditadoDaRotina(nova),
      });
      if (recusa) return { texto: recusa, erro: true };

      const criada = s.repoConhecimento.rotinas.criar({
        botId: ctx.botId,
        nome: nomeRot || "Rotina",
        instrucoes,
        cron,
        fuso,
        quando,
        ativa,
        gatilho,
        conferencia,
        criadaPor: ctx.quemManda?.contaId ?? null,
      });
      const agendada = s.agendador.agendar(criada);
      s.barramento.emitir({ tipo: "rotina", rotina: { ...agendada, enderecoChamada: null } });
      registrarNaConversa(
        ctx,
        s,
        "rotina",
        { um: "Rotina criada", varios: "Rotinas criadas" },
        { rotulo: agendada.nome, id: agendada.id },
      );
      return { texto: JSON.stringify(agendada) };
    },
  },
  {
    nome: "editar_rotina",
    descricao:
      "Edita uma rotina existente deste bot (horário, gatilho, conferência sem IA, instruções ou ativar/pausar). Prefira adicionar 'conferencia' quando for possível saber sem IA se há novidade.",
    esquema: {
      type: "object",
      properties: {
        id: { type: "string" },
        nome: { type: "string" },
        instrucoes: { type: "string" },
        cron: { type: "string" },
        quando: { type: "string" },
        fuso: { type: "string" },
        gatilho: ESQUEMA_GATILHO,
        conferencia: ESQUEMA_CONFERENCIA,
        ativa: { type: "boolean" },
        regenerarChamada: { type: "boolean", description: "Gera um novo endereço secreto de chamada externa." },
      },
      required: ["id"],
    },
    executar: async (args, ctx, s, sinal) => {
      const id = String(args.id ?? "").trim();
      const atual = s.repoConhecimento.rotinas.buscar(id);
      if (!atual || atual.botId !== ctx.botId) {
        return { texto: "Rotina não encontrada para este bot.", erro: true };
      }

      const gatilho = args.gatilho !== undefined ? lerGatilho(args.gatilho) : atual.gatilho;
      const conferencia = lerConferencia(args.conferencia);
      if (conferencia !== undefined) {
        const valConf = validarConferencia(conferencia);
        if (!valConf.ok) return { texto: valConf.erro, erro: true };
      }

      const fuso = typeof args.fuso === "string" && args.fuso.trim() ? args.fuso.trim() : atual.fuso;
      if (!fusoValido(fuso)) return { texto: "Fuso horário inválido.", erro: true };

      let cron = typeof args.cron === "string" ? args.cron.trim() : atual.cron;
      let quando = typeof args.quando === "string" ? args.quando.trim() : atual.quando;

      if (gatilho.tipo === "horario") {
        if (args.cron === undefined && typeof args.quando === "string" && args.quando.trim()) {
          const parsed = fraseParaCron(args.quando, fuso);
          if (parsed.ok) {
            cron = parsed.cron;
            quando = parsed.quando;
          } else if (quando !== atual.quando) {
            return { texto: parsed.erro, erro: true };
          }
        }
        if (typeof args.cron === "string" || typeof args.fuso === "string" || args.gatilho !== undefined) {
          try {
            validarCron(cron, fuso);
          } catch (erro) {
            return { texto: erro instanceof Error ? erro.message : "Cron inválido.", erro: true };
          }
        }
        if (typeof args.cron === "string" && args.quando === undefined) {
          quando = cronParaFrase(cron);
        }
      } else if (gatilho.tipo === "rotina") {
        const check = validarEncadeamentoRotina(s.repoConhecimento.rotinas, id, gatilho.rotinaId);
        if (!check.ok) return { texto: check.erro, erro: true };
      } else if (gatilho.tipo === "email") {
        const contas = s.agendador.email()?.listarContas() ?? [];
        const check = validarEmail(gatilho, contas);
        if (!check.ok) return { texto: check.erro, erro: true };
        Object.assign(gatilho, check.normalizado);
        if (args.quando === undefined) quando = quandoDoGatilho(check.normalizado);
      } else if (gatilho.tipo === "arquivo") {
        const check = validarPastaRelativa(gatilho.pasta);
        if (!check.ok) return { texto: check.erro, erro: true };
        gatilho.pasta = check.normalizada;
      }

      const mudada = {
        nome: typeof args.nome === "string" ? args.nome : atual.nome,
        instrucoes: typeof args.instrucoes === "string" ? args.instrucoes : atual.instrucoes,
        quando,
        conferencia: conferencia === undefined ? atual.conferencia : conferencia,
      };
      const recusa = await conferirMudanca(ctx, s, sinal, {
        ferramenta: "rotina",
        titulo: args.ativa === false ? `Mudar e pausar a rotina "${atual.nome}"?` : `Mudar a rotina "${atual.nome}"?`,
        texto: contarRotina(mudada),
        ditado: ditadoDaRotina(mudada),
      });
      if (recusa) return { texto: recusa, erro: true };

      const editada = s.repoConhecimento.rotinas.atualizar(id, {
        nome: typeof args.nome === "string" ? args.nome : undefined,
        instrucoes: typeof args.instrucoes === "string" ? args.instrucoes : undefined,
        cron,
        fuso,
        quando,
        gatilho,
        conferencia,
        ativa: typeof args.ativa === "boolean" ? args.ativa : undefined,
        regenerarChamada: args.regenerarChamada === true,
        escritaPor: ctx.quemManda?.contaId ?? null,
      });
      if (!editada) return { texto: "Não foi possível editar a rotina.", erro: true };
      if (emailRecomeca(atual, editada)) s.repoConhecimento.rotinas.salvarMarcaEmail(id, null);
      if (atual.gatilho.tipo !== editada.gatilho.tipo) s.agendador.fila.limparRotina(id);
      const agendada = s.agendador.agendar(editada);
      s.barramento.emitir({ tipo: "rotina", rotina: { ...agendada, enderecoChamada: null } });
      registrarNaConversa(
        ctx,
        s,
        "rotina",
        { um: "Rotina atualizada", varios: "Rotinas atualizadas" },
        { rotulo: agendada.nome, id: agendada.id },
      );
      return { texto: JSON.stringify(agendada) };
    },
  },
  {
    nome: "excluir_rotina",
    descricao: "Remove uma rotina deste bot.",
    esquema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
    executar: async (args, ctx, s, sinal) => {
      const id = String(args.id ?? "").trim();
      const atual = s.repoConhecimento.rotinas.buscar(id);
      if (!atual || atual.botId !== ctx.botId) {
        return { texto: "Rotina não encontrada para este bot.", erro: true };
      }
      const recusa = await conferirMudanca(ctx, s, sinal, {
        ferramenta: "sem_rotina",
        titulo: `Excluir a rotina "${atual.nome}"?`,
        texto: contarRotina(atual),
        ditado: atual.nome,
        apagando: true,
      });
      if (recusa) return { texto: recusa, erro: true };
      s.agendador.desagendar(id);
      s.repoConhecimento.rotinas.remover(id);
      s.barramento.emitir({ tipo: "rotina.removida", id, botId: ctx.botId });
      registrarNaConversa(
        ctx,
        s,
        "rotina",
        { um: "Rotina removida", varios: "Rotinas removidas" },
        { rotulo: atual.nome },
      );
      return { texto: `Rotina "${atual.nome}" removida.` };
    },
  },
  {
    nome: "listar_contas_email",
    descricao:
      "Lista as contas de e-mail já ligadas ao espaço (somente id, endereço e estado, sem senha) para usar em rotinas com gatilho de e-mail.",
    esquema: { type: "object", properties: {} },
    executar: async (_args, _ctx, s) => {
      const contas = (s.agendador.email()?.listarContas() ?? []).map((c) => ({
        id: c.id,
        endereco: c.endereco,
        estado: c.estado,
      }));
      return { texto: JSON.stringify(contas) };
    },
  },
  {
    nome: "listar_rotinas",
    descricao: "Lista as rotinas deste bot, incluindo gatilho, conferência, próximas execuções e estado de pausa.",
    esquema: { type: "object", properties: {} },
    executar: async (_args, ctx, s) => {
      const lista = s.repoConhecimento.rotinas.listar(ctx.botId);
      return { texto: JSON.stringify(lista) };
    },
  },
  {
    nome: "testar_conferencia",
    descricao:
      "Testa uma conferência sem gastar IA (página pública ou comando no computador do bot) para confirmar se ela devolve texto útil antes de salvar na rotina.",
    esquema: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: ["pagina", "comando"] },
        valor: { type: "string" },
        rotinaId: { type: "string", description: "Opcional: compara com a última saída salva dessa rotina." },
      },
      required: ["tipo", "valor"],
    },
    executar: async (args, ctx, s, sinal) => {
      const tipo = args.tipo === "comando" ? "comando" : "pagina";
      const valor = String(args.valor ?? "").trim();
      const valida = validarConferencia({ tipo, valor });
      if (!valida.ok) return { texto: valida.erro, erro: true };
      // O teste usa a rede agora, no meio da tarefa: passa pelas mesmas licenças de quem abre página ou roda comando.
      if (tipo === "comando") {
        return usarNavegador("computador_terminal", { comando: valor, titulo: "Testando a conferência", segundos: 25 }, ctx, s, sinal);
      }
      const uso = await decidirUso(s, { ...ctx, desistencia: sinal }, "WebFetch", { url: valor });
      if (uso.behavior === "deny") return { texto: uso.message, erro: true };
      ctx.dados.marcarLeituraDeFora();
      const pedida = typeof args.rotinaId === "string" ? s.repoConhecimento.rotinas.buscar(args.rotinaId.trim()) : null;
      const res = await s.agendador.testarConferencia(ctx.botId, { tipo, valor }, pedida?.botId === ctx.botId ? pedida.id : undefined);
      return { texto: JSON.stringify(res), erro: !res.ok };
    },
  },
];
