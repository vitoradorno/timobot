import { PROVEDORES_IA, type ChaveIa, type ModeloDeChave, type ReservaIa } from "@comum/ia";
import type { Bot, Esforco, EstadoMotor, MotorId, Preferencias } from "@comum/tipos";

/** Uma IA escolhida, do jeito que o servidor guarda. No motor `api`, o modelo leva o id da chave na frente. */
export interface EscolhaDeIa {
  motor: MotorId;
  modelo: string | null;
}

export type EstadoDaFonte = "pronta" | "acabou" | "recusada" | "sem_credito" | "fora_do_ar" | "nao_testada" | "falta_entrar" | "nao_instalada";

export type NivelDeCusto = 0 | 1 | 2 | 3;

export interface ModeloNaLista extends EscolhaDeIa {
  modelo: string;
  nome: string;
  /** para que serve, em uma frase; vazio quando não dá para dizer sem inventar */
  para: string;
  custo: { nivel: NivelDeCusto; dica: string } | null;
  recomendado: boolean;
}

/** De onde vem uma inteligência: a conta de um programa desta máquina ou uma chave do espaço. */
export interface Fonte {
  /** o motor, quando é conta; o id da chave, quando é chave */
  id: string;
  tipo: "conta" | "chave";
  motor: MotorId;
  nome: string;
  /** com artigo, para entrar no meio da frase: "o Claude", "a chave OpenRouter" */
  comArtigo: string;
  origem: string;
  estado: EstadoDaFonte;
  aviso: string | null;
  voltaEm: string | null;
  limites: EstadoMotor["limites"];
  experimental: boolean;
  entraComGoogle: boolean;
  modelos: ModeloNaLista[];
  esforcos: Esforco[];
  chave: ChaveIa | null;
}

const NOMES: Record<MotorId, string> = { claude: "Claude", codex: "Codex", antigravity: "Antigravity", api: "Chave de API", simulado: "Simulado" };
/** Quem usa a mesma chave por dentro de um programa: escolher o Claude com chave da Anthropic, por exemplo. */
const PROVEDOR_DO_MOTOR: Partial<Record<MotorId, ChaveIa["provedor"]>> = { claude: "anthropic", codex: "openai" };

export const nomeDoProvedor = (id: ChaveIa["provedor"]) => PROVEDORES_IA.find((p) => p.id === id)?.nome ?? "Chave de API";
export const comMaiuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);
/** "o Claude" → "do Claude" */
const de = (f: Fonte) => `d${f.comArtigo}`;
const pronome = (f: Fonte) => (f.tipo === "chave" ? "ela" : "ele");

// ---------- modelos

const FAMILIAS: Array<[RegExp, NivelDeCusto, string]> = [
  [/opus|-astra\b|-carbon\b/i, 3, "Para o que é difícil ou longo"],
  [/sonnet|-sol\b|-neon\b/i, 2, "Equilibrado, bom para o dia a dia"],
  [/-terra\b|-hydrogen\b/i, 1, "Rápido, para tarefas comuns"],
  [/haiku|-luna\b|-mini\b|-lite\b|flash/i, 1, "Rápido e econômico, para tarefas simples"],
];
const POR_CUSTO: Record<NivelDeCusto, string> = {
  0: "De graça, com fila e limite de uso",
  1: "Econômico, para tarefas simples",
  2: "Para o dia a dia",
  3: "Para o que é difícil",
};
const GASTO_DO_PLANO: Record<NivelDeCusto, string> = { 0: "", 1: "Gasta pouco do plano", 2: "Gasto médio do plano", 3: "Gasta mais do plano" };

const dolar = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** Três degraus, pelo preço de escrever, que é o que pesa na conta. */
export function custoDoModelo(preco: ModeloDeChave["preco"]): ModeloNaLista["custo"] {
  if (!preco) return null;
  if (preco.entrada === 0 && preco.saida === 0) return { nivel: 0, dica: "Sem custo por uso" };
  const nivel = preco.saida <= 5 ? 1 : preco.saida <= 15 ? 2 : 3;
  return { nivel, dica: `US$ ${dolar.format(preco.entrada)} para ler e US$ ${dolar.format(preco.saida)} para escrever um milhão de tokens` };
}

