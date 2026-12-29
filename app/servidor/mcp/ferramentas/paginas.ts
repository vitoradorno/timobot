import { ErroPaginaRecusada } from "../../biblioteca.ts";
import { conferirPagina, formatarAvisosConferencia } from "../../paginas/conferir.ts";
import { ErroDadosPagina } from "../../paginas/dados.ts";
import { GUIA_KIT_PAGINA } from "../../paginas/guia.ts";
import { injetarKit } from "../../paginas/injetar.ts";
import type { FerramentaMcp } from "../tipos.ts";
import { registrarNaConversa } from "./evento.ts";

export const PAGINAS: FerramentaMcp[] = [
  {
    nome: "criar_pagina",
    descricao: GUIA_KIT_PAGINA,
    esquema: {
      type: "object",
      properties: {
        nome: { type: "string" },
        html: { type: "string" },
        descricao: { type: "string" },
      },
      required: ["nome", "html"],
    },
    executar: async (args, ctx, s) => {
      const nomePag = String(args.nome ?? "").trim();
      const html = String(args.html ?? "");
      const descricao = typeof args.descricao === "string" ? args.descricao : "";
      if (!nomePag || !html.trim()) {
        return { texto: "Informe nome e html da página.", erro: true };
      }
      let item;
      try {
        item = s.biblioteca.criarPagina({ botId: ctx.botId, nome: nomePag, html, descricao });
      } catch (erro) {
        if (erro instanceof ErroPaginaRecusada) return { texto: erro.message, erro: true };
        throw erro;
      }
      ctx.antesDeMostrar?.();
      const conferencia = await conferirPagina({
        htmlFinal: injetarKit(html),
        pastaItem: s.biblioteca.pastaDoItem(item.id),
        gerarMiniatura: true,
      });
      const avisos = formatarAvisosConferencia(conferencia);

      s.barramento.emitir({ tipo: "item", item });
      const msg = s.repoMensagens.criar({
        conversaId: ctx.conversaId,
        autor: "bot",
        botId: ctx.botId,
        tipo: "item",
        texto: item.nome,
        itemId: item.id,
        rodadaId: ctx.rodadaId,
      });
      s.barramento.emitir({ tipo: "mensagem", mensagem: msg });
      ctx.mostrouAlgo = true;

      return {
        texto: JSON.stringify({
          ...item,
          conferencia: { conferida: conferencia.conferida, avisos },
          ...(avisos.length > 0
            ? { aviso: "Conferência encontrou problemas. Use atualizar_pagina para corrigir antes de encerrar." }
            : {}),
        }),
      };
    },
  },
  {
    nome: "atualizar_pagina",
    descricao:
      "Atualiza o HTML ou o nome de uma página que já existe na biblioteca. A versão anterior fica guardada (até 20). Vale o mesmo Kit de criar_pagina.",
    esquema: {
      type: "object",
      properties: {
        id: { type: "string" },
        nome: { type: "string" },
        html: { type: "string" },
        descricao: { type: "string" },
      },
      required: ["id"],
    },
    executar: async (args, ctx, s) => {
      const id = String(args.id ?? "").trim();
      const atual = s.biblioteca.buscar(id);
      if (!atual || atual.botId !== ctx.botId) {
        return { texto: "Página não encontrada para este bot.", erro: true };
      }
      const novoHtml = typeof args.html === "string" ? args.html : undefined;
      let item;
      try {
        item = s.biblioteca.atualizarPagina(id, {
          nome: typeof args.nome === "string" ? args.nome : undefined,
          html: novoHtml,
          descricao: typeof args.descricao === "string" ? args.descricao : undefined,
        });
      } catch (erro) {
        if (erro instanceof ErroPaginaRecusada) return { texto: erro.message, erro: true };
        throw erro;
      }
      if (!item) return { texto: "Não foi possível atualizar a página.", erro: true };

      let avisos: string[] = [];
      let conferida = false;
      if (novoHtml !== undefined) {
        const dadosIniciais = s.biblioteca.listarDados(item.id).dados;
        const conferencia = await conferirPagina({
          htmlFinal: injetarKit(novoHtml, { dadosIniciais }),
          pastaItem: s.biblioteca.pastaDoItem(item.id),
          gerarMiniatura: true,
        });
        conferida = conferencia.conferida;
        avisos = formatarAvisosConferencia(conferencia);
      }

      s.barramento.emitir({ tipo: "item", item });
      registrarNaConversa(
        ctx,
        s,
        "pagina",
        { um: "Página atualizada", varios: "Páginas atualizadas" },
        { rotulo: item.nome, id: item.id },
      );
      return {
        texto: JSON.stringify({
          ...item,
          ...(novoHtml !== undefined ? { conferencia: { conferida, avisos } } : {}),
          ...(avisos.length > 0
            ? { aviso: "Conferência encontrou problemas. Corrija com atualizar_pagina." }
            : {}),
        }),
      };
    },
  },
  {
    nome: "pagina_dados",
    descricao:
      "Lê ou altera os dados guardados numa página da biblioteca (usados por timobot.dados e localStorage). Permite responder perguntas sobre o que a pessoa preencheu ou atualizar valores ao vivo.",
    esquema: {
      type: "object",
      properties: {
        pagina: { type: "string", description: "ID ou nome da página." },
        acao: { type: "string", enum: ["listar", "ler", "guardar", "remover"] },
        chave: { type: "string", description: "Nome da chave para ler, guardar ou remover." },
        valor: { description: "Valor JSON para guardar." },
      },
      required: ["pagina", "acao"],
    },
    executar: async (args, ctx, s) => {
      const paginaRef = String(args.pagina ?? "").trim();
      const acao = String(args.acao ?? "").trim();
      const alvo = s.biblioteca.buscarPorIdOuNome(ctx.botId, paginaRef);
      if (!alvo) {
        return { texto: "Página não encontrada para este bot.", erro: true };
      }

      const marcarLeitura = () => {
        ctx.dados.leu({ nome: `os dados da página ${alvo.nome}` });
        ctx.dados.marcarLeituraDeFora();
      };
      try {
        const chave = typeof args.chave === "string" ? args.chave.trim() : "";
        if (acao === "listar" || (acao === "ler" && !chave)) {
          const resumo = s.biblioteca.listarDados(alvo.id);
          if (resumo.totalChaves) marcarLeitura();
          if (acao === "ler") return { texto: JSON.stringify({ paginaId: alvo.id, dados: resumo.dados }) };
          return { texto: JSON.stringify({ paginaId: alvo.id, nome: alvo.nome, ...resumo }) };
        }
        if (acao === "ler") {
          const entrada = s.biblioteca.lerDado(alvo.id, chave);
          if (!entrada) return { texto: JSON.stringify({ paginaId: alvo.id, chave, encontrada: false, valor: null }) };
          marcarLeitura();
          return { texto: JSON.stringify({ paginaId: alvo.id, encontrada: true, ...entrada }) };
        }
        if (acao === "guardar") {
          if (!chave) return { texto: "Informe a chave a guardar.", erro: true };
          if (!("valor" in args) || args.valor === undefined) {
            return { texto: "Informe o valor a guardar.", erro: true };
          }
          const { item, entrada } = s.biblioteca.guardarDado(alvo.id, chave, args.valor, ctx.botId);
          s.barramento.emitir({ tipo: "item", item });
          return { texto: JSON.stringify({ ok: true, paginaId: alvo.id, ...entrada }) };
        }
        if (acao === "remover") {
          if (!chave) return { texto: "Informe a chave a remover.", erro: true };
          const { item, removida } = s.biblioteca.removerDado(alvo.id, chave);
          if (removida) s.barramento.emitir({ tipo: "item", item });
          return { texto: JSON.stringify({ ok: true, paginaId: alvo.id, chave, removida }) };
        }
        return { texto: "Ação inválida. Use listar, ler, guardar ou remover.", erro: true };
      } catch (erro) {
        if (erro instanceof ErroDadosPagina) return { texto: erro.message, erro: true };
        return { texto: erro instanceof Error ? erro.message : "Erro ao acessar dados da página.", erro: true };
      }
    },
  },
  {
    nome: "guardar_arquivo",
    descricao: "Copia um arquivo da pasta do bot para a biblioteca e exibe cartão na conversa.",
    esquema: {
      type: "object",
      properties: {
        caminho: { type: "string" },
        nome: { type: "string" },
        descricao: { type: "string" },
      },
      required: ["caminho"],
    },
    executar: async (args, ctx, s) => {
      const caminho = String(args.caminho ?? "").trim();
      if (!caminho) return { texto: "Informe o caminho do arquivo dentro da pasta do bot.", erro: true };
      let item;
      try {
        item = s.biblioteca.guardarArquivo({
          botId: ctx.botId,
          pastaBot: ctx.pastaBot,
          caminhoRelativo: caminho,
          nome: typeof args.nome === "string" ? args.nome : undefined,
          descricao: typeof args.descricao === "string" ? args.descricao : undefined,
        });
      } catch (erro) {
        if (erro instanceof ErroPaginaRecusada) return { texto: erro.message, erro: true };
        throw erro;
      }
      ctx.antesDeMostrar?.();
      s.barramento.emitir({ tipo: "item", item });
      const msg = s.repoMensagens.criar({
        conversaId: ctx.conversaId,
        autor: "bot",
        botId: ctx.botId,
        tipo: "item",
        texto: item.nome,
        itemId: item.id,
        rodadaId: ctx.rodadaId,
      });
      s.barramento.emitir({ tipo: "mensagem", mensagem: msg });
      ctx.mostrouAlgo = true;
      return { texto: JSON.stringify(item) };
    },
  },
];
