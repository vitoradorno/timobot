import { randomBytes } from "node:crypto";
import { WebSocket, WebSocketServer, createWebSocketStream } from "ws";
import { ehDoMesmoDono } from "../../vizinhanca.ts";
import type { Canal } from "./canal.ts";

export async function ponteCdp(canal: Canal) {
  const caminho = "/" + randomBytes(32).toString("hex");
  const servidor = new WebSocketServer({
    host: "127.0.0.1", port: 0, path: caminho, maxPayload: 64 << 20,
    verifyClient: ({ req }, concluir) => {
      if (req.headers.origin || req.headers.host !== `127.0.0.1:${porta}`) return concluir(false);
      void ehDoMesmoDono(req.socket).then((aceita) => concluir(aceita), () => concluir(false));
    },
  });
  let porta = 0;
  await new Promise<void>((resolve, reject) => {
    servidor.once("listening", resolve);
    servidor.once("error", reject);
  });
  const endereco = servidor.address();
  if (!endereco || typeof endereco === "string") throw new Error("Não foi possível ligar o navegador.");
  porta = endereco.port;
  let id = -10;
  let atual: WebSocket | undefined;
  servidor.on("connection", (ws) => {
    atual?.terminate();
    atual = ws;
    const cliente = createWebSocketStream(ws);
    cliente.on("error", () => {});
    cliente.pause();
    const fluxo = canal.abrir({ tipo: "cdp" });
    const pedido = --id;
    const configurar = --id;
    const downloads = { behavior: "allow", downloadPath: "/trabalho/Downloads", eventsEnabled: true };
    let raiz = "";
    const sessoes = new Set<string>();
    const mandar = (msg: object) => fluxo.write(JSON.stringify(msg) + "\0");
    mandar({ id: pedido, method: "Target.attachToBrowserTarget" });
    // Uma sessão de navegador por conexão. Eventos atrasados de outra sessão não chegam ao novo cliente.
    cliente.on("data", (dados: Buffer) => {
      try {
        const msg = JSON.parse(dados.toString());
        if (msg.sessionId && !sessoes.has(msg.sessionId)) return;
        // O diretório temporário do Playwright fica no hospedeiro e não existe no Chrome da caixa.
        if (msg.method === "Browser.setDownloadBehavior" && msg.params?.behavior !== "deny") {
          msg.params = { ...msg.params, ...downloads };
        }
        msg.sessionId ||= raiz;
        if (!mandar(msg)) cliente.pause();
      } catch { ws.terminate(); }
    });
    fluxo.on("drain", () => { if (raiz) cliente.resume(); });
    cliente.on("drain", () => fluxo.resume());
    let partes: Buffer[] = [];
    let acumulado = 0;
    fluxo.on("data", (dados: Buffer) => {
      try {
        while (dados.length) {
          const fim = dados.indexOf(0);
          const parte = fim === -1 ? dados : dados.subarray(0, fim);
          partes.push(parte);
          acumulado += parte.length;
          if (acumulado > 64 << 20) throw new Error();
          if (fim === -1) break;
          const msg = JSON.parse(Buffer.concat(partes).toString());
          partes = [];
          acumulado = 0;
          dados = dados.subarray(fim + 1);
          if (msg.id === pedido && !msg.sessionId) {
            raiz = msg.result.sessionId;
            sessoes.add(raiz);
            mandar({ id: configurar, sessionId: raiz, method: "Browser.setDownloadBehavior", params: downloads });
            continue;
          }
          if (msg.id === configurar && msg.sessionId === raiz) {
            cliente.resume();
            continue;
          }
          if (!sessoes.has(msg.sessionId)) continue;
          if (msg.method === "Target.attachedToTarget" || msg.result?.sessionId) {
            sessoes.add(msg.params?.sessionId ?? msg.result.sessionId);
          }
          if (msg.method === "Target.detachedFromTarget") sessoes.delete(msg.params.sessionId);
          if (msg.sessionId === raiz) delete msg.sessionId;
          if (!cliente.write(JSON.stringify(msg))) fluxo.pause();
        }
      } catch { ws.terminate(); }
    });
    fluxo.once("close", () => ws.terminate());
    fluxo.once("end", () => ws.terminate());
    ws.once("close", () => {
      if (atual === ws) atual = undefined;
      if (raiz && !fluxo.destroyed) mandar({ id: --id, method: "Target.detachFromTarget", params: { sessionId: raiz } });
      fluxo.end();
    });
  });
  return {
    endereco: `ws://127.0.0.1:${porta}${caminho}`,
    fechar() {
      atual?.terminate();
      servidor.close();
    },
  };
}
