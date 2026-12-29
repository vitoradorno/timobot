import { fraseEmail, type GatilhoEmail } from "./email.ts";
// Adaptado em parte de OpenMausBot (Apache 2.0): packages/phone-protocol/src/routine-schedule.ts (validação de fuso IANA e cálculo de próximas datas em horário de verão)
import { Cron } from "croner";

/** O que faz uma rotina começar, além do horário. */
export type Gatilho =
  | { tipo: "horario" }
  /** outro sistema chama um endereço secreto (formulário, planilha, Make, Zapier, CRM) */
  | { tipo: "chamada" }
  | GatilhoEmail
  /** chegou mensagem num canal (Telegram, WhatsApp) */
  | { tipo: "canal"; canalId: string; contem: string | null }
  /** logo depois que outra rotina termina bem */
  | { tipo: "rotina"; rotinaId: string }
  /** apareceu ou mudou um arquivo na pasta do bot */
  | { tipo: "arquivo"; pasta: string };

/** O "quando" de uma rotina que não começa por horário, na lista e no histórico. */
export function quandoDoGatilho(gatilho: Exclude<Gatilho, { tipo: "horario" }>, nomeDaOrigem = "outra rotina"): string {
  switch (gatilho.tipo) {
    case "email": return fraseEmail(gatilho);
    case "chamada":
      return "Quando chegar chamada externa";
    case "canal":
      return gatilho.contem ? `Mensagem no canal contendo "${gatilho.contem}"` : "Qualquer mensagem no canal";
    case "rotina":
      return `Depois de "${nomeDaOrigem}"`;
    case "arquivo":
      return gatilho.pasta ? `Quando mudar arquivo em ${gatilho.pasta}` : "Quando mudar arquivo na pasta do bot";
  }
}

/**
 * Conferência antes de chamar a IA: roda no computador do bot e não gasta cota.
 * Saída vazia, ou igual à da última vez, quer dizer que não há novidade.
 */
export interface Conferencia {
  /** comando de terminal ou endereço para vigiar */
  tipo: "comando" | "pagina";
  valor: string;
}

export interface ExecucaoDaRotina {
  rodadaId: string | null;
  em: string;
  /** sem_novidade: a conferência não achou nada e a IA nem foi chamada */
  resultado: "concluida" | "quieta" | "sem_novidade" | "erro" | "interrompida" | "adiada";
  texto: string;
  mensagemId: string | null;
}

export interface ResultadoTesteConferencia {
  ok: boolean;
  situacao: "novidade" | "sem_novidade" | "vazio" | "erro";
  texto: string;
  diferenca: string | null;
  duracaoMs: number;
  erro?: string;
}

export interface ResultadoExecucaoManual {
  ok: boolean;
  resultado: ExecucaoDaRotina["resultado"] | "iniciada";
  texto: string;
  rodadaId: string | null;
  mensagemId: string | null;
  execucao?: ExecucaoDaRotina;
}

export interface DadosCriarRotina {
  nome: string;
  instrucoes: string;
  cron?: string;
  fuso?: string;
  quando?: string;
  ativa?: boolean;
  gatilho?: Gatilho;
  conferencia?: Conferencia | null;
}

export type DadosAtualizarRotina = Partial<DadosCriarRotina> & {
  pausadaPor?: string | null;
  regenerarChamada?: boolean;
};

export interface ResultadoFraseCron {
  ok: true;
  cron: string;
  quando: string;
  /** Aviso quando a regra usa recurso além do cron clássico de 5 campos, como último dia do mês. */
  explicacao?: string;
}

export type ParseFraseCron = ResultadoFraseCron | { ok: false; erro: string };

export const EXPLICACAO_ULTIMO_DIA =
  "O cron comum de 5 campos não tem último dia do mês; usamos L no dia do mês para acompanhar meses de 28, 29, 30 e 31 dias.";

const MAX_CRON_LEN = 128;
const MAX_PREVIA_RUNS = 100;

