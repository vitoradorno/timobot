import type { Hono } from "hono";
import type { ServicoDeAvisos } from "../avisos/servico.ts";
import { pessoaDe, type AmbienteDoEspaco } from "./ambiente.ts";

export function registrarAvisos(api: Hono<AmbienteDoEspaco>, deps: { avisos?: ServicoDeAvisos }) {
  const s = deps.avisos;
  if (!s) return;
  const g = s.guarda;
  api.use("/avisos/*", async (c, next) => {
    if (!pessoaDe(c)) return c.json({ erro: "Entre de novo para ajustar os avisos." }, 401);
    return next();
  });
  // Aplicativo Android: só os avisos, sem carregar conversa nenhuma, com a sessão da própria pessoa.
  api.get("/avisos/fluxo", c => {
    const conta = pessoaDe(c)!.conta.id;
    const depois = Number(c.req.header("last-event-id")) || null;
    const sinal = c.req.raw.signal;
    let desligar = () => {};
    const corpo = new ReadableStream<Uint8Array>({
      start(fila) {
        let aberto = true;
        const texto = new TextEncoder();
        const escrever = (parte: string) => { if (aberto) fila.enqueue(texto.encode(parte)); };
        // Um sinal de vida abaixo do corte dos proxies, sem gastar bateria à toa.
        const pulso = setInterval(() => escrever(": ping\n\n"), 50_000);
        pulso.unref?.();
        let largar = () => {};
        desligar = () => {
          if (!aberto) return;
          aberto = false;
          clearInterval(pulso);
          sinal.removeEventListener("abort", fechar);
          largar();
        };
        const fechar = () => {
          if (!aberto) return;
          desligar();
          try { fila.close(); } catch { /* quem pediu já foi embora */ }
        };
        escrever(": ok\n\n");
        largar = s.assinar(conta, depois, {
          aviso: (numero, aviso) => escrever(`id: ${numero}\ndata: ${JSON.stringify(aviso)}\n\n`),
          fim: fechar,
        });
        if (sinal.aborted) fechar();
        else sinal.addEventListener("abort", fechar);
      },
      cancel: () => desligar(),
    });
    return new Response(corpo, { headers: {
      "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no",
    } });
  });
  api.get("/avisos/chave", c => c.json({ chave: g.par.publica, ...g.preferencias(pessoaDe(c)!.conta.id) }));
  api.get("/avisos/aparelhos", c => c.json(g.aparelhos(pessoaDe(c)!.conta.id, c.req.query("atual"))));
  api.post("/avisos/inscricao", async c => {
    try {
      const id = g.inscrever(pessoaDe(c)!.conta.id, await c.req.json(), pessoaDe(c)!.sessaoId);
      return c.json({ id }, 201);
    } catch {
      return c.json({ erro: "Não foi possível ligar os avisos. Confira a permissão e tente de novo." }, 400);
    }
  });
  api.delete("/avisos/inscricao/:id", c => {
    g.remover(pessoaDe(c)!.conta.id, c.req.param("id"));
    return c.body(null, 204);
  });
  api.patch("/avisos/preferencias", async c => {
    const p = g.mudar(pessoaDe(c)!.conta.id, await c.req.json<unknown>().catch(() => null));
    return p ? c.json(p) : c.json({ erro: "Confira os horários. O início e o fim precisam ser diferentes." }, 400);
  });
  api.post("/avisos/presenca", async c => {
    const dado = await c.req.json<{ janela: string; conversa: string | null; ativa: boolean }>().catch(() => null);
    if (!dado || typeof dado.janela !== "string" || dado.janela.length > 64 || typeof dado.ativa !== "boolean" ||
        (dado.conversa !== null && (typeof dado.conversa !== "string" || dado.conversa.length > 128)))
      return c.json({ erro: "Janela inválida. Reabra o Timobot." }, 400);
    s.presenca(pessoaDe(c)!.conta.id, dado.janela, dado.conversa, dado.ativa);
    return c.body(null, 204);
  });
  api.post("/avisos/teste", async c => {
    const dados = await c.req.json<{ id: string }>().catch(() => null);
    if (typeof dados?.id === "string" && await s.teste(pessoaDe(c)!.conta.id, dados.id)) return c.body(null, 204);
    return c.json({ erro: "O teste não chegou. Confira a conexão e ligue os avisos de novo." }, 400);
  });
}
