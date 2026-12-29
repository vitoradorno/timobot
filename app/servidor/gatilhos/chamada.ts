import crypto from "node:crypto";
import type { Rotina } from "../../compartilhado/tipos.ts";
import type { RepoRotinas } from "../dados/rotinas.ts";
import { envolverDadoExterno } from "./contratos.ts";
import type { FilaDeEntregas } from "./fila.ts";

export const LIMITE_CORPO_CHAMADA_BYTES = 256 * 1024;
export const LIMITE_CHAMADAS_POR_HORA = 60;
export const JANELA_HORA_MS = 60 * 60 * 1000;
export const JANELA_DEDUPE_MS = 60 * 1000;
export const TTL_CHAMADA_DIAS = 7;

/** Cabeçalhos usados por provedores de webhook para identificar a mesma entrega. */
export const CABECALHOS_IDEMPOTENCIA = [
  "idempotency-key",
  "x-idempotency-key",
  "webhook-id",
  "x-webhook-id",
  "svix-id",
  "x-github-delivery",
  "x-delivery-id",
  "x-event-id",
] as const;

export function extrairChaveIdempotencia(lerCabecalho: (nome: string) => string | null | undefined): string | null {
  for (const nome of CABECALHOS_IDEMPOTENCIA) {
    const valor = lerCabecalho(nome)?.trim();
    if (valor) return valor.slice(0, 256);
  }
  return null;
}

export interface PedidoChamadaExterna {
  codigo: string;
  corpo: Buffer;
  contentType?: string | null;
  idempotencyKey?: string | null;
  agoraMs?: number;
}

export type ResultadoChamadaExterna =
  | {
      ok: true;
      status: 202;
      rotina: Rotina;
      duplicada: boolean;
      contextoExterno: string | null;
      entregaId?: number | null;
    }
  | {
      ok: false;
      status: 404 | 409 | 413 | 429;
      erro: string;
      tentarEmSegundos?: number;
    };

/**
 * Valida, deduplica, persiste e limita chamadas externas (webhooks) de rotinas.
 * Código secreto de 32 letras conferido só por hash; corpo até 256 KB;
 * limite de 60 chamadas/hora; chave de idempotência lembrada por dias no SQLite;
 * sem chave, corpo igual em 60 s conta uma vez.
 */
export class RecebedorDeChamadas {
  private readonly historicoHora = new Map<string, number[]>();
  private readonly corposRecentes = new Map<string, Map<string, number>>();

  constructor(
    private readonly repo: RepoRotinas,
    private readonly fila?: FilaDeEntregas,
  ) {}

