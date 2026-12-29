import fs from "node:fs";
import path from "node:path";
import { mesmoSite } from "../computador/sites.ts";

/** De onde saiu algo que é da pessoa: um aplicativo, um anexo ou um site em que ela tem conta. */
export interface FonteDeDados {
  /** como aparece no cartão: "Gmail", "o anexo contrato.pdf", "a sua conta em loja.com" */
  nome: string;
  /** quando a fonte é um site: continuar dentro dele não leva nada para fora */
  site?: string;
}

/** A conversa principal de um bot não termina: o que ele leu continua na cabeça dele depois da resposta. */
const JANELA_DA_CONVERSA_MS = 24 * 60 * 60 * 1000;
/** Ler de novo a mesma coisa só regrava a hora depois deste tempo. */
const RENOVAR_APOS_MS = 10 * 60 * 1000;

/**
 * O golpe mais comum contra um bot é um e-mail ou uma página que manda copiar algo da pessoa e abrir um endereço
 * com aquilo dentro. Por isso a tarefa que leu dados da pessoa perde o passe livre: ir para outro site, escrever nele,
 * usar a internet no terminal ou agir num aplicativo volta a pedir licença, e quem responde é a pessoa, nunca a página.
 */
export class DadosDaTarefa {
  private readonly lidas = new Map<string, FonteDeDados>();
  private readonly liberados = new Set<string>();
  private readonly ouvintes = new Set<(fonte: FonteDeDados) => void>();
  private internetTerminalLiberada = false;
  private pesquisasLiberadas = false;
  private deFora = false;

  constructor(
    herdadas: FonteDeDados[] = [],
    /** sites que a própria pessoa citou no pedido */
    citados: string[] = [],
    private readonly aoLer?: (fonte: FonteDeDados) => void,
    private readonly memoriaDeFora?: { recente: boolean; anotar: () => void },
  ) {
    for (const f of herdadas) this.lidas.set(f.nome, f);
    for (const site of citados) this.liberados.add(site);
    this.deFora = memoriaDeFora?.recente ?? false;
  }

  /** Página ou resultado de busca: não é da pessoa, mas pode trazer uma ordem escrita por outra. */
  marcarLeituraDeFora(): void {
    this.deFora = true;
    this.memoriaDeFora?.anotar();
  }

  leuDeFora(): boolean {
    return this.deFora;
  }

  leu(fonte: FonteDeDados): void {
    this.lidas.set(fonte.nome, fonte);
    this.aoLer?.(fonte);
    for (const fn of this.ouvintes) fn(fonte);
  }

  /** Quem recebe um recado desta tarefa herda o que ela leu: outro bot, ou quem o chamou. */
  passarPara(outra: DadosDaTarefa | undefined): void {
    if (!outra) return;
    for (const fonte of this.fontes()) outra.leu(fonte);
    if (this.deFora) outra.marcarLeituraDeFora();
  }

  /** Observa novas leituras durante a tarefa (ex.: cortar a internet do terminal na hora). */
  observar(fn: (fonte: FonteDeDados) => void): () => void {
    this.ouvintes.add(fn);
    return () => this.ouvintes.delete(fn);
  }

  fontes(): FonteDeDados[] {
    return [...this.lidas.values()];
  }

  /** O que a tarefa já leu e não pertence ao próprio destino. Vazio: pode ir sem perguntar. */
  emRisco(destino?: string): FonteDeDados[] {
    if (destino && (this.liberados.has("*") || [...this.liberados].some((s) => mesmoSite(s, destino)))) return [];
    return this.fontes().filter((f) => !(destino && f.site && mesmoSite(f.site, destino)));
  }

  /** `*` libera qualquer site até o fim da tarefa. */
  liberar(site: string): void {
    this.liberados.add(site);
  }

  terminalLiberado(): boolean {
    return this.internetTerminalLiberada;
  }

  liberarTerminal(): void {
    this.internetTerminalLiberada = true;
  }

  pesquisaLiberada(): boolean {
    return this.pesquisasLiberadas || this.liberados.has("*");
  }

  liberarPesquisas(): void {
    this.pesquisasLiberadas = true;
  }
}

interface Leituras {
  lidas: Array<{ fonte: FonteDeDados; em: number }>;
  /** última vez que entrou texto escrito por outra pessoa; 0 quando nunca */
  deFora: number;
}

const recente = (em: number) => Date.now() - em < JANELA_DA_CONVERSA_MS;

/**
 * Lembra por um dia o que cada conversa leu. Vai para o disco porque a sessão da IA sobrevive ao reinício do servidor,
 * e a trava precisa sobreviver junto. Cada conversa tem sua chave. Num grupo, os colegas compartilham a mesma chave.
 */
export class DadosDasConversas {
  private readonly conversas: Map<string, Leituras>;

  constructor(private readonly arquivo: string | null = null) {
    this.conversas = lerGuardadas(arquivo);
  }

