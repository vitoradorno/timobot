import { paraVoceDe } from "../../paravoce.ts";
import type { OpcaoPergunta } from "../../../compartilhado/tipos.ts";
import type { FerramentaMcp } from "../tipos.ts";

export const PERGUNTAS: FerramentaMcp[] = [
  {
    nome: "perguntar",
    descricao:
      "Mostra um cartão com 2 a 6 opções para o usuário escolher. Depois de chamar, encerre a vez e espere a resposta.",
    esquema: {
      type: "object",
      properties: {
        titulo: { type: "string", description: "Pergunta curta e direta." },
        detalhe: { type: "string", description: "Contexto opcional." },
        multipla: { type: "boolean", description: "Permite escolher mais de uma opção." },
        opcoes: {
          type: "array",
          minItems: 2,
          maxItems: 6,
          items: {
            oneOf: [
              { type: "string" },
              {
                type: "object",
                properties: {
                  id: { type: "string" },
                  rotulo: { type: "string" },
                  detalhe: { type: "string" },
                },
                required: ["rotulo"],
              },
            ],
          },
        },
      },
      required: ["titulo", "opcoes"],
    },
    executar: async (args, ctx, s) => {
      const titulo = String(args.titulo ?? "").trim();
      const detalhe = typeof args.detalhe === "string" ? args.detalhe.trim() : undefined;
      const multipla = Boolean(args.multipla);
      const brutas = Array.isArray(args.opcoes) ? args.opcoes : [];
      if (!titulo) return { texto: "Faltou o título da pergunta.", erro: true };
      if (brutas.length < 2 || brutas.length > 6) {
        return { texto: "Envie entre 2 e 6 opções.", erro: true };
      }
      const opcoes: OpcaoPergunta[] = brutas.map((o, i) => {
        if (typeof o === "string") {
          return { id: `op_${i + 1}`, rotulo: o.trim() };
        }
        const obj = o as Record<string, unknown>;
        return {
          id: typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : `op_${i + 1}`,
          rotulo: String(obj.rotulo ?? `Opção ${i + 1}`).trim(),
          detalhe: typeof obj.detalhe === "string" ? obj.detalhe.trim() : undefined,
        };
      });

      ctx.antesDeMostrar?.();
      const msg = s.repoMensagens.criar({
        conversaId: ctx.conversaId,
        autor: "bot",
        botId: ctx.botId,
        tipo: "pergunta",
        texto: "",
        pergunta: { titulo, detalhe, multipla, opcoes, respostas: null },
        rodadaId: ctx.rodadaId,
      });
      ctx.mostrouAlgo = true;
      ctx.perguntou = true;
      s.barramento.emitir({ tipo: "mensagem", mensagem: msg });
      return {
        texto:
          "Cartão de pergunta enviado ao usuário. Encerre sua resposta agora sem repetir as opções e aguarde a escolha do usuário.",
      };
    },
  },
];

export const AVISOS: FerramentaMcp[] = [
  {
    nome: "notificar",
    descricao: "Envia uma notificação curta ao usuário.",
    esquema: {
      type: "object",
      properties: {
        titulo: { type: "string" },
        texto: { type: "string" },
      },
      required: ["titulo", "texto"],
    },
    executar: async (args, ctx, s) => {
      const titulo = String(args.titulo ?? "Timobot").trim();
      const texto = String(args.texto ?? "").trim();
      const lista = paraVoceDe(s.barramento);
      if (lista && !lista.avisar({ tipo: "aviso", botId: ctx.botId, conversaId: ctx.conversaId,
        rotinaId: lista.repo.rotinaDaRodada(ctx.rodadaId), titulo, texto })) {
        return { texto: "Este aviso já foi enviado hoje." };
      }
      s.barramento.emitir({
        tipo: "notificacao",
        titulo,
        texto,
        conversaId: ctx.conversaId,
      });
      ctx.mostrouAlgo = true;
      return { texto: "Notificação enviada." };
    },
  },
  {
    nome: "ficar_quieto",
    descricao: "Indica em uma rotina ou iniciativa que não há novidade e nada deve ser postado.",
    esquema: {
      type: "object",
      properties: { motivo: { type: "string" } },
    },
    executar: async (_args, ctx) => {
      ctx.ficouQuieto = true;
      return { texto: "Confirmado: nenhuma mensagem será postada nesta rodada." };
    },
  },
];
