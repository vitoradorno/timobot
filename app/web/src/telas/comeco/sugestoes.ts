import type { AREAS_DE_TRABALHO, EtapaComeco } from "@comum/contas";
import type { ModeloBot } from "@comum/tipos";

type Area = (typeof AREAS_DE_TRABALHO)[number]["id"];

/** Bots de `modelos/` para cada resposta de "O que você faz?", do mais útil no primeiro dia para o menos. */
const POR_AREA: Record<Area, string[]> = {
  marketing: ["relatorio-ga4-marketing", "calendario-instagram-conteudo", "analista-meta-ads", "estrategista-de-criativos"],
  vendas: ["preparo-de-reuniao-comercial", "cadencia-whatsapp-comercial", "proposta-de-site", "revisao-de-funil-crm"],
  atendimento: ["suporte-e-chamados", "saude-da-carteira", "onboarding-de-clientes"],
  operacoes: ["documentador-de-processos", "contratos-e-escopo", "resumo-de-reunioes"],
  financeiro: ["financeiro-e-cobrancas", "controle-de-assinaturas", "contratos-e-escopo"],
  pessoas: ["preparador-de-entrevistas", "alinhamento-e-feedback", "triagem-de-freelancers"],
  produto: ["especificador-de-projetos", "organizador-de-feedback", "auditor-de-landing-page"],
  tecnologia: ["cacador-de-bugs-web", "prototipador-de-paginas", "otimizador-de-performance"],
  estudos: ["guia-de-estudos", "montador-de-apresentacoes", "resumo-de-reunioes"],
  vida: ["organizador-de-rotina", "planejador-de-viagens", "controle-de-assinaturas"],
};
/** Quem não respondeu ainda vê três que servem para qualquer trabalho. */
const PARA_TODO_MUNDO = ["triagem-de-email", "resumo-de-reunioes", "chefe-de-pauta"];

const QUANTOS = 4;
/** Timo mais seis: é o que cabe no palco, e já é gente demais para o primeiro dia. */
export const MAXIMO_DE_BOTS = 6;

/** Um de cada área por vez, para quem marcou três não ver só a primeira. Ligados nunca somem da lista. */
export function sugerirBots(modelos: ModeloBot[], areas: string[], ligados: string[]): ModeloBot[] {
  const filas = areas.flatMap((a) => (Object.hasOwn(POR_AREA, a) ? [POR_AREA[a as Area]] : []));
  if (filas.length === 0) filas.push(PARA_TODO_MUNDO);
  const ids: string[] = [];
  for (let i = 0; i < 4; i++) for (const fila of filas) if (fila[i] && !ids.includes(fila[i])) ids.push(fila[i]);
  const conhecidos = ids.filter((id) => modelos.some((m) => m.id === id));
  const cabem = Math.max(QUANTOS, filas.length);
  const escolhidos = conhecidos.filter((id, i) => i < cabem || ligados.includes(id));
  const deFora = ligados.filter((id) => !escolhidos.includes(id));
  return [...escolhidos, ...deFora].flatMap((id) => modelos.find((m) => m.id === id) ?? []);
}

/** Quem sobe ao palco quando a pessoa marca uma área: o mais útil dela que ainda não está ligado. */
export function primeiroDaArea(modelos: ModeloBot[], area: string, ligados: string[]): string | null {
  const fila = Object.hasOwn(POR_AREA, area) ? POR_AREA[area as Area] : [];
  return fila.find((id) => modelos.some((m) => m.id === id) && !ligados.includes(id)) ?? null;
}

const PRIMEIRA_TAREFA: Record<Area, string> = {
  marketing: "Monte um calendário de posts para as próximas duas semanas. Antes, me pergunte o que você precisa saber sobre a marca.",
  vendas: "Escreva três mensagens curtas para retomar contato com quem pediu orçamento e sumiu. Antes, me pergunte o que eu vendo.",
  atendimento: "Crie respostas prontas para as cinco perguntas que os clientes mais fazem. Antes, me pergunte quais são.",
  operacoes: "Transforme um processo que hoje só eu sei fazer num passo a passo claro. Comece me perguntando qual é.",
  financeiro: "Monte uma página para eu acompanhar o que entra e o que sai no mês, com o saldo no fim. Me pergunte as categorias antes.",
  pessoas: "Monte um roteiro de entrevista de 30 minutos. Antes, me pergunte qual é a vaga.",
  produto: "Ajude a transformar uma ideia solta numa lista do que construir primeiro. Comece me perguntando qual é a ideia.",
  tecnologia: "Monte uma página simples que mostre se os meus sites estão no ar. Me pergunte os endereços antes.",
  estudos: "Monte um plano de estudos de quatro semanas que caiba na minha rotina. Me pergunte o assunto e quanto tempo eu tenho.",
  vida: "Organize a minha semana numa página, com compromissos e o que não posso esquecer. Me pergunte o que já está marcado.",
};
const TAREFA_DE_QUEM_PULOU = "Me conte o que você consegue fazer por mim e sugira três coisas para a gente começar hoje.";

export const primeiraTarefa = (areas: string[]) => {
  const area = areas.find((a): a is Area => Object.hasOwn(PRIMEIRA_TAREFA, a));
  return area ? PRIMEIRA_TAREFA[area] : TAREFA_DE_QUEM_PULOU;
};

type EtapaDepoisDaConta = Exclude<EtapaComeco, "pronto">;
export type EtapaNaTela = "conta" | EtapaDepoisDaConta;

/** Quem instala passa por tudo. Convidado já fez a conta no convite e só responde o que faz. */
export const etapasDe = (administra: boolean): EtapaNaTela[] =>
  administra ? ["conta", "ia", "bots", "computador", "convites"] : ["conta", "bots"];

export function etapaNaTela(etapa: EtapaComeco | null, administra: boolean): EtapaNaTela {
  if (!etapa || etapa === "pronto") return "conta";
  const etapas = etapasDe(administra);
  return etapas.includes(etapa) ? etapa : "bots";
}

export function vizinhas(etapa: EtapaNaTela, administra: boolean): { antes: EtapaDepoisDaConta | null; depois: EtapaComeco } {
  // A conta já foi criada: não há como voltar para ela.
  const etapas = etapasDe(administra).filter((e): e is EtapaDepoisDaConta => e !== "conta");
  const i = etapa === "conta" ? -1 : etapas.indexOf(etapa);
  return { antes: etapas[i - 1] ?? null, depois: etapas[i + 1] ?? "pronto" };
}
