import fs from "node:fs";
import path from "node:path";
import type { Bot, ModeloBot } from "../compartilhado/tipos.ts";
import type { Barramento } from "./barramento.ts";
import { type ConfigServidor, pastaDoBot } from "./config.ts";
import { agoraIso } from "./dados/banco.ts";
import type { RepoBots } from "./dados/bots.ts";
import type { RepoConhecimento } from "./dados/conhecimento.ts";
import type { RepoMensagens } from "./dados/mensagens.ts";

export interface OpcoesImportarModelo {
  nome?: string;
  memorias?: boolean;
  habilidades?: boolean;
  rotinas?: boolean;
}

const CHAVE_SUSPEITA =
  /(^|[_-])(password|passwd|senha|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|private[_-]?key|bearer|cookie|credentials?|token)$/i;

const CHAVES_BENIGNAS = new Set(["tokenlimit", "maxtokens", "tokens"]);

const PADROES_SEGREDO: RegExp[] = [
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/,
  /\bAIza[0-9A-Za-z_-]{25,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/,
  /\bBearer\s+[A-Za-z0-9._-]{20,}\b/i,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  /(?:password|senha|api[_-]?key|secret|token)\s*[:=]\s*["']?[A-Za-z0-9._+/=-]{12,}/i,
];

/** Remove vírgulas finais típicas de JSON gerado em chat antes de fazer parse. */
export function parsearJsonComReparo(texto: string): unknown {
  const limpo = texto.trim().replace(/,\s*([}\]])/g, "$1");
  return JSON.parse(limpo);
}

/** Recusa qualquer estrutura que contenha chave ou valor com aparência de senha ou token. */
export function verificarAusenciaDeSegredos(valor: unknown, caminho = ""): void {
  if (typeof valor === "string") {
    for (const rx of PADROES_SEGREDO) {
      if (rx.test(valor)) {
        throw new Error(
          `Importação recusada: o arquivo contém um texto que parece senha, chave ou token (${caminho || "conteúdo"}).`,
        );
      }
    }
    return;
  }

  if (Array.isArray(valor)) {
    valor.forEach((item, i) => verificarAusenciaDeSegredos(item, `${caminho}[${i}]`));
    return;
  }

  if (valor && typeof valor === "object") {
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      const normalizada = k.toLowerCase().replace(/[_-]/g, "");
      if (
        CHAVE_SUSPEITA.test(k) &&
        !CHAVES_BENIGNAS.has(normalizada) &&
        v !== null &&
        v !== undefined &&
        v !== "" &&
        !(Array.isArray(v) && v.length === 0)
      ) {
        throw new Error(
          `Importação recusada: o campo "${k}" parece conter senha, chave ou token.`,
        );
      }
      verificarAusenciaDeSegredos(v, caminho ? `${caminho}.${k}` : k);
    }
  }
}

function extrairStrings(valor: unknown): string[] {
  if (!Array.isArray(valor)) return [];
  const saida: string[] = [];
  for (const item of valor) {
    if (typeof item === "string" && item.trim()) {
      saida.push(item.trim());
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      const texto = obj.text ?? obj.texto ?? obj.content ?? obj.fact ?? obj.rule;
      if (typeof texto === "string" && texto.trim()) {
        saida.push(texto.trim());
      }
    }
  }
  return saida;
}

function pareceExportGrokBot(obj: Record<string, unknown>): boolean {
  if (obj.versao === 1) return false;
  if (obj.bot && typeof obj.bot === "object") return true;
  if (obj.agent && typeof obj.agent === "object") return true;
  return (
    typeof obj.name === "string" ||
    typeof obj.instructions === "string" ||
    typeof obj.soul === "string" ||
    typeof obj.systemPrompt === "string" ||
    Array.isArray(obj.memories) ||
    Array.isArray(obj.skills) ||
    Array.isArray(obj.routines) ||
    Array.isArray(obj.triggers)
  );
}