  receber(pedido: PedidoChamadaExterna): ResultadoChamadaExterna {
    const agora = pedido.agoraMs ?? Date.now();
    const agoraIso = new Date(agora).toISOString();

    if (pedido.corpo.byteLength > LIMITE_CORPO_CHAMADA_BYTES) {
      return {
        ok: false,
        status: 413,
        erro: "O corpo da chamada passa do limite de 256 KB.",
      };
    }

    const rotina = this.repo.buscarPorCodigoChamada(pedido.codigo);
    if (!rotina || rotina.gatilho.tipo !== "chamada") {
      return {
        ok: false,
        status: 404,
        erro: "Endereço de chamada inválido.",
      };
    }

    if (!rotina.ativa) {
      return {
        ok: false,
        status: 409,
        erro: "Esta rotina está pausada.",
      };
    }

    const idempotency = pedido.idempotencyKey?.trim() || null;
    const marcaChave = idempotency
      ? `chamada:id:${crypto.createHash("sha256").update(idempotency, "utf8").digest("hex")}`
      : null;
    const hashCorpo = crypto.createHash("sha256").update(pedido.corpo).digest("hex");

    if (marcaChave && this.fila?.jaVisto(rotina.id, marcaChave, agoraIso, TTL_CHAMADA_DIAS)) {
      return {
        ok: true,
        status: 202,
        rotina,
        duplicada: true,
        contextoExterno: null,
      };
    }

    // Com chave, quem chama já disse o que é repetição: dois pedidos iguais de propósito valem dois.
    if (!marcaChave && this.corpoDuplicadoRecente(rotina.id, hashCorpo, agora)) {
      return {
        ok: true,
        status: 202,
        rotina,
        duplicada: true,
        contextoExterno: null,
      };
    }

    const limite = this.verificarLimiteHora(rotina.id, agora);
    if (!limite.permitido) {
      return {
        ok: false,
        status: 429,
        erro: "Limite de 60 chamadas por hora atingido para esta rotina. Tente de novo em breve.",
        tentarEmSegundos: limite.esperarSegundos,
      };
    }

    const textoCorpo = formatarCorpoRecebido(pedido.corpo, pedido.contentType);
    const contextoExterno = envolverDadoExterno("chamada", textoCorpo, {
      ...(pedido.contentType ? { tipo: pedido.contentType.split(";")[0].trim() } : {}),
    });

    // Persiste marca + entrega na mesma transação antes de responder 202.
    let entregaId: number | null = null;
    if (this.fila) {
      const enfileirada = this.fila.enfileirar({
        rotinaId: rotina.id,
        origem: "chamada",
        marca: marcaChave,
        contexto: contextoExterno,
        agoraIso,
        ttlDias: TTL_CHAMADA_DIAS,
      });
      if (enfileirada.duplicada) {
        return {
          ok: true,
          status: 202,
          rotina,
          duplicada: true,
          contextoExterno: null,
        };
      }
      entregaId = enfileirada.id;
    }

    this.registrarAceita(rotina.id, hashCorpo, agora);

    return {
      ok: true,
      status: 202,
      rotina,
      duplicada: false,
      contextoExterno,
      entregaId,
    };
  }

  limparRotina(rotinaId: string): void {
    this.historicoHora.delete(rotinaId);
    this.corposRecentes.delete(rotinaId);
  }

  private limparMapaExpirado(mapa: Map<string, number>, agora: number): void {
    for (const [chave, ts] of mapa.entries()) {
      if (agora - ts >= JANELA_DEDUPE_MS) mapa.delete(chave);
    }
  }

  private corpoDuplicadoRecente(rotinaId: string, hashCorpo: string, agora: number): boolean {
    const corpos = this.corposRecentes.get(rotinaId);
    if (!corpos) return false;
    this.limparMapaExpirado(corpos, agora);
    const ts = corpos.get(hashCorpo);
    return ts !== undefined && agora - ts < JANELA_DEDUPE_MS;
  }

  private verificarLimiteHora(rotinaId: string, agora: number): { permitido: boolean; esperarSegundos: number } {
    const lista = (this.historicoHora.get(rotinaId) ?? []).filter((ts) => agora - ts < JANELA_HORA_MS);
    this.historicoHora.set(rotinaId, lista);
    if (lista.length >= LIMITE_CHAMADAS_POR_HORA) {
      const maisAntigo = lista[0];
      const esperarMs = Math.max(1000, JANELA_HORA_MS - (agora - maisAntigo));
      return { permitido: false, esperarSegundos: Math.ceil(esperarMs / 1000) };
    }
    return { permitido: true, esperarSegundos: 0 };
  }

  private registrarAceita(rotinaId: string, hashCorpo: string, agora: number): void {
    const lista = this.historicoHora.get(rotinaId) ?? [];
    lista.push(agora);
    this.historicoHora.set(rotinaId, lista);

    const corpos = this.corposRecentes.get(rotinaId) ?? new Map<string, number>();
    corpos.set(hashCorpo, agora);
    this.corposRecentes.set(rotinaId, corpos);
  }
}

function formatarCorpoRecebido(corpo: Buffer, contentType?: string | null): string {
  if (corpo.byteLength === 0) return "(chamada sem corpo)";
  const bruto = corpo.toString("utf8").trim();
  if (!bruto) return "(chamada sem corpo)";
  if (contentType?.toLowerCase().includes("json") || bruto.startsWith("{") || bruto.startsWith("[")) {
    try {
      return JSON.stringify(JSON.parse(bruto), null, 2);
    } catch {
      return bruto;
    }
  }
  return bruto;
}
