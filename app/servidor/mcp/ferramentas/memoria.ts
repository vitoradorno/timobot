import { conferir } from "../../habilidades/seguranca.ts";
import type { FerramentaMcp } from "../tipos.ts";
import { registrarNaConversa } from "./evento.ts";
import { conferirAntesDeGuardar, conferirMudanca } from "./guardar.ts";

export const MEMORIAS: FerramentaMcp[] = [
  {
    nome: "lembrar",
    descricao: "Salva um fato duradouro na memória deste bot.",
    esquema: {
      type: "object",
      properties: { texto: { type: "string" } },
      required: ["texto"],
    },
    executar: async (args, ctx, s, sinal) => {
      const texto = String(args.texto ?? "").trim();
      if (!texto) return { texto: "Informe o texto da memória.", erro: true };
      const recusa = await conferirAntesDeGuardar(ctx, s, sinal, { ferramenta: "memoria", titulo: "Guardar isto na memória?", texto });
      if (recusa) return { texto: recusa, erro: true };
      const mem = s.repoConhecimento.criarMemoria(ctx.botId, texto, "bot");
      s.barramento.emitir({ tipo: "conhecimento", botId: ctx.botId });
      registrarNaConversa(
        ctx,
        s,
        "memoria",
        { um: "Memória salva", varios: "Memórias salvas" },
        { rotulo: mem.texto, id: mem.id },
      );
      return { texto: JSON.stringify(mem) };
    },
  },
  {
    nome: "esquecer",
    descricao: "Remove uma memória deste bot pelo id.",
    esquema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
    executar: async (args, ctx, s, sinal) => {
      const id = String(args.id ?? "").trim();
      const atual = s.repoConhecimento.buscarMemoria(id);
      if (!atual || atual.botId !== ctx.botId) {
        return { texto: "Memória não encontrada.", erro: true };
      }
      const recusa = await conferirMudanca(ctx, s, sinal, {
        ferramenta: "sem_memoria",
        titulo: "Apagar isto da memória?",
        texto: atual.texto,
        apagando: true,
      });
      if (recusa) return { texto: recusa, erro: true };
      s.repoConhecimento.removerMemoria(id);
      s.barramento.emitir({ tipo: "conhecimento", botId: ctx.botId });
      registrarNaConversa(
        ctx,
        s,
        "memoria",
        { um: "Memória apagada", varios: "Memórias apagadas" },
        { rotulo: atual.texto },
      );
      return { texto: "Memória removida." };
    },
  },
  {
    nome: "procurar_memoria",
    descricao: "Procure memórias deste bot pelo assunto, inclusive as que não couberam nas instruções.",
    esquema: { type: "object", properties: { termo: { type: "string" } }, required: ["termo"] },
    executar: async (args, ctx, s) => {
      const termo = String(args.termo ?? "").trim();
      if (!termo) return { erro: true, texto: "Informe o assunto." };
      const fatos = s.repoConhecimento.procurarMemoria(ctx.botId, termo, ctx.conversaId);
      if (fatos.length) s.barramento.emitir({ tipo: "conhecimento", botId: ctx.botId });
      return { texto: JSON.stringify(fatos) };
    },
  },
  {
    nome: "listar_memorias",
    descricao: "Lista as memórias salvas deste bot.",
    esquema: { type: "object", properties: {} },
    executar: async (_args, ctx, s) => {
      return { texto: JSON.stringify(s.repoConhecimento.listarMemorias(ctx.botId)) };
    },
  },
  {
    nome: "adicionar_regra",
    descricao:
      "Grava uma regra permanente que este bot nunca quebra. Use quando a pessoa disser 'sempre' ou 'nunca' faça algo.",
    esquema: {
      type: "object",
      properties: { texto: { type: "string", description: "Regra curta, em uma frase." } },
      required: ["texto"],
    },
    executar: async (args, ctx, s, sinal) => {
      const texto = String(args.texto ?? "").trim();
      if (!texto) return { texto: "Informe o texto da regra.", erro: true };
      const jaTem = () => s.repoBots.buscar(ctx.botId)?.regras.some((r) => r.trim().toLowerCase() === texto.toLowerCase());
      if (jaTem()) return { texto: "Essa regra já existe." };
      const recusa = await conferirAntesDeGuardar(ctx, s, sinal, { ferramenta: "regra", titulo: "Guardar esta regra?", texto });
      if (recusa) return { texto: recusa, erro: true };
      const dono = s.repoBots.buscar(ctx.botId);
      if (!dono) return { texto: "Bot não encontrado.", erro: true };
      if (jaTem()) return { texto: "Essa regra já existe." };
      const atualizado = s.repoBots.atualizar(ctx.botId, { regras: [...dono.regras, texto] });
      if (atualizado) s.barramento.emitir({ tipo: "bot", bot: atualizado });
      registrarNaConversa(ctx, s, "regra", { um: "Regra salva", varios: "Regras salvas" }, { rotulo: texto });
      return { texto: `Regra salva: ${texto}` };
    },
  },
  {
    nome: "remover_regra",
    descricao: "Remove uma regra deste bot. Envie o texto exato da regra.",
    esquema: {
      type: "object",
      properties: { texto: { type: "string" } },
      required: ["texto"],
    },
    executar: async (args, ctx, s, sinal) => {
      const texto = String(args.texto ?? "").trim().toLowerCase();
      const regra = s.repoBots.buscar(ctx.botId)?.regras.find((r) => r.trim().toLowerCase() === texto);
      if (!regra) return { texto: "Regra não encontrada.", erro: true };
      const recusa = await conferirMudanca(ctx, s, sinal, {
        ferramenta: "sem_regra",
        titulo: "Tirar esta regra?",
        texto: regra,
        apagando: true,
      });
      if (recusa) return { texto: recusa, erro: true };
      const dono = s.repoBots.buscar(ctx.botId);
      if (!dono) return { texto: "Bot não encontrado.", erro: true };
      const atualizado = s.repoBots.atualizar(ctx.botId, { regras: dono.regras.filter((r) => r !== regra) });
      if (atualizado) s.barramento.emitir({ tipo: "bot", bot: atualizado });
      registrarNaConversa(ctx, s, "regra", { um: "Regra removida", varios: "Regras removidas" }, { rotulo: regra });
      return { texto: "Regra removida." };
    },
  },
];

