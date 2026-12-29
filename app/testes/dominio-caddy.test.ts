// O domínio próprio com o Caddy de verdade, sem abrir nada para fora: rede da máquina presa em 127.0.0.1, certificado
// da própria máquina e DNS de mentira. Roda só com TIMOBOT_TESTE_DOCKER=1. Contêineres: `timobot-ensaio-*`.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { EstadoDoEndereco } from "../compartilhado/instalacao.ts";
import { provarHttps } from "../servidor/central/dominio-rede.ts";
import { webDeVerdade } from "../servidor/central/dominio-web.ts";
import { descobrirDocker } from "../servidor/computador/caixa/docker.ts";
import { IP, mundo, redeDe } from "./apoio/dominio.ts";
import { DONA, type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";

const DOMINIO = "bots.ensaio.test";
const PORTAS = { http: 18496, https: 18497 };

describe("domínio próprio com Caddy de verdade", { skip: process.env.TIMOBOT_TESTE_DOCKER !== "1" }, () => {
  let pasta: string;
  let srv: ServidorDeTeste;
  let docker: string[];
  let porta = 0;

  const raizDoCaddy = () => path.join(pasta, "https", "data", "caddy", "pki", "authorities", "local", "root.crt");
  const autoridade = () => (fs.existsSync(raizDoCaddy()) ? fs.readFileSync(raizDoCaddy(), "utf8") : undefined);
  const conteineres = () =>
    execFileSync(docker[0], [...docker.slice(1), "ps", "-a", "--filter", "name=timobot-ensaio-https-", "--format", "{{.Names}}"], { encoding: "utf8" }).trim();

  before(async () => {
    const comando = await descobrirDocker();
    assert.ok(comando, "Docker precisa estar acessível para TIMOBOT_TESTE_DOCKER=1");
    docker = comando.split(" ");
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-caddy-"));
    const dns = mundo({ dns: { a: [IP], aaaa: [] } });
    srv = await subirServidor({
      pastaDados: pasta,
      dominio: {
        web: webDeVerdade({ pastaDados: pasta, codigo: `t${process.pid}`, portaDoApp: () => porta, portas: PORTAS, ensaio: { nome: "timobot-ensaio", rede: "host" } }),
        rede: { ...redeDe(dns), provarHttps: (d, p) => provarHttps(d, p, "127.0.0.1", autoridade()) },
        portaHttps: PORTAS.https,
        tempos: { olharPedido: 200, entreConferencias: 200, entreProvas: 500, esperarCertificado: 60_000 },
      },
    });
    porta = srv.porta;
  });
  after(async () => {
    await srv.dona.pedir("/api/instalacao/endereco", undefined, "DELETE").catch(() => {});
    await srv.fechar();
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  const esperarFase = async (...fases: string[]) => {
    for (let i = 0; i < 600; i++) {
      const { corpo } = await srv.dona.pedir<EstadoDoEndereco>("/api/instalacao/endereco");
      if (fases.includes(corpo.fase)) return corpo;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`nunca chegou a ${fases.join(" ou ")}`);
  };

  const porHttps = (caminho: string, opcoes: { cookie?: string; corpo?: unknown } = {}) =>
    new Promise<{ status: number; texto: string; cookies: string[] }>((ok, falha) => {
      const corpo = opcoes.corpo ? JSON.stringify(opcoes.corpo) : "";
      const host = `${DOMINIO}:${PORTAS.https}`;
      const pedido = https.request(
        {
          host: "127.0.0.1", port: PORTAS.https, servername: DOMINIO, path: caminho, ca: autoridade(), agent: false,
          method: corpo ? "POST" : "GET",
          headers: { Host: host, Origin: `https://${host}`, ...(corpo ? { "Content-Type": "application/json" } : {}), ...(opcoes.cookie ? { Cookie: opcoes.cookie } : {}) },
        },
        (res) => {
          let texto = "";
          res.on("data", (d: Buffer) => (texto += d.toString()));
          res.on("end", () => ok({ status: res.statusCode ?? 0, texto, cookies: res.headers["set-cookie"] ?? [] }));
        },
      );
      pedido.on("error", falha);
      pedido.end(corpo);
    });

  it("porta ocupada: o registro do Caddy vira um aviso claro e o contêiner sai", { timeout: 300_000 }, async () => {
    const ocupando = net.createServer((s) => s.destroy());
    await new Promise<void>((ok) => ocupando.listen(PORTAS.https, "127.0.0.1", ok));
    try {
      await srv.dona.pedir("/api/instalacao/endereco", { dominio: DOMINIO }, "PUT");
      const estado = await esperarFase("porta_ocupada", "portas_fechadas", "falhou", "pronto");
      assert.equal(estado.fase, "porta_ocupada", estado.texto);
      assert.equal(estado.endereco, null);
      assert.equal(conteineres(), "");
    } finally {
      await new Promise((ok) => ocupando.close(ok));
    }
  });

  it("liga o HTTPS, entra pelo endereço novo e desliga sem deixar contêiner", { timeout: 300_000 }, async () => {
    await srv.dona.pedir("/api/instalacao/endereco", { dominio: DOMINIO }, "PUT");
    const estado = await esperarFase("pronto", "porta_ocupada", "portas_fechadas", "certificado_recusado", "falhou");
    assert.equal(estado.fase, "pronto", estado.texto);
    assert.equal(estado.endereco, `https://${DOMINIO}:${PORTAS.https}`);

    assert.equal((await porHttps("/api/saude")).status, 200);
    const entrada = await porHttps("/api/entrar", { corpo: { email: DONA.email, senha: DONA.senha } });
    assert.equal(entrada.status, 200, entrada.texto);
    assert.match(entrada.cookies.join(";"), /Secure/);

    // Nada escuta fora de 127.0.0.1.
    const escutando = execFileSync("ss", ["-ltnuH"], { encoding: "utf8" })
      .split("\n")
      .filter((l) => new RegExp(`:(${PORTAS.http}|${PORTAS.https})\\s`).test(l));
    assert.ok(escutando.length >= 2);
    for (const linha of escutando) assert.match(linha, /127\.0\.0\.1:/);

    await srv.dona.pedir("/api/instalacao/endereco", undefined, "DELETE");
    assert.equal(conteineres(), "");
    await assert.rejects(porHttps("/api/saude"), /ECONNREFUSED/);
  });
});
