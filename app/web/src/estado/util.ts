import type { CSSProperties } from "react";
import type { Bot, EstadoBot, Esforco, Mensagem, MotorId, Preferencias } from "@comum/tipos";
import type { Humor } from "@/avatar/boneco";
import { CORES, FORMAS, type FormaId } from "@/avatar/formas";

/** Janela só de uma conversa, aberta por "Nova janela". */
export const JANELA_SOLO = typeof location !== "undefined" && new URLSearchParams(location.search).has("solo");

export function formaSegura(forma: string): FormaId {
  return (FORMAS as readonly string[]).includes(forma) ? (forma as FormaId) : "bolinha";
}

export function corHexBot(cor: string): string {
  if (cor.startsWith("#")) return cor;
  return CORES.find((c) => c.id === cor)?.hex ?? "#0a0a0a";
}

/**
 * Cor que a conversa usa no botão de enviar e no divisor "Não lida". Preto e cinza somem como
 * destaque, então nesses o texto fica azul e o botão segue o tema.
 */
export function estiloDeDestaque(cor: string | undefined, destaque: Preferencias["destaque"]): CSSProperties {
  const hex = cor ? corHexBot(cor) : "";
  const neutro = destaque === "neutro" || !hex || hex === corHexBot("preto") || hex === corHexBot("cinza");
  return {
    "--destaque-botao": neutro ? "var(--cor-bot)" : `color-mix(in srgb, ${hex} 92%, #000)`,
    "--destaque-icone": neutro ? "var(--texto-inverso)" : "#fff",
    // Misturar com a cor do texto escurece no tema claro e clareia no escuro.
    "--destaque-texto": neutro ? "var(--azul)" : `color-mix(in srgb, ${hex} 72%, var(--texto))`,
  } as CSSProperties;
}

const NOMES_DE_ESFORCO: Record<Esforco, string> = {
  low: "Baixo (mais rápido)",
  medium: "Médio",
  high: "Alto",
  xhigh: "Muito alto",
  max: "Máximo (mais lento)",
};

export const opcoesDeEsforco = (esforcos: Esforco[]) =>
  esforcos.map((e) => ({ valor: e, rotulo: NOMES_DE_ESFORCO[e] ?? e }));

/** Os aplicativos da conta Claude só entram com o Claude Code. Os do espaço valem para qualquer motor. */
export const podeUsarAplicativos = (motor: MotorId) => motor === "claude" || motor === "simulado";

export function estadoParaHumor(
  estado: EstadoBot,
  emConversaAberta: boolean,
  felizAte: number,
  agora = Date.now(),
): Humor {
  if (estado === "preparando") return "preparando";
  if (estado === "trabalhando") return "trabalhando";
  if (estado === "esperando") return "esperando";
  if (estado === "erro") return "triste";
  if (felizAte > agora) return "feliz";
  return emConversaAberta ? "atento" : "descanso";
}

export function iniciaisDoNome(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "VC";
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return `${partes[0][0]}${partes[partes.length - 1][0]}`.toUpperCase();
}

export function formatarSeparadorData(iso: string): string {
  const data = new Date(iso);
  const agora = new Date();
  const mesmoDia =
    data.getFullYear() === agora.getFullYear() &&
    data.getMonth() === agora.getMonth() &&
    data.getDate() === agora.getDate();

  const hora = data.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (mesmoDia) return `Hoje ${hora}`;

  const ontem = new Date(agora);
  ontem.setDate(agora.getDate() - 1);
  const ehOntem =
    data.getFullYear() === ontem.getFullYear() &&
    data.getMonth() === ontem.getMonth() &&
    data.getDate() === ontem.getDate();
  if (ehOntem) return `Ontem ${hora}`;

  const semana = data.toLocaleDateString("pt-BR", { weekday: "short" });
  const dia = data.getDate();
  const mes = data.toLocaleDateString("pt-BR", { month: "short" });
  return `${semana}, ${dia} de ${mes} ${hora}`;
}

export function formatarGrupoDia(iso: string): string {
  const data = new Date(iso);
  const agora = new Date();
  if (
    data.getFullYear() === agora.getFullYear() &&
    data.getMonth() === agora.getMonth() &&
    data.getDate() === agora.getDate()
  ) {
    return "Hoje";
  }
  const ontem = new Date(agora);
  ontem.setDate(agora.getDate() - 1);
  if (
    data.getFullYear() === ontem.getFullYear() &&
    data.getMonth() === ontem.getMonth() &&
    data.getDate() === ontem.getDate()
  ) {
    return "Ontem";
  }
  return data.toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
}