function paraQueServe(id: string, custo: ModeloNaLista["custo"]): string {
  return FAMILIAS.find(([re]) => re.test(id))?.[2] ?? (custo ? POR_CUSTO[custo.nivel] : "");
}

function modelosDoMotor(m: EstadoMotor): ModeloNaLista[] {
  return m.modelos.map((x) => {
    const familia = FAMILIAS.find(([re]) => re.test(x.id));
    return {
      motor: m.id,
      modelo: x.id,
      nome: x.nome,
      para: familia?.[2] ?? "",
      custo: familia ? { nivel: familia[1], dica: GASTO_DO_PLANO[familia[1]] } : null,
      recomendado: false,
    };
  });
}

/** Recomendados primeiro, cada metade na ordem que o servidor mandou. */
export function modelosDaChave(c: ChaveIa): ModeloNaLista[] {
  const lista = c.modelos.map((m) => {
    const custo = custoDoModelo(m.preco);
    return { motor: "api" as const, modelo: `${c.id}/${m.id}`, nome: m.nome, para: paraQueServe(m.id, custo), custo, recomendado: !!m.recomendado };
  });
  return [...lista.filter((m) => m.recomendado), ...lista.filter((m) => !m.recomendado)];
}

const semAcento = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Cada palavra precisa aparecer no nome, no endereço do modelo ou no nome da fonte. */
export function buscarModelos(fontes: Fonte[], busca: string): Array<{ fonte: Fonte; modelos: ModeloNaLista[] }> {
  const palavras = semAcento(busca).split(/\s+/).filter(Boolean);
  return fontes
    .map((fonte) => ({
      fonte,
      modelos: fonte.modelos.filter((m) => {
        const onde = semAcento(`${m.nome} ${m.modelo} ${fonte.nome}`);
        return palavras.every((p) => onde.includes(p));
      }),
    }))
    .filter((g) => g.modelos.length > 0);
}

// ---------- fontes

/** Limite cuja hora de zerar já passou não segura mais ninguém. */
export function limitesDeAgora(limites: EstadoMotor["limites"], agora: number): EstadoMotor["limites"] {
  return limites.map((l) => (l.zeraEm && Date.parse(l.zeraEm) <= agora ? { ...l, usado: 0, zeraEm: null } : l));
}

export function montarFontes(motores: EstadoMotor[], chaves: ChaveIa[], agora = Date.now()): Fonte[] {
  const programas = motores
    // Programa que usa a chave do espaço não é outra fonte: a fonte é a chave. O simulado só existe para teste.
    .filter((m) => m.id !== "api" && m.id !== "simulado" && m.fonte !== "chave")
    .map((m): Fonte => {
      const limites = limitesDeAgora(m.limites, agora);
      const cheios = limites.filter((l) => l.usado >= 0.99);
      const voltas = cheios.map((l) => l.zeraEm).filter((z): z is string => z !== null).sort();
      const estado: EstadoDaFonte = !m.instalado ? "nao_instalada" : !m.conectado ? "falta_entrar" : cheios.length > 0 ? "acabou" : "pronta";
      return {
        id: m.id,
        tipo: "conta",
        motor: m.id,
        nome: NOMES[m.id],
        comArtigo: `o ${NOMES[m.id]}`,
        origem: m.conectado ? "Conta logada nesta máquina" : "Programa desta máquina",
        estado,
        aviso: m.conectado ? null : m.ajuda ?? null,
        voltaEm: voltas.at(-1) ?? null,
        limites,
        experimental: !!m.experimental,
        entraComGoogle: m.entrar === "google",
        modelos: modelosDoMotor(m),
        esforcos: m.esforcos,
        chave: null,
      };
    });
  const esforcosDaApi = motores.find((m) => m.id === "api")?.esforcos ?? ["low", "medium", "high"];
  const deChave = chaves.map((c): Fonte => ({
    id: c.id,
    tipo: "chave",
    motor: "api",
    nome: c.nome || nomeDoProvedor(c.provedor),
    comArtigo: `a chave ${c.nome || nomeDoProvedor(c.provedor)}`,
    // Quem não administra recebe a chave sem o fim dela.
    origem: ["Chave de API", c.fim || null].filter(Boolean).join(" "),
    estado: c.estado === "ok" ? "pronta" : c.estado,
    aviso: c.aviso,
    voltaEm: null,
    limites: [],
    experimental: false,
    entraComGoogle: false,
    modelos: modelosDaChave(c),
    esforcos: esforcosDaApi,
    chave: c,
  }));
  return [...programas, ...deChave];
}

