// Um GitHub de mentira: só o que o instalador e a tela pedem (a última versão e os arquivos dela).
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

export interface Pedido {
  caminho: string;
  chave: string | null;
}

export async function githubFalso() {
  const estado = { versao: "1.0.0", notas: "", pacote: null as string | null, chave: null as string | null, somaErrada: false };
  const pedidos: Pedido[] = [];
  const servidor = http.createServer((req, res) => {
    const chave = req.headers.authorization?.replace("Bearer ", "") ?? null;
    pedidos.push({ caminho: req.url ?? "", chave });
    // Como o de verdade: sem a chave, o repositório particular "não existe".
    if (estado.chave && chave !== estado.chave) return void res.writeHead(chave ? 401 : 404).end("{}");
    const nome = `timobot-${estado.versao}.tgz`;
    const bytes = estado.pacote ? fs.readFileSync(estado.pacote) : Buffer.alloc(0);
    if (req.url?.endsWith("/releases/latest")) {
      const assets = estado.pacote ? [nome, `${nome}.sha256`].map((n, i) => ({ name: n, url: `${base}/arquivos/${i}` })) : [];
      return void res.end(JSON.stringify({ tag_name: `v${estado.versao}`, body: estado.notas, assets }));
    }
    if (req.url === "/arquivos/0") return void res.end(bytes);
    const soma = estado.somaErrada ? "0".repeat(64) : crypto.createHash("sha256").update(bytes).digest("hex");
    res.end(`${soma}  ${path.basename(nome)}\n`);
  });
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${(servidor.address() as { port: number }).port}`;
  return { base, estado, pedidos, fechar: () => (servidor.closeAllConnections(), new Promise((ok) => servidor.close(ok))) };
}