/** "https://www.loja.com/carrinho" vira "loja.com"; página em branco vira "". */
export function nomeDoSite(endereco: string): string {
  try {
    return new URL(endereco).host.replace(/^www\./, "");
  } catch {
    return "";
  }
}

const listaEmPortugues = new Intl.ListFormat("pt-BR");

/** "a.com, b.com e c.com" */
export const emLista = (itens: string[]) => listaEmPortugues.format(itens);

export function formatarDataCurta(iso: string): string {
  const data = new Date(iso);
  return data.toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
}

/** Só os formatos que o navegador mostra direto numa miniatura. */
export function ehImagem(anexo: { mime: string }): boolean {
  return /^image\/(png|jpe?g|gif|webp|avif)$/i.test(anexo.mime);
}

export function formatarTamanho(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const n = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  if (bytes < 1024 * 1024) return `${n(bytes / 1024)} KB`;
  return `${n(bytes / (1024 * 1024))} MB`;
}

export function precisaSeparadorData(anterior: Mensagem | undefined, atual: Mensagem): boolean {
  if (!anterior) return true;
  const t1 = new Date(anterior.criadaEm).getTime();
  const t2 = new Date(atual.criadaEm).getTime();
  return t2 - t1 > 1000 * 60 * 90;
}

export type PosicaoGrupo = "unico" | "inicio" | "meio" | "fim";

export function posicaoNoGrupo(mensagens: Mensagem[], indice: number): PosicaoGrupo {
  const atual = mensagens[indice];
  if (atual.tipo !== "texto" && atual.tipo !== "erro") return "unico";

  const ant = mensagens[indice - 1];
  const prox = mensagens[indice + 1];

  const mesmoAnt =
    !!ant &&
    (ant.tipo === "texto" || ant.tipo === "erro") &&
    ant.autor === atual.autor &&
    ant.botId === atual.botId &&
    !precisaSeparadorData(ant, atual) &&
    !atual.citacao;

  const mesmoProx =
    !!prox &&
    (prox.tipo === "texto" || prox.tipo === "erro") &&
    prox.autor === atual.autor &&
    prox.botId === atual.botId &&
    !precisaSeparadorData(atual, prox) &&
    !prox.citacao;

  if (mesmoAnt && mesmoProx) return "meio";
  if (mesmoAnt) return "fim";
  if (mesmoProx) return "inicio";
  return "unico";
}

export function ordenarBotsVisiveis(bots: Bot[]): { principal: Bot | null; fixados: Bot[]; comuns: Bot[] } {
  const visiveis = bots.filter((b) => !b.oculto);
  const principal = visiveis.find((b) => b.principal) ?? null;
  const resto = visiveis.filter((b) => !b.principal).sort((a, b) => a.ordem - b.ordem);
  return {
    principal,
    fixados: resto.filter((b) => b.fixado),
    comuns: resto.filter((b) => !b.fixado),
  };
}

export function descreverCron(cron: string): string {
  const partes = cron.trim().split(/\s+/);
  if (partes.length !== 5) return cron;
  const [min, hora, diaMes, mes, diaSem] = partes;
  const hh = hora.padStart(2, "0");
  const mm = min.padStart(2, "0");
  if (diaMes === "*" && mes === "*") {
    if (diaSem === "1-5") return `Dias úteis por volta das ${hh}:${mm}`;
    if (diaSem === "*") return `Todos os dias por volta das ${hh}:${mm}`;
    const dias: Record<string, string> = {
      "0": "Aos domingos",
      "1": "Às segundas",
      "2": "Às terças",
      "3": "Às quartas",
      "4": "Às quintas",
      "5": "Às sextas",
      "6": "Aos sábados",
    };
    if (dias[diaSem]) return `${dias[diaSem]} por volta das ${hh}:${mm}`;
  }
  return cron;
}

export function aplicarTemaNoDocumento(tema: "sistema" | "claro" | "escuro") {
  const escuro =
    tema === "escuro" ||
    (tema === "sistema" && typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.tema = escuro ? "escuro" : "claro";
}

export function limparMarcacaoChips(texto: string): string {
  return texto.replace(/\[\[[^|\]]+\|([^\]]+)\]\]/g, "$1");
}

/** Mensagem em uma linha só, sem marcação, para listas e avisos. */
export function textoDePrevia(texto: string | null | undefined): string {
  if (!texto) return "";
  return limparMarcacaoChips(texto)
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*_`~]{1,3}(?=\S)|(?<=\S)[*_`~]{1,3}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function baixarArquivo(nomeArquivo: string, conteudo: string, tipo: string) {
  const blob = new Blob([conteudo], { type: tipo });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nomeArquivo;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