/** Programa que a pessoa não instalou não é problema dela: só aparece o que dá para usar ou o que falta pouco. */
export const fontesParaMostrar = (fontes: Fonte[]) => fontes.filter((f) => f.estado !== "nao_instalada");

export function fonteDaEscolha(e: EscolhaDeIa, fontes: Fonte[]): Fonte | null {
  if (e.motor === "api") {
    const chaves = fontes.filter((f) => f.tipo === "chave");
    if (!e.modelo) return chaves.find((f) => f.estado === "pronta") ?? null;
    return chaves.find((f) => e.modelo!.startsWith(`${f.id}/`)) ?? null;
  }
  const conta = fontes.find((f) => f.id === e.motor);
  if (conta) return conta;
  const provedor = PROVEDOR_DO_MOTOR[e.motor];
  const candidatas = fontes.filter((f) => f.chave && f.chave.provedor === provedor);
  return candidatas.find((f) => f.estado === "pronta") ?? candidatas[0] ?? null;
}

/** A escolha que representa a fonte inteira: a conta, ou a chave com o modelo padrão dela. */
export function escolhaDaFonte(f: Fonte): EscolhaDeIa {
  if (!f.chave) return { motor: f.motor, modelo: null };
  const modelo = f.chave.modeloPadrao ?? f.chave.modelos[0]?.id;
  return { motor: "api", modelo: modelo ? `${f.id}/${modelo}` : null };
}

/** "Claude Sonnet"; sem modelo escolhido, o nome da fonte. */
export function nomeDaEscolha(e: EscolhaDeIa, fontes: Fonte[], motores: EstadoMotor[]): string {
  const fonte = fonteDaEscolha(e, fontes);
  if (e.modelo) {
    const daFonte = fonte?.modelos.find((m) => m.modelo === e.modelo);
    const nome = daFonte?.nome ?? motores.find((m) => m.id === e.motor)?.modelos.find((m) => m.id === e.modelo)?.nome;
    if (nome) return nome;
    if (e.motor !== "api") return e.modelo;
    return fonte ? e.modelo.slice(fonte.id.length + 1) : "IA que saiu daqui";
  }
  const padrao = fonte?.chave && e.motor === "api" ? fonte.modelos.find((m) => m.modelo === escolhaDaFonte(fonte).modelo) : null;
  return padrao?.nome ?? (e.motor === "api" ? (fonte?.nome ?? NOMES.api) : NOMES[e.motor]);
}

// ---------- o que o espaço usa e o que cada bot escolheu

type PadraoDoEspaco = Pick<Preferencias, "motorPadrao" | "modeloPadrao" | "esforcoPadrao">;

export const escolhaDoEspaco = (p: PadraoDoEspaco): EscolhaDeIa => ({ motor: p.motorPadrao, modelo: p.modeloPadrao });

/** O bot nasce com uma cópia do padrão. Enquanto ela é igual, ele está seguindo o espaço. */
export function segueOEspaco(bot: Pick<Bot, "motor" | "modelo">, p: PadraoDoEspaco): boolean {
  return bot.motor === p.motorPadrao && (bot.modelo === null || bot.modelo === p.modeloPadrao);
}

export function mudancaDoBot(bot: Pick<Bot, "motor" | "modelo" | "esforco">, antes: PadraoDoEspaco): Pick<Bot, "motor" | "modelo" | "esforco"> | null {
  if (!segueOEspaco(bot, antes)) return null;
  return { motor: bot.motor, modelo: null, esforco: bot.esforco === antes.esforcoPadrao ? null : bot.esforco };
}

