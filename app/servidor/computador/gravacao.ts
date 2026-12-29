import type { Page } from "playwright-core";
import type { Gravacao } from "../../compartilhado/computador.ts";
import type { Barramento } from "../barramento.ts";
import type { GerenciadorRodadas } from "../cerebro/rodadas.ts";
import type { ConfigServidor } from "../config.ts";
import type { RepoBots } from "../dados/bots.ts";
import type { RepoConhecimento } from "../dados/conhecimento.ts";
import { RepoGravacoes } from "../dados/gravacoes.ts";
import type { RegistroMotores } from "../motores/detectar.ts";
import { nomeDoSite } from "./ferramentas.ts";
import type { ComputadoresDosBots } from "./navegador.ts";
import { fotoDaPaginaMascarada } from "./pagina.ts";

export class ErroGravacao extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

interface PassoBruto {
  tipo: "clique" | "digitar" | "escolher" | "sensivel";
  rotulo: string;
  valor?: string;
  endereco?: string;
}

interface SessaoGravacao {
  id: string;
  botId: string;
  donoContaId: string | null;
  iniciadaEmMs: number;
  ultimoPassoMs: number;
  contadorFoto: number;
  /** o que cada campo mostrou por último: o navegador pode avisar a mesma mudança duas vezes */
  campos: Map<string, string>;
  /** passos entram na ordem em que aconteceram, mesmo que uma foto demore mais que a outra */
  fila: Promise<void>;
  desligarObservador: () => void;
}

const REGEX_CAMPO_SENSIVEL =
  /\b(senha|password|passwd|contrasena|passcode|pin|otp|2fa|totp|mfa|codigo\s+de\s+verificacao|codigo\s+verificacao|codigo\s+de\s+seguranca|verification\s+code|security\s+code|codigo\s+de\s+confirmacion|cartao|card\s*number|numero\s+do\s+cartao|credit\s*card|debit\s*card|tarjeta|cvv|cvc|csc)\b/i;