  leituraDeFora(chaves: string[]): { recente: boolean; anotar: () => void } {
    return {
      recente: chaves.some((c) => recente(this.conversas.get(c)?.deFora ?? 0)),
      anotar: () => {
        const velhas = chaves.filter((c) => Date.now() - (this.conversas.get(c)?.deFora ?? 0) > RENOVAR_APOS_MS);
        for (const c of velhas) this.daConversa(c).deFora = Date.now();
        if (velhas.length) this.guardar();
      },
    };
  }

  recentes(chaves: string[]): FonteDeDados[] {
    const porNome = new Map<string, FonteDeDados>();
    for (const c of chaves) {
      for (const { fonte, em } of this.conversas.get(c)?.lidas ?? []) if (recente(em)) porNome.set(fonte.nome, fonte);
    }
    return [...porNome.values()];
  }

  anotar(chaves: string[], fonte: FonteDeDados): void {
    let mudou = false;
    for (const c of chaves) {
      const { lidas } = this.daConversa(c);
      const igual = lidas.find((l) => l.fonte.nome === fonte.nome);
      if (igual && Date.now() - igual.em < RENOVAR_APOS_MS) continue;
      if (igual) Object.assign(igual, { fonte, em: Date.now() });
      else lidas.push({ fonte, em: Date.now() });
      mudou = true;
    }
    if (mudou) this.guardar();
  }

  esquecer(chave: string): void {
    if (this.conversas.delete(chave)) this.guardar();
  }

  private daConversa(chave: string): Leituras {
    const atual = this.conversas.get(chave) ?? { lidas: [], deFora: 0 };
    this.conversas.set(chave, atual);
    return atual;
  }

  private guardar(): void {
    for (const [chave, c] of this.conversas) {
      c.lidas = c.lidas.filter((l) => recente(l.em));
      if (!c.lidas.length && !recente(c.deFora)) this.conversas.delete(chave);
    }
    if (!this.arquivo) return;
    try {
      fs.mkdirSync(path.dirname(this.arquivo), { recursive: true, mode: 0o700 });
      const novo = `${this.arquivo}.novo`;
      fs.writeFileSync(novo, JSON.stringify(Object.fromEntries(this.conversas)), { mode: 0o600 });
      fs.renameSync(novo, this.arquivo);
    } catch (erro) {
      // Sem disco a trava continua valendo na memória até o servidor fechar.
      console.error("Não consegui guardar o que os bots leram:", erro);
    }
  }
}

function lerGuardadas(arquivo: string | null): Map<string, Leituras> {
  const saida = new Map<string, Leituras>();
  if (!arquivo || !fs.existsSync(arquivo)) return saida;
  try {
    const bruto = JSON.parse(fs.readFileSync(arquivo, "utf8")) as Record<string, Partial<Leituras> | null>;
    for (const [chave, c] of Object.entries(bruto)) {
      const lidas = Array.isArray(c?.lidas) ? c.lidas.filter((l) => typeof l?.fonte?.nome === "string" && Number.isFinite(l.em)) : [];
      saida.set(chave, { lidas, deFora: Number(c?.deFora) || 0 });
    }
  } catch (erro) {
    console.error("O registro do que os bots leram estava ilegível e começou de novo:", erro);
  }
  return saida;
}

/** "Gmail", "Gmail e o anexo x", "Gmail, o anexo x e mais 2". */
function listar(nomes: string[]): string {
  if (nomes.length === 1) return nomes[0];
  if (nomes.length <= 3) return `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}`;
  return `${nomes.slice(0, 2).join(", ")} e mais ${nomes.length - 2}`;
}

/** Nomes das ferramentas que trazem texto escrito por outra pessoa. O terminal marca sozinho quando usa a internet. */
export function leDeFora(ferramenta: string): boolean {
  return /^(?:WebFetch|WebSearch|web_search|web_ler)$|(?:^|__)(?:documento_ler|pagina_dados|computador_(?!terminal$|ajuda$))/.test(ferramenta);
}

/** Abre o conteúdo de um arquivo da pasta do bot, que pode ter nascido de um dado da pessoa. */
export function leDaPasta(ferramenta: string): boolean {
  return /^(?:Read|Grep|NotebookRead|read|read_file|view_file|grep_search|view_image)$|(?:^|__)(?:arquivo_ler|documento_ler)$/.test(ferramenta);
}

/** Pode ter posto num arquivo da pasta aquilo que a tarefa leu. */
export function escreveNaPasta(ferramenta: string): boolean {
  return /^(?:Write|Edit|MultiEdit|NotebookEdit|edit|write_file|file_change)$|(?:^|__)(?:arquivo_(?:escrever|editar|trocar_trecho)|documento_criar)$/.test(ferramenta);
}

export function explicarLeitura(fontes: FonteDeDados[]): string {
  const oQue = fontes.length ? listar(fontes.map((f) => f.nome)) : "conteúdo de fora";
  return `Este bot leu ${oQue} há pouco. Confira se este pedido é seu mesmo.`;
}

export function explicarTrava(fontes: FonteDeDados[]): string {
  return `Este bot já leu ${listar(fontes.map((f) => f.nome))}. Depois disso, nada sai daqui sem você deixar.`;
}
