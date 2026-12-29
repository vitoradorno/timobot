// Adaptado de OpenMausBot (Apache-2.0): src/components/thread-tabs.ts
/** Regras das conversas de um bot: ordem das abas, o que cabe, qual abrir e a conta de não lidas. Sem React. */
import type { Bot, Conversa, Mensagem } from "@comum/tipos";

export const virtual = (id: string) => id.startsWith("c_nova_");
export function novaAba(botId: string): Conversa {
  return {
    id: "c_nova_" + botId, botId, titulo: "Nova conversa", tituloManual: false, fixada: false,
    arquivadaEm: null, estado: "parado", atividade: null, naoLidas: 0, rascunho: "", ultima: null,
    criadaEm: new Date().toISOString(),
  };
}

/**
 * O bot traz os totais de todas as conversas dele, para a lateral. A conversa principal tem os próprios números
 * em `estadoPrincipal`, `atividadePrincipal` e `naoLidasPrincipal`.
 */
export function principalDoBot(bot: Bot) {
  return {
    estado: bot.estadoPrincipal ?? bot.estado,
    atividade: bot.estadoPrincipal ? (bot.atividadePrincipal ?? null) : bot.atividade,
    naoLidas: bot.naoLidasPrincipal ?? bot.naoLidas,
  };
}

/** O bot como a conversa aberta o enxerga: o estado é o desta conversa, e não o de outra que esteja trabalhando. */
export function botNaConversa(bot: Bot, extra: Conversa | null): Bot {
  const aqui = extra ?? principalDoBot(bot);
  if (aqui.estado === bot.estado && aqui.atividade === bot.atividade) return bot;
  return { ...bot, estado: aqui.estado, atividade: aqui.atividade };
}

/** Muda as não lidas da principal sem mexer nas das outras conversas, que continuam no total. */
export function comNaoLidasNaPrincipal(bot: Bot, naoLidas: number): Bot {
  const antes = principalDoBot(bot).naoLidas;
  if (antes === naoLidas) return bot;
  return { ...bot, naoLidasPrincipal: naoLidas, naoLidas: Math.max(0, bot.naoLidas - antes) + naoLidas };
}

/** A conversa extra ganhou ou perdeu não lidas: o total do bot acompanha na hora, sem esperar o servidor. */
export function comNaoLidasNaExtra(bot: Bot, antes: number, depois: number): Bot {
  if (antes === depois) return bot;
  const principal = principalDoBot(bot).naoLidas;
  return { ...bot, naoLidasPrincipal: principal, naoLidas: Math.max(principal, bot.naoLidas - antes + depois) };
}

export type Aba = Pick<Conversa, "id" | "titulo" | "fixada" | "estado" | "naoLidas" | "arquivadaEm">;

const recencia = (c: Conversa) => c.ultima?.em ?? c.criadaEm;

/** Principal primeiro, depois as fixadas, depois as mais recentes. A arquivada só aparece enquanto está aberta. */
export function ordenarAbas(bot: Bot, conversas: Conversa[], ativa: string): Aba[] {
  const abas: Aba[] = conversas
    .filter((c) => c.botId === bot.id && !virtual(c.id) && (!c.arquivadaEm || c.id === ativa))
    .sort((a, b) => Number(b.fixada) - Number(a.fixada) || recencia(b).localeCompare(recencia(a)));
  // O rascunho aberto, ou com texto guardado, fica onde a conversa vai cair quando nascer.
  const nova = conversas.find((c) => c.botId === bot.id && virtual(c.id) && (c.id === ativa || c.rascunho.trim()));
  if (nova || (virtual(ativa) && ativa === novaAba(bot.id).id)) {
    const posicao = abas.findIndex((c) => !c.fixada);
    abas.splice(posicao < 0 ? abas.length : posicao, 0, nova ?? novaAba(bot.id));
  }
  const principal = principalDoBot(bot);
  return [{ id: bot.id, titulo: "Principal", estado: principal.estado, naoLidas: principal.naoLidas, fixada: false, arquivadaEm: null }, ...abas];
}