export const NOMES_DE_ESFORCO: Record<Esforco, string> = {
  low: "Rápido",
  medium: "Equilibrado",
  high: "Caprichado",
  xhigh: "No limite",
  max: "No limite",
};

/** Quatro degraus no máximo: "No limite" é o mais alto que a IA aceita. */
export function degrausDeEsforco(esforcos: Esforco[], atual: Esforco | null): Esforco[] {
  const topo = atual === "xhigh" && esforcos.includes("xhigh") ? "xhigh" : esforcos.includes("max") ? "max" : "xhigh";
  return (["low", "medium", "high", topo] as Esforco[]).filter((e) => esforcos.includes(e));
}

/** O esforço que a IA nova também tem continua; o que ela não conhece volta ao normal dela. */
export const esforcoQueCabe = (esforco: Esforco | null, fonte: Fonte | null): Esforco | null =>
  esforco && fonte?.esforcos.includes(esforco) ? esforco : null;

// ---------- fila de reserva

type FilaDoEspaco = PadraoDoEspaco & Pick<Preferencias, "reservas">;

/** A primeira é a que os bots usam; as outras cobrem, nesta ordem. Cada fonte entra uma vez só. */
export function filaDoEspaco(p: FilaDoEspaco, fontes: Fonte[]): Array<{ escolha: EscolhaDeIa; fonte: Fonte | null }> {
  const vistas = new Set<string>();
  return [escolhaDoEspaco(p), ...(p.reservas ?? [])]
    .map((escolha) => ({ escolha, fonte: fonteDaEscolha(escolha, fontes) }))
    .filter(({ fonte }, i) => {
      // A primeira fica mesmo quando a fonte sumiu: é justamente o que a pessoa precisa ver.
      if (!fonte) return i === 0;
      if (vistas.has(fonte.id)) return false;
      vistas.add(fonte.id);
      return true;
    });
}

export function mover<T>(lista: T[], deOnde: number, para: number): T[] {
  if (deOnde === para || para < 0 || para >= lista.length || !lista[deOnde]) return lista;
  const nova = [...lista];
  nova.splice(para, 0, ...nova.splice(deOnde, 1));
  return nova;
}

/** O que mandar para o servidor quando a fila muda. */
export function preferenciasDaFila(fila: EscolhaDeIa[], p: FilaDoEspaco, fontes: Fonte[]): FilaDoEspaco | null {
  const [primeira, ...resto] = fila;
  if (!primeira) return null;
  const mesma = primeira.motor === p.motorPadrao && primeira.modelo === p.modeloPadrao;
  return {
    motorPadrao: primeira.motor,
    modeloPadrao: primeira.modelo,
    esforcoPadrao: mesma ? p.esforcoPadrao : esforcoQueCabe(p.esforcoPadrao, fonteDaEscolha(primeira, fontes)),
    reservas: resto.filter((e): e is ReservaIa => e.motor !== "simulado"),
  };
}

/** O Antigravity é experimental: só entra quando a pessoa pede pelo nome. */
export const sugerida = (fontes: Fonte[]) => fontes.find((f) => f.estado === "pronta" && !f.experimental) ?? null;

// ---------- frases

const partesDaHora = new Intl.DateTimeFormat("pt-BR", { hour: "numeric", minute: "2-digit", hourCycle: "h23" });
const diaDaSemana = new Intl.DateTimeFormat("pt-BR", { weekday: "long" });

/** "às 18h40", "amanhã às 9h", "quinta às 9h", "dia 14" */
export function quandoVolta(iso: string | null, agora = Date.now()): string {
  const d = new Date(iso ?? "");
  if (Number.isNaN(d.getTime())) return "";
  const [h, min] = partesDaHora.format(d).split(":");
  const hora = `${Number(h) === 1 ? "à" : "às"} ${Number(h)}h${min === "00" ? "" : min}`;
  const meiaNoite = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dias = Math.round((meiaNoite(d) - meiaNoite(new Date(agora))) / 86_400_000);
  if (dias <= 0) return hora;
  return dias === 1 ? `amanhã ${hora}` : dias < 7 ? `${diaDaSemana.format(d).replace("-feira", "")} ${hora}` : `dia ${d.getDate()}`;
}