export function fusoValido(fuso: string): boolean {
  const limpo = fuso.trim();
  if (!limpo || limpo.length > 128) return false;
  if (!(limpo === "UTC" || /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)+$/.test(limpo))) {
    return false;
  }
  try {
    new Intl.DateTimeFormat("pt-BR", { timeZone: limpo }).format(0);
    return true;
  } catch {
    return false;
  }
}

function criarCronInterno(cron: string, fuso: string): Cron {
  const expr = cron.trim().replace(/\s+/g, " ");
  const campos = expr.split(" ");
  if (expr.length > MAX_CRON_LEN || campos.length !== 5 || expr.includes("@")) {
    throw new Error("A expressão cron precisa ter exatamente 5 campos (minuto hora dia mês semana).");
  }
  if (!fusoValido(fuso)) {
    throw new Error("Fuso horário inválido. Use um nome como America/Sao_Paulo ou UTC.");
  }
  try {
    return new Cron(expr, { timezone: fuso.trim(), mode: "5-part", paused: true });
  } catch {
    throw new Error("Expressão cron inválida. Confira os 5 campos (minuto hora dia mês semana).");
  }
}

/**
 * Calcula instantes estritamente futuros, respeitando horário de verão:
 * horários inexistentes avançam pela lacuna e horários repetidos ocorrem uma única vez.
 */
export function proximasExecucoes(
  cron: string,
  fuso: string,
  quantidade = 3,
  aPartirDe: Date = new Date(),
): Date[] {
  if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > MAX_PREVIA_RUNS) {
    throw new Error("Escolha entre 1 e 100 próximas execuções.");
  }
  const inicioMs = aPartirDe.getTime();
  if (!Number.isFinite(inicioMs)) {
    throw new Error("Data inicial inválida.");
  }
  const job = criarCronInterno(cron, fuso);
  try {
    const maximo = quantidade + 1440;
    let pedido = quantidade;
    while (true) {
      const candidatas = job.nextRuns(pedido, aPartirDe);
      const saida: Date[] = [];
      for (const data of candidatas) {
        const ms = data.getTime();
        if (!Number.isFinite(ms)) continue;
        const ultima = saida.length > 0 ? saida[saida.length - 1].getTime() : inicioMs;
        if (ms > ultima) saida.push(data);
        if (saida.length === quantidade) return saida;
      }
      if (candidatas.length < pedido || pedido === maximo) return saida;
      pedido = Math.min(maximo, pedido * 2);
    }
  } finally {
    job.stop();
  }
}

export function validarCron(cron: string, fuso: string): Date | null {
  const proximas = proximasExecucoes(cron, fuso, 1);
  if (proximas.length === 0) {
    throw new Error("Essa data não existe no calendário. Escolha outra combinação de dia e mês.");
  }
  return proximas[0];
}

export function calcularProximaExecucao(cron: string, fuso: string, aPartirDe: Date = new Date()): string | null {
  try {
    const [proxima] = proximasExecucoes(cron, fuso, 1, aPartirDe);
    return proxima ? proxima.toISOString() : null;
  } catch {
    return null;
  }
}

// --- Conversão bidirecional: frase em português <-> cron ---

const DIAS_SEMANA_FEM = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"] as const;
const MESES_PT = [
  "",
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
] as const;

const MAPA_DIAS: Record<string, number> = {
  domingo: 0, domingos: 0, dom: 0,
  segunda: 1, segundas: 1, seg: 1,
  terca: 2, tercas: 2, ter: 2,
  quarta: 3, quartas: 3, qua: 3,
  quinta: 4, quintas: 4, qui: 4,
  sexta: 5, sextas: 5, sex: 5,
  sabado: 6, sabados: 6, sab: 6,
};

const MAPA_MESES: Record<string, number> = {
  janeiro: 1, jan: 1, fevereiro: 2, fev: 2, marco: 3, mar: 3,
  abril: 4, abr: 4, maio: 5, mai: 5, junho: 6, jun: 6,
  julho: 7, jul: 7, agosto: 8, ago: 8, setembro: 9, set: 9,
  outubro: 10, out: 10, novembro: 11, nov: 11, dezembro: 12, dez: 12,
};