/** Converte exportação do Grok Bot (`grok-bot-export-*.json`) para `ModeloBot`. */
export function converterExportGrokParaModelo(bruto: Record<string, unknown>): ModeloBot {
  const base =
    bruto.bot && typeof bruto.bot === "object"
      ? (bruto.bot as Record<string, unknown>)
      : bruto.agent && typeof bruto.agent === "object"
        ? (bruto.agent as Record<string, unknown>)
        : bruto;

  const nome = String(base.name ?? base.nome ?? bruto.name ?? "Bot importado").trim();
  if (!nome) {
    throw new Error("Exportação inválida: não foi possível identificar o nome do bot.");
  }

  const resumo = String(base.summary ?? base.role ?? base.resumo ?? base.title ?? "").trim();
  const descricao = String(base.description ?? base.descricao ?? resumo).trim();
  const instrucoes = String(
    base.instructions ?? base.soul ?? base.systemPrompt ?? base.system_prompt ?? base.instrucoes ?? "",
  ).trim();

  const regras = [
    ...extrairStrings(base.rules),
    ...extrairStrings(base.standingRules),
    ...extrairStrings(base.standing_rules),
    ...extrairStrings(base.regras),
  ];

  const temWrapper = base !== bruto;

  const memorias = [
    ...extrairStrings(base.memories),
    ...extrairStrings(base.memory),
    ...extrairStrings(base.facts),
    ...extrairStrings(base.userFacts),
    ...extrairStrings(base.user_facts),
    ...(temWrapper ? extrairStrings(bruto.memories) : []),
    ...(temWrapper ? extrairStrings(bruto.userFacts) : []),
    ...extrairStrings(base.memorias),
  ];

  const habilidadesBrutas = [
    ...(Array.isArray(base.skills) ? base.skills : []),
    ...(temWrapper && Array.isArray(bruto.skills) ? bruto.skills : []),
    ...(Array.isArray(base.habilidades) ? base.habilidades : []),
  ];
  const habilidades = habilidadesBrutas
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .map((h) => ({
      nome: String(h.name ?? h.nome ?? h.title ?? "").trim(),
      descricao: String(h.description ?? h.descricao ?? "").trim(),
      conteudo: String(h.content ?? h.conteudo ?? h.body ?? h.instructions ?? h.steps ?? "").trim(),
    }))
    .filter((h) => h.nome && h.conteudo);

  const rotinasBrutas = [
    ...(Array.isArray(base.routines) ? base.routines : []),
    ...(Array.isArray(base.triggers) ? base.triggers : []),
    ...(temWrapper && Array.isArray(bruto.routines) ? bruto.routines : []),
    ...(temWrapper && Array.isArray(bruto.triggers) ? bruto.triggers : []),
    ...(Array.isArray(base.rotinas) ? base.rotinas : []),
  ];
  const rotinas = rotinasBrutas
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .map((r) => {
      const cron = String(r.cron ?? r.schedule ?? "").trim();
      const quando = String(r.when ?? r.quando ?? r.scheduleText ?? cron).trim();
      return {
        nome: String(r.name ?? r.nome ?? r.title ?? "Rotina").trim(),
        instrucoes: String(r.instructions ?? r.instrucoes ?? r.prompt ?? "").trim(),
        cron: cron.split(/\s+/).length === 5 ? cron : "0 9 * * *",
        quando: quando || "Todos os dias às 9:00",
      };
    })
    .filter((r) => r.nome);

  const integracoes = [
    ...extrairStrings(base.apps),
    ...extrairStrings(base.integrations),
    ...extrairStrings(base.connectors),
    ...extrairStrings(base.integracoes),
  ];

  const sugestoes = [
    ...extrairStrings(base.suggestions),
    ...extrairStrings(base.starters),
    ...extrairStrings(base.sugestoes),
  ];

  const slug =
    nome
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "bot-importado";

  return {
    versao: 1,
    id: `grok-${slug}`,
    nome,
    forma: typeof base.forma === "string" && base.forma.trim() ? base.forma.trim() : "bolinha",
    cor: typeof base.cor === "string" && base.cor.trim() ? base.cor.trim() : "preto",
    categoria: "geral",
    autor: "Importado do Grok Bot",
    resumo,
    descricao,
    instrucoes,
    regras,
    memorias,
    habilidades,
    rotinas,
    integracoes,
    saudacao: String(base.greeting ?? base.saudacao ?? `Oi! Sou ${nome}. Pronto para continuar de onde paramos.`).trim(),
    sugestoes,
    atualizadoEm: agoraIso(),
  };
}

