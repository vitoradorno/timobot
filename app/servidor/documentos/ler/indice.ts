import os from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";
import type { PreviaDeDocumento } from "../../../compartilhado/documento.ts";
import type { PedidoTrabalhador, RespostaTrabalhador } from "./trabalhador.ts";

const LIMITE_MEMORIA_MB = 512;
const TEMPO_LIMITE_PADRAO_MS = 20_000;
const CAMINHO_TRABALHADOR = new URL("./trabalhador.ts", import.meta.url);
// Com o Node lendo TypeScript sozinho, o trabalhador dispensa o tsx, que multiplicava por cinco o tempo de abrir.
const ARGUMENTOS_DO_TRABALHADOR = process.features.typescript ? ["--no-warnings"] : process.execArgv;
/** Leituras ao mesmo tempo. Uma conversa cheia de arquivos pede todas as prévias juntas, e elas disputariam o processador. */
const VAGAS = Math.max(1, Math.min(4, os.availableParallelism()));
let ocupadas = 0;
const fila: Array<() => void> = [];

export interface OpcoesLeituraSegura {
  tempoLimiteMs?: number;
  /** Apenas para testes de tempo limite. */
  atrasoTesteMs?: number;
}

/** Espera a vez. O prazo de cada leitura só conta depois que ela começa. */
async function rodarNoTrabalhador(pedido: PedidoTrabalhador, tempoLimiteMs?: number): Promise<RespostaTrabalhador> {
  if (ocupadas >= VAGAS) await new Promise<void>((vez) => fila.push(vez));
  else ocupadas++;
  try {
    return await lerNoTrabalhador(pedido, tempoLimiteMs);
  } finally {
    const proximo = fila.shift();
    if (proximo) proximo();
    else ocupadas--;
  }
}

function lerNoTrabalhador(
  pedido: PedidoTrabalhador,
  tempoLimiteMs = TEMPO_LIMITE_PADRAO_MS,
): Promise<RespostaTrabalhador> {
  return new Promise((resolve) => {
    let finalizado = false;
    let trabalhador: Worker;

    try {
      trabalhador = new Worker(CAMINHO_TRABALHADOR, {
        workerData: pedido,
        execArgv: ARGUMENTOS_DO_TRABALHADOR,
        resourceLimits: {
          maxOldGenerationSizeMb: LIMITE_MEMORIA_MB,
          maxYoungGenerationSizeMb: 64,
        },
      });
    } catch {
      resolve({ ok: false, motivo: "Não foi possível iniciar a leitura isolada do arquivo." });
      return;
    }

    const concluir = (resposta: RespostaTrabalhador) => {
      if (finalizado) return;
      finalizado = true;
      clearTimeout(temporizador);
      resolve(resposta);
    };

    const temporizador = setTimeout(() => {
      void trabalhador.terminate().catch(() => undefined);
      concluir({
        ok: false,
        motivo: "O arquivo demorou demais para abrir e a leitura foi interrompida por segurança.",
      });
    }, tempoLimiteMs);

    trabalhador.once("message", (msg: RespostaTrabalhador) => {
      void trabalhador.terminate().catch(() => undefined);
      concluir(msg);
    });

    trabalhador.once("error", (erro: unknown) => {
      void trabalhador.terminate().catch(() => undefined);
      const texto = erro instanceof Error ? erro.message.toLowerCase() : String(erro).toLowerCase();
      if (texto.includes("memory") || texto.includes("heap")) {
        concluir({
          ok: false,
          motivo: "O arquivo passou do limite de memória para prévia. Baixe para abrir no seu computador.",
        });
        return;
      }
      concluir({ ok: false, motivo: "Não foi possível ler este arquivo." });
    });

    trabalhador.once("exit", (codigo) => {
      if (!finalizado) {
        concluir({
          ok: false,
          motivo:
            codigo === 0
              ? "Não foi possível ler este arquivo."
              : "A leitura do arquivo foi interrompida por segurança.",
        });
      }
    });
  });
}

/** Lê a prévia estruturada de qualquer documento em worker isolado (512 MB, 20 s). Nunca lança exceção solta. */
export async function lerPrevia(
  caminho: string,
  nome?: string,
  opcoes?: OpcoesLeituraSegura,
): Promise<PreviaDeDocumento> {
  const nomeFinal = nome?.trim() || path.basename(caminho);
  const res = await rodarNoTrabalhador(
    {
      modo: "previa",
      caminho,
      nome: nomeFinal,
      atrasoTesteMs: opcoes?.atrasoTesteMs,
    },
    opcoes?.tempoLimiteMs ?? TEMPO_LIMITE_PADRAO_MS,
  );
  if (res.ok && "previa" in res) return res.previa;
  return {
    tipo: "sem_previa",
    motivo: !res.ok ? res.motivo : "Não foi possível gerar a prévia deste arquivo.",
  };
}

/** Extrai o conteúdo do documento em Markdown para leitura pela IA, com suporte a recorte por parte. */
export async function textoDoDocumento(
  caminho: string,
  opcoes?: {
    parte?: string;
    limite?: number;
    nome?: string;
    tempoLimiteMs?: number;
    atrasoTesteMs?: number;
  },
): Promise<{ texto: string; erro?: boolean }> {
  const nomeFinal = opcoes?.nome?.trim() || path.basename(caminho);
  const res = await rodarNoTrabalhador(
    {
      modo: "texto",
      caminho,
      nome: nomeFinal,
      parte: opcoes?.parte,
      limite: opcoes?.limite,
      atrasoTesteMs: opcoes?.atrasoTesteMs,
    },
    opcoes?.tempoLimiteMs ?? TEMPO_LIMITE_PADRAO_MS,
  );
  if (res.ok && "texto" in res) return { texto: res.texto };
  return { texto: !res.ok ? res.motivo : "Não foi possível ler o conteúdo deste arquivo.", erro: true };
}
