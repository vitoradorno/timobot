// Domínio próprio sem sair para a internet: o que se aceita, a linha de DNS, cada estado e cada erro.
import crypto from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import type { EstadoDasCopias, EstadoDoEndereco } from "../compartilhado/instalacao.ts";
import { abrirBancoCentral } from "../servidor/central/banco.ts";
import { ehDaCloudflare, lerDominio, mesmoIp, registrosDe, zonaPeloNome } from "../servidor/central/dominio-rede.ts";
import { argumentosDoCaddy, caddyfile, classificarRegistro, ErroDaWeb, webDeVerdade } from "../servidor/central/dominio-web.ts";
import { Dominio, ErroDeEndereco, lerCodigoDoTunel, pedirEndereco } from "../servidor/central/dominio.ts";
import { Portaria } from "../servidor/central/portaria.ts";
import { descobrirDocker } from "../servidor/computador/caixa/docker.ts";
import { carregarConfig } from "../servidor/config.ts";
import { IP, type MundoDeMentira, mundo, redeDe, webDe } from "./apoio/dominio.ts";
import { Navegador, pedidoCru, type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";
import { noWindows } from "./apoio/programa.ts";

const CODIGO_DO_TUNEL = `eyJ${"abcDEF123".repeat(12)}`;

describe("o que a pessoa escreve", () => {
  it("aceita o que se cola de um navegador", () => {
    assert.equal(lerDominio("  HTTPS://Bots.Padaria.com.br/entrar  "), "bots.padaria.com.br");
    assert.equal(lerDominio("bots.padaria.com.br."), "bots.padaria.com.br");
    assert.equal(lerDominio("café.com.br"), "xn--caf-dma.com.br");
  });

  it("recusa o que não é um domínio da internet", () => {
    for (const ruim of ["", "padaria", "203.0.113.10", "bots.local", "a b.com", "eu@empresa.com", "bots.com:8080", "com.br", "-x.com", 42]) {
      assert.throws(() => lerDominio(ruim), /bots\.suaempresa\.com\.br/, String(ruim));
    }
  });

  it("separa a zona do nome, inclusive em .com.br", () => {
    assert.equal(zonaPeloNome("bots.padaria.com.br"), "padaria.com.br");
    assert.equal(zonaPeloNome("padaria.com.br"), "padaria.com.br");
    assert.equal(zonaPeloNome("a.b.example.org"), "example.org");
  });

  it("monta a linha de DNS do jeito que o painel pede", () => {
    assert.deepEqual(registrosDe("bots.padaria.com.br", "padaria.com.br", { v4: IP, v6: null }), [{ tipo: "A", nome: "bots", valor: IP }]);
    assert.deepEqual(registrosDe("padaria.com.br", "padaria.com.br", { v4: IP, v6: "2001:db8::1" }), [
      { tipo: "A", nome: "@", valor: IP },
      { tipo: "AAAA", nome: "@", valor: "2001:db8::1" },
    ]);
  });

  it("reconhece a Cloudflare e o mesmo IPv6 escrito de outro jeito", () => {
    assert.ok(ehDaCloudflare("104.21.3.7"));
    assert.ok(ehDaCloudflare("2606:4700::1"));
    assert.ok(!ehDaCloudflare(IP));
    assert.ok(!ehDaCloudflare("lixo"));
    assert.ok(mesmoIp("2001:db8:0:0:0:0:0:1", "2001:db8::1"));
    assert.ok(!mesmoIp("2001:db8::1", "2001:db8::2"));
  });

  it("acha o código do túnel dentro do comando que a Cloudflare mostra", () => {
    assert.equal(lerCodigoDoTunel(`sudo cloudflared service install ${CODIGO_DO_TUNEL}`), CODIGO_DO_TUNEL);
    assert.equal(lerCodigoDoTunel(""), null);
    assert.throws(() => lerCodigoDoTunel("minha-senha"), ErroDeEndereco);
  });
});

describe("o servidor da frente", () => {
  it("escreve um Caddyfile que só repassa para o Timobot", () => {
    const texto = caddyfile("bots.padaria.com.br", "127.0.0.1:8466", { http: 80, https: 443 });
    assert.match(texto, /^bots\.padaria\.com\.br \{\n\treverse_proxy 127\.0\.0\.1:8466\n\}/m);
    assert.match(texto, /admin off/);
    assert.doesNotMatch(texto, /tls internal/);
    assert.match(caddyfile("x.test", "a:1", { http: 18480, https: 18443 }, { interno: true }), /^x\.test:18443 \{\n\ttls internal/m);
    assert.match(caddyfile("x.test", "a:1", { http: 1, https: 2 }, { soLocal: true }), /default_bind 127\.0\.0\.1/);
  });

  it("roda sem root, só de leitura, e no ensaio abre porta só para a própria máquina", () => {
    const base = { pastaDados: "/d", codigo: "c", portaDoApp: () => 1, nome: "n", pasta: "/d/https", usuario: "1000:1000" };
    const linux = argumentosDoCaddy({ ...base, plataforma: "linux" }).join(" ");
    assert.match(linux, /--network host --user 1000:1000 --read-only --tmpfs \/tmp:size=16m --cap-drop ALL --cap-add NET_BIND_SERVICE/);
    assert.match(linux, /caddy:2$/);
    assert.doesNotMatch(linux, /--privileged|docker\.sock/);
    assert.match(argumentosDoCaddy({ ...base, plataforma: "darwin" }).join(" "), /-p 80:80 -p 443:443/);
    const ensaio = argumentosDoCaddy({ ...base, portas: { http: 18480, https: 18443 }, ensaio: { nome: "timobot-ensaio", rede: "r", alvo: "a:1" } }).join(" ");
    assert.match(ensaio, /--network r -p 127\.0\.0\.1:18443:18443/);
    assert.doesNotMatch(ensaio, /18480:18480|--network host/);
  });

  it("manda o código do túnel pelo ambiente, nunca pela linha de comando", { skip: noWindows && "o docker de mentira é um roteiro de sh" }, async () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-docker-falso-"));
    const anotado = path.join(pasta, "chamadas");
    const falso = path.join(pasta, "docker");
    fs.writeFileSync(falso, `#!/bin/sh\necho "$* [TUNNEL_TOKEN=$TUNNEL_TOKEN]" >> ${anotado}\n[ "$1" = version ] && echo 99.0\n[ "$1" = inspect ] && exit 1\nexit 0\n`, { mode: 0o755 });
    // Se o falso não for aceito, a busca cairia no Docker de verdade da máquina.
    assert.equal(await descobrirDocker(falso), falso);
    const web = webDeVerdade({ pastaDados: pasta, codigo: "abc", portaDoApp: () => 8466, docker: falso });
    await web.ligarTunel(CODIGO_DO_TUNEL);
    const run = fs.readFileSync(anotado, "utf8").split("\n").find((l) => l.startsWith("run "))!;
    assert.match(run, /--name timobot-tunel-abc .*-e TUNNEL_TOKEN cloudflare\/cloudflared:/);
    assert.equal(run.split(" [")[0].includes("eyJ"), false);
    assert.ok(run.endsWith(`[TUNNEL_TOKEN=${CODIGO_DO_TUNEL}]`));
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  it("traduz o registro do Caddy e do cloudflared", () => {
    const fase = (t: string) => classificarRegistro(t)?.fase ?? null;
    assert.equal(fase("listen tcp :80: bind: address already in use"), "porta_ocupada");
    assert.equal(fase('obtaining certificate: acme: error: 400 urn:ietf:params:acme:error:connection: Timeout during connect (likely firewall problem)'), "portas_fechadas");
    assert.equal(fase("HTTP 429 urn:ietf:params:acme:error:rateLimited - too many certificates"), "certificado_recusado");
    assert.equal(fase("urn:ietf:params:acme:error:caa - CAA record prevents issuance"), "certificado_recusado");
    assert.match(classificarRegistro("urn:ietf:params:acme:error:caa")!.texto, /CAA/);
    assert.equal(fase("urn:ietf:params:acme:error:dns - DNS problem: NXDOMAIN looking up A"), "dns_errado");
    assert.equal(fase("error: Provided Tunnel token is not valid."), "falhou");
    assert.equal(fase('{"level":"info","msg":"serving initial configuration"}'), null);
    assert.equal(fase("reverse_proxy: dial tcp 127.0.0.1:8466: connect: Connection refused"), null);
  });
});

describe("cada passo até o HTTPS ligar", () => {
  let pasta: string;
  let db: ReturnType<typeof abrirBancoCentral>;
  let m: MundoDeMentira;
  let publicados: Array<string | null>;
  let chave: string;

  beforeEach(() => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-dominio-"));
    db = abrirBancoCentral(pasta);
    chave = path.join(pasta, "cofre.chave");
    fs.writeFileSync(chave, crypto.randomBytes(32), { mode: 0o600 });
    m = mundo();
    publicados = [];
  });
  afterEach(() => {
    db.close();
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  const novo = (opcoes: { fixo?: string | null; semConta?: boolean; esperarMs?: number } = {}) =>
    new Dominio({
      db,
      arquivoDaChave: chave,
      fixo: opcoes.fixo ?? null,
      portaDoApp: () => 8466,
      temConta: () => !opcoes.semConta,
      publicar: (e) => publicados.push(e),
      web: webDe(m),
      rede: redeDe(m),
      tempos: { entreConferencias: 0, entreProvas: 5, esperarCertificado: opcoes.esperarMs ?? 40 },
    });

  const pedir = async (d: Dominio, dominio = "bots.padaria.com.br", modo: "direto" | "tunel" = "direto", codigo?: string) => {
    d.pedir({ dominio, modo, codigo });
    await d.passo();
    return d.estado();
  };

  it("mostra a linha, espera o DNS, avisa o que está errado e só troca o endereço quando o HTTPS responde", async () => {
    const d = novo();
    assert.equal(d.estado().fase, "sem");

    let e = await pedir(d);
    assert.equal(e.fase, "esperando_dns");
    assert.deepEqual(e.registros, [{ tipo: "A", nome: "bots", valor: IP }]);
    assert.equal(e.zona, "padaria.com.br");
    assert.match(e.texto, /Ainda não achei bots\.padaria\.com\.br/);
    assert.equal(e.endereco, null);

    m.dns.a = ["198.51.100.7"];
    await d.passo();
    e = d.estado();
    assert.equal(e.fase, "dns_errado");
    assert.match(e.texto, /aponta para 198\.51\.100\.7, e esta máquina é 203\.0\.113\.10/);
    assert.deepEqual(e.encontrado, ["198.51.100.7"]);

    m.dns.a = ["104.21.3.7"];
    await d.passo();
    assert.match(d.estado().texto, /nuvem laranja/);

    m.dns = { a: [IP], aaaa: ["2001:db8::9"] };
    await d.passo();
    assert.match(d.estado().texto, /linha AAAA.*Apague essa linha/);
    assert.deepEqual(m.chamadas, [], "nada ligou enquanto o DNS estava errado");

    m.dns = { a: [IP], aaaa: [] };
    await d.passo();
    e = d.estado();
    assert.equal(e.fase, "pronto");
    assert.equal(e.endereco, "https://bots.padaria.com.br");
    assert.equal(e.semConfirmacaoDeFora, false);
    assert.equal(publicados.at(-1), "https://bots.padaria.com.br");

    // Depois de reiniciar, o endereço volta a valer antes de qualquer pedido.
    publicados = [];
    novo();
    assert.deepEqual(publicados, ["https://bots.padaria.com.br"]);
  });

  it("fica pronto e avisa quando não dá para provar de fora", async () => {
    m.dns.a = [IP];
    m.porFora = "sem_resposta";
    const e = await pedir(novo());
    assert.equal(e.fase, "pronto");
    assert.equal(e.semConfirmacaoDeFora, true);
  });

  const falhas: Array<[string, Partial<MundoDeMentira>, string, RegExp]> = [
    ["sem Docker", { temDocker: false }, "sem_docker", /não está instalado/],
    ["porta 80 ocupada", { falhaAoLigar: new ErroDaWeb("porta_ocupada", "A porta 80 já é usada por outro programa.") }, "porta_ocupada", /porta 80/],
    ["portas fechadas", { porDentro: "sem_resposta", registro: "acme authorization: Timeout during connect (likely firewall problem)" }, "portas_fechadas", /80 e 443/],
    ["certificado recusado", { porDentro: "certificado", registro: "urn:ietf:params:acme:error:unauthorized" }, "certificado_recusado", /recusado/],
    ["certificado que nunca sai", { porDentro: "certificado" }, "portas_fechadas", /não saiu/],
    ["HTTPS no ar sem o Timobot atrás", { porDentro: "outro" }, "falhou", /não respondeu/],
  ];
  for (const [nome, estrago, fase, texto] of falhas) {
    it(`${nome}: diz o que houve e não deixa nada aberto`, async () => {
      Object.assign(m, estrago);
      m.dns.a = [IP];
      const d = novo();
      const e = await pedir(d);
      assert.equal(e.fase, fase);
      assert.match(e.texto, texto);
      assert.equal(e.endereco, null);
      assert.equal(m.ligado, null);
      assert.equal(publicados.at(-1) ?? null, null);

      // "Tentar de novo" resolve depois do conserto.
      Object.assign(m, { temDocker: true, falhaAoLigar: null, porDentro: "ok", registro: "" });
      await d.conferir();
      assert.equal(d.estado().fase, "pronto");
    });
  }

  it("um domínio novo que falha não derruba o que já estava valendo", async () => {
    m.dns.a = [IP];
    const d = novo();
    await pedir(d);
    m.porDentro = "certificado";
    const e = await pedir(d, "outro.padaria.com.br");
    assert.equal(e.fase, "portas_fechadas");
    assert.equal(e.endereco, "https://bots.padaria.com.br");
    assert.equal(publicados.at(-1), "https://bots.padaria.com.br");
    assert.equal(m.ligado, "bots.padaria.com.br");
  });

  it("desistir de um domínio novo deixa o antigo valendo; sem antigo, volta para esta máquina", async () => {
    const d = novo();
    await pedir(d);
    await d.desistir();
    assert.equal(d.estado().fase, "sem");

    m.dns.a = [IP];
    await pedir(d);
    m.dns.a = ["198.51.100.7"];
    assert.equal((await pedir(d, "outro.padaria.com.br")).fase, "dns_errado");
    m.dns.a = [IP];
    await d.desistir();
    await d.passo();
    const e = d.estado();
    assert.equal(e.fase, "pronto");
    assert.equal(e.dominio, "bots.padaria.com.br");
    assert.equal(e.endereco, "https://bots.padaria.com.br");
    assert.equal(publicados.at(-1), "https://bots.padaria.com.br");
  });

  it("o que já valia volta do mesmo jeito: túnel volta como túnel, e o mesmo domínio volta ao modo de antes", async () => {
    const d = novo();
    await pedir(d, "bots.padaria.com.br", "tunel", CODIGO_DO_TUNEL);
    assert.equal(d.estado().fase, "pronto");
    m.dns.a = [IP];
    m.porDentro = "certificado";
    m.chamadas = [];
    let e = await pedir(d, "outro.padaria.com.br");
    assert.equal(e.fase, "portas_fechadas");
    assert.equal(e.endereco, "https://bots.padaria.com.br");
    assert.match(m.chamadas.at(-1)!, /^tunel/);

    m.chamadas = [];
    e = await pedir(d, "bots.padaria.com.br");
    assert.equal(e.fase, "portas_fechadas");
    assert.match(m.chamadas.at(-1)!, /^tunel/, "só o modo mudou: o túnel de antes volta");
  });

  it("desligar tira do ar e volta para esta máquina", async () => {
    m.dns.a = [IP];
    const d = novo();
    await pedir(d);
    await d.remover();
    const e = d.estado();
    assert.equal(e.fase, "sem");
    assert.equal(e.endereco, null);
    assert.equal(m.ligado, null);
    assert.equal(publicados.at(-1), null);
  });

  it("não abre para fora sem conta, nem mexe no endereço que vem da configuração", () => {
    assert.throws(() => novo({ semConta: true }).pedir({ dominio: "bots.padaria.com.br", modo: "direto" }), /primeira conta/);
    const fixo = novo({ fixo: "https://bots.padaria.com.br" });
    assert.throws(() => fixo.pedir({ dominio: "outro.com.br", modo: "direto" }), /TIMOBOT_ENDERECO/);
    assert.throws(() => fixo.remover(), /TIMOBOT_ENDERECO/);
    assert.equal(fixo.estado().fase, "pronto");
    assert.equal(fixo.estado().fixo, true);
    assert.deepEqual(publicados, []);
  });

  it("túnel: guarda o código cifrado, liga sem DNS e avisa quando falta apontar a rota", async () => {
    const d = novo();
    assert.throws(() => d.pedir({ dominio: "bots.padaria.com.br", modo: "tunel" }), /Cole o código/);
    m.porFora = "sem_resposta";
    m.registro = "INF Registered tunnel connection connIndex=0";
    let e = await pedir(d, "bots.padaria.com.br", "tunel", CODIGO_DO_TUNEL);
    assert.equal(e.fase, "dns_errado");
    assert.match(e.texto, /http:\/\/localhost:8466/);
    assert.equal(e.temCodigoDoTunel, true);
    const linhas = JSON.stringify(db.prepare("SELECT * FROM instalacao").all());
    assert.ok(!linhas.includes("eyJ"), "o código não pode estar legível no banco");

    m.porFora = "ok";
    await d.conferir();
    e = d.estado();
    assert.equal(e.fase, "pronto");
    assert.equal(e.endereco, "https://bots.padaria.com.br");
    assert.equal(m.chamadas.filter((c) => c.startsWith("tunel")).length, 1, "não religa o túnel que já está no ar");

    await d.remover();
    assert.equal(d.estado().temCodigoDoTunel, false);
  });

  it("código de túnel novo que falha não toma o lugar do que funciona", async () => {
    const d = novo();
    await pedir(d, "bots.padaria.com.br", "tunel", CODIGO_DO_TUNEL);
    const vale = () => db.prepare("SELECT valor FROM instalacao WHERE chave = 'endereco_tunel'").get();
    const antes = vale();
    m.porFora = "sem_resposta";
    m.registro = "Provided Tunnel token is not valid.";
    m.chamadas = [];
    const ruim = `eyJ${"ruimRUIM9".repeat(12)}`;
    const e = await pedir(d, "outro.padaria.com.br", "tunel", ruim);
    assert.equal(e.fase, "falhou");
    assert.equal(e.endereco, "https://bots.padaria.com.br");
    assert.deepEqual(m.chamadas.filter((c) => c.startsWith("tunel")), [`tunel ${ruim.slice(0, 6)}`, `tunel ${CODIGO_DO_TUNEL.slice(0, 6)}`]);
    assert.deepEqual(vale(), antes);
  });

  it("reinício no meio de uma troca religa o endereço que vale, não o que ainda espera o DNS", async () => {
    m.dns.a = [IP];
    await pedir(novo());
    m.dns.a = [];
    await pedir(novo(), "outro.padaria.com.br");
    m.ligado = null;
    m.chamadas = [];
    const d = novo();
    d.ligar();
    await d.desligar();
    assert.equal(m.chamadas[0], "https bots.padaria.com.br");
    assert.equal(publicados.at(-1), "https://bots.padaria.com.br");
  });

  it("túnel com código recusado", async () => {
    m.porFora = "sem_resposta";
    m.registro = "Provided Tunnel token is not valid.";
    const e = await pedir(novo(), "bots.padaria.com.br", "tunel", CODIGO_DO_TUNEL);
    assert.equal(e.fase, "falhou");
    assert.match(e.texto, /código do túnel/);
  });

  it("o pedido escrito pelo comando é atendido pelo servidor", async () => {
    m.dns.a = [IP];
    const d = novo();
    pedirEndereco(db, chave, { dominio: "bots.padaria.com.br", modo: "direto" });
    assert.equal(d.estado().fase, "esperando_dns");
    await d.passo();
    assert.equal(d.estado().fase, "pronto");
  });

  it("sem IP público, sugere o túnel", async () => {
    m.ips = { v4: null, v6: null };
    const e = await pedir(novo());
    assert.equal(e.fase, "falhou");
    assert.match(e.texto, /túnel da Cloudflare/);
  });
});

describe("proxy declarado", () => {
  const pedido = (remoteAddress: string, repassado?: string) =>
    ({ socket: { remoteAddress }, headers: repassado ? { "x-forwarded-for": repassado } : {} }) as unknown as http.IncomingMessage;
  const portaria = (proxies: string) => {
    const antes = process.env.TIMOBOT_PROXY;
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-proxy-"));
    process.env.TIMOBOT_PROXY = proxies;
    try {
      return new Portaria(carregarConfig({ endereco: "https://bots.padaria.com.br", pastaDados: pasta }), () => 8466);
    } finally {
      if (antes === undefined) delete process.env.TIMOBOT_PROXY;
      else process.env.TIMOBOT_PROXY = antes;
      fs.rmSync(pasta, { recursive: true, force: true });
    }
  };

  it("acredita no endereço repassado só quando vem do proxy declarado", () => {
    const p = portaria("172.30.0.2, 10.0.0.0/8");
    assert.equal(p.enderecoDe(pedido("::ffff:172.30.0.2", "198.51.100.9")), "198.51.100.9");
    assert.equal(p.enderecoDe(pedido("10.9.8.7", "1.2.3.4, 198.51.100.9")), "198.51.100.9", "só o último, que o proxy escreveu");
    assert.equal(p.enderecoDe(pedido("172.30.0.3", "198.51.100.9")), "172.30.0.3");
    assert.equal(p.enderecoDe(pedido("127.0.0.1", "198.51.100.9")), "198.51.100.9");
  });

  it("não escuta fora da própria máquina sem endereço definido", () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-escuta-"));
    assert.throws(() => carregarConfig({ host: "0.0.0.0", endereco: null, pastaDados: pasta }), /TIMOBOT_ENDERECO/);
    assert.equal(carregarConfig({ host: "0.0.0.0", endereco: "https://bots.padaria.com.br", pastaDados: pasta }).host, "0.0.0.0");
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  it("recusa uma lista escrita errada", () => {
    assert.throws(() => portaria("meu-proxy"), /TIMOBOT_PROXY/);
  });
});

describe("pela tela", () => {
  let pasta: string;
  let srv: ServidorDeTeste;
  const m = mundo({ dns: { a: [IP], aaaa: [] } });

  before(async () => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-rotas-endereco-"));
    srv = await subirServidor({ pastaDados: pasta, dominio: { web: webDe(m), rede: redeDe(m), tempos: { olharPedido: 20, entreConferencias: 0 } } });
  });
  after(async () => {
    await srv.fechar();
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  const esperarFase = async (fase: string) => {
    for (let i = 0; i < 100; i++) {
      const { corpo } = await srv.dona.pedir<EstadoDoEndereco>("/api/instalacao/endereco");
      if (corpo.fase === fase) return corpo;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`nunca chegou a ${fase}`);
  };

  it("quem não administra não vê nem pede", async () => {
    const estranho = new Navegador(srv.raiz);
    for (const [caminho, corpo, metodo] of [
      ["/api/instalacao/endereco", undefined, "GET"],
      ["/api/instalacao/endereco", { dominio: "bots.padaria.com.br" }, "PUT"],
      ["/api/instalacao/copias", undefined, "GET"],
      ["/api/instalacao/copias", {}, "POST"],
    ] as const) {
      const { status } = await estranho.pedir(caminho, corpo, metodo);
      assert.ok(status === 401 || status === 403, `${metodo} ${caminho} deu ${status}`);
    }
  });

  it("pede, acompanha, fica pronto, continua entrando por localhost e desliga", async () => {
    const recusado = await srv.dona.pedir<{ erro: string }>("/api/instalacao/endereco", { dominio: "padaria" }, "PUT");
    assert.equal(recusado.status, 409);
    assert.match(recusado.corpo.erro, /bots\.suaempresa\.com\.br/);

    const pedido = await srv.dona.pedir<EstadoDoEndereco>("/api/instalacao/endereco", { dominio: "bots.padaria.com.br" }, "PUT");
    assert.equal(pedido.status, 202);
    assert.equal(pedido.corpo.conferencia.contas, 1);
    const pronto = await esperarFase("pronto");
    assert.equal(pronto.endereco, "https://bots.padaria.com.br");

    // Quem chega pelo proxy com o nome novo passa; um nome qualquer não.
    const pelo = async (host: string) => (await pedidoCru(srv.porta, "/api/saude", { cabecalhos: { Host: host } })).status;
    assert.equal(await pelo("bots.padaria.com.br"), 200);
    assert.notEqual(await pelo("outro.exemplo.com"), 200);

    const desligado = await srv.dona.pedir<EstadoDoEndereco>("/api/instalacao/endereco", undefined, "DELETE");
    assert.equal(desligado.status, 200);
    assert.equal(desligado.corpo.fase, "sem");
    assert.equal(desligado.corpo.endereco, null);
  });

  it("faz uma cópia na hora e mostra a última", async () => {
    const feita = await srv.dona.pedir<EstadoDasCopias>("/api/instalacao/copias", {});
    assert.equal(feita.status, 201);
    assert.equal(feita.corpo.copias.length, 1);
    assert.equal(feita.corpo.copias[0].motivo, "manual");
    const { corpo } = await srv.dona.pedir<EstadoDoEndereco>("/api/instalacao/endereco");
    assert.equal(corpo.conferencia.ultimaCopia, feita.corpo.copias[0].criadaEm);
  });
});
