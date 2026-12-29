import { filaDoGrupo } from "../../cerebro/grupos.ts";
import type { Bot } from "../../../compartilhado/tipos.ts";
import { pastaDoBot } from "../../config.ts";
import type { FerramentaMcp } from "../tipos.ts";
import { registrarNaConversa } from "./evento.ts";
import { conferirAntesDeGuardar } from "./guardar.ts";

export const BOTS: FerramentaMcp[] = [
  {
    nome: "listar_bots",
    descricao: "Lista os bots cadastrados no Timobot.",
    esquema: { type: "object", properties: {} },
    disponivel: (ctx) => ctx.principal,
    executar: async (_args, ctx, s) => {
      if (!ctx.principal) {
        return { texto: "Apenas o bot principal pode listar todos os bots.", erro: true };
      }
      const bots = s.repoBots.listar().map((b) => ({
        id: b.id,
        nome: b.nome,
        forma: b.forma,
        cor: b.cor,
        principal: b.principal,
        resumo: b.resumo,
        estado: b.estado,
      }));
      return { texto: JSON.stringify(bots) };
    },
  },
  {
    nome: "criar_bot",
    descricao: "Cria um novo bot com forma, cor, nome e instruções.",
    esquema: {
      type: "object",
      properties: {
        nome: { type: "string" },
        forma: { type: "string" },
        cor: { type: "string" },
        resumo: { type: "string" },
        instrucoes: { type: "string" },
        regras: { type: "array", items: { type: "string" } },
      },
      required: ["nome"],
    },
    disponivel: (ctx) => ctx.principal,
    executar: async (args, ctx, s, sinal) => {
      if (!ctx.principal) {
        return { texto: "Apenas o bot principal pode criar outros bots.", erro: true };
      }
      const nomeBot = String(args.nome ?? "").trim();
      if (!nomeBot) return { texto: "Informe o nome do novo bot.", erro: true };
      const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");
      const regras = Array.isArray(args.regras) ? args.regras.filter((x): x is string => typeof x === "string") : [];
      const recusa = await conferirAntesDeGuardar(ctx, s, sinal, {
        ferramenta: "bot",
        titulo: `Criar o bot "${nomeBot}"?`,
        texto: [texto(args.resumo), texto(args.instrucoes), ...regras.map((r) => `Regra: ${r}`)].filter(Boolean).join("\n\n") || nomeBot,
        ditado: [nomeBot, texto(args.resumo), texto(args.instrucoes), ...regras].join("\n"),
      });
      if (recusa) return { texto: recusa, erro: true };
      const novo = s.repoBots.criar({
        nome: nomeBot,
        forma: typeof args.forma === "string" ? args.forma : "bolinha",
        cor: typeof args.cor === "string" ? args.cor : "azul",
        resumo: texto(args.resumo),
        instrucoes: texto(args.instrucoes),
        regras,
        principal: false,
      });
      pastaDoBot(s.config, novo.id);
      s.barramento.emitir({ tipo: "bot", bot: novo });
      registrarNaConversa(ctx, s, "bot", { um: "Bot criado", varios: "Bots criados" }, { rotulo: novo.nome, id: novo.id });
      s.aoNascer?.(novo.id);
      return { texto: JSON.stringify({ id: novo.id, nome: novo.nome, resumo: novo.resumo }) };
    },
  },
  {
    nome: "passar_a_vez",
    descricao: "Como líder, passe um pedido a um membro do grupo pelo nome ou id. Termine a vez para ouvir as respostas.",
    esquema: {
      type: "object", properties: { para: { type: "string" }, pedido: { type: "string" } },
      required: ["para", "pedido"],
    },
    disponivel: (ctx, s) => !!filaDoGrupo(s.repoBots, ctx.conversaId)?.podePassar(ctx.botId, ctx.rodadaId),
    executar: async (args, ctx, s) => {
      const fila = filaDoGrupo(s.repoBots, ctx.conversaId);
      if (ctx.sinal.aborted || typeof args.para !== "string" || typeof args.pedido !== "string" ||
          !fila?.passar(ctx.botId, ctx.rodadaId, args.para, args.pedido)) {
        return { erro: true, texto: "Só quem coordena pode passar a vez. Confira o nome do colega e o pedido." };
      }
      return { texto: "Pedido anotado. Encerre sua vez para ouvir o grupo." };
    },
  },
  {
    nome: "falar_com_bot",
    descricao: "Consulte um bot deste espaço se a pessoa pedir ou se o assunto for dele (máximo de 2 níveis).",
    esquema: {
      type: "object",
      properties: {
        botId: { type: "string" },
        nome: { type: "string" },
        mensagem: { type: "string" },
      },
      required: ["mensagem"],
    },
    disponivel: ctx => ctx.profundidade < 2,
    executar: async (args, ctx, s, sinal) => {
      if (ctx.profundidade >= 2) {
        return { texto: "Limite máximo de 2 níveis de conversa entre bots atingido.", erro: true };
      }
      const mensagem = String(args.mensagem ?? "").trim();
      if (!mensagem) return { texto: "Informe a mensagem para o outro bot.", erro: true };

      let alvo: Bot | null = null;
      if (typeof args.botId === "string" && args.botId.trim()) {
        alvo = s.repoBots.buscar(args.botId.trim());
      } else if (typeof args.nome === "string" && args.nome.trim()) {
        const alvoNome = args.nome.trim().toLowerCase();
        alvo = s.repoBots.listar().find((b) => b.nome.toLowerCase() === alvoNome) ?? null;
      }
      if (!alvo) return { texto: "Bot de destino não encontrado.", erro: true };
      if (alvo.id === ctx.botId) return { texto: "Não é possível conversar consigo mesmo.", erro: true };

      // Uma chamada síncrona de volta a quem ainda espera prenderia as duas filas.
      if (alvo.estado === "trabalhando" || alvo.estado === "esperando" || alvo.estado === "preparando") {
        return { texto: "Esse bot está ocupado. Tente de novo quando ele terminar.", erro: true };
      }
      const parar = AbortSignal.any([ctx.sinal, sinal]);
      const resposta = await ctx.falarComBot(alvo.id, mensagem, ctx.profundidade + 1, ctx.dados, parar);
      return { texto: resposta || "(sem resposta textual)" };
    },
  },
];