export function validarModelo(dados: unknown): ModeloBot {
  const entrada = typeof dados === "string" ? parsearJsonComReparo(dados) : dados;
  if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) {
    throw new Error("Modelo inválido: esperado um objeto JSON.");
  }

  verificarAusenciaDeSegredos(entrada);

  const obj = entrada as Record<string, unknown>;
  if (pareceExportGrokBot(obj)) {
    return converterExportGrokParaModelo(obj);
  }

  if (obj.versao !== 1) {
    throw new Error("Versão de modelo não suportada (esperada versão 1 ou exportação do Grok Bot).");
  }
  if (typeof obj.nome !== "string" || !obj.nome.trim()) {
    throw new Error("Modelo inválido: falta o campo 'nome'.");
  }

  return {
    versao: 1,
    id: typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : obj.nome.toLowerCase().replace(/\s+/g, "-"),
    nome: obj.nome.trim(),
    forma: typeof obj.forma === "string" && obj.forma.trim() ? obj.forma.trim() : "bolinha",
    cor: typeof obj.cor === "string" && obj.cor.trim() ? obj.cor.trim() : "preto",
    categoria: (typeof obj.categoria === "string" ? obj.categoria : "geral") as ModeloBot["categoria"],
    autor: typeof obj.autor === "string" ? obj.autor : "Comunidade",
    resumo: typeof obj.resumo === "string" ? obj.resumo : "",
    descricao: typeof obj.descricao === "string" ? obj.descricao : "",
    instrucoes: typeof obj.instrucoes === "string" ? obj.instrucoes : "",
    regras: Array.isArray(obj.regras) ? obj.regras.filter((x): x is string => typeof x === "string") : [],
    memorias: Array.isArray(obj.memorias) ? obj.memorias.filter((x): x is string => typeof x === "string") : [],
    habilidades: Array.isArray(obj.habilidades)
      ? obj.habilidades
          .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
          .map((h) => ({
            nome: typeof h.nome === "string" ? h.nome : "",
            descricao: typeof h.descricao === "string" ? h.descricao : "",
            conteudo: typeof h.conteudo === "string" ? h.conteudo : "",
          }))
          .filter((h) => h.nome)
      : [],
    rotinas: Array.isArray(obj.rotinas)
      ? obj.rotinas
          .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
          .map((r) => ({
            nome: typeof r.nome === "string" ? r.nome : "",
            instrucoes: typeof r.instrucoes === "string" ? r.instrucoes : "",
            cron: typeof r.cron === "string" ? r.cron : "",
            quando: typeof r.quando === "string" ? r.quando : "",
          }))
          .filter((r) => r.nome && r.cron)
      : [],
    integracoes: Array.isArray(obj.integracoes)
      ? obj.integracoes.filter((x): x is string => typeof x === "string")
      : [],
    saudacao: typeof obj.saudacao === "string" ? obj.saudacao : "",
    sugestoes: Array.isArray(obj.sugestoes)
      ? obj.sugestoes.filter((x): x is string => typeof x === "string")
      : [],
    atualizadoEm: typeof obj.atualizadoEm === "string" ? obj.atualizadoEm : agoraIso(),
  };
}

export class GerenciadorModelos {
  constructor(
    private readonly config: ConfigServidor,
    private readonly repoBots: RepoBots,
    private readonly repoConhecimento: RepoConhecimento,
    private readonly repoMensagens: RepoMensagens,
    private readonly barramento: Barramento,
  ) {}

  listar(): ModeloBot[] {
    if (!fs.existsSync(this.config.pastaModelos)) return [];
    const arquivos = fs
      .readdirSync(this.config.pastaModelos)
      .filter((f) => f.endsWith(".json"))
      .sort();

    const lista: ModeloBot[] = [];
    for (const arq of arquivos) {
      try {
        const raw = fs.readFileSync(path.join(this.config.pastaModelos, arq), "utf8");
        const parsed = validarModelo(parsearJsonComReparo(raw));
        lista.push(parsed);
      } catch {
        // Ignora arquivo malformado sem derrubar o catálogo.
      }
    }
    return lista;
  }

  buscar(id: string): ModeloBot | null {
    return this.listar().find((m) => m.id === id) ?? null;
  }

