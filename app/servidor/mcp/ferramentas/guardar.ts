import { explicarLeitura } from "../../cerebro/trava.ts";
import type { ContextoRodadaMcp, ServicosMcp } from "../tipos.ts";

const SEGREDO = [
  /(?:^|\P{L})(?:senhas?|password|passcode|token|otp|pin|api[_ -]?key|chaves? de (?:api|acesso))(?!\p{L})[^.\n]{0,30}?(?:\sé\s|:|=)\s*\S/iu,
  /(?:^|\W)(?:sk|gh[pousr]|xox[abp]|AIza)[_-]?[\w-]{16,}/,
  /(?:\d[ -]?){15,19}/,
];

/** O cartão mostra o texto inteiro. Mais que isto ninguém confere de verdade. */
const LIMITE_PARA_CONFERIR = 6_000;

/** Palavras que o bot usa para contar o que ela disse, sem mudar o sentido. */
const NEUTRAS = new Set(
  `usuario usuaria pessoa cliente prefere preferencia gosta quer chama nome deve trabalha resposta responder responda
  que quem como quando onde qual para pra por pela pelo com seu sua seu dele dela deste desta neste nesta este esta esse
  essa isso isto aqui dos das nos nas aos uma uns ele ela ser sao foi era tem ter vai esta estao mais muito tambem entao`
    .split(/\s+/)
    .map(semPlural),
);
const NEGACOES = new Set(["nao", "nunca", "jamais", "sem", "nem", "nenhum", "nenhuma", "exceto", "meno", "evite", "evitar", "proibido", "pare"]);
const ENDERECO = /\S*(?:@|:\/\/)\S*|(?:[\w-]+\.)+[a-z]{2,}\S*/gi;

function semPlural(palavra: string): string {
  return palavra.length > 3 ? palavra.replace(/s$/, "") : palavra;
}

function semAcentos(texto: string): string {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Números sem zero à esquerda e hora redonda sem os minutos: "08:00", "8h" e "8" são a mesma coisa. */
function partes(texto: string): string[] {
  const limpo = semAcentos(texto).replace(/\b(\d{1,2}):00\b/g, "$1");
  return (limpo.match(/\d+(?:[.,:]\d+)*|[a-z]+/g) ?? [])
    .map((p) => (/\d/.test(p) ? p.replace(/^0+(?=\d)/, "") : semPlural(p)))
    .filter((p) => p.length > 2 || /\d/.test(p));
}

function limparEndereco(raw: string): string {
  return raw
    .replace(/^[<(\[{"'.,;:!?]+/, "")
    .replace(/[>)\]}"'.,;:!?]+$/, "")
    .replace(/\/+$/, "");
}

function enderecosDe(texto: string): Set<string> {
  const encontrados = new Set<string>();
  for (const bruto of semAcentos(texto).match(ENDERECO) ?? []) {
    const limpo = limparEndereco(bruto);
    if (limpo) encontrados.add(limpo);
  }
  return encontrados;
}

/** "cuido" e "cuida", "mostrar" e "mostre": o mesmo começo, quase até o fim da mais curta. */
function mesmaPalavra(a: string, b: string): boolean {
  if (a === b) return true;
  let iguais = 0;
  while (iguais < a.length && a[iguais] === b[iguais]) iguais++;
  return iguais >= Math.max(4, Math.min(a.length, b.length) - 2);
}

/**
 * O que ela ditou entra sem perguntar. O bot pode mudar a flexão ("cuido" vira "cuida"), mas não pode acrescentar nada:
 * basta uma palavra, um número, um endereço ou um "não" a mais ou a menos para ela conferir.
 */
export function veioDaPessoa(texto: string, pedido: string): boolean {
  const guardadas = partes(texto).filter((p) => !NEUTRAS.has(p));
  if (guardadas.length === 0) return false;
  const enderecosDoPedido = enderecosDe(pedido);
  for (const endereco of enderecosDe(texto)) {
    if (!enderecosDoPedido.has(endereco)) return false;
  }
  const ditas = [...new Set(partes(pedido))];
  const negam = (palavras: string[]) => [...new Set(palavras.filter((p) => NEGACOES.has(p)))].sort().join(" ");
  if (negam(guardadas) !== negam(ditas)) return false;
  return guardadas.every((p) => (/\d/.test(p) || p.length < 4 ? ditas.includes(p) : ditas.some((d) => mesmaPalavra(p, d))));
}

export const pareceSegredo = (texto: string): boolean => SEGREDO.some((s) => s.test(texto));

interface Mudanca {
  ferramenta: string;
  titulo: string;
  /** o que fica guardado, por inteiro: é isto que ela lê no cartão */
  texto: string;
  /** o que precisa ter vindo dela para passar sem cartão; sem isto, o próprio texto */
  ditado?: string;
  /** apagar rotina, memória ou regra nunca passa por "ditado" depois de ler coisa de fora */
  apagando?: boolean;
}

/**
 * Memória, regra, habilidade, rotina e bot mudam as conversas seguintes. O que a pessoa ditou entra na hora.
 * Depois de ler coisa de fora, a ordem pode ter vindo de dentro de uma página: ela vê o texto e decide.
 * Devolve o motivo da recusa, ou `null` quando pode seguir.
 */
export async function conferirMudanca(
  ctx: ContextoRodadaMcp,
  s: ServicosMcp,
  desistencia: AbortSignal,
  { ferramenta, titulo, texto, ditado = texto, apagando = false }: Mudanca,
): Promise<string | null> {
  const fontes = ctx.dados.fontes();
  const pedido = ctx.pedido ?? "";
  if ((!fontes.length && !ctx.dados.leuDeFora()) || (!apagando && veioDaPessoa(ditado, pedido))) return null;
  if (!pedido) return "Ninguém está na conversa para conferir, e esta tarefa leu coisa de fora. Não mude nada: conte na resposta o que valeria fazer.";
  if (texto.length > LIMITE_PARA_CONFERIR) {
    return `O texto tem ${texto.length} caracteres, e a pessoa precisa conferir tudo antes. Resuma ou divida em partes de até ${LIMITE_PARA_CONFERIR}.`;
  }
  const decisao = await s.aprovacoes.solicitar({
    ...ctx,
    desistencia,
    ferramenta: `guardar:${ferramenta}`,
    entrada: { texto },
    descricao: { titulo, detalhe: texto },
    motivo: explicarLeitura(fontes),
    comDados: true,
    semRegra: true,
    alcances: [],
  });
  return decisao.behavior === "allow" ? null : decisao.message;
}

/** O mesmo, para o que fica escrito à vista: senha e chave têm lugar próprio. */
export async function conferirAntesDeGuardar(
  ctx: ContextoRodadaMcp,
  s: ServicosMcp,
  desistencia: AbortSignal,
  mudanca: Mudanca,
): Promise<string | null> {
  if (pareceSegredo(mudanca.texto)) {
    return "Isto parece senha, chave ou cartão, e aqui ficaria à vista. Diga à pessoa para guardar no Cofre, nas configurações.";
  }
  return conferirMudanca(ctx, s, desistencia, mudanca);
}
