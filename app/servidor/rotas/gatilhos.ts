import type { Hono } from "hono";
import { extrairChaveIdempotencia, LIMITE_CORPO_CHAMADA_BYTES } from "../gatilhos/chamada.ts";
import type { AmbienteDoEspaco } from "./ambiente.ts";
import type { DependenciasRotas } from "./comum.ts";

/** Lê o corpo até o limite de 256 KB; para imediatamente se passar do teto. */
async function lerCorpoLimitado(req: Request, limiteBytes: number): Promise<{ ok: true; corpo: Buffer } | { ok: false }> {
  const tamanhoDeclarado = Number.parseInt(req.headers.get("content-length") ?? "", 10);
  if (Number.isFinite(tamanhoDeclarado) && tamanhoDeclarado > limiteBytes) {
    return { ok: false };
  }
  if (!req.body) return { ok: true, corpo: Buffer.alloc(0) };

  const leitor = req.body.getReader();
  const pedacos: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await leitor.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > limiteBytes) {
        await leitor.cancel().catch(() => {});
        return { ok: false };
      }
      pedacos.push(value);
    }
  } finally {
    leitor.releaseLock();
  }
  return { ok: true, corpo: Buffer.concat(pedacos) };
}

/**
 * Rota pública (sem login) para rotinas com gatilho `chamada`:
 * `POST /e/<espacoId>/gatilhos/<codigo>` (chega aqui como `POST /gatilhos/:codigo`).
 */
export function registrarGatilhos(app: Hono<AmbienteDoEspaco>, deps: DependenciasRotas): void {
  app.post("/gatilhos/:codigo", async (c) => {
    const codigo = c.req.param("codigo");
    const leitura = await lerCorpoLimitado(c.req.raw, LIMITE_CORPO_CHAMADA_BYTES);
    if (!leitura.ok) {
      return c.json({ erro: "O corpo da chamada passa do limite de 256 KB." }, 413);
    }

    const res = deps.agendador.receberChamadaExterna({
      codigo,
      corpo: leitura.corpo,
      contentType: c.req.header("content-type"),
      idempotencyKey: extrairChaveIdempotencia((nome) => c.req.header(nome)),
    });

    if (!res.ok) {
      if (res.status === 429 && res.tentarEmSegundos) {
        c.header("Retry-After", String(res.tentarEmSegundos));
      }
      return c.json({ erro: res.erro }, res.status);
    }

    return c.json(
      {
        ok: true,
        rotinaId: res.rotina.id,
        duplicada: res.duplicada,
      },
      202,
    );
  });
}
