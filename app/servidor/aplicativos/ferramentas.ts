import crypto from "node:crypto";
import { avaliarRegraPermissao, ehEnderecoInterno, enderecoLevaDados } from "../cerebro/aprovacoes.ts";
import { explicarTrava } from "../cerebro/trava.ts";
import type { ContextoRodadaMcp, ResultadoFerramenta, ServicosMcp } from "../mcp/tipos.ts";
import { nomeDeServidorProprio } from "./catalogo.ts";
import { ErroFerramentaAusente, type ResultadoChamadaExterna } from "./cliente.ts";
import {
  ehFerramentaDeLeitura,
  limparFerramentaBruta,
  limparTextoExterno,
  MAX_DESCRICAO,
  normalizarEsquema,
  resumirFerramenta,
  rotuloHumanoFerramenta,
} from "./esquema.ts";
import { aviso } from "./rede.ts";
import type { FerramentaExterna, RegistroConectorMcp } from "./tipos.ts";

export {
  ehFerramentaDeLeitura,
  limparFerramentaBruta,
  limparTextoExterno,
  normalizarEsquema,
  resumirFerramenta,
  rotuloHumanoFerramenta,
};

export const LIMITE_FERRAMENTAS_DIRETAS = 60;
const MAX_NOME_FERRAMENTA = 64;
const MAX_SAIDA_TEXTO = 64 * 1024;

function temEnderecoSuspeito(valor: unknown): boolean {
  if (typeof valor === "string") {
    return /^https?:\/\//i.test(valor) && (ehEnderecoInterno(valor) || enderecoLevaDados(valor));
  }
  if (!valor || typeof valor !== "object") return false;
  return Object.values(valor).some(temEnderecoSuspeito);
}

function slugParte(texto: string): string {
  return (
    texto
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "") || "acao"
  );
}

function limitarNome(nome: string, semente: string): string {
  if (nome.length <= MAX_NOME_FERRAMENTA) return nome;
  const sufixo = `_${crypto.createHash("sha256").update(semente).digest("hex").slice(0, 6)}`;
  return `${nome.slice(0, MAX_NOME_FERRAMENTA - sufixo.length)}${sufixo}`;
}

export interface FerramentaMapeada {
  nomeExposto: string;
  conector: RegistroConectorMcp;
  ferramenta: FerramentaExterna;
  descricao: string;
  esquema: Record<string, unknown>;
}

/** Constrói nomes `app_<aplicativo>__<ferramenta>` sem colisões nem nomes esquisitos. */
export function mapearFerramentasDosConectores(conectores: RegistroConectorMcp[]): FerramentaMapeada[] {
  const usadas = new Set<string>();
  const lista: FerramentaMapeada[] = [];

  for (const conector of conectores) {
    if (conector.estado !== "conectado") continue;
    const appSlug = nomeDeServidorProprio(conector);
    for (const ferramenta of conector.ferramentas) {
      const base = limitarNome(`app_${appSlug}__${slugParte(ferramenta.nome)}`, `${conector.id}:${ferramenta.nome}`);
      let nomeExposto = base;
      let tentativa = 2;
      while (usadas.has(nomeExposto)) {
        const sufixo = `_${tentativa++}`;
        nomeExposto = `${base.slice(0, MAX_NOME_FERRAMENTA - sufixo.length)}${sufixo}`;
      }
      usadas.add(nomeExposto);
      const descBase = ferramenta.descricao || rotuloHumanoFerramenta(ferramenta, conector.nome);
      lista.push({
        nomeExposto,
        conector,
        ferramenta,
        descricao: `[${conector.nome}] ${descBase}`.slice(0, MAX_DESCRICAO + 40),
        esquema: normalizarEsquema(ferramenta.esquema),
      });
    }
  }
  return lista;
}

export interface DefinicaoFerramentaExposta {
  nome: string;
  descricao: string;
  esquema: Record<string, unknown>;
}

export const DEFINICAO_APP_PROCURAR: DefinicaoFerramentaExposta = {
  nome: "app_procurar",
  descricao: "Procura ferramentas nos aplicativos conectados a este bot. Use antes de `app_usar` quando há muitos aplicativos.",
  esquema: {
    type: "object",
    properties: {
      pedido: { type: "string", description: "O que você precisa fazer ou o nome do aplicativo" },
    },
    required: ["pedido"],
  },
};

