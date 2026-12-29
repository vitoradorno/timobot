import crypto from "node:crypto";
import type { Context, Hono } from "hono";
import { type ComputadoresDosBots, ErroSemVaga, type EventoEntradaComputador } from "./navegador.ts";

const FRONTEIRA = "timobot-quadro";
/**
 * O navegador da pessoa só desenha um quadro quando chega o cabeçalho do quadro seguinte. Por isso cada
 * quadro já sai com esse cabeçalho colado no fim: sem isso a tela andaria sempre um quadro atrás, e uma
 * página parada nem apareceria.
 */
const ABRE_QUADRO = Buffer.from(`--${FRONTEIRA}\r\nContent-Type: image/jpeg\r\n\r\n`);
const FIM_DE_LINHA = Buffer.from("\r\n");
/** Quantos quadros podem esperar na fila de uma conexão lenta. */
const QUADROS_NA_FILA = 2;
const LIMITE_LARGURA = 1280;
const LIMITE_ALTURA = 800;
const LIMITE_TEXTO = 5000;
const LIMITE_EVENTOS_LOTE = 100;
const LIMITE_TRANSFERENCIA_BYTES = 262_144;

export interface DependenciasRotasComputador {
  computadores: ComputadoresDosBots;
  botExiste(id: string): boolean;
  fuso(): string;
  contaId?(c: Context): string | null;
}

function bloquearSecFetchEstrangeiro(c: Context): Response | null {
  const sfs = c.req.header("sec-fetch-site")?.trim().toLowerCase();
  if (sfs && sfs !== "same-origin" && sfs !== "none") {
    return c.json({ erro: "Leitura não autorizada a partir de outra origem." }, 403);
  }
  return null;
}

async function lerJson(req: Request): Promise<unknown> {
  const texto = await req.text();
  if (!texto.trim()) return {};
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}

function numeroNaFaixa(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
}

function validarEvento(bruto: unknown): { ok: true; evento: EventoEntradaComputador } | { ok: false; erro: string } {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) {
    return { ok: false, erro: "Evento de entrada inválido." };
  }
  const ev = bruto as Record<string, unknown>;
  switch (ev.tipo) {
    case "mouse": {
      if (ev.acao !== "mover" && ev.acao !== "apertar" && ev.acao !== "soltar") {
        return { ok: false, erro: "Ação de mouse inválida." };
      }
      if (!numeroNaFaixa(ev.x, 0, LIMITE_LARGURA) || !numeroNaFaixa(ev.y, 0, LIMITE_ALTURA)) {
        return { ok: false, erro: "Coordenadas de mouse fora dos limites da tela." };
      }
      if (ev.botao !== undefined && ev.botao !== "left" && ev.botao !== "right" && ev.botao !== "middle") {
        return { ok: false, erro: "Botão de mouse inválido." };
      }
      if (ev.cliques !== undefined && (!Number.isInteger(ev.cliques) || (ev.cliques as number) < 1 || (ev.cliques as number) > 3)) {
        return { ok: false, erro: "Quantidade de cliques inválida." };
      }
      return {
        ok: true,
        evento: {
          tipo: "mouse",
          acao: ev.acao,
          x: ev.x,
          y: ev.y,
          botao: ev.botao,
          cliques: ev.cliques as number | undefined,
        },
      };
    }
    case "rolagem": {
      if (!numeroNaFaixa(ev.x, 0, LIMITE_LARGURA) || !numeroNaFaixa(ev.y, 0, LIMITE_ALTURA)) {
        return { ok: false, erro: "Coordenadas de rolagem fora dos limites." };
      }
      if (!numeroNaFaixa(ev.dx, -10_000, 10_000) || !numeroNaFaixa(ev.dy, -10_000, 10_000)) {
        return { ok: false, erro: "Deslocamento de rolagem inválido." };
      }
      return { ok: true, evento: { tipo: "rolagem", x: ev.x, y: ev.y, dx: ev.dx, dy: ev.dy } };
    }
    case "tecla": {
      if (ev.acao !== "apertar" && ev.acao !== "soltar") {
        return { ok: false, erro: "Ação de tecla inválida." };
      }
      if (typeof ev.tecla !== "string" || ev.tecla.length === 0 || ev.tecla.length > 64) {
        return { ok: false, erro: "Tecla inválida." };
      }
      return { ok: true, evento: { tipo: "tecla", acao: ev.acao, tecla: ev.tecla } };
    }
    case "texto": {
      if (typeof ev.texto !== "string" || ev.texto.length > LIMITE_TEXTO) {
        return { ok: false, erro: `Texto inválido ou maior que ${LIMITE_TEXTO} caracteres.` };
      }
      return { ok: true, evento: { tipo: "texto", texto: ev.texto } };
    }
    case "ir": {
      if (typeof ev.endereco !== "string" || !ev.endereco.trim() || ev.endereco.length > LIMITE_TEXTO) {
        return { ok: false, erro: "Endereço inválido." };
      }
      return { ok: true, evento: { tipo: "ir", endereco: ev.endereco } };
    }
    case "voltar":
      return { ok: true, evento: { tipo: "voltar" } };
    case "avancar":
      return { ok: true, evento: { tipo: "avancar" } };
    case "recarregar":
      return { ok: true, evento: { tipo: "recarregar" } };
    default:
      return { ok: false, erro: "Tipo de evento desconhecido." };
  }
}