export interface Situacao {
  humor: "dormindo" | "atento" | "triste" | "feliz";
  titulo: string;
  texto: string;
}

type FilaMontada = ReturnType<typeof filaDoEspaco>;

export function situacaoDoEspaco(fila: FilaMontada, fontes: Fonte[], trocaLigada: boolean, comOutra = 0, agora = Date.now()): Situacao {
  const [primeira, ...resto] = fila.map((i) => i.fonte);
  const prontas = fontes.filter((f) => f.estado === "pronta");
  const reserva = trocaLigada ? resto.find((f) => f?.estado === "pronta") : undefined;
  if (prontas.length === 0 && primeira?.estado !== "acabou") {
    return fontes.some((f) => f.tipo === "chave")
      ? { humor: "triste", titulo: "Os bots daqui estão sem IA.", texto: "Resolva o que está marcado abaixo para eles voltarem." }
      : { humor: "dormindo", titulo: "Os bots daqui ainda não têm uma IA.", texto: "Ligue uma para eles acordarem." };
  }
  if (primeira?.estado === "pronta") {
    const outros = comOutra === 0 ? "" : comOutra === 1 ? "1 bot escolheu outra IA." : `${comOutra} bots escolheram outra IA.`;
    if (reserva) return { humor: "atento", titulo: `Os bots daqui usam ${primeira.comArtigo}, e ${reserva.comArtigo} quando ${pronome(primeira)} acaba.`, texto: outros };
    return { humor: "atento", titulo: `Os bots daqui usam ${primeira.comArtigo}.`, texto: outros || `Quando ${pronome(primeira)} acaba, eles esperam.` };
  }
  const volta = primeira?.estado === "acabou" ? quandoVolta(primeira.voltaEm, agora) : "";
  const depois = volta ? `${comMaiuscula(primeira!.comArtigo)} volta ${volta}.` : "";
  if (reserva) {
    const titulo = primeira ? `${comMaiuscula(reserva.comArtigo)} está no lugar ${de(primeira)}.` : `${comMaiuscula(reserva.comArtigo)} está respondendo por todos.`;
    return { humor: "atento", titulo, texto: depois || "Resolva o que está marcado abaixo para voltar ao normal." };
  }
  if (primeira?.estado === "acabou") {
    return { humor: "triste", titulo: `${comMaiuscula(primeira.comArtigo)} chegou no limite.`, texto: `Os bots estão esperando.${depois ? ` ${depois}` : ""}` };
  }
  return {
    humor: "triste",
    titulo: primeira ? `${comMaiuscula(primeira.comArtigo)} parou de responder.` : "A IA que os bots usavam não está mais aqui.",
    texto: "Os bots estão esperando. Escolha outra para eles.",
  };
}

/** Os três passos da troca: "Claude acaba", "Codex continua", "Claude volta sozinho". */
export function caminhoDaTroca(fila: FilaMontada, agora = Date.now()): string[] | null {
  const [primeira, ...resto] = fila.map((i) => i.fonte);
  const reserva = resto.find((f) => f?.estado === "pronta") ?? resto.find((f) => f?.estado === "acabou");
  if (!primeira || !reserva) return null;
  const acabou = primeira.estado === "acabou";
  // Conta que saiu ou chave recusada não volta sozinha: alguém precisa resolver.
  if (!acabou && primeira.estado !== "pronta") {
    return [`${primeira.nome} parou`, `${reserva.nome} continua`, `${primeira.nome} volta quando alguém resolver`];
  }
  const volta = acabou ? quandoVolta(primeira.voltaEm, agora) : "";
  return [
    `${primeira.nome} ${acabou ? "acabou" : "acaba"}`,
    `${reserva.nome} continua`,
    `${primeira.nome} volta ${volta || (primeira.tipo === "chave" ? "quando tiver crédito" : "sozinho")}`,
  ];
}

