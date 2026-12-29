import fs from "node:fs";
import path from "node:path";
import type { Rotina } from "../../compartilhado/tipos.ts";
import { envolverDadoExterno } from "./contratos.ts";

/** Espera padrão de sossego antes de juntar todas as mudanças num acionamento só. */
export const ESPERA_SOSSEGO_ARQUIVO_MS = 5_000;
const JANELA_ESCRITA_BOT_MS = 2_000;

/** Um caminho relativo já conferido pode sair da pasta por um atalho, mesmo se o arquivo final ainda não existe. */
export function semAtalhos(raiz: string, relativo: string): boolean {
  let atual = raiz;
  try {
    for (const parte of path.normalize(relativo).split(path.sep)) {
      atual = path.join(atual, parte);
      const info = fs.lstatSync(atual, { throwIfNoEntry: false });
      if (!info) break;
      if (info.isSymbolicLink()) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve `pasta` relativa dentro da pasta do bot, impedindo sair dela por `..` ou caminho absoluto.
 */
export function resolverPastaVigiada(pastaDoBot: string, subpasta: string): { ok: true; caminho: string; relativa: string } | { ok: false; erro: string } {
  const limpa = subpasta.trim().replace(/^\/+/, "");
  if (path.isAbsolute(subpasta.trim()) && !subpasta.trim().startsWith("/")) {
    return { ok: false, erro: "Use uma pasta dentro da área deste bot, sem caminho do sistema." };
  }
  const raiz = path.resolve(pastaDoBot);
  const alvo = path.resolve(raiz, limpa || ".");
  const rel = path.relative(raiz, alvo);
  if (rel.startsWith("..") || path.isAbsolute(rel) || !semAtalhos(raiz, rel)) {
    return { ok: false, erro: "A pasta vigiada precisa ficar dentro da pasta do bot." };
  }
  return { ok: true, caminho: alvo, relativa: rel === "" ? "." : rel.replace(/\\/g, "/") };
}

export function validarPastaRelativa(subpasta: string): { ok: true; normalizada: string } | { ok: false; erro: string } {
  const bruta = subpasta.trim();
  if (!bruta || bruta === "." || bruta === "/") return { ok: true, normalizada: "" };
  const semBarraInicial = bruta.replace(/^\/+/, "");
  const segmentos = semBarraInicial.split(/[\\/]+/).filter(Boolean);
  if (segmentos.some((s) => s === ".." || s.includes("\0"))) {
    return { ok: false, erro: "A pasta vigiada não pode sair da pasta do bot." };
  }
  return { ok: true, normalizada: segmentos.join("/") };
}

interface VigiaAtivo {
  rotinaId: string;
  botId: string;
  caminhoRaiz: string;
  watcher: fs.FSWatcher;
  pendentes: Set<string>;
  timer: NodeJS.Timeout | null;
}

/**
 * Vigia pastas de bots para rotinas com gatilho `arquivo`.
 * Espera 5 s de sossego para agrupar várias alterações num acionamento só
 * e ignora o que o próprio bot acabou de gravar.
 */
export class VigiaDeArquivos {
  private readonly vigias = new Map<string, VigiaAtivo>();
  private readonly botsEscrevendo = new Set<string>();
  /** Chave `${botId}:${caminhoNormalizado}` -> timestamp limite para ignorar evento próprio. */
  private readonly escritasProprias = new Map<string, number>();

  constructor(
    private readonly esperarMs: number = ESPERA_SOSSEGO_ARQUIVO_MS,
  ) {}

  /** Marca que o bot está no meio de uma tarefa (qualquer escrita dele na pasta não dispara gatilho). */
  definirBotAtivo(botId: string, ativo: boolean): void {
    if (ativo) this.botsEscrevendo.add(botId);
    else {
      this.botsEscrevendo.delete(botId);
      // Pequena folga para eventos de sistema de arquivos entregues logo após o fim da rodada.
      this.escritasProprias.set(`${botId}:*`, Date.now() + JANELA_ESCRITA_BOT_MS);
    }
  }

  /** Registra que o próprio bot escreveu um arquivo específico (ou qualquer arquivo, se omitido). */
  registrarEscritaDoBot(botId: string, caminhoRelativo = "*", duracaoMs = JANELA_ESCRITA_BOT_MS): void {
    const norm = caminhoRelativo === "*" ? "*" : caminhoRelativo.replace(/\\/g, "/").replace(/^\/+/, "");
    this.escritasProprias.set(`${botId}:${norm}`, Date.now() + duracaoMs);
  }

  vigiar(
    rotina: Rotina,
    pastaBot: string,
    aoDisparar: (rotinaId: string, arquivos: string[], contextoExterno: string) => void,
  ): boolean {
    this.parar(rotina.id);
    if (!rotina.ativa || rotina.gatilho.tipo !== "arquivo") return false;

    const resolvida = resolverPastaVigiada(pastaBot, rotina.gatilho.pasta);
    if (!resolvida.ok) return false;

    try {
      fs.mkdirSync(resolvida.caminho, { recursive: true });
    } catch {
      return false;
    }

    const pendentes = new Set<string>();
    const entrada: VigiaAtivo = {
      rotinaId: rotina.id,
      botId: rotina.botId,
      caminhoRaiz: resolvida.caminho,
      pendentes,
      timer: null,
      watcher: fs.watch(resolvida.caminho, { recursive: true }, (_evento, arquivo) => {
        const nome = arquivo ? String(arquivo).replace(/\\/g, "/") : "";
        if (!nome || nome.endsWith("~") || nome.startsWith(".tmp")) return;
        const relativoNoBot =
          resolvida.relativa === "." ? nome : `${resolvida.relativa}/${nome}`;
        if (this.ehEscritaDoBot(rotina.botId, relativoNoBot, nome)) return;

        pendentes.add(relativoNoBot);
        if (entrada.timer) clearTimeout(entrada.timer);
        entrada.timer = setTimeout(() => {
          entrada.timer = null;
          if (pendentes.size === 0) return;
          const lista = [...pendentes].sort();
          pendentes.clear();
          const texto =
            lista.length === 1
              ? `Arquivo novo ou alterado: ${lista[0]}`
              : `Arquivos novos ou alterados (${lista.length}):\n${lista.map((a) => `- ${a}`).join("\n")}`;
          const contexto = envolverDadoExterno("arquivo", texto, {
            pasta: resolvida.relativa,
            quantidade: String(lista.length),
          });
          aoDisparar(rotina.id, lista, contexto);
        }, this.esperarMs);
        entrada.timer.unref?.();
      }),
    };

    entrada.watcher.on("error", () => {
      // Evita derrubar o servidor se a pasta for removida enquanto o watcher está ativo.
    });

    this.vigias.set(rotina.id, entrada);
    return true;
  }

  parar(rotinaId: string): void {
    const v = this.vigias.get(rotinaId);
    if (!v) return;
    if (v.timer) clearTimeout(v.timer);
    try {
      v.watcher.close();
    } catch {
      // ignora erro de fechamento
    }
    this.vigias.delete(rotinaId);
  }

  pararTudo(): void {
    for (const id of [...this.vigias.keys()]) {
      this.parar(id);
    }
    this.botsEscrevendo.clear();
    this.escritasProprias.clear();
  }

  private ehEscritaDoBot(botId: string, relativoNoBot: string, relativoNaSubpasta: string): boolean {
    if (this.botsEscrevendo.has(botId)) return true;
    const agora = Date.now();
    for (const [chave, ate] of this.escritasProprias.entries()) {
      if (ate < agora) this.escritasProprias.delete(chave);
    }
    const coringa = this.escritasProprias.get(`${botId}:*`);
    if (coringa && coringa >= agora) return true;
    const exato = this.escritasProprias.get(`${botId}:${relativoNoBot}`);
    if (exato && exato >= agora) return true;
    const sub = this.escritasProprias.get(`${botId}:${relativoNaSubpasta}`);
    if (sub && sub >= agora) return true;
    return false;
  }
}