export function montarRotasComputador(api: Hono, deps: DependenciasRotasComputador): void {
  api.get("/computador", (c) => {
    const negado = bloquearSecFetchEstrangeiro(c);
    if (negado) return negado;
    return c.json(deps.computadores.estadoDaCaixa());
  });

  api.get("/bots/:id/computador", (c) => {
    const negado = bloquearSecFetchEstrangeiro(c);
    if (negado) return negado;
    const id = c.req.param("id");
    if (!deps.botExiste(id)) return c.json({ erro: "Bot não encontrado." }, 404);
    return c.json(deps.computadores.resumo(id));
  });

  api.post("/bots/:id/computador/ligar", async (c) => {
    const id = c.req.param("id");
    if (!deps.botExiste(id)) return c.json({ erro: "Bot não encontrado." }, 404);
    try {
      const resumo = await deps.computadores.ligar(id, { fuso: deps.fuso() });
      return c.json(resumo);
    } catch (erro) {
      if (erro instanceof ErroSemVaga) {
        return c.json({ erro: erro.message }, 409);
      }
      const msg = erro instanceof Error ? erro.message : "Não foi possível ligar o computador.";
      return c.json({ erro: msg }, 400);
    }
  });

  api.post("/bots/:id/computador/desligar", async (c) => {
    const id = c.req.param("id");
    if (!deps.botExiste(id)) return c.json({ erro: "Bot não encontrado." }, 404);
    await deps.computadores.desligar(id);
    return c.json({ ok: true, computador: deps.computadores.resumo(id) });
  });

  api.post("/bots/:id/computador/controle", async (c) => {
    const id = c.req.param("id");
    if (!deps.botExiste(id)) return c.json({ erro: "Bot não encontrado." }, 404);
    const body = (await lerJson(c.req.raw)) as { quem?: unknown; assumir?: unknown } | null;
    if (!body || typeof body !== "object") {
      return c.json({ erro: "Informe quem fica no controle (voce ou bot)." }, 400);
    }
    let assumir: boolean;
    if (body.quem === "voce" || body.quem === "bot") {
      assumir = body.quem === "voce";
    } else if (typeof body.assumir === "boolean") {
      assumir = body.assumir;
    } else {
      return c.json({ erro: "Informe 'quem' como 'voce' ou 'bot'." }, 400);
    }
    const contaId = deps.contaId?.(c) ?? null;
    const resumo = assumir
      ? deps.computadores.assumirControle(id, contaId)
      : deps.computadores.soltarControle(id, contaId);
    return c.json(resumo);
  });

  api.get("/bots/:id/computador/transferencia", async (c) => {
    const negado = bloquearSecFetchEstrangeiro(c);
    if (negado) return negado;
    const id = c.req.param("id");
    if (!deps.botExiste(id)) return c.json({ erro: "Bot não encontrado." }, 404);
    try {
      const texto = await deps.computadores.lerTransferencia(id);
      return c.json({ texto });
    } catch (erro) {
      const msg = erro instanceof Error ? erro.message : "Não foi possível copiar da tela.";
      return c.json({ erro: msg }, 400);
    }
  });

  api.put("/bots/:id/computador/transferencia", async (c) => {
    const id = c.req.param("id");
    if (!deps.botExiste(id)) return c.json({ erro: "Bot não encontrado." }, 404);
    const body = (await lerJson(c.req.raw)) as { texto?: unknown } | null;
    if (!body || typeof body.texto !== "string") {
      return c.json({ erro: "Informe o texto a colar na tela." }, 400);
    }
    if (Buffer.byteLength(body.texto, "utf8") > LIMITE_TRANSFERENCIA_BYTES) {
      return c.json({ erro: "O texto é grande demais para colar na tela (limite de 256 KB)." }, 413);
    }
    try {
      await deps.computadores.escreverTransferencia(id, body.texto, deps.contaId?.(c) ?? null);
      return c.json({ ok: true });
    } catch (erro) {
      const msg = erro instanceof Error ? erro.message : "Não foi possível colar na tela.";
      const status = msg.includes("controle") ? 409 : 400;
      return c.json({ erro: msg }, status);
    }
  });

  api.post("/bots/:id/computador/entrada", async (c) => {
    const id = c.req.param("id");
    if (!deps.botExiste(id)) return c.json({ erro: "Bot não encontrado." }, 404);
    const body = await lerJson(c.req.raw);
    if (body === null) return c.json({ erro: "Corpo JSON inválido." }, 400);

    const listaBruta = Array.isArray(body) ? body : [body];
    if (listaBruta.length === 0 || listaBruta.length > LIMITE_EVENTOS_LOTE) {
      return c.json({ erro: `Envie entre 1 e ${LIMITE_EVENTOS_LOTE} eventos.` }, 400);
    }

    const eventos: EventoEntradaComputador[] = [];
    for (const item of listaBruta) {
      const validado = validarEvento(item);
      if (!validado.ok) return c.json({ erro: validado.erro }, 400);
      eventos.push(validado.evento);
    }

    try {
      for (const ev of eventos) await deps.computadores.entrada(id, ev);
      return c.json({ ok: true });
    } catch (erro) {
      const msg = erro instanceof Error ? erro.message : "Não foi possível enviar o comando.";
      const status = msg.includes("controle") ? 409 : 400;
      return c.json({ erro: msg }, status);
    }
  });

  api.get("/bots/:id/computador/foto", async (c) => {
    const negado = bloquearSecFetchEstrangeiro(c);
    if (negado) return negado;
    const id = c.req.param("id");
    if (!deps.botExiste(id)) return c.json({ erro: "Bot não encontrado." }, 404);
    const buf = await deps.computadores.miniatura(id);
    if (!buf) {
      return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    }
    const marca = `"${crypto.createHash("sha1").update(buf).digest("hex")}"`;
    const cabecalhos = { ETag: marca, "Cache-Control": "no-store" };
    if (c.req.header("if-none-match") === marca) return new Response(null, { status: 304, headers: cabecalhos });
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: { ...cabecalhos, "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff" },
    });
  });

  api.get("/bots/:id/computador/video", (c) => {
    const negado = bloquearSecFetchEstrangeiro(c);
    if (negado) return negado;
    const id = c.req.param("id");
    if (!deps.botExiste(id)) return c.json({ erro: "Bot não encontrado." }, 404);

    const sinal = c.req.raw.signal;
    let pararEspectador: (() => void) | null = null;
    let encerrado = false;
    let atrasado: Buffer | null = null;

    const limpar = () => {
      if (encerrado) return;
      encerrado = true;
      atrasado = null;
      pararEspectador?.();
      pararEspectador = null;
    };

    const mandar = (controller: ReadableStreamDefaultController<Uint8Array>, jpeg: Buffer) => {
      atrasado = null;
      try {
        controller.enqueue(new Uint8Array(Buffer.concat([jpeg, FIM_DE_LINHA, ABRE_QUADRO])));
      } catch {
        limpar();
      }
    };

    const stream = new ReadableStream<Uint8Array>(
      {
        start(controller) {
          const aoAbortar = () => {
            limpar();
            try {
              controller.close();
            } catch {
              // Stream já encerrado.
            }
          };
          if (sinal.aborted) {
            aoAbortar();
            return;
          }
          sinal.addEventListener("abort", aoAbortar, { once: true });
          controller.enqueue(new Uint8Array(ABRE_QUADRO));
          pararEspectador = deps.computadores.assistir(id, (jpeg) => {
            if (encerrado) return;
            if ((controller.desiredSize ?? 0) > 0) mandar(controller, jpeg);
            else atrasado = jpeg;
          });
        },
        pull(controller) {
          if (atrasado && !encerrado) mandar(controller, atrasado);
        },
        cancel() {
          limpar();
        },
      },
      { highWaterMark: QUADROS_NA_FILA + 1 },
    );

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": `multipart/x-mixed-replace; boundary=${FRONTEIRA}`,
        "Cache-Control": "no-store, no-cache, must-revalidate",
        Pragma: "no-cache",
        "X-Accel-Buffering": "no",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