/** Pergunta ou aprovação em aberto também é "esperando você", mesmo com o bot já parado naquela conversa. */
export function comPedidos(abas: Aba[], esperando: ReadonlySet<string>): Aba[] {
  return abas.map((a) => (esperando.has(a.id) ? { ...a, estado: "esperando" } : a));
}

/**
 * Os recados entregues no meio da tarefa que está correndo. O servidor guarda a marca para sempre; na tela ela
 * só vale para o que veio depois do último pedido comum e na mesma rodada.
 */
export function noMeioDaVez(mensagens: Mensagem[]): Set<string> {
  const rodada = mensagens.findLast((m) => m.rodadaId)?.rodadaId;
  const pedido = mensagens.findLastIndex((m) => m.autor === "voce" && !m.noMeio);
  return new Set(mensagens.slice(pedido + 1).filter((m) => m.noMeio && (!m.rodadaId || m.rodadaId === rodada)).map((m) => m.id));
}

/** Medidas da faixa, iguais às do CSS. A largura das abas não depende do título, para nada pular quando ele muda. */
export const MEDIDAS_DA_FAIXA = { principal: 104, aba: 124, mais: 76, vao: 4 };

/** Quantas abas, contando a principal, a faixa comporta sem espremer. */
export function quantasCabem(largura: number, medidas = MEDIDAS_DA_FAIXA): number {
  const sobra = largura - medidas.principal - medidas.mais - medidas.vao;
  return 1 + Math.max(1, Math.floor(sobra / (medidas.aba + medidas.vao)));
}

/** As que aparecem: as primeiras da fila, e a aberta sempre entre elas. */
export function abasVisiveis(abas: Aba[], ativa: string, limite: number): Aba[] {
  const visiveis = abas.slice(0, Math.max(2, limite));
  const aberta = abas.find((a) => a.id === ativa);
  if (aberta && !visiveis.includes(aberta)) visiveis[visiveis.length - 1] = aberta;
  return visiveis;
}

/** Clicar no bot abre a última conversa que a pessoa usou com ele, se ela ainda está à mão. */
export function ultimaDoBot(botId: string, conversas: Conversa[], ultima?: string | null): string {
  return conversas.find((c) => c.botId === botId && c.id === ultima && !c.arquivadaEm && !virtual(c.id))?.id ?? botId;
}

/** Onde escrever para este bot a partir de outra tela: na conversa dele que está aberta, ou na principal. */
export function conversaParaFalarCom(botId: string, ativa: string | null, conversas: Conversa[]): string {
  return conversas.some((c) => c.id === ativa && c.botId === botId) ? ativa! : botId;
}

/** O que a aba conta, por ordem de urgência. */
export type Sinal = "esperando" | "trabalhando" | "nao-lida" | null;
export function sinalDa(aba: Pick<Aba, "estado" | "naoLidas">): Sinal {
  if (aba.estado === "esperando") return "esperando";
  if (aba.estado === "trabalhando" || aba.estado === "preparando") return "trabalhando";
  return aba.naoLidas > 0 ? "nao-lida" : null;
}

export const NOME_DO_SINAL: Record<Exclude<Sinal, null>, string> = {
  esperando: "esperando você",
  trabalhando: "trabalhando",
  "nao-lida": "não lida",
};

/** Só as falhas em que trocar de IA ajuda: cota, acesso, chave, modelo ou provedor fora do ar. */
const FALHA_DE_IA =
  /limite de uso|não está conectado|entre com o google|recusou o acesso|foi recusada pelo provedor|chave de api|créditos desta chave|permissão para acessar este modelo|modelo ou o endereço|provedor de ia está|falar com o (provedor|claude|chatgpt|antigravity)|escolha outra ia|esta ia não está disponível|não há uma ia disponível|a ia não respondeu/i;
export const falhaDeIa = (texto: string) => FALHA_DE_IA.test(texto);