function semAcentos(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/** O endereço sem o que vem depois do `?` ou `#`: formulário e link de senha levam segredo ali. */
function semConsulta(endereco: string): string {
  try {
    const url = new URL(endereco);
    return url.origin === "null" ? url.protocol : `${url.origin}${url.pathname}`;
  } catch {
    return "";
  }
}

export function campoEhSensivel(pista: string): boolean {
  return REGEX_CAMPO_SENSIVEL.test(semAcentos(pista));
}

/**
 * Script injetado nas páginas do navegador durante a gravação.
 * Regra dura: nunca lê `el.value` de campo de senha, código ou cartão.
 */
const SCRIPT_GRAVACAO = `(() => {
  if (window.__tbGravacaoInstalada) return;
  window.__tbGravacaoInstalada = true;
  const SENSIVEL = /\\b(senha|password|passwd|contrasena|passcode|pin|otp|2fa|totp|mfa|codigo\\s+de\\s+verificacao|codigo\\s+verificacao|codigo\\s+de\\s+seguranca|verification\\s+code|security\\s+code|codigo\\s+de\\s+confirmacion|cartao|card\\s*number|numero\\s+do\\s+cartao|credit\\s*card|debit\\s*card|tarjeta|cvv|cvc|csc)\\b/i;
  const semAcento = (s) => String(s || "").normalize("NFD").replace(/[\\u0300-\\u036f]/g, "");
  const limpar = (s, max = 80) => {
    const t = String(s || "").replace(/\\s+/g, " ").trim();
    return t.length <= max ? t : t.slice(0, max - 1).trimEnd() + "…";
  };
  const rotuloDe = (el) => {
    if (!el || !(el instanceof HTMLElement)) return "";
    const aria = el.getAttribute("aria-label");
    if (aria && aria.trim()) return limpar(aria);
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      if (el.labels && el.labels.length > 0) {
        const l = Array.from(el.labels).map((x) => x.innerText || x.textContent || "").join(" ");
        if (l.trim()) return limpar(l);
      }
      const wrap = el.closest("label");
      if (wrap && wrap.textContent && wrap.textContent.trim()) return limpar(wrap.textContent);
      if ("placeholder" in el && el.placeholder) return limpar(el.placeholder);
      if (el.name) return limpar(el.name);
    }
    const txt = el.innerText || el.textContent;
    if (txt && txt.trim()) return limpar(txt);
    return limpar(el.getAttribute("title") || el.getAttribute("name") || el.tagName.toLowerCase());
  };
  const ehSensivel = (el) => {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return false;
    const tipo = (el.getAttribute("type") || "").toLowerCase();
    const ac = (el.getAttribute("autocomplete") || "").toLowerCase();
    if (tipo === "password" || ac.includes("password") || ac === "one-time-code" || ac.startsWith("cc-")) return true;
    const pista = [el.name, el.id, el.placeholder, el.getAttribute("aria-label"), rotuloDe(el)].join(" ");
    return SENSIVEL.test(semAcento(pista));
  };
  // Marca os campos sensíveis para a foto cobrir o que estiver escrito neles.
  const marcar = (el) => { if (ehSensivel(el)) el.setAttribute("data-tb-segredo", ""); };
  document.querySelectorAll("input, textarea").forEach(marcar);
  for (const tipo of ["focusin", "input"]) document.addEventListener(tipo, (ev) => marcar(ev.target), true);
  const avisar = (dados) => {
    try {
      if (typeof window.__tbGravacaoPasso === "function") {
        window.__tbGravacaoPasso({ ...dados, endereco: location.href });
      }
    } catch {}
  };

  document.addEventListener("click", (ev) => {
    const alvo = ev.target instanceof Element
      ? ev.target.closest('a[href], button, input[type="submit"], input[type="button"], [role="button"], [role="link"], [role="tab"], [role="menuitem"]')
      : null;
    if (!alvo) return;
    avisar({ tipo: "clique", rotulo: rotuloDe(alvo) || "botão" });
  }, true);

  document.addEventListener("change", (ev) => {
    const el = ev.target;
    if (el instanceof HTMLSelectElement) {
      const opt = el.selectedOptions[0];
      avisar({ tipo: "escolher", rotulo: rotuloDe(el) || "seletor", valor: limpar(opt?.textContent || opt?.value || "", 80) });
      return;
    }
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      const tipo = (el.getAttribute("type") || "").toLowerCase();
      if (tipo === "submit" || tipo === "button" || tipo === "hidden") return;
      if (ehSensivel(el)) {
        // Nunca lê nem envia o valor digitado em campo sensível.
        avisar({ tipo: "sensivel", rotulo: rotuloDe(el) || "senha" });
        return;
      }
      if (tipo === "checkbox" || tipo === "radio") {
        avisar({ tipo: "escolher", rotulo: rotuloDe(el) || "opção", valor: el.checked ? "marcado" : "desmarcado" });
        return;
      }
      avisar({ tipo: "digitar", rotulo: rotuloDe(el) || "campo", valor: limpar(el.value, 120) });
    }
  }, true);
})();`;

export function montarMarkdownDaGravacao(
  nome: string,
  explicacao: string,
  passos: Gravacao["passos"],
): string {
  const linhas: string[] = [`# ${nome}`];
  if (explicacao.trim()) {
    linhas.push("", "## O que muda de uma vez para outra", explicacao.trim());
  }
  linhas.push("", "## Passos");
  if (passos.length === 0) {
    linhas.push("1. Siga as instruções descritas acima.");
  } else {
    passos.forEach((p, i) => {
      const onde = p.endereco ? ` (${p.endereco})` : "";
      linhas.push(`${i + 1}. ${p.texto}${onde}`);
    });
  }
  return linhas.join("\n");
}

export interface DependenciasGravacao {
  config: ConfigServidor;
  repoBots: RepoBots;
  repoConhecimento: RepoConhecimento;
  barramento: Barramento;
  computadores: ComputadoresDosBots;
  motores?: RegistroMotores;
  rodadas?: GerenciadorRodadas;
  repoGravacoes: RepoGravacoes;
}

export class GerenciadorGravacoes {
  private readonly ativas = new Map<string, SessaoGravacao>();
  /** páginas que já têm a função e os ouvintes, que servem a todas as gravações seguintes */
  private readonly paginas = new WeakMap<Page, Promise<void>>();
  /** passos com a foto ainda saindo: o banco não fecha antes deles */
  private readonly anotando = new Set<Promise<void>>();

  constructor(private readonly deps: DependenciasGravacao) {}

  comecar(botId: string, contaId: string | null): Gravacao {
    if (!this.deps.repoBots.buscar(botId)) throw new ErroGravacao(404, "Bot não encontrado.");

    const existente = this.ativas.get(botId);
    if (existente) {
      if (existente.donoContaId === contaId || !existente.donoContaId || !contaId) {
        const g = this.deps.repoGravacoes.buscar(existente.id);
        if (g && g.estado === "gravando") return g;
      }
      throw new ErroGravacao(409, "Um colega já está ensinando uma tarefa para este bot.");
    }

    const gravacao = this.deps.repoGravacoes.criar(botId);
    const sessao: SessaoGravacao = {
      id: gravacao.id,
      botId,
      donoContaId: contaId,
      iniciadaEmMs: Date.now(),
      ultimoPassoMs: 0,
      contadorFoto: 0,
      campos: new Map(),
      fila: Promise.resolve(),
      desligarObservador: () => {},
    };
    this.ativas.set(botId, sessao);
    this.deps.computadores.definirGravando(botId, true);

    sessao.desligarObservador = this.deps.computadores.observarPaginas(botId, (pagina) => {
      void this.conectarPagina(sessao, pagina);
    });

    this.deps.barramento.emitir({ tipo: "gravacao", botId, id: gravacao.id });
    return gravacao;
  }

  buscar(id: string): Gravacao | null {
    return this.deps.repoGravacoes.buscar(id);
  }

  foto(id: string, numero: number): Buffer | null {
    return this.deps.repoGravacoes.lerFoto(id, numero);
  }

  /** Anota um passo na gravação (usado pelo observador de páginas e por testes). */
  registrarPasso(
    gravacaoId: string,
    passo: { texto: string; endereco?: string | null; foto?: Buffer | null },
  ): Gravacao | null {
    const atual = this.deps.repoGravacoes.buscar(gravacaoId);
    if (!atual || atual.estado !== "gravando") return null;
    return this.anotar(atual, this.ativas.get(atual.botId), passo);
  }

  /** `sessao` é a dona do passo, que pode já ter sido encerrada quando a foto fica pronta. */
  private anotar(
    atual: Gravacao,
    sessao: SessaoGravacao | undefined,
    passo: { texto: string; endereco?: string | null; foto?: Buffer | null },
  ): Gravacao | null {
    const gravacaoId = atual.id;
    const agora = Date.now();
    const instante = sessao ? Math.max(agora, sessao.ultimoPassoMs + 1) : agora;
    if (sessao) sessao.ultimoPassoMs = instante;

    let numeroFoto: number | null = null;
    if (passo.foto) {
      const numero = sessao ? ++sessao.contadorFoto : atual.passos.length + 1;
      try {
        this.deps.repoGravacoes.guardarFoto(gravacaoId, numero, passo.foto);
        numeroFoto = numero;
      } catch (erro) {
        // Sem a foto o passo continua valendo.
        console.error("Não consegui salvar a foto de um passo:", erro);
      }
    }

    const passos = [
      ...atual.passos,
      {
        em: new Date(instante).toISOString(),
        texto: passo.texto,
        endereco: passo.endereco ?? null,
        foto: numeroFoto,
      },
    ];
    // Depois de parar, a duração já está fechada.
    const duracaoMs = sessao && atual.estado === "gravando" ? Math.max(0, Date.now() - sessao.iniciadaEmMs) : atual.duracaoMs;
    const atualizada = this.deps.repoGravacoes.atualizar(gravacaoId, { passos, duracaoMs });
    if (atualizada) {
      this.deps.barramento.emitir({ tipo: "gravacao", botId: atualizada.botId, id: atualizada.id });
    }
    return atualizada;
  }

  parar(gravacaoId: string, dados: { nome: string; explicacao?: string }): Gravacao {
    const atual = this.deps.repoGravacoes.buscar(gravacaoId);
    if (!atual) throw new ErroGravacao(404, "Gravação não encontrada.");
    if (atual.estado !== "gravando") {
      throw new ErroGravacao(409, "Esta gravação já foi encerrada.");
    }
    const nome = dados.nome.trim();
    if (!nome) throw new ErroGravacao(400, "Dê um nome para a tarefa.");
    const explicacao = (dados.explicacao ?? "").trim();

    const sessao = this.encerrarSessaoAtiva(atual.botId, gravacaoId);
    const duracaoMs = sessao ? Math.max(0, Date.now() - sessao.iniciadaEmMs) : atual.duracaoMs;

    const escrevendo = this.deps.repoGravacoes.atualizar(gravacaoId, {
      nome,
      estado: "escrevendo",
      duracaoMs,
    })!;
    this.deps.barramento.emitir({ tipo: "gravacao", botId: escrevendo.botId, id: escrevendo.id });

    // Escreve a habilidade logo em seguida sem prender a resposta HTTP de "parar".
    void this.gerarHabilidade(escrevendo.id, explicacao, sessao?.fila).catch((erro) =>
      console.error("Não consegui escrever a tarefa ensinada:", erro));
    return escrevendo;
  }

  descartar(gravacaoId: string): boolean {
    const atual = this.deps.repoGravacoes.buscar(gravacaoId);
    if (!atual) return false;
    this.encerrarSessaoAtiva(atual.botId, gravacaoId);
    const removida = this.deps.repoGravacoes.remover(gravacaoId);
    if (removida) {
      this.deps.barramento.emitir({ tipo: "gravacao", botId: atual.botId, id: gravacaoId });
    }
    return removida;
  }

  async encerrarTodas(): Promise<void> {
    for (const [botId, sessao] of [...this.ativas]) {
      sessao.desligarObservador();
      this.ativas.delete(botId);
      this.deps.computadores.definirGravando(botId, false);
    }
    await Promise.all(this.anotando);
  }

  private encerrarSessaoAtiva(botId: string, gravacaoId: string): SessaoGravacao | null {
    const sessao = this.ativas.get(botId);
    if (!sessao || sessao.id !== gravacaoId) return null;
    sessao.desligarObservador();
    this.ativas.delete(botId);
    this.deps.computadores.definirGravando(botId, false);
    return sessao;
  }

  private async conectarPagina(sessao: SessaoGravacao, pagina: Page): Promise<void> {
    if (pagina.isClosed()) return;
    let ligada = this.paginas.get(pagina);
    if (!ligada) this.paginas.set(pagina, ligada = this.ligarPagina(sessao.botId, pagina));
    await ligada;
    this.instalar(sessao.botId, pagina);
  }

  private instalar(botId: string, pagina: Page): void {
    if (!this.ativas.has(botId) || pagina.isClosed()) return;
    void pagina.evaluate(SCRIPT_GRAVACAO).catch(() => {});
  }

  /** Uma vez por página. Tudo aqui pergunta na hora qual é a gravação aberta do bot. */
  private async ligarPagina(botId: string, pagina: Page): Promise<void> {
    pagina.on("framenavigated", (frame) => {
      const sessao = this.ativas.get(botId);
      if (!sessao || frame !== pagina.mainFrame()) return;
      const url = pagina.url();
      if (!url || url === "about:blank") return;
      sessao.campos.clear();
      this.anotarComFoto(sessao, pagina, `Abriu ${nomeDoSite(url)}`, semConsulta(url));
    });
    pagina.on("domcontentloaded", () => this.instalar(botId, pagina));

    try {
      await pagina.exposeFunction("__tbGravacaoPasso", (bruto: PassoBruto) => {
        const sessao = this.ativas.get(botId);
        if (!sessao) return;
        const texto = this.descreverPassoBruto(bruto);
        if (!texto) return;
        const endereco = semConsulta(bruto.endereco ?? pagina.url());
        if (bruto.tipo !== "clique") {
          const campo = `${endereco}|${bruto.rotulo}`;
          if (sessao.campos.get(campo) === texto) return;
          sessao.campos.set(campo, texto);
        }
        this.anotarComFoto(sessao, pagina, texto, endereco);
      });
    } catch {
      // Página fechada no meio.
    }
  }

  private anotarComFoto(sessao: SessaoGravacao, pagina: Page, texto: string, endereco: string): void {
    const foto = fotoDaPaginaMascarada(pagina).catch(() => null);
    const fila: Promise<void> = sessao.fila
      .then(async () => {
        const bytes = await foto;
        const atual = this.deps.repoGravacoes.buscar(sessao.id);
        // Quem parou a gravação ainda espera os passos que já tinham sido aceitos.
        if (atual?.estado === "gravando" || atual?.estado === "escrevendo") {
          this.anotar(atual, sessao, { texto, endereco, foto: bytes });
        }
      })
      .catch((erro) => this.falhar(sessao, erro))
      .finally(() => this.anotando.delete(fila));
    this.anotando.add(fila);
    sessao.fila = fila;
  }

  /** Um passo não pôde ser salvo: a gravação para e a pessoa fica sabendo, em vez de sair uma tarefa pela metade. */
  private falhar(sessao: SessaoGravacao, erro: unknown): void {
    console.error("Não consegui salvar um passo da gravação:", erro);
    try {
      this.encerrarSessaoAtiva(sessao.botId, sessao.id);
      this.deps.repoGravacoes.atualizar(sessao.id, {
        estado: "erro",
        erro: "Não consegui salvar os passos. Confira o espaço em disco e grave de novo.",
      });
      this.deps.barramento.emitir({ tipo: "gravacao", botId: sessao.botId, id: sessao.id });
    } catch (falha) {
      console.error("Não consegui anotar a falha da gravação:", falha);
    }
  }

  private descreverPassoBruto(p: PassoBruto): string | null {
    const rotulo = (p.rotulo || "").trim();
    if (p.tipo === "sensivel" || campoEhSensivel(rotulo)) {
      return `Preencheu o campo protegido "${rotulo || "senha"}" (conteúdo não gravado)`;
    }
    if (p.tipo === "clique") return `Clicou em "${rotulo || "elemento"}"`;
    if (p.tipo === "escolher") return `Escolheu "${p.valor ?? ""}" em "${rotulo || "seletor"}"`;
    if (p.tipo === "digitar") return `Digitou "${(p.valor ?? "").slice(0, 120)}" em "${rotulo || "campo"}"`;
    return null;
  }

  private async gerarHabilidade(gravacaoId: string, explicacao: string, passosPendentes?: Promise<void>): Promise<void> {
    await passosPendentes;
    const gravacao = this.deps.repoGravacoes.buscar(gravacaoId);
    // Descartada, ou um passo falhou no caminho.
    if (gravacao?.estado !== "escrevendo") return;
    const baseMarkdown = montarMarkdownDaGravacao(gravacao.nome, explicacao, gravacao.passos);
    const descricao = explicacao ? explicacao.slice(0, 160) : `Tarefa ensinada em ${gravacao.passos.length} passos`;

    let conteudoFinal = baseMarkdown;
    const bot = this.deps.repoBots.buscar(gravacao.botId);
    const motorPronto =
      bot &&
      bot.motor !== "simulado" &&
      this.deps.motores?.estadosAtuais().some((m) => m.id === bot.motor && m.conectado);

    if (bot && motorPronto && this.deps.rodadas) {
      try {
        const refinado = await new Promise<string>((resolve) => {
          const prazo = setTimeout(() => resolve(""), 60_000);
          prazo.unref();
          this.deps.rodadas!.enfileirar({
            conversaId: bot.id,
            botId: bot.id,
            origem: "bot",
            silenciosaNoChat: true,
            mensagem: [
              `Transforme os passos abaixo em uma habilidade clara e reutilizável em Markdown para a tarefa "${gravacao.nome}".`,
              explicacao ? `O que muda de uma vez para outra: ${explicacao}` : "",
              "Não invente senhas nem passos extras. Responda apenas com o conteúdo em Markdown.",
              "",
              baseMarkdown,
            ]
              .filter(Boolean)
              .join("\n"),
            aoTerminar: (resp) => {
              clearTimeout(prazo);
              resolve(resp.trim());
            },
          });
        });
        if (refinado.length >= 20) conteudoFinal = refinado;
      } catch {
        // Sem IA disponível, mantém o roteiro estruturado sem perder nada.
      }
    }

    try {
      const hab = this.deps.repoConhecimento.criarHabilidade({
        botId: gravacao.botId,
        nome: gravacao.nome,
        descricao,
        conteudo: conteudoFinal,
        origem: "voce",
      });
      this.deps.repoGravacoes.atualizar(gravacao.id, {
        estado: "pronta",
        habilidadeId: hab.id,
        erro: null,
      });
      this.deps.barramento.emitir({ tipo: "conhecimento", botId: gravacao.botId });
      this.deps.barramento.emitir({ tipo: "gravacao", botId: gravacao.botId, id: gravacao.id });
    } catch (erro) {
      const msg = erro instanceof Error ? erro.message : "Não foi possível salvar a habilidade.";
      this.deps.repoGravacoes.atualizar(gravacao.id, { estado: "erro", erro: msg });
      this.deps.barramento.emitir({ tipo: "gravacao", botId: gravacao.botId, id: gravacao.id });
    }
  }
}

const porBots = new WeakMap<RepoBots, GerenciadorGravacoes>();

export function obterGerenciadorGravacoes(deps: Omit<DependenciasGravacao, "repoGravacoes"> & { db: import("node:sqlite").DatabaseSync }): GerenciadorGravacoes {
  let instancia = porBots.get(deps.repoBots);
  if (!instancia) {
    const repoGravacoes = new RepoGravacoes(deps.db, deps.config);
    repoGravacoes.encerrarOrfas();
    instancia = new GerenciadorGravacoes({ ...deps, repoGravacoes });
    porBots.set(deps.repoBots, instancia);
  }
  return instancia;
}

export function buscarGerenciadorGravacoes(repoBots: RepoBots): GerenciadorGravacoes | null {
  return porBots.get(repoBots) ?? null;
}
