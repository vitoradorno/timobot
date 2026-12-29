import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { WebSocket } from "ws";
import { donoNaTabela } from "../servidor/vizinhanca.ts";
import { type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";
import { conferirPermissao } from "./apoio/programa.ts";

function requisicaoCrua(
  porta: number,
  metodo: string,
  caminho: string,
  headers: Record<string, string>,
  corpo?: string,
): Promise<{ status: number; texto: string; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port: porta, method: metodo, path: caminho, headers },
      (res) => {
        const pedacos: Buffer[] = [];
        res.on("data", (c: Buffer) => pedacos.push(c));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            texto: Buffer.concat(pedacos).toString("utf8"),
            headers: res.headers,
          }),
        );
      },
    );
    req.on("error", reject);
    if (corpo) req.write(corpo);
    req.end();
  });
}

describe("segurança (Host/Origin/CSP) e cofre cifrado", () => {
  let tmpDir: string;
  let srv: ServidorDeTeste;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-seg-"));
    srv = await subirServidor({ pastaDados: tmpDir });
  });

  after(async () => {
    await srv.fechar();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("recusa pedido HTTP com Host errado", async () => {
    const r1 = await requisicaoCrua(srv.porta, "GET", `${srv.config.base}/api/estado`, {
      Cookie: srv.dona.cookie!,
      Host: "evil.example.com:8466",
    });
    assert.equal(r1.status, 403);

    const r2 = await requisicaoCrua(srv.porta, "GET", `${srv.config.base}/api/estado`, {
      Cookie: srv.dona.cookie!,
      Host: "127.0.0.1:9999",
    });
    assert.equal(r2.status, 403);

    const ok = await requisicaoCrua(srv.porta, "GET", `${srv.config.base}/api/estado`, {
      Cookie: srv.dona.cookie!,
      Host: `localhost:${srv.porta}`,
    });
    assert.equal(ok.status, 200);
  });

  it("recusa Origin de outro lugar fora de GET e aceita Origin local", async () => {
    const rForeign = await requisicaoCrua(
      srv.porta,
      "POST",
      `${srv.config.base}/api/secoes`,
      {
        Cookie: srv.dona.cookie!,
        Host: `127.0.0.1:${srv.porta}`,
        Origin: "https://site-malicioso.example",
        "Content-Type": "application/json",
      },
      JSON.stringify({ nome: "Invasao" }),
    );
    assert.equal(rForeign.status, 403);

    const rNullOrigin = await requisicaoCrua(
      srv.porta,
      "POST",
      `${srv.config.base}/api/secoes`,
      {
        Cookie: srv.dona.cookie!,
        Host: `127.0.0.1:${srv.porta}`,
        Origin: "null",
        "Content-Type": "application/json",
      },
      JSON.stringify({ nome: "Iframe" }),
    );
    assert.equal(rNullOrigin.status, 403);

    const rLocal = await requisicaoCrua(
      srv.porta,
      "POST",
      `${srv.config.base}/api/secoes`,
      {
        Cookie: srv.dona.cookie!,
        Host: `127.0.0.1:${srv.porta}`,
        Origin: `http://127.0.0.1:${srv.porta}`,
        "Content-Type": "application/json",
      },
      JSON.stringify({ nome: "Autorizada" }),
    );
    assert.equal(rLocal.status, 201);
  });

  it("recusa WebSocket com Origin errado e aceita Origin local", async () => {
    await assert.rejects(
      () =>
        new Promise<void>((resolve, reject) => {
          const ws = new WebSocket(srv.aoVivo, {
            headers: { Cookie: srv.dona.cookie! },
            origin: "https://evil.example",
          });
          ws.on("open", () => {
            ws.close();
            resolve();
          });
          ws.on("error", reject);
          ws.on("unexpected-response", (_req, res) => {
            reject(new Error(`status ${res.statusCode}`));
          });
        }),
    );

    const ola = await new Promise<string>((resolve, reject) => {
      const ws = new WebSocket(srv.aoVivo, {
        headers: { Cookie: srv.dona.cookie! },
        origin: `http://127.0.0.1:${srv.porta}`,
      });
      ws.on("message", (data) => {
        ws.close();
        resolve(data.toString("utf8"));
      });
      ws.on("error", reject);
    });
    assert.equal(JSON.parse(ola).tipo, "ola");
  });

  it("acha o dono da outra ponta e ignora conexão fechada, porta diferente e o nosso próprio lado", () => {
    const pontas = { enderecoDele: "127.0.0.1", portaDele: 0xbeef, enderecoNosso: "127.0.0.1", portaNossa: 8466 };
    const linha = (local: string, remoto: string, estado: string, uid: number) =>
      `   7: ${local} ${remoto} ${estado} 00000000:00000000 00:00000000 00000000  ${uid}        0 99 1 0000000000000000 20 4 30 10 -1`;
    const tabela = (...linhas: string[]) => ["  sl  local_address rem_address   st", ...linhas, ""].join("\n");

    const nossoLado = linha("0100007F:2112", "0100007F:BEEF", "01", 1001);
    assert.equal(donoNaTabela(tabela(nossoLado), pontas), null);
    assert.equal(donoNaTabela(tabela(nossoLado, linha("0100007F:BEEF", "0100007F:2112", "01", 1002)), pontas), 1002);
    assert.equal(donoNaTabela(tabela(linha("0100007F:BEE0", "0100007F:2112", "01", 1001)), pontas), null);
    // Quem manda o pedido e fecha na hora aparece sem dono (0): não pode passar por administrador.
    assert.equal(donoNaTabela(tabela(linha("0100007F:BEEF", "0100007F:2112", "04", 0)), pontas), null);

    const mapeado = "0000000000000000FFFF0000";
    assert.equal(
      donoNaTabela(tabela(linha(`${mapeado}0100007F:BEEF`, `${mapeado}0100007F:2112`, "01", 1002)), pontas),
      1002,
    );
  });

  it("guarda os dados numa pasta que só o dono abre", () => {
    conferirPermissao(srv.config.pastaDados, 0o700);
  });

  it("cofre cifra com AES-256-GCM, chave 0600 e nunca devolve segredo na API", async () => {
    conferirPermissao(srv.config.caminhoChaveCofre, 0o600);

    const valorSecreto = "senha-ultra-secreta-987654321";
    const resCriar = await srv.fetch(`${srv.url}/api/cofre`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nome: "TOKEN_EXEMPLO",
        valor: valorSecreto,
        descricao: "Chave de teste",
      }),
    });
    assert.equal(resCriar.status, 201);
    const criado = (await resCriar.json()) as Record<string, unknown>;
    assert.equal(criado.nome, "TOKEN_EXEMPLO");
    assert.equal(criado.valor, undefined);
    assert.ok(!JSON.stringify(criado).includes(valorSecreto));

    const resLista = await srv.fetch(`${srv.url}/api/cofre`);
    const listaTexto = await resLista.text();
    assert.ok(!listaTexto.includes(valorSecreto));

    // O valor em texto claro também não aparece no banco SQLite.
    const bytesBanco = fs.readFileSync(srv.config.caminhoBanco);
    assert.ok(!bytesBanco.includes(Buffer.from(valorSecreto, "utf8")));

    // Leitura interna decifra corretamente.
    assert.equal(srv.cofre.lerValorInterno(String(criado.id)), valorSecreto);

    // Atualização e remoção
    const resPut = await srv.fetch(`${srv.url}/api/cofre/${criado.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ valor: "novo-valor-123", descricao: "Atualizada" }),
    });
    assert.equal(resPut.status, 200);
    assert.equal(srv.cofre.lerValorInterno(String(criado.id)), "novo-valor-123");

    const resDel = await srv.fetch(`${srv.url}/api/cofre/${criado.id}`, { method: "DELETE" });
    assert.equal(resDel.status, 200);
    assert.equal(srv.cofre.lerValorInterno(String(criado.id)), null);
  });
});