export type IaDoBot = Pick<Bot, "motor" | "modelo" | "esforco">;

export function iaEmUso(bot: IaDoBot, p: PadraoDoEspaco): IaDoBot {
  const padrao = bot.motor === p.motorPadrao;
  return {
    motor: bot.motor,
    modelo: bot.modelo ?? (padrao ? p.modeloPadrao : null),
    esforco: bot.esforco ?? (padrao ? p.esforcoPadrao : null),
  };
}

export const mesmaIa = (a: IaDoBot, b: IaDoBot) =>
  a.motor === b.motor && a.modelo === b.modelo && a.esforco === b.esforco;

export function nomeCurto(nome: string, esforco: Esforco | null) {
  const curto = nome.replace(/^Claude\s+/i, "").trim() || nome;
  return esforco && esforco !== "medium" ? `${curto} · ${NOMES_DE_ESFORCO[esforco]}` : curto;
}

export function local(f: Fonte) {
  return !!f.chave?.endereco && /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(f.chave.endereco);
}

export function fontesDaConversa(fontes: Fonte[]) {
  const ordem = (f: Fonte) => f.tipo === "chave" ? (local(f) ? 4 : 3) : ["claude", "codex", "antigravity"].indexOf(f.id);
  const ligadas = fontes.filter((f) => f.estado === "pronta" || f.estado === "acabou").sort((a, b) => ordem(a) - ordem(b));
  return { ligadas, desligadas: fontes.filter((f) => !ligadas.includes(f)) };
}

export function avisoDaFonte(f: Fonte) {
  if (f.estado === "acabou") {
    const volta = quandoVolta(f.voltaEm);
    return volta ? `Volta ${volta}` : "No limite";
  }
  if (f.estado === "sem_credito") return "Sem crédito";
  if (f.estado === "recusada") return "Chave recusada";
  if (f.estado === "fora_do_ar") return "Fora do ar";
  if (f.estado !== "pronta") return "Desligada";
  return f.limites.some((l) => l.usado >= 0.9) ? "Perto do limite" : "";
}

/** O que gravar no bot quando a pessoa escolhe. `null`, ou a mesma IA do espaço, volta para o automático. */
export function novaIaDoBot(bot: IaDoBot, escolha: EscolhaDeIa | null, p: PadraoDoEspaco, fontes: Fonte[]): IaDoBot {
  if (!escolha || segueOEspaco(escolha, p)) return { motor: p.motorPadrao, modelo: null, esforco: null };
  return { motor: escolha.motor, modelo: escolha.modelo, esforco: esforcoQueCabe(bot.esforco, fonteDaEscolha(escolha, fontes)) };
}

/** O que há de errado com a IA em uso, para o ponto de atenção e a dica. Vazio quando ela responde. */
export function problemaDaIa(e: EscolhaDeIa, fontes: Fonte[]): string {
  if (e.motor === "simulado") return "";
  const fonte = fonteDaEscolha(e, fontes);
  if (!fonte) return "Esta IA não está mais aqui";
  if (fonte.estado === "acabou") {
    const volta = quandoVolta(fonte.voltaEm);
    return `${comMaiuscula(fonte.comArtigo)} chegou no limite${volta ? ` e volta ${volta}` : ""}`;
  }
  if (fonte.estado !== "pronta") return `${comMaiuscula(fonte.comArtigo)}: ${avisoDaFonte(fonte).toLowerCase()}`;
  // Programa que usa a chave do espaço chama os modelos por outro nome: só dá para conferir a lista dele mesmo.
  const daLista = e.motor === "api" || fonte.id === e.motor;
  return daLista && e.modelo && fonte.modelos.length > 0 && !fonte.modelos.some((m) => m.modelo === e.modelo) ? "Este modelo saiu da lista" : "";
}

/** Se vale a pena deixar o menu aberto depois da escolha: só quando sobra o capricho para ajustar. */
export const temCapricho = (e: IaDoBot, fontes: Fonte[]) => degrausDeEsforco(fonteDaEscolha(e, fontes)?.esforcos ?? [], e.esforco).length > 1;