  importarPorId(id: string, opcoes?: OpcoesImportarModelo): Bot | null {
    const modelo = this.buscar(id);
    if (!modelo) return null;
    return this.importarModelo(modelo, opcoes);
  }

  importarModelo(entrada: unknown, opcoes?: OpcoesImportarModelo): Bot {
    const modelo = validarModelo(entrada);
    const prefs = this.repoBots.obterPreferencias();
    const incluirMemorias = opcoes?.memorias !== false;
    const incluirHabilidades = opcoes?.habilidades !== false;
    const incluirRotinas = opcoes?.rotinas !== false;

    const bot = this.repoBots.criar({
      nome: opcoes?.nome?.trim() || modelo.nome,
      forma: modelo.forma,
      cor: modelo.cor,
      resumo: modelo.resumo,
      instrucoes: modelo.instrucoes,
      regras: modelo.regras,
      modeloOrigem: modelo.id,
      sugestoes: modelo.sugestoes,
    });
    pastaDoBot(this.config, bot.id);

    if (incluirMemorias) {
      for (const texto of modelo.memorias) {
        if (texto.trim()) {
          this.repoConhecimento.criarMemoria(bot.id, texto, "modelo");
        }
      }
    }

    if (incluirHabilidades) {
      for (const hab of modelo.habilidades) {
        if (hab.nome.trim()) {
          this.repoConhecimento.criarHabilidade({
            botId: bot.id,
            nome: hab.nome,
            descricao: hab.descricao,
            conteudo: hab.conteudo,
            origem: "modelo",
          });
        }
      }
    }

    if (incluirRotinas) {
      for (const rot of modelo.rotinas) {
        if (rot.nome.trim() && rot.cron.trim()) {
          // Regra do contrato: rotina importada de modelo nasce pausada.
          const criada = this.repoConhecimento.criarRotina({
            botId: bot.id,
            nome: rot.nome,
            instrucoes: rot.instrucoes,
            cron: rot.cron,
            fuso: prefs.fuso,
            quando: rot.quando,
            ativa: false,
            proximaEm: null,
          });
          this.barramento.emitir({ tipo: "rotina", rotina: criada });
        }
      }
    }

    if (modelo.saudacao.trim()) {
      const msg = this.repoMensagens.criar({
        conversaId: bot.id,
        autor: "bot",
        botId: bot.id,
        tipo: "texto",
        texto: modelo.saudacao.trim(),
      });
      this.barramento.emitir({ tipo: "mensagem", mensagem: msg });
    }

    const botAtualizado = this.repoBots.buscar(bot.id)!;
    this.barramento.emitir({ tipo: "bot", bot: botAtualizado });
    this.barramento.emitir({ tipo: "conhecimento", botId: bot.id });
    return botAtualizado;
  }

  exportar(botId: string): ModeloBot | null {
    const bot = this.repoBots.buscar(botId);
    if (!bot) return null;

    const memorias = this.repoConhecimento.listarMemorias(botId).map((m) => m.texto);
    const habilidades = this.repoConhecimento.listarHabilidades(botId).map((h) => ({
      nome: h.nome,
      descricao: h.descricao,
      conteudo: h.conteudo,
    }));
    const rotinas = this.repoConhecimento.listarRotinas(botId).map((r) => ({
      nome: r.nome,
      instrucoes: r.instrucoes,
      cron: r.cron,
      quando: r.quando,
    }));
    const sugestoes = this.repoBots.sugestoesDoBot(botId);
    const prefs = this.repoBots.obterPreferencias();

    const slug =
      bot.nome
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || bot.id;

    return {
      versao: 1,
      id: slug,
      nome: bot.nome,
      forma: bot.forma,
      cor: bot.cor,
      categoria: "geral",
      autor: prefs.nome || "Você",
      resumo: bot.resumo,
      descricao: bot.resumo || bot.instrucoes.slice(0, 200),
      instrucoes: bot.instrucoes,
      regras: bot.regras,
      memorias,
      habilidades,
      rotinas,
      integracoes: bot.conectores,
      saudacao: `Oi! Sou ${bot.nome}. Como posso ajudar?`,
      sugestoes,
      atualizadoEm: agoraIso(),
    };
  }
}