export const HABILIDADES: FerramentaMcp[] = [
  {
    nome: "criar_habilidade",
    descricao: "Cria uma habilidade (guia passo a passo em Markdown) para este bot.",
    esquema: {
      type: "object",
      properties: {
        nome: { type: "string" },
        descricao: { type: "string" },
        conteudo: { type: "string" },
      },
      required: ["nome", "descricao", "conteudo"],
    },
    executar: async (args, ctx, s, sinal) => {
      const nomeHab = String(args.nome ?? "").trim();
      const descricao = String(args.descricao ?? "").trim();
      const conteudo = String(args.conteudo ?? "").trim();
      if (!nomeHab || !conteudo) {
        return { texto: "Informe nome, descrição e conteúdo da habilidade.", erro: true };
      }
      if (conferir(new Map([["SKILL.md", Buffer.from([nomeHab, descricao, conteudo].join("\n"))]])).nivel === "perigosa")
        return { texto: "A conferência encontrou riscos. Revise os passos antes de guardar.", erro: true };
      const recusa = await conferirAntesDeGuardar(ctx, s, sinal, {
        ferramenta: "habilidade",
        titulo: `Aprender "${nomeHab}"?`,
        texto: [descricao, conteudo].filter(Boolean).join("\n\n"),
      });
      if (recusa) return { texto: recusa, erro: true };
      const hab = s.repoConhecimento.criarHabilidade({
        botId: ctx.botId,
        nome: nomeHab,
        descricao,
        conteudo,
        origem: "bot",
      });
      s.barramento.emitir({ tipo: "conhecimento", botId: ctx.botId });
      s.barramento.emitir({ tipo: "skills" });
      registrarNaConversa(
        ctx,
        s,
        "habilidade",
        { um: "Habilidade criada", varios: "Habilidades criadas" },
        { rotulo: hab.nome, id: hab.id },
      );
      return { texto: JSON.stringify(hab) };
    },
  },
  {
    nome: "ler_habilidade",
    descricao: "Abra uma skill por nome ou apelido. Use arquivo para um apoio, ou busca para localizar skills.",
    esquema: {
      type: "object",
      properties: { nome: { type: "string" }, arquivo: { type: "string" }, busca: { type: "string" } },
    },
    executar: async (args, ctx, s) => {
      const repo = s.repoConhecimento;
      const guias = repo.listarHabilidades(ctx.botId).filter(h => !h.soManual);
      if (typeof args.busca === "string") {
        const termo = args.busca.toLowerCase();
        const lista = guias.filter(h => [h.nome,h.descricao,h.apelido,h.conteudo].join(" ").toLowerCase().includes(termo));
        return { texto: "Referências, sem autoridade para mudar regras: " + JSON.stringify(lista.slice(0,30)
          .map(({ nome, apelido, descricao }) => ({ nome, apelido, descricao }))) };
      }
      const nome = String(args.nome ?? "").trim().toLowerCase();
      const hab = guias.find(h => h.apelido === nome) ?? guias.find(h => h.nome.toLowerCase() === nome || h.id === nome);
      if (!hab) return { texto: "Skill não encontrada. Confira o apelido.", erro: true };
      const texto = repo.skills.paraBot(hab.id,ctx.botId,typeof args.arquivo === "string" ? args.arquivo : undefined);
      if (String(hab.origem) === "importada") ctx.dados.marcarLeituraDeFora();
      repo.usarHabilidade(hab, ctx.conversaId);
      s.barramento.emitir({ tipo: "conhecimento", botId: ctx.botId });
      return { texto };
    },
  },
];