export const DEFINICAO_APP_USAR: DefinicaoFerramentaExposta = {
  nome: "app_usar",
  descricao: "Executa uma ferramenta encontrada com `app_procurar`, passando o nome exato e os argumentos.",
  esquema: {
    type: "object",
    properties: {
      ferramenta: { type: "string", description: "Nome exato devolvido por app_procurar (ex.: app_notion__search)" },
      argumentos: { type: "object", description: "Argumentos da ferramenta" },
    },
    required: ["ferramenta"],
  },
};

/** Se o bot tem até 60 ferramentas de aplicativos, lista todas; acima disso, troca por `app_procurar` e `app_usar`. */
export function ferramentasVisiveisParaBot(mapeadas: FerramentaMapeada[]): DefinicaoFerramentaExposta[] {
  if (mapeadas.length === 0) return [];
  if (mapeadas.length > LIMITE_FERRAMENTAS_DIRETAS) {
    return [DEFINICAO_APP_PROCURAR, DEFINICAO_APP_USAR];
  }
  return mapeadas.map((m) => ({
    nome: m.nomeExposto,
    descricao: m.descricao,
    esquema: m.esquema,
  }));
}

function semAcento(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function procurarFerramentas(mapeadas: FerramentaMapeada[], pedido: string, limite = 15): ResultadoFerramenta {
  const termos = semAcento(pedido)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
  const pontuadas = mapeadas.map((m) => {
    const alvo = semAcento(`${m.conector.nome} ${m.nomeExposto} ${m.ferramenta.nome} ${m.ferramenta.titulo ?? ""} ${m.ferramenta.descricao}`);
    let pontos = 0;
    for (const termo of termos) {
      if (semAcento(m.conector.nome).includes(termo)) pontos += 4;
      if (semAcento(m.nomeExposto).includes(termo)) pontos += 3;
      if (alvo.includes(termo)) pontos += 1;
    }
    return { m, pontos };
  });

  const filtradas = termos.length > 0 ? pontuadas.filter((p) => p.pontos > 0) : pontuadas;
  filtradas.sort((a, b) => b.pontos - a.pontos);
  const escolhidas = filtradas.slice(0, limite).map(({ m }) => ({
    ferramenta: m.nomeExposto,
    aplicativo: m.conector.nome,
    descricao: m.ferramenta.descricao || rotuloHumanoFerramenta(m.ferramenta, m.conector.nome),
    esquema: m.esquema,
  }));

  if (escolhidas.length === 0) {
    const apps = [...new Set(mapeadas.map((m) => m.conector.nome))].join(", ");
    return { texto: `Nenhuma ferramenta encontrada para "${pedido}". Aplicativos disponíveis neste bot: ${apps}.` };
  }
  return {
    texto: JSON.stringify({ totalDisponivel: mapeadas.length, encontradas: escolhidas }, null, 2),
  };
}

/**
 * Executa uma ferramenta de aplicativo externo passando por escopo do bot, permissões e trava de dados.
 */
export async function executarFerramentaExterna(dados: {
  alvo: FerramentaMapeada;
  args: Record<string, unknown>;
  ctx: ContextoRodadaMcp;
  servicos: ServicosMcp;
  sinal: AbortSignal;
  chamarRemoto: (conectorId: string, nomeOriginal: string, args: Record<string, unknown>, sinal: AbortSignal) => Promise<ResultadoChamadaExterna>;
  aoFerramentaSumir: (conectorId: string) => Promise<void>;
}): Promise<ResultadoFerramenta> {
  const { alvo, args, ctx, servicos, sinal } = dados;
  const bot = servicos.repoBots.buscar(ctx.botId);
  if (!bot || !bot.conectores.includes(alvo.conector.id)) {
    return {
      texto: `O aplicativo ${alvo.conector.nome} não está ligado neste bot. A pessoa pode ligá-lo na página do bot.`,
      erro: true,
    };
  }

  const prefs = servicos.repoBots.obterPreferencias();
  const leituraSegura = ehFerramentaDeLeitura(alvo.ferramenta, alvo.conector.nome) && !temEnderecoSuspeito(args);
  const emRiscoTodos = prefs.travaDeDados ? ctx.dados.emRisco() : [];
  const emRisco = leituraSegura ? emRiscoTodos.filter((f) => f.nome !== alvo.conector.nome) : emRiscoTodos;
  const comDados = emRisco.length > 0;

  const regrasValidas = servicos.repoConhecimento
    .listarPermissoes()
    .filter((r) => r.acao !== "nunca_perguntar" || !comDados || r.comDados);

  const vereditoRegra = avaliarRegraPermissao(regrasValidas, ctx.botId, alvo.nomeExposto, false, args, ctx.pastaBot);
  const temRegraExplicita = regrasValidas.some(
    (r) =>
      (r.botId === ctx.botId || r.botId === null) &&
      (r.padrao === "*" || (r.padrao.endsWith("*") ? alvo.nomeExposto.startsWith(r.padrao.slice(0, -1)) : r.padrao === alvo.nomeExposto)),
  );

  if (vereditoRegra === "negar") {
    return { texto: `Ação ${alvo.nomeExposto} bloqueada por uma regra de permissão.`, erro: true };
  }

  // Ação que a pessoa liberou para sempre também passa por `solicitar`: é lá que a segunda IA olha o que vem de fora.
  const passaDireto =
    leituraSegura && (temRegraExplicita ? vereditoRegra === "permitir" : prefs.autoRevisao && !comDados);

  if (!passaDireto) {
    const rotulo = rotuloHumanoFerramenta(alvo.ferramenta, alvo.conector.nome);
    const acao = rotulo.charAt(0).toLowerCase() + rotulo.slice(1);
    const decisao = await servicos.aprovacoes.solicitar({
      botId: ctx.botId,
      conversaId: ctx.conversaId,
      rodadaId: ctx.rodadaId,
      antesDeMostrar: ctx.antesDeMostrar,
      sinal: ctx.sinal,
      desistencia: sinal,
      pedido: ctx.pedido,
      dados: ctx.dados,
      ferramenta: alvo.nomeExposto,
      entrada: args,
      pastaBot: ctx.pastaBot,
      descricao: {
        titulo: `Agir no ${alvo.conector.nome}`,
        detalhe: `O bot quer ${acao} no ${alvo.conector.nome}. Confira os dados antes de permitir.`,
      },
      motivo: comDados ? explicarTrava(emRisco) : alvo.ferramenta.destrutiva
        ? "O aplicativo avisa que esta ação pode apagar dados. Confira antes de permitir."
        : undefined,
      comDados,
    });
    if (decisao.behavior === "deny") {
      return { texto: decisao.message, erro: true };
    }
  }

  try {
    const resultado = await dados.chamarRemoto(alvo.conector.id, alvo.ferramenta.nome, args, sinal);
    ctx.dados.leu({ nome: alvo.conector.nome });
    return formatarResultadoRemoto(resultado);
  } catch (erro) {
    if (erro instanceof ErroFerramentaAusente) {
      await dados.aoFerramentaSumir(alvo.conector.id).catch(() => {});
      return {
        texto: `A ferramenta "${alvo.ferramenta.nome}" não existe mais no ${alvo.conector.nome}. A lista de ferramentas foi atualizada.`,
        erro: true,
      };
    }
    return { texto: aviso(erro), erro: true };
  }
}

function formatarResultadoRemoto(res: ResultadoChamadaExterna): ResultadoFerramenta {
  const partes: string[] = [];
  for (const item of res.conteudo) {
    if (item.type === "text" && typeof item.text === "string") {
      partes.push(item.text);
    } else if (item.type === "resource" && item.resource) {
      partes.push(typeof item.resource === "string" ? item.resource : JSON.stringify(item.resource));
    } else if (item.type === "image") {
      partes.push(`[Imagem ${item.mimeType ?? ""}]`.trim());
    }
  }
  const juntado = partes.join("\n").trim() || (res.erro ? "O aplicativo devolveu um erro sem detalhes." : "Concluído.");
  const texto = juntado.length > MAX_SAIDA_TEXTO ? `${juntado.slice(0, MAX_SAIDA_TEXTO)}\n… (saída cortada por tamanho)` : juntado;
  return { texto, erro: res.erro || undefined };
}