function semAcento(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function formatarHora(h: number, m: number): string {
  return `${h}:${String(m).padStart(2, "0")}`;
}

function juntarListaPt(itens: string[]): string {
  if (itens.length <= 1) return itens[0] ?? "";
  if (itens.length === 2) return `${itens[0]} e ${itens[1]}`;
  return `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
}

function normalizarDiaSemanaNumero(n: number): number {
  return n === 7 ? 0 : n;
}

function parseListaInteiros(campo: string, min: number, max: number, mapear?: (n: number) => number): number[] | null {
  if (!/^\d+(,\d+)*$/.test(campo)) return null;
  const nums = campo.split(",").map((p) => Number.parseInt(p, 10));
  if (nums.some((n) => !Number.isInteger(n) || n < min || n > max)) return null;
  const convertidos = mapear ? nums.map(mapear) : nums;
  return [...new Set(convertidos)].sort((a, b) => a - b);
}

function descreverDiasSemana(diaSem: string): string | null {
  if (diaSem === "*") return null;
  const limpo = diaSem.trim();
  if (limpo === "1-5") return "Dias úteis";
  if (limpo === "0,6" || limpo === "6,0" || limpo === "6,7" || limpo === "0,7") return "Fins de semana";

  const faixa = /^([0-7])-([0-7])$/.exec(limpo);
  if (faixa) {
    const a = normalizarDiaSemanaNumero(Number.parseInt(faixa[1], 10));
    const b = normalizarDiaSemanaNumero(Number.parseInt(faixa[2], 10));
    if (a === 1 && b === 5) return "Dias úteis";
    return `De ${DIAS_SEMANA_FEM[a]} a ${DIAS_SEMANA_FEM[b]}`;
  }

  const lista = parseListaInteiros(limpo, 0, 7, normalizarDiaSemanaNumero);
  if (!lista || lista.length === 0) return null;
  if (lista.length === 2 && lista[0] === 0 && lista[1] === 6) return "Fins de semana";
  if (lista.length === 1) {
    const d = lista[0];
    const artigo = d === 0 || d === 6 ? "Todo" : "Toda";
    return `${artigo} ${DIAS_SEMANA_FEM[d]}`;
  }
  const primeiro = lista[0];
  const artigo = primeiro === 0 || primeiro === 6 ? "Todo" : "Toda";
  return `${artigo} ${juntarListaPt(lista.map((d) => DIAS_SEMANA_FEM[d]))}`;
}

function descreverFiltroSemanaSufixo(diaSem: string): string {
  if (diaSem === "*") return "";
  if (diaSem === "1-5") return " em dias úteis";
  if (diaSem === "0,6" || diaSem === "6,0") return " nos fins de semana";
  const d = descreverDiasSemana(diaSem);
  if (!d) return "";
  return `, ${d.charAt(0).toLowerCase()}${d.slice(1)}`;
}

/** Traduz um cron de 5 campos para uma frase curta e natural em português do Brasil. */
export function cronParaFrase(cron: string): string {
  const partes = cron.trim().replace(/\s+/g, " ").split(" ");
  if (partes.length !== 5) return cron;
  const [min, hora, diaMes, mes, diaSem] = partes;

  // Todo minuto
  if (min === "*" && hora === "*" && diaMes === "*" && mes === "*" && diaSem === "*") {
    return "A cada minuto";
  }

  // A cada N minutos (opcionalmente com faixa de horas e dias da semana)
  const stepMin = /^\*\/(\d+)$/.exec(min);
  if (stepMin && diaMes === "*" && mes === "*") {
    const n = Number.parseInt(stepMin[1], 10);
    const base = n === 1 ? "A cada minuto" : `A cada ${n} minutos`;
    const faixaH = /^(\d+)-(\d+)$/.exec(hora);
    const sufDia = descreverFiltroSemanaSufixo(diaSem);
    if (hora === "*") return `${base}${sufDia}`;
    if (faixaH) return `${base} das ${Number(faixaH[1])} às ${Number(faixaH[2])}${sufDia}`;
  }

  // A cada hora (no minuto 0 ou M)
  if (/^\d+$/.test(min) && hora === "*" && diaMes === "*" && mes === "*") {
    const m = Number.parseInt(min, 10);
    const sufDia = descreverFiltroSemanaSufixo(diaSem);
    return m === 0 ? `A cada hora${sufDia}` : `A cada hora no minuto ${m}${sufDia}`;
  }

  // A cada N horas (todo o dia ou numa faixa)
  if (/^\d+$/.test(min) && diaMes === "*" && mes === "*") {
    const m = Number.parseInt(min, 10);
    const stepH = /^\*\/(\d+)$/.exec(hora);
    const faixaStepH = /^(\d+)-(\d+)\/(\d+)$/.exec(hora);
    const sufDia = descreverFiltroSemanaSufixo(diaSem);
    const sufMin = m > 0 ? ` no minuto ${m}` : "";
    if (stepH) {
      const n = Number.parseInt(stepH[1], 10);
      return `${n === 1 ? "A cada hora" : `A cada ${n} horas`}${sufMin}${sufDia}`;
    }
    if (faixaStepH) {
      const h1 = Number.parseInt(faixaStepH[1], 10);
      const h2 = Number.parseInt(faixaStepH[2], 10);
      const n = Number.parseInt(faixaStepH[3], 10);
      return `${n === 1 ? "A cada hora" : `A cada ${n} horas`} das ${h1} às ${h2}${sufMin}${sufDia}`;
    }
  }

  // Horário fixo (uma ou várias horas no mesmo minuto)
  const mNum = /^\d+$/.test(min) ? Number.parseInt(min, 10) : null;
  const horas = parseListaInteiros(hora, 0, 23);
  if (mNum !== null && mNum >= 0 && mNum <= 59 && horas && horas.length > 0) {
    const textoHoras = juntarListaPt(horas.map((h) => formatarHora(h, mNum)));

    // Diário / dias da semana
    if (diaMes === "*" && mes === "*") {
      if (diaSem === "*") return `Todos os dias às ${textoHoras}`;
      const descSem = descreverDiasSemana(diaSem);
      if (descSem) return `${descSem} às ${textoHoras}`;
    }

    // Último dia do mês
    if (diaMes.toUpperCase() === "L" && diaSem === "*") {
      if (mes === "*") return `Último dia do mês às ${textoHoras}`;
      const mLista = parseListaInteiros(mes, 1, 12);
      if (mLista && mLista.length === 1) {
        return `Último dia de ${MESES_PT[mLista[0]]} às ${textoHoras}`;
      }
    }

    // Dia(s) do mês
    const diasMes = parseListaInteiros(diaMes, 1, 31);
    if (diasMes && diasMes.length > 0 && diaSem === "*") {
      if (mes === "*") {
        if (diasMes.length === 1) return `Todo dia ${diasMes[0]} às ${textoHoras}`;
        return `Dias ${juntarListaPt(diasMes.map(String))} de cada mês às ${textoHoras}`;
      }
      const stepMes = /^\*\/(\d+)$/.exec(mes);
      if (stepMes && diasMes.length === 1) {
        const n = Number.parseInt(stepMes[1], 10);
        return `A cada ${n} meses no dia ${diasMes[0]} às ${textoHoras}`;
      }
      const mLista = parseListaInteiros(mes, 1, 12);
      if (mLista && mLista.length === 1 && diasMes.length === 1) {
        return `Todo dia ${diasMes[0]} de ${MESES_PT[mLista[0]]} às ${textoHoras}`;
      }
    }
  }

  return cron;
}

function extrairHorarios(texto: string): { horas: number[]; minuto: number } | null {
  // Trata "ao meio-dia" e "a meia-noite"
  if (/\bmeio[\s-]dia\b/.test(texto)) return { horas: [12], minuto: 0 };
  if (/\bmeia[\s-]noite\b/.test(texto)) return { horas: [0], minuto: 0 };

  // Primeiro tenta horas com separador explícito ("8:00", "08:30", "8h30", "8h")
  const bloco = /\b(?:as|a)\s+([0-9:,h\s]+?(?:\be\b\s*[0-9:h]+)*)(?=$|,\s*[a-z]|\s+(?:em|nos|nas|toda|todo|dias|de|da|do)\b)/.exec(texto);
  const trecho = bloco ? bloco[1] : texto;
  const encontrados: Array<{ h: number; m: number }> = [];
  const regexHora = /\b(\d{1,2})(?::(\d{2})|h(\d{2})?|(?:\s*horas?))\b/g;
  let match: RegExpExecArray | null;
  while ((match = regexHora.exec(trecho)) !== null) {
    const h = Number.parseInt(match[1], 10);
    const m = match[2] !== undefined ? Number.parseInt(match[2], 10) : match[3] !== undefined ? Number.parseInt(match[3], 10) : 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      encontrados.push({ h, m });
    }
  }
  if (encontrados.length === 0 && bloco) {
    const simples = /\b(\d{1,2})\b/g;
    while ((match = simples.exec(bloco[1])) !== null) {
      const h = Number.parseInt(match[1], 10);
      if (h >= 0 && h <= 23) encontrados.push({ h, m: 0 });
    }
  }
  if (encontrados.length === 0) return null;
  const minuto = encontrados[0].m;
  if (encontrados.some((e) => e.m !== minuto)) return null;
  const horas = [...new Set(encontrados.map((e) => e.h))].sort((a, b) => a - b);
  return { horas, minuto };
}

function extrairFiltroDiasSemana(texto: string): string | null {
  if (/\bdias?\s+uteis\b|\bsegunda(?:-feira)?\s+a\s+sexta(?:-feira)?\b/.test(texto)) {
    return "1-5";
  }
  if (/\bfins?\s+de\s+semana\b|\bfinais?\s+de\s+semana\b/.test(texto)) {
    return "0,6";
  }
  const faixa = /\bde\s+(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:-feira)?\s+a\s+(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:-feira)?\b/.exec(
    texto,
  );
  if (faixa) {
    const a = MAPA_DIAS[faixa[1]];
    const b = MAPA_DIAS[faixa[2]];
    if (a !== undefined && b !== undefined) return `${a}-${b}`;
  }

  const tokens = texto.replace(/-feira/g, "").match(/\b(domingos?|segundas?|tercas?|quartas?|quintas?|sextas?|sabados?|dom|seg|ter|qua|qui|sex|sab)\b/g);
  if (!tokens || tokens.length === 0) return null;
  const nums = [...new Set(tokens.map((t) => MAPA_DIAS[t]).filter((n): n is number => n !== undefined))].sort((a, b) => a - b);
  return nums.length > 0 ? nums.join(",") : null;
}

function extrairFaixaHoras(texto: string): { inicio: number; fim: number } | null {
  const m = /\b(?:das|entre(?:\s+as)?)\s+(\d{1,2})(?:h|:00)?\s+(?:as|a|ate(?:\s+as)?|e)\s+(\d{1,2})(?:h|:00)?\b/.exec(texto);
  if (!m) return null;
  const inicio = Number.parseInt(m[1], 10);
  const fim = Number.parseInt(m[2], 10);
  if (inicio < 0 || inicio > 23 || fim < 0 || fim > 23 || inicio > fim) return null;
  return { inicio, fim };
}

/** Converte uma frase em português do Brasil para cron de 5 campos (ou valida um cron já pronto). */
export function fraseParaCron(entrada: string, fuso = "America/Sao_Paulo"): ParseFraseCron {
  const bruta = entrada.trim();
  if (!bruta) {
    return { ok: false, erro: "Escreva quando a rotina deve rodar, como 'Dias úteis às 8:00'." };
  }

  // Aceita expressão cron de 5 campos direto.
  const camposDiretos = bruta.replace(/\s+/g, " ").split(" ");
  if (camposDiretos.length === 5 && /^[\d*/,\-lL]+$/.test(camposDiretos.join(""))) {
    const expr = camposDiretos.join(" ").toUpperCase();
    try {
      validarCron(expr, fuso);
      return {
        ok: true,
        cron: expr,
        quando: cronParaFrase(expr),
        ...(expr.split(" ")[2] === "L" ? { explicacao: EXPLICACAO_ULTIMO_DIA } : {}),
      };
    } catch (erro) {
      return { ok: false, erro: erro instanceof Error ? erro.message : "Expressão cron inválida." };
    }
  }

  const t = semAcento(bruta).replace(/\s+/g, " ").trim();
  const diaSem = extrairFiltroDiasSemana(t) ?? "*";

  // 1. A cada minuto / a cada N minutos
  if (/^(?:a\s+cada|todo)\s+minuto$/.test(t)) {
    return { ok: true, cron: "* * * * *", quando: cronParaFrase("* * * * *") };
  }
  const mMin = /(?:a\s+cada\s+(\d+)\s*min(?:utos?)?|de\s+(\d+)\s+em\s+\d+\s*min(?:utos?)?)/.exec(t);
  if (mMin) {
    const n = Number.parseInt(mMin[1] ?? mMin[2], 10);
    if (!Number.isInteger(n) || n < 1 || n > 59) {
      return { ok: false, erro: "O intervalo em minutos precisa ficar entre 1 e 59." };
    }
    const faixa = extrairFaixaHoras(t);
    const campoHora = faixa ? `${faixa.inicio}-${faixa.fim}` : "*";
    const cron = `${n === 1 ? "*" : `*/${n}`} ${campoHora} * * ${diaSem}`;
    return { ok: true, cron, quando: cronParaFrase(cron) };
  }

  // 2. A cada hora / a cada N horas
  const mHora = /(?:a\s+cada\s+(\d+)\s*h(?:oras?)?|de\s+(\d+)\s+em\s+\d+\s*h(?:oras?)?|^(?:a\s+cada|toda)\s+hora\b)/.exec(t);
  if (mHora) {
    const n = mHora[1] || mHora[2] ? Number.parseInt(mHora[1] ?? mHora[2], 10) : 1;
    if (!Number.isInteger(n) || n < 1 || n > 23) {
      return { ok: false, erro: "O intervalo em horas precisa ficar entre 1 e 23." };
    }
    const minMatch = /\bno\s+minuto\s+(\d{1,2})\b/.exec(t);
    const minuto = minMatch ? Number.parseInt(minMatch[1], 10) : 0;
    if (minuto < 0 || minuto > 59) {
      return { ok: false, erro: "O minuto precisa ficar entre 0 e 59." };
    }
    const faixa = extrairFaixaHoras(t);
    let campoHora: string;
    if (faixa) {
      campoHora = `${faixa.inicio}-${faixa.fim}/${n}`;
    } else {
      campoHora = n === 1 ? "*" : `*/${n}`;
    }
    const cron = `${minuto} ${campoHora} * * ${diaSem}`;
    return { ok: true, cron, quando: cronParaFrase(cron) };
  }

  // A partir daqui precisa de horário (padrão 9:00 só se explicitamente ausente? Não: exigir horário claro ou usar padrão se especificado).
  const horarios = extrairHorarios(t);
  if (!horarios) {
    return {
      ok: false,
      erro: "Não entendi o horário. Escreva algo como 'Dias úteis às 8:00', 'Toda segunda e quinta às 9:30' ou 'A cada 2 horas das 9 às 18'.",
    };
  }
  const campoMin = String(horarios.minuto);
  const campoHora = horarios.horas.join(",");

  // 3. Último dia do mês (ou de um mês específico)
  if (/\bultimo\s+dia\b/.test(t)) {
    const mesMatch = new RegExp(`\\bde\\s+(${Object.keys(MAPA_MESES).join("|")})\\b`).exec(t);
    const campoMes = mesMatch ? String(MAPA_MESES[mesMatch[1]]) : "*";
    const cron = `${campoMin} ${campoHora} L ${campoMes} *`;
    return { ok: true, cron, quando: cronParaFrase(cron), explicacao: EXPLICACAO_ULTIMO_DIA };
  }

  // 4. A cada N meses / trimestralmente / bimestralmente / semestralmente
  const mMeses = /\ba\s+cada\s+(\d+)\s+meses\b|\b(bimestralmente|trimestralmente|semestralmente)\b/.exec(t);
  if (mMeses) {
    const passo = mMeses[1]
      ? Number.parseInt(mMeses[1], 10)
      : mMeses[2] === "bimestralmente"
        ? 2
        : mMeses[2] === "trimestralmente"
          ? 3
          : 6;
    if (passo < 1 || passo > 12) {
      return { ok: false, erro: "O intervalo em meses precisa ficar entre 1 e 12." };
    }
    const diaMatch = /\bdia\s+(\d{1,2})\b/.exec(t);
    const dia = diaMatch ? Number.parseInt(diaMatch[1], 10) : 1;
    if (dia < 1 || dia > 31) return { ok: false, erro: "O dia do mês precisa ficar entre 1 e 31." };
    const cron = `${campoMin} ${campoHora} ${dia} */${passo} *`;
    return { ok: true, cron, quando: cronParaFrase(cron) };
  }

  // 5. Dia(s) específico(s) do mês (ex.: "todo dia 1 às 9:00", "dias 1 e 15 de cada mês às 8:00", "dia 15 de março às 10:00")
  const mPrimeiro = /\bprimeiro\s+dia\s+do\s+mes\b/.test(t);
  const mDiasMes = /\bdias?\s+(\d{1,2}(?:\s*(?:,|e)\s*\d{1,2})*)\b/.exec(t);
  if (mPrimeiro || mDiasMes) {
    const dias = mPrimeiro
      ? [1]
      : [...new Set((mDiasMes![1].match(/\d{1,2}/g) ?? []).map((n) => Number.parseInt(n, 10)))].sort((a, b) => a - b);
    if (dias.some((d) => d < 1 || d > 31)) {
      return { ok: false, erro: "O dia do mês precisa ficar entre 1 e 31." };
    }
    const mesMatch = new RegExp(`\\bde\\s+(${Object.keys(MAPA_MESES).join("|")})\\b`).exec(t);
    const campoMes = mesMatch ? String(MAPA_MESES[mesMatch[1]]) : "*";
    const cron = `${campoMin} ${campoHora} ${dias.join(",")} ${campoMes} *`;
    try {
      validarCron(cron, fuso);
    } catch (erro) {
      return { ok: false, erro: erro instanceof Error ? erro.message : "Data inválida." };
    }
    return { ok: true, cron, quando: cronParaFrase(cron) };
  }

  // 6. Dias da semana específicos
  if (diaSem !== "*") {
    const cron = `${campoMin} ${campoHora} * * ${diaSem}`;
    return { ok: true, cron, quando: cronParaFrase(cron) };
  }

  // 7. Todos os dias / diariamente / apenas um horário
  if (/\b(?:todos?\s+os\s+dias|todo\s+dia|diariamente)\b/.test(t) || /^(?:as|a|ao)\s+/.test(t)) {
    const cron = `${campoMin} ${campoHora} * * *`;
    return { ok: true, cron, quando: cronParaFrase(cron) };
  }

  return {
    ok: false,
    erro: "Não reconheci essa frequência. Tente 'Todos os dias às 8:00', 'Dias úteis às 8:00', 'Toda segunda e quinta às 9:00' ou 'Último dia do mês às 18:00'.",
  };
}
